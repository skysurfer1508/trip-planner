"""The budget screen's numbers (BudgetView.swift): everything in the trip currency, per category and per day, what is planned in stops, and
which expenses could not be converted (those count at face value in the app and are listed here instead).

On top of that, the plan: per category what the family wants to spend (budget_plans), what the plan already costs (expected: the chosen
route legs for all travelers, priced bookings, the estimated cost of stops) and what was spent (expenses). Options on the route do not
count, only the chosen or booked way of each hop; a rail pass is entered once at the first leg it covers and at 0 on the others."""
from collections import Counter
from typing import Any

from .rates import convert

CATEGORIES = ("food", "transport", "lodging", "activities", "shopping", "other")
STOP_CATEGORY = {"food": "food", "cafe": "food", "hotel": "lodging", "transport": "transport"}     # everything else: activities
BOOKING_CATEGORY = {"hotel": "lodging", "arrivalFlight": "transport", "departureFlight": "transport"}


def summarize(trip: dict[str, Any], expenses: list[dict[str, Any]], stops: list[dict[str, Any]], table: dict[str, float] | None,
              route: dict[str, Any] | None = None, bookings: list[dict[str, Any]] | None = None, plans: list[dict[str, Any]] | None = None,
              rates_as_of: str | None = None) -> dict[str, Any]:
    base = trip["currency_code"]
    converted: dict[str, float | None] = {}
    for e in expenses:
        converted[e["id"]] = convert(e["amount"], e["currency_code"], base, table)
    spent = sum(v for v in converted.values() if v is not None)
    budget = trip.get("budget") or 0
    by_category = [{"category": c, "total": round(t, 2)} for c in CATEGORIES
                   if (t := sum(converted[e["id"]] or 0 for e in expenses if e.get("category_raw", "other") == c)) != 0]
    days: dict[str, float] = {}
    for e in expenses:
        days[e["date"]] = days.get(e["date"], 0) + (converted[e["id"]] or 0)
    out = {
        "currency": base, "budget": budget, "spent": round(spent, 2), "left": round(budget - spent, 2),
        "percent": round(spent / budget * 100, 1) if budget > 0 else None, "over": budget > 0 and spent > budget,
        "planned": round(sum(s.get("estimated_cost") or 0 for s in stops), 2),
        "by_category": by_category, "by_day": [{"date": d, "total": round(t, 2)} for d, t in sorted(days.items())],
        "converted": {k: (round(v, 2) if v is not None else None) for k, v in converted.items()},
        "unconverted": [{"id": e["id"], "title": e["title"], "currency": e["currency_code"]} for e in expenses if converted[e["id"]] is None],
        "rates_known": table is not None,
    }
    out["plan"] = plan(trip, expenses, converted, stops, table, route, bookings or [], plans or [], rates_as_of)
    return out


def plan(trip: dict[str, Any], expenses: list[dict[str, Any]], converted: dict[str, float | None], stops: list[dict[str, Any]],
         table: dict[str, float] | None, route: dict[str, Any] | None, bookings: list[dict[str, Any]], plans: list[dict[str, Any]],
         rates_as_of: str | None) -> dict[str, Any]:
    """Budget (wanted) against expected (what the plan costs) and spent, per category, in total and per person, with what was left out."""
    base = trip["currency_code"]
    people = trip.get("travelers") or 1
    rows = {c: {"category": c, "budget": 0.0, "expected": 0.0, "spent": 0.0, "plan_id": None, "notes": "", "items": []} for c in CATEGORIES}
    missing: list[dict[str, Any]] = []    # entries that have a price but could not be converted; they are not in the sums

    for p in plans:
        row = rows[p.get("category_raw") or "other"]
        value = convert(p.get("amount") or 0, p.get("currency_code") or base, base, table)
        if value is None:
            missing.append({"kind": "budget_plan", "id": p["id"], "title": p.get("category_raw"), "currency": p.get("currency_code")})
            continue
        row["budget"] += value
        row["plan_id"] = p["id"]
        row["notes"] = p.get("notes") or ""

    for hop in (route or {}).get("hops", []):
        leg = hop.get("chosen")
        if not leg or not (leg.get("price") or 0):
            continue
        if leg.get("group_price") is None:
            missing.append({"kind": "leg", "id": leg["id"], "title": f"{leg['from_name']} → {leg['to_name']}", "currency": leg.get("currency_code")})
            continue
        rows["transport"]["expected"] += leg["group_price"]
        rows["transport"]["items"].append({"kind": "leg", "id": leg["id"], "title": f"{leg['from_name']} → {leg['to_name']}",
                                           "amount": leg["group_price"], "per_person": leg["price_in_trip_currency"]})

    for b in bookings:
        price = b.get("price") or 0
        if not price:
            continue
        value = convert(price, b.get("currency_code") or base, base, table)
        if value is None:
            missing.append({"kind": "booking", "id": b["id"], "title": b["title"], "currency": b.get("currency_code")})
            continue
        total = value * people if b.get("price_per") == "person" else value
        category = BOOKING_CATEGORY.get(b.get("kind_raw", ""), "other")
        rows[category]["expected"] += total
        rows[category]["items"].append({"kind": "booking", "id": b["id"], "title": b["title"], "amount": round(total, 2)})

    for s in stops:
        cost = s.get("estimated_cost") or 0
        if not cost:
            continue
        category = STOP_CATEGORY.get(s.get("category_raw", ""), "activities")
        rows[category]["expected"] += cost
        rows[category]["items"].append({"kind": "stop", "id": s.get("id"), "title": s.get("name", ""), "amount": round(cost, 2)})

    for e in expenses:
        rows[e.get("category_raw") or "other"]["spent"] += converted.get(e["id"]) or 0

    other = second_currency(trip, expenses, route, bookings, plans)
    rate = (table or {}).get(other) if other else None
    keys = ("budget", "expected", "spent", "left")

    def in_other(values: dict[str, float]) -> dict[str, float] | None:
        """The same amounts in the second currency, from the unrounded values (so JPY 340'000 stays 340'000)."""
        return {k: round(values[k] * rate, 0 if other == "JPY" else 2) for k in keys} if rate else None

    raw = {k: sum(r[k] for r in rows.values()) for k in ("budget", "expected", "spent")}
    raw["left"] = raw["budget"] - max(raw["expected"], raw["spent"])
    people_raw = {k: v / people for k, v in raw.items()}
    categories = []
    for row in rows.values():
        row["left"] = row["budget"] - max(row["expected"], row["spent"])
        row["over"] = row["budget"] > 0 and row["left"] < 0
        row["in_other"] = in_other(row)
        for key in keys:
            row[key] = round(row[key], 2)
        if row["budget"] or row["expected"] or row["spent"]:
            categories.append(row)
    totals = {k: round(v, 2) for k, v in raw.items()}
    notes = []
    if missing:
        notes.append("Nicht mitgezählt, weil die Währung nicht umgerechnet werden kann: " + ", ".join(str(m["title"]) for m in missing) + ".")
    undecided = (route or {}).get("undecided") or []
    if undecided:
        notes.append("Für Abschnitt " + ", ".join(str(h) for h in undecided) + " ist noch kein Weg gewählt; er fehlt im Erwarteten.")
    if not any(b.get("kind_raw") == "hotel" and (b.get("price") or 0) for b in bookings):
        notes.append("Bei keinem Hotel ist ein Preis eingetragen; Unterkunft fehlt im Erwarteten.")
    return {
        "currency": base, "travelers": people, "categories": categories, "totals": totals,
        "per_person": {k: round(v, 2) for k, v in people_raw.items()},
        "totals_in_other": in_other(raw), "per_person_in_other": in_other(people_raw),
        "other_currency": None if not other or not rate else {"code": other, "rate": rate, "as_of": rates_as_of},
        "missing": missing, "notes": notes,
        "counts": "Gewählte Etappen (pro Person mal Reisende), Buchungen mit Preis, geschätzte Kosten der Stopps; Optionen nicht.",
    }


def second_currency(trip: dict[str, Any], expenses: list[dict[str, Any]], route: dict[str, Any] | None,
                    bookings: list[dict[str, Any]], plans: list[dict[str, Any]]) -> str | None:
    """The currency the family deals in on the trip besides the trip currency: the one used most in legs, bookings, plans and expenses."""
    base = trip["currency_code"]
    seen: Counter[str] = Counter()
    for hop in (route or {}).get("hops", []):
        for leg in [hop.get("chosen"), *hop.get("options", [])]:
            if leg and leg.get("currency_code"):
                seen[leg["currency_code"].upper()] += 1
    for item in [*expenses, *bookings, *plans]:
        if item.get("currency_code"):
            seen[item["currency_code"].upper()] += 1
    seen.pop(base.upper(), None)
    return seen.most_common(1)[0][0] if seen else None


async def for_trip(data: dict[str, Any]) -> dict[str, Any]:
    """The whole budget of a trip as service.trip_data loaded it: rates, the route (chosen legs) and the plan."""
    from . import rates, route
    base = data["trip"]["currency_code"]
    table = await rates.rates(base)
    summary = route.summarize(data["trip"], data["legs"], table)
    out = summarize(data["trip"], data["expenses"], data["stops"], table, summary, data["bookings"], data.get("budget_plans", []), rates.as_of(base))
    out["planned_travel"] = summary["price_for_group"]    # the chosen ways, for everyone
    return out
