"""The budget plan: budget per category against what the plan costs (chosen legs, priced bookings, stops) and what was spent."""
import pytest

from app import budget, route, service
from app.db import connect, init_db
from app.service import ServiceError

U = "u1"
TABLE = {"JPY": 170.0, "EUR": 1.05}    # per 1 CHF


@pytest.fixture()
def conn():
    c = connect(":memory:")
    init_db(c)
    yield c
    c.close()


@pytest.fixture()
def trip(conn):
    return service.create_trip(conn, U, "Japan", "Japan", "2027-04-22", "2027-05-07", currency_code="CHF", travelers=4)


def leg(conn, trip, hop, price, status=None, line="Zug"):
    data = {"hop": hop, "from_name": f"A{hop}", "to_name": f"A{hop + 1}", "mode": "shinkansen", "line": line, "price": price, "currency_code": "JPY"}
    if status:
        data["status"] = status
    return service.create_item(conn, U, "leg", data, "Dev", "web", trip)["id"]


def summary(conn, trip):
    data = service.trip_data(conn, U, trip)
    hops = route.summarize(data["trip"], data["legs"], TABLE)
    return budget.summarize(data["trip"], data["expenses"], data["stops"], TABLE, hops, data["bookings"], data["budget_plans"], "2026-12-28")["plan"]


def row(plan, category):
    return next(r for r in plan["categories"] if r["category"] == category)


def test_set_budget_creates_changes_and_removes_one_line_per_category(conn, trip):
    made = service.set_budget(conn, U, trip, "food", 2000, "Dev", "web")
    assert made["item"]["amount"] == 2000
    changed = service.set_budget(conn, U, trip, "food", 2500, "Dev", "web", notes="4 Personen")
    assert changed["item"]["amount"] == 2500 and changed["item"]["notes"] == "4 Personen"
    assert len(service.trip_data(conn, U, trip)["budget_plans"]) == 1
    with pytest.raises(ServiceError, match="schon ein Budget"):
        service.create_item(conn, U, "budget_plan", {"category_raw": "food", "amount": 1}, "Dev", "web", trip)
    with pytest.raises(ServiceError, match="Unbekannte Kategorie"):
        service.set_budget(conn, U, trip, "souvenirs", 10, "Dev", "web")
    removed = service.set_budget(conn, U, trip, "food", 0, "Dev", "web")
    assert removed["removed"] and service.trip_data(conn, U, trip)["budget_plans"] == []
    service.undo_change(conn, U, removed["change_id"], "Dev", "web")
    assert service.trip_data(conn, U, trip)["budget_plans"][0]["amount"] == 2500


def test_only_chosen_legs_count_for_everyone_and_a_pass_counts_once(conn, trip):
    leg(conn, trip, 1, 17000, line="Regionalpass")           # the pass, per person, at the first leg it covers
    leg(conn, trip, 1, 11100, status="option", line="Nozomi")  # an option: not counted
    leg(conn, trip, 2, 0, line="Regionalpass")                # covered by the pass: price 0
    plan = summary(conn, trip)
    assert row(plan, "transport")["expected"] == pytest.approx(17000 / 170 * 4)
    assert [i["title"] for i in row(plan, "transport")["items"]] == ["A1 → A2"]


def test_bookings_count_per_group_or_per_person_and_stops_by_category(conn, trip):
    service.create_item(conn, U, "booking", {"kind_raw": "hotel", "title": "Hotel Kyoto", "start_date": "2027-04-28T15:00",
                                             "end_date": "2027-05-02T10:00", "price": 170000, "currency_code": "JPY"}, "Dev", "web", trip)
    service.create_item(conn, U, "booking", {"kind_raw": "arrivalFlight", "title": "Hinflug", "start_date": "2027-04-22T16:40",
                                             "end_date": "2027-04-23T19:10", "price": 900, "price_per": "person"}, "Dev", "web", trip)
    day = service.trip_data(conn, U, trip)["days"][0]["id"]
    service.create_item(conn, U, "stop", {"day_id": day, "name": "Ramen", "category_raw": "food", "estimated_cost": 60}, "Dev", "web", trip)
    service.create_item(conn, U, "stop", {"day_id": day, "name": "Tempel", "category_raw": "sight", "estimated_cost": 40}, "Dev", "web", trip)
    service.set_budget(conn, U, trip, "lodging", 900, "Dev", "web")
    plan = summary(conn, trip)
    lodging = row(plan, "lodging")
    assert (lodging["budget"], lodging["expected"], lodging["left"], lodging["over"]) == (900.0, 1000.0, -100.0, True)
    assert row(plan, "transport")["expected"] == 3600.0
    assert row(plan, "food")["expected"] == 60.0 and row(plan, "activities")["expected"] == 40.0
    assert plan["totals"]["expected"] == 4700.0 and plan["per_person"]["expected"] == 1175.0
    assert "Hotel" not in " ".join(plan["notes"])


def test_spent_counts_and_the_second_currency_comes_with_rate_and_date(conn, trip):
    leg(conn, trip, 1, 14170)
    service.set_budget(conn, U, trip, "food", 340000, "Dev", "web", currency_code="JPY")
    service.create_item(conn, U, "expense", {"title": "Sushi", "amount": 17000, "currency_code": "JPY", "category_raw": "food",
                                             "date": "2027-04-24"}, "Dev", "web", trip)
    plan = summary(conn, trip)
    assert row(plan, "food")["budget"] == 2000.0 and row(plan, "food")["spent"] == 100.0
    assert plan["other_currency"] == {"code": "JPY", "rate": 170.0, "as_of": "2026-12-28"}
    assert row(plan, "food")["in_other"]["budget"] == 340000 and plan["totals_in_other"]["spent"] == 17000
    assert any("Hotel" in n for n in plan["notes"])


def test_unconvertible_prices_are_listed_not_summed(conn, trip):
    service.create_item(conn, U, "booking", {"kind_raw": "hotel", "title": "Ryokan", "start_date": "2027-04-28T15:00",
                                             "end_date": "2027-04-29T10:00", "price": 50, "currency_code": "XYZ"}, "Dev", "web", trip)
    plan = summary(conn, trip)
    assert plan["totals"]["expected"] == 0 and plan["missing"][0]["title"] == "Ryokan"


def test_the_migration_adds_booking_prices_to_an_old_database(tmp_path):
    path = str(tmp_path / "old.db")
    c = connect(path)
    init_db(c)
    c.execute("ALTER TABLE bookings DROP COLUMN price_per")
    c.execute("ALTER TABLE bookings DROP COLUMN currency_code")
    c.execute("ALTER TABLE bookings DROP COLUMN price")
    c.execute("DROP TABLE budget_plans")
    c.execute("PRAGMA user_version = 7")
    init_db(c)
    columns = {r["name"] for r in c.execute("PRAGMA table_info(bookings)")}
    assert {"price", "currency_code", "price_per"} <= columns
    assert c.execute("SELECT name FROM sqlite_master WHERE name = 'budget_plans'").fetchone()
    assert c.execute("PRAGMA user_version").fetchone()[0] == 8
    c.close()


@pytest.mark.parametrize("bad", [float("inf"), float("-inf"), float("nan"), 10 ** 400, 1e13])
def test_numbers_must_be_finite_everywhere(conn, trip, bad):
    with pytest.raises(ServiceError, match="Ungültige Werte"):
        service.create_item(conn, U, "expense", {"title": "x", "amount": bad, "date": "2027-04-24"}, "Dev", "web", trip)
    with pytest.raises(ServiceError):
        service.set_budget(conn, U, trip, "food", bad, "Dev", "web")
