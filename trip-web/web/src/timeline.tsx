import { useEffect, useRef, useState } from 'preact/hooks'
import { api } from './api'
import { finalIndex, startDrag } from './dnd'
import { duration, modeColor } from './modes'
import { dayLabel, money, shortDate } from './format'
import { Icon, modeIcon } from './icons'
import { daysBetween, festivals, stationAt, stationsOf, today, weeksOf, type Festival, type Station } from './journey'
import { StationSign } from './line'
import { useOperation } from './plan'
import type { Timeline as TimelineData, TimelineStay } from './types'
import { Empty, Facts, Field, PageHead, Skeleton, messageOf, useNotify } from './ui'
import type { ViewProps } from './views'

const nightsLabel = (n: number) => `${n} ${n === 1 ? 'Nacht' : 'Nächte'}`

// MARK: Calendar

/** The weeks of the trip with the line running through them: it changes colour on the day you travel. Festivals sit on their dates. */
function Calendar(props: { start: string; end: string; stations: Station[]; festivals: Festival[] }) {
  const { start, end, stations } = props
  const now = today()
  return (
    <div class="calendar" role="group" aria-label="Kalender der Reise">
      <div class="calendar-head" aria-hidden="true">{['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => <span>{d}</span>)}</div>
      {weeksOf(start, end).map((week) => (
        <div class="calendar-week">
          {week.map((date, column) => {
            if (date < start || date > end) return <div class="cell outside"><span class="cell-day">{Number(date.slice(8))}</span></div>
            const night = stationAt(stations, date)
            const before = date === start ? null : stations.find((s) => s.arrive < date && date <= s.leave) ?? null
            const arriving = stations.find((s) => s.arrive === date && s.nights > 0)
            const events = props.festivals.filter((f) => f.dates.includes(date))
            // The name runs over the following cells of the same stay, but never past the end of the week.
            const room = arriving ? Math.max(1, Math.min(arriving.nights, 7 - column)) : 1
            const carries = !arriving && column === 0 && night
            return (
              <div class={`cell${column > 4 ? ' weekend' : ''}${date === now ? ' now' : ''}`} aria-label={`${dayLabel(date)}${night ? `, ${night.name}` : ''}${events.length ? `, ${events.map((f) => f.place.name).join(', ')}` : ''}`}>
                <span class="cell-day">{Number(date.slice(8))}{(date === start || date.endsWith('-01')) && <span> {shortDate(date).replace(/^\d+\.\s*/, '')}</span>}</span>
                {(arriving || carries) && <span class="cell-name" style={{ width: `${(carries ? Math.min(7, daysBetween(date, night!.leave)) : room) * 100}%` }}>{(arriving ?? night)!.name}</span>}
                <span class="cell-line">
                  <i style={{ background: before?.color }} /><i style={{ background: night?.color }} />
                  {(arriving || date === end) && stations.length > 0 && <b />}
                </span>
                <span class="cell-events">{events.map((f) => <span class={`cell-event${f.caught.includes(date) ? '' : ' missed'}`} title={`${f.place.name}, ${f.place.region}`}>{f.place.name}</span>)}</span>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

const dates = (list: string[]) => (list.length === 1 ? shortDate(list[0]) : daysBetween(list[0], list[list.length - 1]) === list.length - 1 ? `${shortDate(list[0])} bis ${shortDate(list[list.length - 1])}` : list.map(shortDate).join(', '))

function Festivals({ items }: { items: Festival[] }) {
  if (items.length === 0) return null
  return (
    <section class="block" aria-labelledby="festivals">
      <h2 id="festivals">Feste in eurem Zeitraum</h2>
      <ul class="festivals">
        {items.map((f) => (
          <li class={f.caught.length ? 'caught' : 'missed'}>
            <Icon name={f.caught.length ? 'check' : 'close'} size={20} />
            <div>
              <b>{f.place.name}</b>
              <Facts items={[f.place.region, dates(f.dates)]} />
              <p>{f.caught.length ? `Passt: ihr seid ${f.caught.length === f.dates.length ? 'dann' : `am ${dates(f.caught)}`} in ${f.place.region}.` : f.instead ? `Passt nicht: ihr seid dann in ${f.instead}.` : 'Passt nicht zum jetzigen Zeitplan.'}</p>
            </div>
          </li>
        ))}
      </ul>
      <p class="note">Die Daten stammen aus der Beschreibung der Ideen. Bitte vor dem Buchen prüfen.</p>
    </section>
  )
}

// MARK: One stay

function StayCard(props: { stay: TimelineStay; station: Station; previous?: Station; next?: Station; country?: string; index: number; count: number; canEdit: boolean; currency: string; onNights: (n: number) => void;
  onMove: (delta: -1 | 1) => void; onDragTo: (index: number) => void; onRemove: () => void; onNotes: (text: string) => Promise<void>; onGo: (id: string) => void; onOpenIdeas: () => void }) {
  const { stay: s, station } = props
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(s.notes)
  const [saving, setSaving] = useState(false)
  const a = s.arrival
  return (
    <>
      {props.index > 0 && (
        <li class={`transfer${a ? '' : ' missing'}`} style={{ '--c': a ? modeColor(a.mode) : undefined }}>
          {a ? (
            <><span class="ride-icon small"><Icon name={modeIcon(a.mode)} size={18} /></span><b>{a.line || a.mode_label}</b>
              <Facts items={[duration(a.duration_minutes), a.price_in_trip_currency ? `${money(a.price_in_trip_currency, props.currency)} pro Person` : '', !a.chosen && 'noch nicht gewählt']} /></>
          ) : <><span class="ride-icon small"><Icon name="warn" size={18} /></span>Für diese Fahrt gibt es noch keinen Abschnitt in der Route.</>}
        </li>
      )}
      <li class="stay" data-stay={s.id} data-drag-item={s.id} data-drag-group="stays" data-drag-index={props.index}>
        <StationSign station={station} number={props.index + 1} previous={props.previous} next={props.next} country={props.country} onGo={props.onGo} />
        <div class="stay-body">
          <div class="stay-main">
            <p class="stay-dates">{shortDate(s.arrive)} bis {shortDate(s.leave)}</p>
            {editing ? (
              <form onSubmit={async (e) => { e.preventDefault(); setSaving(true); await props.onNotes(draft.trim()); setSaving(false); setEditing(false) }}>
                <Field label="Was machen wir hier?" hint="Zum Beispiel: Tagesausflug nach Nikko, Asakusa, abends Shibuya.">
                  <textarea rows={4} value={draft} maxLength={4000} onInput={(e) => setDraft((e.target as HTMLTextAreaElement).value)} />
                </Field>
                <div class="actions">
                  <button class="btn" type="submit" disabled={saving}>Speichern</button>
                  <button class="btn quiet" type="button" onClick={() => { setDraft(s.notes); setEditing(false) }}>Abbrechen</button>
                </div>
              </form>
            ) : (
              <>
                {s.notes && <p class="stay-notes">{s.notes}</p>}
                {props.canEdit && <button type="button" class="link" onClick={() => { setDraft(s.notes); setEditing(true) }}>{s.notes ? 'Notiz ändern' : 'Notiz hinzufügen'}</button>}
              </>
            )}
            <button type="button" class="link" onClick={props.onOpenIdeas}>{s.ideas === 0 ? 'Noch keine Ideen für diesen Ort' : `${s.ideas} ${s.ideas === 1 ? 'Idee' : 'Ideen'}${s.must ? `, davon ${s.must} Muss` : ''}`}</button>
          </div>
          <div class="stay-side">
            <div class="stepper" role="group" aria-label={`Nächte in ${s.name}`}>
              {props.canEdit && <button type="button" class="icon-btn" aria-label={`Eine Nacht weniger in ${s.name}`} disabled={s.nights <= 0} onClick={() => props.onNights(s.nights - 1)}><Icon name="minus" /></button>}
              <span><b>{s.nights}</b>{s.nights === 1 ? 'Nacht' : 'Nächte'}</span>
              {props.canEdit && <button type="button" class="icon-btn" aria-label={`Eine Nacht mehr in ${s.name}`} disabled={s.nights >= 60} onClick={() => props.onNights(s.nights + 1)}><Icon name="plus" /></button>}
            </div>
            {props.canEdit && (
              <div class="stay-tools">
                <button type="button" class="grip" aria-label={`${s.name} ziehen`} title="Ziehen zum Umordnen"
                  onPointerDown={(e) => startDrag(e as unknown as PointerEvent, (d) => props.onDragTo(finalIndex(d.fromGroup, d.fromIndex, d.group, d.before)))}><Icon name="grip" /></button>
                <button type="button" class="icon-btn" aria-label={`${s.name} früher`} disabled={props.index === 0} onClick={() => props.onMove(-1)}><Icon name="up" size={18} /></button>
                <button type="button" class="icon-btn" aria-label={`${s.name} später`} disabled={props.index === props.count - 1} onClick={() => props.onMove(1)}><Icon name="down" size={18} /></button>
                <button type="button" class="icon-btn" aria-label={`${s.name} entfernen`} onClick={props.onRemove}><Icon name="trash" size={18} /></button>
              </div>
            )}
          </div>
        </div>
      </li>
    </>
  )
}

// MARK: The screen

export function Timeline({ data, canEdit, reload, onOpenIdeas }: ViewProps & { onOpenIdeas: () => void }) {
  const { trip } = data
  const notify = useNotify()
  const run = useOperation(reload)
  const [timeline, setTimeline] = useState<TimelineData | null>(null)
  const [name, setName] = useState('')
  const [nights, setNights] = useState('2')
  const list = useRef<HTMLOListElement>(null)

  useEffect(() => { api.timeline(trip.id).then(setTimeline).catch((e) => notify(messageOf(e), true)) }, [trip.id, data.revision])

  if (!timeline) return <><PageHead title="Zeitplan" /><Skeleton lines={4} /></>
  const stays = timeline.stays
  const stations = stationsOf(trip, data.stays)
  const order = [...data.stays].sort((a, b) => a.sort_order - b.sort_order)

  const setStayNights = (id: string, value: number) => run('Nächte geändert', () => api.patch('stay', id, { nights: value }) as never)
  const moveTo = async (index: number, target: number) => {
    if (!order[index] || target < 0 || target >= order.length || target === index) return
    try {
      // Renumber the whole list: two equal sort values could not be swapped.
      const next = [...order]; const [taken] = next.splice(index, 1); next.splice(target, 0, taken)
      await Promise.all(next.map((s, i) => (s.sort_order !== i ? api.patch('stay', s.id, { sort_order: i }) : null)))
      await reload()
    } catch (error) { notify(messageOf(error), true) }
  }
  const remove = (id: string, label: string) => run(`${label} entfernt`, () => api.deleteItem('stay', id))
  const add = async (event: Event) => {
    event.preventDefault()
    try {
      await api.createItem(trip.id, 'stay', { name: name.trim(), nights: Math.max(0, Math.min(60, Number(nights) || 0)) })
      setName(''); await reload()
    } catch (error) { notify(messageOf(error), true) }
  }
  const fromRoute = async () => {
    try {
      const route = await api.route(trip.id)
      const have = new Set(order.map((s) => s.name.trim().toLowerCase()))
      const missing = route.places.filter((p) => !have.has(p.name.trim().toLowerCase()))
      if (missing.length === 0) { notify('Alle Orte der Route sind schon im Zeitplan.'); return }
      for (const p of missing) await api.createItem(trip.id, 'stay', { name: p.name, nights: 2, ...(p.has_position ? { latitude: p.latitude, longitude: p.longitude } : {}) })
      await reload(); notify(`${missing.length} ${missing.length === 1 ? 'Ort' : 'Orte'} aus der Route übernommen (je 2 Nächte).`)
    } catch (error) { notify(messageOf(error), true) }
  }
  const goTo = (id: string) => list.current?.querySelector(`[data-stay="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })

  const left = timeline.available_nights - timeline.planned_nights
  const state = `${timeline.planned_nights} von ${timeline.available_nights} Nächten sind verplant${left > 0 ? `, ${nightsLabel(left)} noch frei` : left < 0 ? `, das ${left === -1 ? 'ist eine Nacht' : `sind ${-left} Nächte`} zu viel` : ''}.`
  return (
    <>
      <PageHead title="Zeitplan" text={state} />
      {/* How many nights are missing is said above; the rest is worth a line of its own. */}
      {timeline.warnings.filter((w) => !/^Es (fehlen|sind) /.test(w)).map((w) => <p class="notice" role="status"><Icon name="warn" />{w}</p>)}
      {stays.length > 0 && <Calendar start={timeline.start} end={timeline.end} stations={stations} festivals={festivals(data)} />}
      {stays.length === 0 && (
        <Empty icon="timeline" title="Wo bleibt ihr wie lange?" text={`Verteilt eure ${timeline.available_nights} Nächte auf die Orte. Unten könnt ihr einen Ort hinzufügen oder die Orte aus der Route übernehmen.`} />
      )}
      <Festivals items={stays.length ? festivals(data) : []} />
      <ol class="stays" ref={list}>
        {stays.map((s, i) => {
          const at = stations.findIndex((x) => x.id === s.id)
          return at >= 0 && (
            <StayCard key={s.id} stay={s} station={stations[at]} previous={stations[at - 1]} next={stations[at + 1]} country={trip.country_code} index={i} count={stays.length} canEdit={canEdit} currency={trip.currency_code}
              onNights={(n) => setStayNights(s.id, n)} onMove={(d) => moveTo(i, i + d)} onDragTo={(to) => moveTo(i, to)} onRemove={() => remove(s.id, s.name)} onGo={goTo} onOpenIdeas={onOpenIdeas}
              onNotes={async (text) => { try { await api.patch('stay', s.id, { notes: text }); await reload() } catch (error) { notify(messageOf(error), true) } }} />
          )
        })}
      </ol>
      {canEdit && (
        <section class="block">
          <h2>Ort hinzufügen</h2>
          <form class="inline-form" onSubmit={add}>
            <Field label="Ort"><input value={name} required maxLength={200} placeholder="z. B. Nara" onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
            <Field label="Nächte"><input inputMode="numeric" value={nights} onInput={(e) => setNights((e.target as HTMLInputElement).value)} /></Field>
            <button class="btn" type="submit">Hinzufügen</button>
            <button type="button" class="btn quiet" onClick={fromRoute}>Orte aus der Route übernehmen</button>
          </form>
        </section>
      )}
    </>
  )
}
