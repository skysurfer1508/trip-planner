import { useEffect, useState } from 'preact/hooks'
import { api } from './api'
import { biasOf, PlaceSearch } from './edit'
import { dayLabel, money, shortDate, timeLabel } from './format'
import { Icon } from './icons'
import { daysBetween } from './journey'
import { useOperation } from './plan'
import type { Booking, BudgetLine, BudgetPlanSummary, BudgetSummary, ChecklistItem, Expense, FoundPlace, TripData } from './types'
import { Empty, Field, Menu, Modal, PageHead, Skeleton, messageOf, useNotify, ConfirmButton } from './ui'
import type { ViewProps } from './views'

const text = (set: (v: string) => void) => (e: Event) => set((e.target as HTMLInputElement | HTMLTextAreaElement).value)
const CURRENCIES = ['CHF', 'EUR', 'USD', 'GBP', 'PLN', 'JPY', 'CZK', 'HUF', 'SEK', 'NOK', 'DKK']

// MARK: Budget

export const EXPENSE_LABEL: Record<string, string> = {
  food: 'Essen', transport: 'Transport', lodging: 'Unterkunft', activities: 'Aktivitäten', shopping: 'Einkaufen', other: 'Sonstiges',
}

export function Budget({ data, canEdit, reload }: ViewProps) {
  const { trip, expenses } = data
  const [summary, setSummary] = useState<BudgetSummary | null>(null)
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)
  const notify = useNotify()

  useEffect(() => {
    api.budget(trip.id).then(setSummary).catch((e) => notify(messageOf(e), true))
  }, [trip.id, data.revision])

  const byDay = new Map<string, Expense[]>()
  for (const e of [...expenses].sort((a, b) => b.date.localeCompare(a.date))) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])

  const top = Math.max(1, ...(summary?.by_category ?? []).map((c) => c.total))
  const show = (v: number) => money(v, summary?.currency ?? trip.currency_code)
  const planning = trip.phase === 'planning'
  const [planEditing, setPlanEditing] = useState<string | null>(null)

  return (
    <>
      <PageHead title="Budget" text={planning ? 'Was die Reise kosten darf und was der Plan schon kostet. Ausgaben kommen dazu, sobald ihr die Reise Tag für Tag aufbaut.' : undefined}>
        {canEdit && !planning && <button type="button" class="btn" onClick={() => setEditing('new')}><Icon name="plus" size={18} />Ausgabe</button>}
      </PageHead>
      {!summary && <Skeleton lines={3} />}
      {summary?.plan && <BudgetPlanView plan={summary.plan} canEdit={canEdit} onEdit={setPlanEditing} />}
      {summary && !planning && (
        <section class="budget" aria-label="Stand">
          <p class="budget-spent"><b>{show(summary.spent)}</b> ausgegeben{summary.budget > 0 && ` von ${show(summary.budget)}`}</p>
          {summary.budget > 0 && (
            <>
              <div class={`meter${summary.over ? ' over' : ''}`}><span style={{ width: `${Math.min(100, summary.percent ?? 0)}%` }} /></div>
              <p>{summary.over ? `${show(-summary.left)} über dem Budget` : `${show(summary.left)} übrig`}</p>
            </>
          )}
          <dl class="totals">
            {summary.planned > 0 && <div><dt>In Stopps geplant</dt><dd>{show(summary.planned)}</dd></div>}
            {(summary.planned_travel ?? 0) > 0 && <div><dt>Fahrten der Route</dt><dd>{show(summary.planned_travel!)}</dd></div>}
          </dl>
          {summary.unconverted.length > 0 && (
            <p class="notice"><Icon name="warn" />{summary.rates_known ? 'Diese Währungen sind unbekannt' : 'Die Wechselkurse sind gerade nicht erreichbar'}. Nicht mitgezählt: {summary.unconverted.map((u) => u.title).join(', ')}.</p>
          )}
        </section>
      )}
      {summary && summary.by_category.length > 0 && (
        <section class="block">
          <h2>Wofür</h2>
          <ul class="bars">{summary.by_category.map((c) => <li><span>{EXPENSE_LABEL[c.category] ?? c.category}</span><i style={{ width: `${Math.max(1, (c.total / top) * 100)}%` }} /><b>{show(c.total)}</b></li>)}</ul>
        </section>
      )}
      {expenses.length === 0 && summary && !planning && <Empty icon="budget" title="Noch keine Ausgaben" text="Trag unterwegs ein, was ihr ausgebt. Andere Währungen werden umgerechnet." />}
      {[...byDay.entries()].map(([date, list]) => {
        const total = summary?.by_day.find((d) => d.date === date)?.total
        return (
          <section class="block" key={date}>
            <div class="block-head"><h2>{dayLabel(date)}</h2>{total !== undefined && <b class="sum">{show(total)}</b>}</div>
            <div class="rows">
              {list.map((e) => {
                const converted = summary?.converted[e.id]
                const row = (
                  <>
                    <div class="body"><b>{e.title}</b><span class="note">{EXPENSE_LABEL[e.category_raw] ?? e.category_raw}</span></div>
                    <div class="end"><b>{money(e.amount, e.currency_code)}</b>{e.currency_code !== trip.currency_code && converted != null && <span class="note">{money(converted, trip.currency_code)}</span>}</div>
                  </>
                )
                return canEdit ? <button type="button" class="row" onClick={() => setEditing(e)}>{row}</button> : <div class="row">{row}</div>
              })}
            </div>
          </section>
        )
      })}
      {editing && <ExpenseDialog data={data} expense={editing === 'new' ? undefined : editing} reload={reload} onClose={() => setEditing(null)} />}
      {planEditing && summary?.plan && (
        <BudgetLineDialog data={data} line={summary.plan.categories.find((c) => c.category === planEditing)} category={planEditing}
          reload={reload} onClose={() => setPlanEditing(null)} />
      )}
    </>
  )
}

const ITEM_KIND: Record<string, string> = { leg: 'Etappe', booking: 'Buchung', stop: 'Stopp' }

/** Budget per category against what the plan already costs and what was spent; in the trip currency and, smaller, in the second one. */
function BudgetPlanView({ plan, canEdit, onEdit }: { plan: BudgetPlanSummary; canEdit: boolean; onEdit: (category: string) => void }) {
  const base = plan.currency
  const other = plan.other_currency
  const both = (v: number, o?: number | null) => (
    <><b>{money(v, base)}</b>{other && <span class="note">{money(o ?? v * other.rate, other.code)}</span>}</>
  )
  const empty = (category: string): BudgetLine => ({ category, budget: 0, expected: 0, spent: 0, left: 0, over: false, plan_id: null, notes: '', in_other: null, items: [] })
  const sum = plan.totals, sumO = plan.totals_in_other, per = plan.per_person, perO = plan.per_person_in_other
  const spent = sum.spent > 0     // before the trip nothing is spent; the column comes once there are expenses
  const lines = Object.keys(EXPENSE_LABEL).map((c) => plan.categories.find((l) => l.category === c) ?? empty(c))
  const withItems = lines.filter((l) => l.items.length > 0)
  const asOf = other?.as_of ? shortDate(other.as_of) : null
  return (
    <section class="block budget-plan" aria-label="Plan">
      <div class="block-head">
        <h2>Plan</h2>
        <p class="note">{plan.travelers} {plan.travelers === 1 ? 'Person' : 'Personen'}</p>
      </div>
      <div class="plan-scroll">
        <table class="plan-table">
          <thead><tr><th scope="col">Kategorie</th><th scope="col">Budget</th><th scope="col">Erwartet</th>{spent && <th scope="col">Ausgegeben</th>}<th scope="col">Übrig</th></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.category} class={l.over ? 'over' : ''}>
                <th scope="row">{EXPENSE_LABEL[l.category] ?? l.category}{l.notes && <span class="note">{l.notes}</span>}</th>
                <td>
                  {canEdit
                    ? <button type="button" class="plan-set" aria-label={`Budget für ${EXPENSE_LABEL[l.category]} festlegen`} onClick={() => onEdit(l.category)}>
                        {l.budget > 0 ? both(l.budget, l.in_other?.budget) : <span class="set-hint">festlegen</span>}
                      </button>
                    : l.budget > 0 ? both(l.budget, l.in_other?.budget) : <span class="note">–</span>}
                </td>
                <td>{l.expected > 0 ? both(l.expected, l.in_other?.expected) : <span class="note">–</span>}</td>
                {spent && <td>{l.spent > 0 ? both(l.spent, l.in_other?.spent) : <span class="note">–</span>}</td>}
                <td>{l.budget > 0 ? both(l.left, l.in_other?.left) : <span class="note">–</span>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row">Total</th><td>{both(sum.budget, sumO?.budget)}</td><td>{both(sum.expected, sumO?.expected)}</td>{spent && <td>{both(sum.spent, sumO?.spent)}</td>}<td>{sum.budget > 0 ? both(sum.left, sumO?.left) : <span class="note">–</span>}</td></tr>
            {plan.travelers > 1 && <tr class="per-person"><th scope="row">Pro Person</th><td>{both(per.budget, perO?.budget)}</td><td>{both(per.expected, perO?.expected)}</td>{spent && <td>{both(per.spent, perO?.spent)}</td>}<td>{per.budget > 0 ? both(per.left, perO?.left) : <span class="note">–</span>}</td></tr>}
          </tfoot>
        </table>
      </div>
      {other && <p class="note">Kurs: 1 {base} = {other.rate.toLocaleString('de-CH', { maximumFractionDigits: 4 })} {other.code}{asOf && `, Stand ${asOf}`} (open.er-api.com).</p>}
      <p class="note">Erwartet: {plan.counts}</p>
      {plan.notes.map((n) => <p class="notice"><Icon name="warn" />{n}</p>)}
      {withItems.length > 0 && (
        <details class="plan-items">
          <summary>Was im Erwarteten steckt</summary>
          {withItems.map((l) => (
            <div class="block" key={l.category}>
              <h3>{EXPENSE_LABEL[l.category] ?? l.category}</h3>
              <div class="rows">
                {l.items.map((i) => (
                  <div class="row">
                    <div class="body"><b>{i.title}</b><span class="note">{ITEM_KIND[i.kind] ?? i.kind}{i.per_person != null && `, ${money(i.per_person, base)} pro Person`}</span></div>
                    <div class="end"><b>{money(i.amount, base)}</b>{other && <span class="note">{money(i.amount * other.rate, other.code)}</span>}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}

function BudgetLineDialog(props: { data: TripData; category: string; line?: BudgetLine; reload: () => Promise<void>; onClose: () => void }) {
  const notify = useNotify()
  const { trip } = props.data
  const stored = props.data.budget_plans?.find((p) => p.category_raw === props.category)
  const [amount, setAmount] = useState(stored ? String(stored.amount) : '')
  const [currency, setCurrency] = useState(stored?.currency_code || trip.currency_code)
  const [notes, setNotes] = useState(stored?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const expected = props.line?.expected ?? 0

  const store = async (value: number) => {
    setBusy(true)
    try {
      await api.setBudget(trip.id, props.category, value, { currency_code: currency.toUpperCase(), notes })
      await props.reload(); props.onClose()
    } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }
  const save = (event: Event) => {
    event.preventDefault()
    const value = Number(amount.replace(/['\s]/g, '').replace(',', '.'))
    if (!Number.isFinite(value) || value < 0) { notify('Der Betrag ist keine Zahl ab 0.', true); return }
    void store(value)
  }
  return (
    <Modal title={`Budget: ${EXPENSE_LABEL[props.category] ?? props.category}`} onClose={props.onClose}>
      <form onSubmit={save}>
        <p class="note">Für die ganze Gruppe, nicht pro Person.{expected > 0 && ` Der Plan kostet hier bisher ${money(expected, trip.currency_code)}.`}</p>
        <div class="two">
          <Field label="Betrag"><input inputMode="decimal" value={amount} onInput={text(setAmount)} required autoFocus /></Field>
          <Field label="Währung">
            <select value={currency} onChange={(e) => setCurrency((e.target as HTMLSelectElement).value)}>
              {[...new Set([trip.currency_code, ...CURRENCIES])].map((c) => <option value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Notiz"><input value={notes} onInput={text(setNotes)} maxLength={4000} /></Field>
        <div class="actions">
          <button class="btn" type="submit" disabled={busy}>Speichern</button>
          <button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button>
          {stored && <ConfirmButton label="Entfernen" onConfirm={() => store(0)} disabled={busy} />}
        </div>
      </form>
    </Modal>
  )
}

function ExpenseDialog(props: { data: TripData; expense?: Expense; reload: () => Promise<void>; onClose: () => void }) {
  const notify = useNotify()
  const e = props.expense
  const { trip } = props.data
  const today = new Date().toISOString().slice(0, 10)
  const [title, setTitle] = useState(e?.title ?? '')
  const [amount, setAmount] = useState(e ? String(e.amount) : '')
  const [currency, setCurrency] = useState(e?.currency_code ?? trip.currency_code)
  const [category, setCategory] = useState(e?.category_raw ?? 'food')
  const [date, setDate] = useState(e?.date ?? (today >= trip.start_date && today <= trip.end_date ? today : trip.start_date))
  const [busy, setBusy] = useState(false)

  const save = async (event: Event) => {
    event.preventDefault()
    const value = Number(amount.replace(',', '.'))
    if (!Number.isFinite(value)) { notify('Der Betrag ist keine Zahl.', true); return }
    setBusy(true)
    try {
      const data = { title, amount: value, currency_code: currency.toUpperCase(), category_raw: category, date }
      if (e) await api.patch('expense', e.id, data); else await api.createItem(trip.id, 'expense', data)
      await props.reload(); props.onClose()
    } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }
  const remove = async () => {
    setBusy(true)
    try { await api.deleteItem('expense', e!.id); await props.reload(); props.onClose() } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }

  return (
    <Modal title={e ? 'Ausgabe bearbeiten' : 'Ausgabe hinzufügen'} onClose={props.onClose}>
      <form onSubmit={save}>
        <Field label="Wofür"><input value={title} onInput={text(setTitle)} required maxLength={200} /></Field>
        <div class="two">
          <Field label="Betrag"><input inputMode="decimal" value={amount} onInput={text(setAmount)} required /></Field>
          <Field label="Währung">
            <input list="currencies" value={currency} onInput={text(setCurrency)} maxLength={3} required />
            <datalist id="currencies">{CURRENCIES.map((c) => <option value={c} />)}</datalist>
          </Field>
        </div>
        <div class="two">
          <Field label="Art"><select value={category} onChange={(e) => setCategory((e.target as HTMLSelectElement).value)}>{Object.entries(EXPENSE_LABEL).map(([id, label]) => <option value={id}>{label}</option>)}</select></Field>
          <Field label="Datum"><input type="date" value={date} onInput={text(setDate)} required /></Field>
        </div>
        <div class="actions">
          <button class="btn" type="submit" disabled={busy}>{e ? 'Speichern' : 'Hinzufügen'}</button>
          <button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button>
          {e && <ConfirmButton label="Löschen" onConfirm={remove} disabled={busy} />}
        </div>
      </form>
    </Modal>
  )
}

// MARK: Bookings

const KIND_LABEL: Record<string, string> = { arrivalFlight: 'Hinflug', departureFlight: 'Rückflug', hotel: 'Hotel' }
const DEFAULT_BUFFER: Record<string, number> = { arrivalFlight: 120, departureFlight: 180, hotel: 0 }

/** "Warsaw Modlin (WMI)" is shown as WMI with the name below; without a code the name itself is large. */
function airport(name: string): { code: string; name: string } {
  const code = name.match(/\(([A-Z]{3})\)/)?.[1] ?? ''
  return { code: code || name || '–', name: code ? name.replace(/\s*\([A-Z]{3}\)/, '') : '' }
}

/** A flight like a boarding pass, a hotel like the slip from the front desk. */
function Ticket({ booking: b }: { booking: Booking }) {
  const more = <>{(b.price ?? 0) > 0 && <p>Preis <b>{money(b.price, b.currency_code || 'CHF')}</b>{b.price_per === 'person' ? ' pro Person' : ''}</p>}{b.reference && <p>Referenz <b>{b.reference}</b></p>}{b.address && b.kind_raw === 'hotel' && <p class="note">{b.address}</p>}{b.notes && <p class="note">{b.notes}</p>}</>
  if (b.kind_raw === 'hotel') {
    const nights = daysBetween(b.start_date, b.end_date)
    return (
      <>
        <div class="ticket-main"><p class="ticket-kind"><Icon name="bed" size={18} />Hotel</p><h2>{b.title}</h2>{more}</div>
        <dl class="ticket-stub">
          <div><dt>Check-in</dt><dd>{shortDate(b.start_date)}<span>{timeLabel(b.start_date)}</span></dd></div>
          <div><dt>Check-out</dt><dd>{shortDate(b.end_date)}<span>{timeLabel(b.end_date)}</span></dd></div>
          {nights > 0 && <div><dt>Nächte</dt><dd>{nights}</dd></div>}
        </dl>
      </>
    )
  }
  const here = airport(b.place_name), there = airport(b.other_end)
  const [from, to] = b.kind_raw === 'arrivalFlight' ? [there, here] : [here, there]
  return (
    <>
      <div class="ticket-main">
        <p class="ticket-kind"><Icon name="flight" size={18} />{KIND_LABEL[b.kind_raw] ?? b.kind_raw}, {dayLabel(b.start_date)}</p>
        <div class="ticket-way">
          <div><b class={from.name ? 'code' : ''}>{from.code}</b><span>{from.name}</span></div>
          <i aria-label="nach"><Icon name="flight" size={20} /></i>
          <div><b class={to.name ? 'code' : ''}>{to.code}</b><span>{to.name}</span></div>
        </div>
        {more}
      </div>
      <dl class="ticket-stub">
        <div><dt>Flug</dt><dd>{b.title}</dd></div>
        <div><dt>Abflug</dt><dd>{timeLabel(b.start_date)}</dd></div>
        <div><dt>Landung</dt><dd>{timeLabel(b.end_date)}{b.end_date.slice(0, 10) !== b.start_date.slice(0, 10) && <span>{shortDate(b.end_date)}</span>}</dd></div>
      </dl>
    </>
  )
}

export function Bookings({ data, canEdit, reload }: ViewProps) {
  const [editing, setEditing] = useState<Booking | 'new' | null>(null)
  const sorted = [...data.bookings].sort((a, b) => a.start_date.localeCompare(b.start_date))
  return (
    <>
      <PageHead title="Buchungen">{canEdit && <button type="button" class="btn" onClick={() => setEditing('new')}><Icon name="plus" size={18} />Buchung</button>}</PageHead>
      {sorted.length === 0 && <Empty icon="bookings" title="Noch keine Buchungen" text="Trag Flüge und Hotels ein. Sie bestimmen, wann ein Tag beginnt und endet." />}
      <div class="tickets">
        {sorted.map((b) => canEdit
          ? <button type="button" key={b.id} class="ticket" aria-label={`${b.title} bearbeiten`} onClick={() => setEditing(b)}><Ticket booking={b} /></button>
          : <div class="ticket" key={b.id}><Ticket booking={b} /></div>)}
      </div>
      {editing && <BookingDialog data={data} booking={editing === 'new' ? undefined : editing} reload={reload} onClose={() => setEditing(null)} />}
    </>
  )
}

function BookingDialog(props: { data: TripData; booking?: Booking; reload: () => Promise<void>; onClose: () => void }) {
  const notify = useNotify()
  const b = props.booking
  const { trip } = props.data
  const [kind, setKind] = useState(b?.kind_raw ?? 'hotel')
  const [title, setTitle] = useState(b?.title ?? '')
  const [start, setStart] = useState(b?.start_date ?? `${trip.start_date}T15:00`)
  const [end, setEnd] = useState(b?.end_date ?? `${trip.end_date}T11:00`)
  const [place, setPlace] = useState(b?.place_name ?? '')
  const [other, setOther] = useState(b?.other_end ?? '')
  const [address, setAddress] = useState(b?.address ?? '')
  const [reference, setReference] = useState(b?.reference ?? '')
  const [notes, setNotes] = useState(b?.notes ?? '')
  const [buffer, setBuffer] = useState(String(b?.buffer_minutes ?? DEFAULT_BUFFER[b?.kind_raw ?? 'hotel']))
  const [remind, setRemind] = useState(Boolean(b?.remind))
  const [website, setWebsite] = useState(b?.website ?? '')
  const [position, setPosition] = useState<{ latitude: number; longitude: number } | null>(b?.has_coordinate ? { latitude: b.latitude, longitude: b.longitude } : null)
  const [price, setPrice] = useState(b && b.price > 0 ? String(b.price) : '')
  const [priceCurrency, setPriceCurrency] = useState(b?.currency_code || trip.currency_code)
  const [pricePer, setPricePer] = useState<'group' | 'person'>(b?.price_per ?? 'group')
  const [busy, setBusy] = useState(false)
  const flight = kind !== 'hotel'

  const changeKind = (next: string) => {
    if (!b) { setBuffer(String(DEFAULT_BUFFER[next])); if (next === 'arrivalFlight') setStart(`${trip.start_date}T09:00`) }
    setKind(next)
  }
  const found = (f: FoundPlace) => {
    setPosition({ latitude: f.latitude, longitude: f.longitude })
    if (!place.trim()) setPlace(f.name)
    if (!address.trim()) setAddress(f.address)
  }
  const save = async (event: Event) => {
    event.preventDefault()
    const cost = price.trim() ? Number(price.replace(/['\s]/g, '').replace(',', '.')) : 0
    if (!Number.isFinite(cost) || cost < 0) { notify('Der Preis ist keine Zahl ab 0.', true); return }
    setBusy(true)
    try {
      const data = {
        kind_raw: kind, title, start_date: start.slice(0, 16), end_date: end.slice(0, 16), place_name: place, other_end: other, address, reference, notes,
        buffer_minutes: Math.max(0, Math.round(Number(buffer) || 0)), remind, website, ...(position ?? {}),
        price: cost, currency_code: priceCurrency.toUpperCase(), price_per: pricePer,
      }
      if (b) await api.patch('booking', b.id, data); else await api.createItem(trip.id, 'booking', data)
      await props.reload(); props.onClose()
    } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }
  const remove = async () => {
    setBusy(true)
    try { await api.deleteItem('booking', b!.id); await props.reload(); props.onClose() } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }

  return (
    <Modal title={b ? 'Buchung bearbeiten' : 'Buchung hinzufügen'} onClose={props.onClose}>
      <form onSubmit={save}>
        <Field label="Art">
          <select value={kind} onChange={(e) => changeKind((e.target as HTMLSelectElement).value)}>
            {Object.entries(KIND_LABEL).map(([id, label]) => <option value={id}>{label}</option>)}
          </select>
        </Field>
        <PlaceSearch near={biasOf(props.data)} label={flight ? 'Flughafen suchen (für die Position)' : 'Hotel suchen (für die Position)'} onPick={found} />
        <Field label={flight ? 'Flugnummer' : 'Name des Hotels'}><input value={title} onInput={text(setTitle)} required maxLength={200} /></Field>
        <div class="two">
          <Field label={flight ? 'Abflug / Check-in' : 'Check-in'}><input type="datetime-local" value={start} onInput={text(setStart)} required /></Field>
          <Field label={flight ? 'Landung / Check-out' : 'Check-out'}><input type="datetime-local" value={end} onInput={text(setEnd)} required /></Field>
        </div>
        <Field label={flight ? 'Flughafen' : 'Ort'}><input value={place} onInput={text(setPlace)} maxLength={200} /></Field>
        {flight && <Field label="Gegenseite" hint="Zum Beispiel der Flughafen, von dem oder zu dem du fliegst."><input value={other} onInput={text(setOther)} maxLength={200} /></Field>}
        <Field label="Adresse"><input value={address} onInput={text(setAddress)} maxLength={300} /></Field>
        <div class="two">
          <Field label="Referenz"><input value={reference} onInput={text(setReference)} maxLength={100} /></Field>
          {flight && <Field label="Puffer (Minuten)" hint={kind === 'arrivalFlight' ? 'Zeit nach der Landung, bis der Tag beginnt.' : 'Zeit vor dem Abflug für den Weg zum Flughafen.'}><input inputMode="numeric" value={buffer} onInput={text(setBuffer)} /></Field>}
        </div>
        <div class="two">
          <Field label="Preis" hint="Für das Budget. Leer lassen, wenn noch offen."><input inputMode="decimal" value={price} onInput={text(setPrice)} /></Field>
          <Field label="Währung">
            <select value={priceCurrency} onChange={(e) => setPriceCurrency((e.target as HTMLSelectElement).value)}>
              {[...new Set([trip.currency_code, ...CURRENCIES])].map((c) => <option value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Preis gilt für">
          <select value={pricePer} onChange={(e) => setPricePer((e.target as HTMLSelectElement).value as 'group' | 'person')}>
            <option value="group">alle zusammen</option>
            <option value="person">jede Person</option>
          </select>
        </Field>
        <Field label="Webseite"><input type="url" value={website} onInput={text(setWebsite)} placeholder="https://…" /></Field>
        <Field label="Notizen"><textarea rows={3} value={notes} onInput={text(setNotes)} /></Field>
        <label class="check"><input type="checkbox" checked={remind} onChange={(e) => setRemind((e.target as HTMLInputElement).checked)} /> Erinnerung (wird in der App verwendet)</label>
        <p class="note">{position ? `Position gesetzt (${position.latitude.toFixed(4)}, ${position.longitude.toFixed(4)}).` : 'Ohne Position kann ein Hotel nicht Startpunkt der Tage sein und die Buchung nicht in den Plan gelegt werden.'}</p>
        <div class="actions">
          <button class="btn" type="submit" disabled={busy}>{b ? 'Speichern' : 'Hinzufügen'}</button>
          <button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button>
          {b && <ConfirmButton label="Löschen" onConfirm={remove} disabled={busy} />}
        </div>
      </form>
    </Modal>
  )
}

// MARK: Packing list

export function Packing({ data, canEdit, reload, mutate }: ViewProps) {
  const notify = useNotify()
  const run = useOperation(reload)
  const [title, setTitle] = useState('')
  const [section, setSection] = useState('')
  const [dialog, setDialog] = useState(false)
  const sections = [...new Set(data.checklist.map((c) => c.section))]

  const tick = async (id: string, checked: boolean) => {
    mutate((d) => ({ ...d, checklist: d.checklist.map((c) => (c.id === id ? { ...c, is_done: checked } : c)) }))
    try { await api.patch('checklist_item', id, { is_done: checked }) } catch (error) { notify(messageOf(error), true) }
    await reload()
  }
  const add = async (event: Event) => {
    event.preventDefault()
    try { await api.createItem(data.trip.id, 'checklist_item', { title, section }); setTitle(''); await reload() } catch (error) { notify(messageOf(error), true) }
  }
  const done = data.checklist.filter((c) => c.is_done).length, all = data.checklist.length

  return (
    <>
      <PageHead title="Packliste" text={all > 0 ? (done === all ? 'Alles eingepackt.' : `${done} von ${all} eingepackt.`) : undefined}>
        {canEdit && all > 0 && (
          <Menu label="Aktionen für die Packliste" icon="more" items={[
            { label: 'Vorschläge hinzufügen', icon: 'plus', onSelect: () => setDialog(true) },
            ...(done > 0 ? [{ label: 'Alle Haken entfernen', icon: 'undo' as const, onSelect: () => run('Alle Haken entfernt', () => api.packingReset(data.trip.id)) }] : []),
            { label: 'Liste leeren', icon: 'trash', danger: true, onSelect: () => run('Packliste geleert', () => api.packingClear(data.trip.id)) },
          ]} />
        )}
      </PageHead>
      {all > 0 && <div class="meter"><span style={{ width: `${(done / all) * 100}%` }} /></div>}
      {all === 0 && <Empty icon="packing" title="Was muss mit?" text="Beginn mit Vorschlägen passend zu Klima und Dauer, oder schreib eigene Einträge auf.">{canEdit && <button type="button" class="btn" onClick={() => setDialog(true)}>Vorschläge hinzufügen</button>}</Empty>}
      {canEdit && (
        <form class="inline-form" onSubmit={add}>
          <Field label="Neuer Eintrag"><input value={title} onInput={text(setTitle)} required maxLength={200} /></Field>
          <Field label="Bereich"><input list="sections" value={section} onInput={text(setSection)} maxLength={100} /></Field>
          <datalist id="sections">{sections.filter(Boolean).map((s) => <option value={s} />)}</datalist>
          <button class="btn secondary" type="submit">Hinzufügen</button>
        </form>
      )}
      <div class="packing">
        {sections.map((name) => {
          const items = data.checklist.filter((c) => c.section === name)
          return (
            <section key={name}>
              <div class="block-head"><h2>{name || 'Allgemein'}</h2><span class="note">{items.filter((c) => c.is_done).length} von {items.length}</span></div>
              <ul>
                {items.map((c: ChecklistItem) => (
                  <li class={c.is_done ? 'done' : ''}>
                    <label class="check"><input type="checkbox" checked={c.is_done} disabled={!canEdit} onChange={(e) => tick(c.id, (e.target as HTMLInputElement).checked)} /><span class="title">{c.title}</span></label>
                    {canEdit && <button type="button" class="icon-btn" aria-label={`${c.title} entfernen`} onClick={() => run('Eintrag entfernt', () => api.deleteItem('checklist_item', c.id))}><Icon name="close" size={16} /></button>}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      {dialog && <TemplateDialog tripId={data.trip.id} run={run} onClose={() => setDialog(false)} />}
    </>
  )
}

function TemplateDialog(props: { tripId: string; run: ReturnType<typeof useOperation>; onClose: () => void }) {
  const [climate, setClimate] = useState('mild')
  const [nights, setNights] = useState('3')
  const [flags, setFlags] = useState<Record<string, boolean>>({ rain: false, beach: false, hiking: false, business: false, nightlife: false, kids: false })
  const labels: Record<string, string> = { rain: 'Regen möglich', beach: 'Strand', hiking: 'Wandern', business: 'Geschäftlich', nightlife: 'Abends ausgehen', kids: 'Mit Kindern' }
  const go = async (event: Event) => {
    event.preventDefault()
    const done = await props.run('Vorschläge hinzugefügt', () => api.packingTemplate(props.tripId, { climate, nights: Math.max(0, Math.round(Number(nights) || 0)), ...flags }))
    if (done) props.onClose()
  }
  return (
    <Modal title="Packliste vorschlagen" onClose={props.onClose}>
      <form onSubmit={go}>
        <p class="note">Es kommen nur Einträge dazu, die noch nicht auf der Liste stehen. Alles lässt sich danach ändern.</p>
        <div class="two">
          <Field label="Klima"><select value={climate} onChange={(e) => setClimate((e.target as HTMLSelectElement).value)}><option value="warm">Warm</option><option value="mild">Mild</option><option value="cold">Kalt</option></select></Field>
          <Field label="Nächte"><input inputMode="numeric" value={nights} onInput={text(setNights)} /></Field>
        </div>
        {Object.entries(labels).map(([key, label]) => (
          <label class="check"><input type="checkbox" checked={flags[key]} onChange={(e) => setFlags({ ...flags, [key]: (e.target as HTMLInputElement).checked })} /> {label}</label>
        ))}
        <div class="actions"><button class="btn" type="submit">Hinzufügen</button><button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button></div>
      </form>
    </Modal>
  )
}

