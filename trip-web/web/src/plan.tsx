import L from 'leaflet'
import { useEffect, useRef, useState } from 'preact/hooks'
import { api, type Done } from './api'
import { finalIndex, startDrag } from './dnd'
import { biasOf, PlaceSearch } from './edit'
import { dayLabel, mapsUrl, money, safeUrl, timeLabel } from './format'
import { Icon, type IconName } from './icons'
import { lineColor, stationAt, stationsOf, today } from './journey'
import { MapFrame, label, useLeafletMap } from './map'
import type { CheckItem, Day, FoundPlace, Place, Stop, TripData } from './types'
import { Empty, Facts, Field, Menu, Modal, PageHead, messageOf, useNotify } from './ui'
import type { ViewProps } from './views'
import { CheckPanel, InlineChecks, useChecks } from './checks'

export const CATEGORY_LABEL: Record<string, string> = {
  sight: 'Sehenswürdigkeit', food: 'Essen', cafe: 'Café', hotel: 'Hotel', transport: 'Transport', nightlife: 'Nachtleben', other: 'Sonstiges',
}

const STOP_ICON: Record<string, IconName> = { sight: 'sight', food: 'food', cafe: 'food', hotel: 'bed', transport: 'flight', nightlife: 'nightlife', other: 'pin' }

/** Runs one plan operation, reloads, and offers to undo it (every operation is a single entry in the history). */
export function useOperation(reload: () => Promise<void>) {
  const notify = useNotify()
  const run = async (label: string, call: () => Promise<Done>) => {
    try {
      const done = await call()
      await reload()
      if (!done.change_id) { notify('Es musste nichts geändert werden.'); return done }
      notify(label, false, { label: 'Rückgängig', run: () => { api.undo(done.change_id!).then(reload).catch((e) => notify(messageOf(e), true)) } })
      return done
    } catch (error) {
      notify(messageOf(error), true)
      return null
    }
  }
  return Object.assign(run, { reload })
}

const metres = (a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) => {
  const rad = Math.PI / 180
  const h = Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h))
}

/** The app's rule against adding the same place twice on a day: same name, and within 100 m (or no position to compare). */
const alreadyThere = (stops: Stop[], name: string, latitude?: number, longitude?: number) =>
  stops.some((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase()
    && (!(s.latitude || s.longitude) || latitude === undefined || longitude === undefined || metres(s, { latitude, longitude }) < 100))

// MARK: The map of one day

const located = (s: Stop) => !!(s.latitude || s.longitude)

/** The stops of the day in view, numbered in their order and joined by a line. */
function DayMap(props: { stops: Stop[]; color: string; dayKey: string; expanded: boolean; onExpand: (v: boolean) => void; onPick: (id: string) => void }) {
  const latest = useRef(props)
  latest.current = props
  const { element, map, layer } = useLeafletMap(() => fit())
  const fitted = useRef('')
  const fit = () => {
    const points = latest.current.stops.filter(located).map((s) => [s.latitude, s.longitude] as [number, number])
    if (map.current && points.length) map.current.fitBounds(L.latLngBounds(points), { padding: [56, 56], maxZoom: 15, animate: false })
  }
  useEffect(() => {
    if (!map.current || !layer.current) return
    layer.current.clearLayers()
    const points = props.stops.filter(located)
    if (points.length > 1) L.polyline(points.map((s) => [s.latitude, s.longitude] as [number, number]), { color: props.color, weight: 5, opacity: 0.85, lineCap: 'round', lineJoin: 'round' }).addTo(layer.current)
    points.forEach((s) => {
      // Number like in the list, so stops without a position leave a gap instead of shifting the others.
      const number = props.stops.indexOf(s) + 1
      L.marker([s.latitude, s.longitude], { title: s.name, icon: L.divIcon({ className: '', html: `<div class="pin${s.is_done ? ' done' : ''}" style="--c:${props.color}">${number}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }) })
        .addTo(layer.current!).bindTooltip(label(s.name), { direction: 'top', offset: [0, -14] }).on('click', () => latest.current.onPick(s.id))
    })
    const key = `${props.dayKey}:${points.map((s) => `${s.latitude},${s.longitude}`).sort().join()}`
    if (fitted.current !== key) { fit(); fitted.current = key }
  }, [props.stops, props.color, props.dayKey])
  return <MapFrame element={element} label="Karte des Tages" onDemand expanded={props.expanded} onExpand={props.onExpand} onFit={fit} fitLabel="Ganzen Tag zeigen" />
}

// MARK: The plan

const weekday = (date: string) => dayLabel(date).slice(0, 2)

export function Plan(props: ViewProps) {
  const { data, canEdit, reload } = props
  const run = useOperation(reload)
  const [dialog, setDialog] = useState<
    { kind: 'add'; day: Day } | { kind: 'edit'; stop: Stop } | { kind: 'move'; stop: Stop } | { kind: 'copy'; day: Day } | { kind: 'retime'; day: Day } | null
  >(null)
  const [expanded, setExpanded] = useState(false)
  const { trip, days, bookings } = data
  const { result: checks, reload: reloadChecks } = useChecks(trip.id, data.revision)
  const [active, setActive] = useState(() => (days.find((d) => d.date === today()) ?? days[0])?.id ?? '')
  const strip = useRef<HTMLElement>(null)

  // The day at the top of the window is the one on the map and in the strip.
  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const sections = [...document.querySelectorAll<HTMLElement>('[data-day-id]')]
      const limit = Math.min(220, innerHeight * 0.35)
      const atEnd = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 4
      const current = atEnd ? sections[sections.length - 1] : [...sections].reverse().find((el) => el.getBoundingClientRect().top <= limit) ?? sections[0]
      if (current) setActive(current.dataset.dayId!)
    }
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    addEventListener('scroll', onScroll, { passive: true })
    return () => { removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [])
  // On the way, open at today.
  useEffect(() => { if (days.some((d) => d.date === today())) document.querySelector(`[data-day="${today()}"]`)?.scrollIntoView({ block: 'start' }) }, [])
  useEffect(() => {
    const box = strip.current, chip = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (box && chip) box.scrollTo({ left: chip.offsetLeft - box.clientWidth / 2 + chip.clientWidth / 2, behavior: 'smooth' })
  }, [active])

  if (days.length === 0) return <div class="pane"><PageHead title="Tagesplan" /><Empty icon="plan" title="Noch keine Tage" text="Die Tage entstehen aus dem Reisedatum. Ändere es unter „Reise bearbeiten“." /></div>

  const stations = stationsOf(trip, data.stays)
  const colorOf = (day: Day) => (stationAt(stations, day.date) ?? stations[stations.length - 1])?.color ?? lineColor(0)
  const stopsOf = (id: string) => data.stops.filter((s) => s.day_id === id).sort((a, b) => a.sort_order - b.sort_order)
  const shownDay = days.find((d) => d.id === active) ?? days[0]
  const jump = (id: string) => document.querySelector(`[data-day-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const pick = (id: string) => { setExpanded(false); setTimeout(() => document.querySelector(`[data-drag-item="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0) }

  return (
    <>
      <div class="pane">
        <PageHead title="Tagesplan">
          {canEdit && bookings.length > 0 && <button type="button" class="btn secondary" onClick={() => run('Flüge und Hotels in den Plan gelegt', () => api.bookingStops(trip.id))}>Buchungen in den Plan legen</button>}
        </PageHead>
        <nav class="days" aria-label="Tage" ref={strip}>
          {days.map((day) => (
            <button type="button" aria-current={day.id === shownDay.id} aria-label={dayLabel(day.date)} style={{ '--c': colorOf(day) }} onClick={() => jump(day.id)}>
              <span>{weekday(day.date)}</span><b>{Number(day.date.slice(8))}</b>
            </button>
          ))}
        </nav>
        <CheckPanel tripId={trip.id} result={checks} canEdit={canEdit} reload={reloadChecks} />
        {days.map((day, index) => (
          <DayCard key={day.id} checks={checks?.checks ?? []} data={data} day={day} number={index + 1} color={colorOf(day)} town={stationAt(stations, day.date)?.name ?? ''} canEdit={canEdit} run={run} mutate={props.mutate} setDialog={setDialog} />
        ))}
      </div>
      <DayMap stops={stopsOf(shownDay.id)} color={colorOf(shownDay)} dayKey={shownDay.id} expanded={expanded} onExpand={setExpanded} onPick={pick} />
      {dialog?.kind === 'add' && <AddStopDialog data={data} day={dialog.day} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <StopDialog data={data} stop={dialog.stop} reload={reload} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'move' && <MoveDialog data={data} stop={dialog.stop} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'copy' && <CopyDialog data={data} day={dialog.day} run={run} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'retime' && <RetimeDialog day={dialog.day} run={run} onClose={() => setDialog(null)} />}
    </>
  )
}

type Operation = ReturnType<typeof useOperation>

function DayCard(props: { checks: CheckItem[]; data: TripData; day: Day; number: number; color: string; town: string; canEdit: boolean; run: Operation; mutate: ViewProps['mutate']; setDialog: (d: never) => void }) {
  const { data, day, run, canEdit } = props
  const { trip } = data
  const list = data.stops.filter((s) => s.day_id === day.id).sort((a, b) => a.sort_order - b.sort_order)
  const window = data.windows?.[day.date]
  const cost = list.reduce((sum, s) => sum + (s.estimated_cost || 0), 0)
  const open = (dialog: object) => props.setDialog(dialog as never)

  const dayMenu = [
    { label: 'Zeiten anpassen', onSelect: () => open({ kind: 'retime', day }) },
    { label: 'Nach Zeit sortieren', onSelect: () => run('Nach Zeit sortiert', () => api.sortDay(day.id)) },
    { label: 'Kürzesten Weg suchen', onSelect: () => run('Reihenfolge angepasst', () => api.optimizeDay(day.id)) },
    { label: 'Tag kopieren', onSelect: () => open({ kind: 'copy', day }) },
  ]

  return (
    <section class="day" aria-label={dayLabel(day.date)} data-day={day.date} data-day-id={day.id} style={{ '--c': props.color }}>
      <div class="day-head">
        <div><h2>{dayLabel(day.date)}</h2><Facts items={[`Tag ${props.number}`, props.town, cost > 0 && `${money(cost, trip.currency_code)} geplant`]} /></div>
        {canEdit && list.length > 0 && <Menu label={`Aktionen für ${dayLabel(day.date)}`} icon="more" items={dayMenu} />}
      </div>
      {window && (window.start || window.end || window.hotel || window.items.length > 0) && (
        <ul class="day-window">
          {window.items.map((i) => <li><b>{i.time}</b> {i.text}</li>)}
          {window.start && <li><b>{window.start}</b> frühester Start nach der Landung</li>}
          {window.end && <li><b>{window.end}</b> spätestens zum Flughafen</li>}
          {window.hotel && <li>Start im {window.hotel}</li>}
        </ul>
      )}
      <InlineChecks items={props.checks.filter((c) => c.day === day.date && !c.stop_id && !c.leg_id)} />
      {day.notes && <p class="note">{day.notes}</p>}
      <ol class="stops" data-drag-container={day.id}>
        {list.length === 0 && <li class="note">Noch nichts geplant.</li>}
        {list.map((stop, i) => (
          <StopRow key={stop.id} stop={stop} dayId={day.id} position={i} first={i === 0} last={i === list.length - 1} currency={trip.currency_code} canEdit={canEdit} run={run} mutate={props.mutate} open={open} checks={props.checks.filter((c) => c.stop_id === stop.id)} />
        ))}
      </ol>
      {canEdit && <button type="button" class="btn quiet add-stop" onClick={() => open({ kind: 'add', day })}><Icon name="plus" size={18} />Stopp hinzufügen</button>}
    </section>
  )
}

function StopRow(props: { checks: CheckItem[]; stop: Stop; dayId: string; position: number; first: boolean; last: boolean; currency: string; canEdit: boolean; run: Operation; mutate: ViewProps['mutate']; open: (d: object) => void }) {
  const { stop: s, run, canEdit } = props
  const notify = useNotify()
  const link = safeUrl(s.website)
  const index = (delta: number) => run('Stopp verschoben', () => api.moveStop(s.id, { index: Math.max(0, s.sort_order + delta) }))
  const toggle = async (done: boolean) => {
    props.mutate((d) => ({ ...d, stops: d.stops.map((x) => (x.id === s.id ? { ...x, is_done: done } : x)) }))
    try { await api.patch('stop', s.id, { is_done: done }); await run.reload() } catch (error) { notify(messageOf(error), true); await run.reload() }
  }
  return (
    <li class={`stop-row${s.is_done ? ' done' : ''}`} data-drag-item={s.id} data-drag-group={props.dayId} data-drag-index={props.position}>
      <span class="time">{s.planned_time ? timeLabel(s.planned_time) : ''}</span>
      {/* The number is the one on the map; tapping it ticks the stop off. */}
      {canEdit
        ? <button type="button" class="node" aria-pressed={!!s.is_done} aria-label={`${s.name} erledigt`} title={s.is_done ? 'Nicht erledigt' : 'Erledigt'} onClick={() => toggle(!s.is_done)}>{s.is_done ? <Icon name="check" size={16} /> : props.position + 1}</button>
        : <span class="node">{s.is_done ? <Icon name="check" size={16} /> : props.position + 1}</span>}
      <div class="stop-text">
        <b class="title">{s.name}</b>
        <Facts items={[<span class="kind"><Icon name={STOP_ICON[s.category_raw] ?? 'pin'} size={16} />{CATEGORY_LABEL[s.category_raw]}</span>, s.duration_minutes ? `${s.duration_minutes} Min.` : '', s.estimated_cost > 0 && money(s.estimated_cost, props.currency)]} />
        {s.address && <p class="note">{s.address}</p>}
        {s.opening_hours && <p class="note">Offen: {s.opening_hours}</p>}
        {s.notes && <p>{s.notes}</p>}
        <InlineChecks items={props.checks} />
        <div class="links">
          <a href={mapsUrl(s)} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={16} />Google Maps</a>
          {link && <a href={link} target="_blank" rel="noopener noreferrer"><Icon name="link" size={16} />Webseite</a>}
        </div>
      </div>
      {canEdit && (
        <div class="stop-tools">
          <Menu label="…" icon="more" ariaLabel={`Aktionen für ${s.name}`} items={[
            { label: 'Bearbeiten', icon: 'edit', onSelect: () => props.open({ kind: 'edit', stop: s }) },
            ...(props.first ? [] : [{ label: 'Nach oben', icon: 'up' as const, onSelect: () => index(-1) }]),
            ...(props.last ? [] : [{ label: 'Nach unten', icon: 'down' as const, onSelect: () => index(1) }]),
            { label: 'Auf einen anderen Tag', icon: 'timeline', onSelect: () => props.open({ kind: 'move', stop: s }) },
            { label: 'Duplizieren', icon: 'plus', onSelect: () => run('Stopp kopiert', () => api.duplicateStop(s.id)) },
            { label: 'Löschen', icon: 'trash', danger: true, onSelect: () => run('Stopp gelöscht', () => api.deleteItem('stop', s.id)) },
          ]} />
          <button type="button" class="grip" aria-label={`${s.name} ziehen`} title="Ziehen zum Verschieben"
            onPointerDown={(e) => startDrag(e as unknown as PointerEvent, (d) => {
              const to = finalIndex(d.fromGroup, d.fromIndex, d.group, d.before)
              if (d.group === d.fromGroup && to === d.fromIndex) return
              void run('Stopp verschoben', () => api.moveStop(s.id, d.group === d.fromGroup ? { index: to } : { day_id: d.group, index: to }))
            })}><Icon name="grip" /></button>
        </div>
      )}
    </li>
  )
}

// MARK: Dialogs

function AddStopDialog(props: { data: TripData; day: Day; run: Operation; onClose: () => void }) {
  const notify = useNotify()
  const { data, day } = props
  const existing = data.stops.filter((s) => s.day_id === day.id)
  const [name, setName] = useState('')
  const [filter, setFilter] = useState('')
  const ideas = data.places
    .filter((p) => p.decision !== 'Nein' && p.prio !== 'Flughafen' && !existing.some((s) => s.place_id === p.id) && p.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => ['Muss', 'Gerne', 'Falls Zeit'].indexOf(a.prio) - ['Muss', 'Gerne', 'Falls Zeit'].indexOf(b.prio))

  const add = async (stop: Record<string, unknown>, label: string) => {
    if (await props.run(label, () => api.createItem(data.trip.id, 'stop', { day_id: day.id, ...stop }))) props.onClose()
  }
  const addFound = (found: FoundPlace) => {
    if (alreadyThere(existing, found.name, found.latitude, found.longitude)) { notify(`„${found.name}“ steht an diesem Tag schon im Plan.`, true); return }
    void add({ name: found.name, address: found.address, category_raw: found.category_raw, latitude: found.latitude, longitude: found.longitude }, `Hinzugefügt: ${found.name}`)
  }
  const addIdea = async (place: Place) => {
    const done = await props.run(`Auf den Tag gelegt: ${place.name}`, () => api.placeToDay(place.id, day.id))
    if (done) props.onClose()
  }
  const addByName = (event: Event) => {
    event.preventDefault()
    if (alreadyThere(existing, name)) { notify(`„${name}“ steht an diesem Tag schon im Plan.`, true); return }
    void add({ name }, `Hinzugefügt: ${name}`)
  }

  return (
    <Modal title={`Stopp für ${dayLabel(day.date)}`} onClose={props.onClose}>
      <PlaceSearch near={biasOf(data)} label="Ort suchen" onPick={addFound} />
      <h3>Aus den Ideen</h3>
      <input type="search" placeholder="Ideen filtern" aria-label="Ideen filtern" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
      <div class="card results">
        {ideas.length === 0 && <p class="note">Keine passende Idee.</p>}
        {ideas.slice(0, 40).map((p) => (
          <button type="button" class="row" onClick={() => addIdea(p)}>
            <div class="body"><b>{p.name}</b><Facts items={[p.prio, p.region, p.duration]} /></div>
          </button>
        ))}
      </div>
      <h3>Von Hand</h3>
      <form class="two" onSubmit={addByName}>
        <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} placeholder="Name, ohne Position" aria-label="Name" required maxLength={200} />
        <button class="btn" type="submit">Hinzufügen</button>
      </form>
    </Modal>
  )
}

function StopDialog(props: { data: TripData; stop: Stop; reload: () => Promise<void>; onClose: () => void }) {
  const notify = useNotify()
  const s = props.stop
  const day = props.data.days.find((d) => d.id === s.day_id)!
  const [name, setName] = useState(s.name)
  const [category, setCategory] = useState(s.category_raw)
  const [timed, setTimed] = useState(Boolean(s.planned_time))
  const [time, setTime] = useState(s.planned_time ? timeLabel(s.planned_time) : '09:00')
  const [minutes, setMinutes] = useState(String(s.duration_minutes || 60))
  const [cost, setCost] = useState(String(s.estimated_cost || 0))
  const [address, setAddress] = useState(s.address)
  const [phone, setPhone] = useState(s.phone)
  const [website, setWebsite] = useState(s.website)
  const [hours, setHours] = useState(s.opening_hours)
  const [notes, setNotes] = useState(s.notes)
  const [position, setPosition] = useState<{ latitude: number; longitude: number } | null>(s.latitude || s.longitude ? { latitude: s.latitude, longitude: s.longitude } : null)
  const [busy, setBusy] = useState(false)
  const text = (set: (v: string) => void) => (e: Event) => set((e.target as HTMLInputElement | HTMLTextAreaElement).value)

  const submit = async (event: Event) => {
    event.preventDefault()
    setBusy(true)
    try {
      await api.patch('stop', s.id, {
        name, category_raw: category, planned_time: timed ? `${day.date}T${time}` : null,
        duration_minutes: Math.max(0, Math.min(1440, Math.round(Number(minutes) || 60))), estimated_cost: Math.max(0, Number(cost.replace(',', '.')) || 0),
        address, phone, website, opening_hours: hours, notes, ...(position ?? {}),
      })
      await props.reload()
      props.onClose()
    } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }
  const found = (f: FoundPlace) => {
    setPosition({ latitude: f.latitude, longitude: f.longitude })
    if (!address.trim()) setAddress(f.address)
  }

  return (
    <Modal title="Stopp bearbeiten" onClose={props.onClose}>
      <form onSubmit={submit}>
        <PlaceSearch near={biasOf(props.data)} label="Position neu suchen" onPick={found} />
        <Field label="Name"><input value={name} onInput={text(setName)} required maxLength={200} /></Field>
        <Field label="Art">
          <select value={category} onChange={(e) => setCategory((e.target as HTMLSelectElement).value)}>
            {Object.entries(CATEGORY_LABEL).map(([id, label]) => <option value={id}>{label}</option>)}
          </select>
        </Field>
        <label class="check"><input type="checkbox" checked={timed} onChange={(e) => setTimed((e.target as HTMLInputElement).checked)} /> Mit Uhrzeit</label>
        <div class="two">
          <Field label="Uhrzeit"><input type="time" value={time} disabled={!timed} onInput={text(setTime)} /></Field>
          <Field label="Dauer (Minuten)"><input inputMode="numeric" value={minutes} onInput={text(setMinutes)} /></Field>
        </div>
        <Field label={`Geschätzte Kosten (${props.data.trip.currency_code})`}><input inputMode="decimal" value={cost} onInput={text(setCost)} /></Field>
        <Field label="Adresse"><input value={address} onInput={text(setAddress)} maxLength={300} /></Field>
        <div class="two">
          <Field label="Telefon"><input value={phone} onInput={text(setPhone)} maxLength={60} /></Field>
          <Field label="Webseite"><input type="url" value={website} onInput={text(setWebsite)} placeholder="https://…" /></Field>
        </div>
        <Field label="Öffnungszeiten"><input value={hours} onInput={text(setHours)} maxLength={500} /></Field>
        <Field label="Notizen"><textarea rows={3} value={notes} onInput={text(setNotes)} /></Field>
        <p class="note">{position ? `Position gesetzt (${position.latitude.toFixed(4)}, ${position.longitude.toFixed(4)}).` : 'Keine Position: Routen und Zeiten können diesen Stopp nicht berücksichtigen.'}</p>
        <div class="actions">
          <button class="btn" type="submit" disabled={busy}>Speichern</button>
          <button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button>
        </div>
      </form>
    </Modal>
  )
}

function DayPicker(props: { data: TripData; except: string; value: string; onChange: (id: string) => void }) {
  return (
    <select value={props.value} onChange={(e) => props.onChange((e.target as HTMLSelectElement).value)} aria-label="Tag">
      {props.data.days.filter((d) => d.id !== props.except).map((d) => <option value={d.id}>{dayLabel(d.date)}</option>)}
    </select>
  )
}

function MoveDialog(props: { data: TripData; stop: Stop; run: Operation; onClose: () => void }) {
  const other = props.data.days.find((d) => d.id !== props.stop.day_id)
  const [target, setTarget] = useState(other?.id ?? '')
  const go = async (event: Event) => {
    event.preventDefault()
    if (await props.run(`„${props.stop.name}“ verschoben`, () => api.moveStop(props.stop.id, { day_id: target }))) props.onClose()
  }
  return (
    <Modal title={`„${props.stop.name}“ verschieben`} onClose={props.onClose}>
      <form onSubmit={go}>
        <p class="note">Die Uhrzeit bleibt, der Stopp kommt ans Ende des gewählten Tages.</p>
        <Field label="Auf den Tag"><DayPicker data={props.data} except={props.stop.day_id} value={target} onChange={setTarget} /></Field>
        <div class="actions"><button class="btn" type="submit" disabled={!target}>Verschieben</button><button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button></div>
      </form>
    </Modal>
  )
}

function CopyDialog(props: { data: TripData; day: Day; run: Operation; onClose: () => void }) {
  const other = props.data.days.find((d) => d.id !== props.day.id)
  const [target, setTarget] = useState(other?.id ?? '')
  const go = async (event: Event) => {
    event.preventDefault()
    if (await props.run('Tag kopiert', () => api.copyDay(props.day.id, target))) props.onClose()
  }
  return (
    <Modal title={`${dayLabel(props.day.date)} kopieren`} onClose={props.onClose}>
      <form onSubmit={go}>
        <p class="note">Kopien aller Stopps kommen ans Ende des gewählten Tages, mit angepasstem Datum und nicht als erledigt markiert.</p>
        <Field label="Nach"><DayPicker data={props.data} except={props.day.id} value={target} onChange={setTarget} /></Field>
        <div class="actions"><button class="btn" type="submit" disabled={!target}>Kopieren</button><button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button></div>
      </form>
    </Modal>
  )
}

function RetimeDialog(props: { day: Day; run: Operation; onClose: () => void }) {
  const [start, setStart] = useState('')
  const go = async (event: Event) => {
    event.preventDefault()
    if (await props.run('Zeiten angepasst', () => api.retimeDay(props.day.id, start || undefined))) props.onClose()
  }
  return (
    <Modal title="Zeiten anpassen" onClose={props.onClose}>
      <form onSubmit={go}>
        <p class="note">Die Stopps werden in der jetzigen Reihenfolge hintereinander gelegt, mit dem Weg dazwischen (Luftlinie plus Umweg) und 5 Minuten Puffer. Ohne Startzeit beginnt der Tag bei der frühesten vorhandenen Uhrzeit, sonst um 9:00, und nicht vor der Landung.</p>
        <Field label="Startzeit (leer lassen für automatisch)"><input type="time" value={start} onInput={(e) => setStart((e.target as HTMLInputElement).value)} /></Field>
        <div class="actions"><button class="btn" type="submit">Anpassen</button><button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button></div>
      </form>
    </Modal>
  )
}
