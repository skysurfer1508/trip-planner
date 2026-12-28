import L from 'leaflet'
import { useEffect, useRef, useState } from 'preact/hooks'
import { api } from './api'
import { biasOf, PlaceSearch } from './edit'
import { dateTimeLabel, money, safeUrl } from './format'
import { Icon, modeIcon } from './icons'
import { MapFrame, label, useLeafletMap } from './map'
import { MODES, duration, modeColor, modeLabel } from './modes'
import { useOperation } from './plan'
import { categoryLabel } from './categories'
import type { FoundPlace, Leg, LegView, PassComparison, Place as IdeaPlace, RouteSummary, TripData } from './types'
import { Empty, Facts, Field, Modal, PageHead, Skeleton, messageOf, useNotify, ConfirmButton } from './ui'
import type { ViewProps } from './views'

// MARK: The map

const DASH: Record<string, string | undefined> = { flight: '2 10', bus: '10 6', walk: '2 6', ferry: '12 6' }
/** The point `f` (0..1) of the way along a line, measured by length so it also works for lines with uneven point spacing. */
function along(path: [number, number][], f: number): [number, number] {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], (p[1] - path[i][1]) * Math.cos((p[0] * Math.PI) / 180)))
  let left = lengths.reduce((a, b) => a + b, 0) * f
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] ? Math.min(1, left / lengths[i]) : 0
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t]
    }
    left -= lengths[i]
  }
  return path[0]
}

/** A gentle arc between two places (quadratic curve), so overlapping ways and the direction stay readable. `bend` is the sideways offset as a share of the distance. */
function curve(a: [number, number], b: [number, number], bend: number, steps = 24): [number, number][] {
  const mid: [number, number] = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * bend, (a[1] + b[1]) / 2 + (b[0] - a[0]) * bend]
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, u = 1 - t
    return [u * u * a[0] + 2 * u * t * mid[0] + t * t * b[0], u * u * a[1] + 2 * u * t * mid[1] + t * t * b[1]] as [number, number]
  })
}

function RouteMap(props: { places?: IdeaPlace[]; summary: RouteSummary; selectedHop: number | null; expanded: boolean; onExpand: (v: boolean) => void }) {
  const { element, map, layer } = useLeafletMap(() => fit())
  const fitted = useRef('')
  const badges = useRef<{ marker: L.Marker; path: [number, number][] }[]>([])
  const { summary } = props

  const points = () => {
    const all: [number, number][] = []
    for (const h of summary.hops) for (const l of [h.chosen, ...h.options]) if (l) {
      if (l.from_latitude || l.from_longitude) all.push([l.from_latitude, l.from_longitude])
      if (l.to_latitude || l.to_longitude) all.push([l.to_latitude, l.to_longitude])
    }
    return all
  }
  const fit = () => { const all = points(); if (map.current && all.length) map.current.fitBounds(L.latLngBounds(all), { padding: [48, 48], maxZoom: 9, animate: false }) }

  /** Every badge looks for a free spot along its line, away from the stations and the other badges. Where there is none (zoomed far out), it stays away. */
  const declutter = () => {
    if (!map.current || !map.current.getSize().x) return
    const taken = summary.places.filter((p) => p.has_position).map((p) => ({ at: map.current!.latLngToContainerPoint([p.latitude, p.longitude]), w: 19, h: 19 }))
    for (const { marker, path } of badges.current) {
      const spot = [0.5, 0.4, 0.6, 0.3, 0.7].map((f) => along(path, f)).find((ll) => {
        const at = map.current!.latLngToContainerPoint(ll)
        return taken.every((t) => Math.abs(t.at.x - at.x) > t.w + 46 || Math.abs(t.at.y - at.y) > t.h + 14)
      })
      marker.setOpacity(spot ? 1 : 0)
      if (spot) { marker.setLatLng(spot); taken.push({ at: map.current.latLngToContainerPoint(spot), w: 46, h: 14 }) }
    }
  }
  const latest = useRef(declutter)
  latest.current = declutter
  useEffect(() => { map.current?.on('zoomend resize', () => latest.current()) }, [])

  useEffect(() => {
    if (!map.current || !layer.current) return
    layer.current.clearLayers()
    badges.current = []
    const target = layer.current
    const line = (l: LegView, options: L.PolylineOptions, side: 1 | -1, badge: boolean) => {
      if (!(l.from_latitude || l.from_longitude) || !(l.to_latitude || l.to_longitude)) return
      const text = [`${l.from_name} → ${l.to_name}`, l.mode_label + (l.line ? ` ${l.line}` : ''), duration(l.duration_minutes),
        l.price ? `${money(l.price, l.currency_code)} pro Person` : ''].filter(Boolean).join(', ')
      const dash = l.path ? undefined : DASH[l.mode]
      // Rails and roads follow the real way once it is known; everything else (and anything not looked up yet) is an arc.
      const real = l.path && l.path.length > 1
      const path = real ? l.path! : curve([l.from_latitude, l.from_longitude], [l.to_latitude, l.to_longitude], (l.mode === 'flight' ? 0.28 : 0.14) * side)
      L.polyline(path, { ...options, ...(dash && !options.dashArray ? { dashArray: dash } : {}), lineCap: 'round' }).addTo(target).bindTooltip(label(text), { sticky: true })
      if (!badge) return
      const at = (f: number) => along(path, f)
      const before = at(0.7), after = at(0.78)
      // The arrow shows the direction of travel, the badge how long it takes; the colour already names the way.
      const angle = (Math.atan2(after[0] - before[0], after[1] - before[1]) * 180) / Math.PI
      L.marker(at(0.74), { interactive: false, icon: L.divIcon({ className: '', iconSize: [14, 14], iconAnchor: [7, 7],
        html: `<div class="arrow-head" style="color:${options.color};transform:rotate(${90 - angle}deg)">▶</div>` }) }).addTo(target)
      const time = duration(l.duration_minutes)
      if (!time) return
      const marker = L.marker(at(0.5), { icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="leg-badge" style="border-color:${options.color}">${time}</div>` }) })
        .addTo(target).bindTooltip(label(text), { direction: 'top', offset: [0, -12] })
      badges.current.push({ marker, path })
    }
    summary.hops.forEach((h, index) => {
      const selected = h.hop === props.selectedHop
      const side = index % 2 ? -1 : 1
      if (h.chosen) line(h.chosen, { color: modeColor(h.chosen.mode), weight: selected ? 7 : 5, opacity: 0.9 }, side, true)
      else if (h.options[0]) line(h.options[0], { color: '#9e9e9e', weight: 3, dashArray: '4 8', opacity: 0.8 }, side, false)     // nothing chosen yet
      if (selected) h.options.forEach((o, i) => { if (h.chosen) line(o, { color: modeColor(o.mode), weight: 3, dashArray: '8 8', opacity: 0.6 }, i % 2 ? 1 : -1, false) })
    })
    const picked = summary.hops.find((h) => h.hop === props.selectedHop)
    for (const n of picked?.nearby ?? []) {
      const full = props.places?.find((p) => p.id === n.id)
      if (full) L.circleMarker([full.latitude, full.longitude], { radius: 6, color: '#fff', weight: 2, fillColor: '#f5b81f', fillOpacity: 0.95 }).addTo(target).bindTooltip(label(`${n.name}, ${n.distance_km} km von der Strecke`))
    }
    const stations = summary.places.filter((p) => p.has_position)
    stations.forEach((p, index) => {
      const into = summary.hops[index - 1]?.chosen, out = summary.hops[index]?.chosen
      const change = into && out && into.mode !== out.mode ? `Umstieg: ${into.mode_label} → ${out.mode_label}` : ''
      const role = index === 0 ? 'Start' : index === stations.length - 1 ? 'Ziel' : change
      L.marker([p.latitude, p.longitude], {
        icon: L.divIcon({ className: '', html: `<div class="pin${change ? ' change' : ''}">${index + 1}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
      }).addTo(target).bindTooltip(label(role ? `${p.name}, ${role}` : p.name), { direction: 'top', offset: [0, -12] })
    })
    const key = JSON.stringify(points())
    if (fitted.current !== key) { fit(); fitted.current = key }
    declutter()
  }, [summary, props.selectedHop])

  const used = [...new Set(summary.hops.map((h) => h.chosen?.mode).filter(Boolean) as string[])]
  return (
    <MapFrame element={element} label="Karte der Route" expanded={props.expanded} onExpand={props.onExpand} onFit={fit} fitLabel="Ganze Route zeigen">
      {used.length > 0 && (
        <div class="map-panel"><div class="legends">{used.map((m) => <span class="legend"><i style={{ background: modeColor(m) }} />{modeLabel(m)}</span>)}</div></div>
      )}
    </MapFrame>
  )
}

// MARK: JR Pass or single tickets

function PassCard({ pass }: { pass: PassComparison }) {
  if (pass.covered === 0 && pass.notes.length === 0) return null
  const money_ = (v: number) => money(v, pass.currency)
  const best = pass.options.find((o) => o.days === pass.best_days)
  return (
    <section class="block pass" aria-label="JR Pass oder Einzeltickets">
      <h2>JR Pass oder Einzeltickets?</h2>
      {pass.covered > 0 && (
        <>
          {pass.verdict && best && (
            <p class="verdict"><b>{pass.verdict === 'pass' ? `Der ${best.days}-Tage-Pass lohnt sich.` : 'Einzeltickets sind günstiger.'}</b>
              {pass.verdict === 'pass' ? ` Ihr spart zusammen ${money_(best.saves_for_group)}.` : ` Der Pass würde ${money_(-best.saves_for_group)} mehr kosten.`}</p>
          )}
          <table class="compare">
            <thead><tr><th scope="col">Variante</th><th scope="col">Pro Person</th><th scope="col">Für {pass.travelers}</th></tr></thead>
            <tbody>
              <tr class={pass.verdict === 'singles' ? 'best' : ''}><th scope="row">Einzeltickets</th><td>{money_(pass.singles_per_person)}</td><td>{money_(pass.singles_for_group)}</td></tr>
              {pass.options.map((o) => (
                <tr class={`${pass.verdict === 'pass' && o.days === pass.best_days ? 'best' : ''}${o.fits === false ? ' off' : ''}`}>
                  <th scope="row">{o.days} Tage{o.fits === false && <span class="note"> reicht nicht</span>}</th><td>{money_(o.price_per_person)}</td><td>{money_(o.price_for_group)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p class="note">{pass.covered} gewählte {pass.covered === 1 ? 'Fahrt ist' : 'Fahrten sind'} vom Pass gedeckt{pass.span_days ? `, dazwischen liegen ${pass.span_days} ${pass.span_days === 1 ? 'Tag' : 'Tage'}` : ''}.</p>
        </>
      )}
      {pass.notes.map((n) => <p class="note">{n}</p>)}
      <p class="note">{pass.price_list}.</p>
    </section>
  )
}

// MARK: One way of getting somewhere

/** The price for one, in the trip's own money too, and for everyone. */
function Price(props: { leg: LegView; currency: string; travelers: number }) {
  const { leg, currency, travelers } = props
  if (!leg.price) return <span class="ride-price">{leg.status === 'booked' ? '' : 'Preis offen'}</span>
  const converted = leg.currency_code !== currency && leg.price_in_trip_currency != null
  return (
    <span class="ride-price">
      <b>{money(leg.price, leg.currency_code)}</b>
      <span>{converted ? `${money(leg.price_in_trip_currency!, currency)} ` : ''}pro Person{travelers > 1 && leg.group_price != null ? `, ${money(leg.group_price, currency)} für ${travelers}` : ''}</span>
    </span>
  )
}

function LegText({ leg }: { leg: LegView }) {
  const link = safeUrl(leg.source_url)
  if (!leg.notes && !leg.reference && !leg.source && !link) return null
  return (
    <details class="ride-more">
      <summary>Details und Quelle</summary>
      {leg.notes && <p>{leg.notes}</p>}
      {leg.reference && <p>Buchungsreferenz: <b>{leg.reference}</b></p>}
      {(leg.source || link) && <p class="note">Quelle: {link ? <a href={link} target="_blank" rel="noopener noreferrer">{leg.source || link}</a> : leg.source}</p>}
    </details>
  )
}

/** The way that was chosen: large, because this is what the family will actually do. */
function ChosenLeg(props: { leg: LegView; currency: string; travelers: number; canEdit: boolean; onEdit: () => void }) {
  const { leg } = props
  return (
    <div class="ride-main">
      <div class="ride-head">
        <span class="ride-icon"><Icon name={modeIcon(leg.mode)} size={24} /></span>
        <div class="ride-title"><b>{leg.line || leg.mode_label}</b>
          <Facts items={[leg.mode_label, leg.departure && `ab ${dateTimeLabel(leg.departure)}`, leg.arrival && `an ${dateTimeLabel(leg.arrival)}`, leg.pass_ok ? 'JR Pass gilt' : '', leg.status === 'booked' && <span class="tag">Gebucht</span>]} />
        </div>
        {props.canEdit && <button type="button" class="icon-btn" aria-label={`${leg.line || leg.mode_label} bearbeiten`} onClick={props.onEdit}><Icon name="edit" size={18} /></button>}
      </div>
      <div class="ride-numbers"><span class="ride-time">{duration(leg.duration_minutes) || 'Dauer offen'}</span><Price leg={leg} currency={props.currency} travelers={props.travelers} /></div>
      <LegText leg={leg} />
    </div>
  )
}

/** How another way compares with the chosen one: "25 Min. länger, 320 ¥ günstiger". */
function difference(option: LegView, chosen: LegView | null): string {
  if (!chosen) return ''
  const minutes = option.duration_minutes && chosen.duration_minutes ? option.duration_minutes - chosen.duration_minutes : 0
  const price = option.price && chosen.price && option.currency_code === chosen.currency_code ? option.price - chosen.price : 0
  return [minutes ? `${duration(Math.abs(minutes))} ${minutes > 0 ? 'länger' : 'kürzer'}` : '', price ? `${money(Math.abs(price), option.currency_code)} ${price > 0 ? 'teurer' : 'günstiger'}` : ''].filter(Boolean).join(', ')
}

function OtherLeg(props: { leg: LegView; chosen: LegView | null; canEdit: boolean; onChoose: () => void; onEdit: () => void }) {
  const { leg, chosen } = props
  return (
    <li class="option" style={{ '--c': modeColor(leg.mode) }}>
      <span class="ride-icon small"><Icon name={modeIcon(leg.mode)} size={18} /></span>
      <div class="option-text">
        <b>{leg.line || leg.mode_label}</b>
        <Facts items={[difference(leg, chosen) || duration(leg.duration_minutes), !chosen && leg.price ? `${money(leg.price, leg.currency_code)} pro Person` : '', leg.pass_ok ? 'JR Pass gilt' : '']} />
        <LegText leg={leg} />
      </div>
      {props.canEdit && (
        <div class="option-actions">
          <button type="button" class="icon-btn" aria-label={`${leg.line || leg.mode_label} bearbeiten`} onClick={props.onEdit}><Icon name="edit" size={18} /></button>
          <button type="button" class="btn secondary" onClick={props.onChoose}>Wählen</button>
        </div>
      )}
    </li>
  )
}

// MARK: The route

type Editing = { leg?: Leg; from?: { name: string; latitude: number; longitude: number }; to?: { name: string; latitude: number; longitude: number }; hop?: number }

export function Route({ data, canEdit, reload }: ViewProps) {
  const { trip } = data
  const notify = useNotify()
  const run = useOperation(reload)
  const [summary, setSummary] = useState<RouteSummary | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState<Editing | null>(null)

  const asked = useRef(new Set<string>())
  const [loadingPaths, setLoadingPaths] = useState(0)

  useEffect(() => { api.route(trip.id).then(setSummary).catch((e) => notify(messageOf(e), true)) }, [trip.id, data.revision])

  // Looking up the real rails and roads takes a while the first time, so it happens one leg after the other in the background, and the map redraws as each arrives.
  useEffect(() => {
    if (!summary) return
    const wanted = summary.hops.flatMap((h) => [h.chosen, ...(h.hop === selected ? h.options : [])]).filter((l): l is LegView =>
      !!l && !l.path && !asked.current.has(l.id) && ['shinkansen', 'train', 'bus', 'car', 'taxi'].includes(l.mode) && !!(l.from_latitude || l.from_longitude) && !!(l.to_latitude || l.to_longitude))
    if (!wanted.length) return
    let cancelled = false
    ;(async () => {
      for (const leg of wanted) {
        if (cancelled) return
        asked.current.add(leg.id)
        setLoadingPaths((n) => n + 1)
        try {
          const { path } = await api.legPath(leg.id)
          if (path && !cancelled) setSummary((s) => s && ({ ...s, hops: s.hops.map((h) => ({ ...h, chosen: h.chosen && h.chosen.id === leg.id ? { ...h.chosen, path } : h.chosen,
            options: h.options.map((o) => (o.id === leg.id ? { ...o, path } : o)) })) }))
        } catch { /* no real way known: the map keeps the arc */ }
        setLoadingPaths((n) => n - 1)
      }
    })()
    return () => { cancelled = true }
  }, [summary?.hops.map((h) => `${h.chosen?.id}${h.chosen?.path ? '+' : ''}`).join(), selected])

  if (!summary) return <div class="pane"><PageHead title="Route" /><Skeleton lines={4} /></div>
  const legOf = (id: string) => data.legs.find((l) => l.id === id)
  const last = summary.hops[summary.hops.length - 1]
  const lastLeg = last && (last.chosen ?? last.options[0])
  const startNewHop = () => setEditing({ from: lastLeg ? { name: lastLeg.to_name, latitude: lastLeg.to_latitude, longitude: lastLeg.to_longitude } : undefined })
  const dialog = editing && <LegDialog data={data} editing={editing} reload={reload} onClose={() => setEditing(null)} />

  if (summary.hops.length === 0) {
    return (
      <div class="pane">
        <PageHead title="Route" />
        <Empty icon="route" title="Wie kommt ihr von Ort zu Ort?" text="Leg die Strecke Abschnitt für Abschnitt an, zum Beispiel Tokyo nach Osaka mit dem Shinkansen. Claude kann Vorschläge mit Fahrzeit und Preis eintragen.">
          {canEdit && <button type="button" class="btn" onClick={startNewHop}>Ersten Abschnitt anlegen</button>}
        </Empty>
        {dialog}
      </div>
    )
  }

  return (
    <>
      <div class="pane">
        <PageHead title="Route" text={summary.decided < summary.hops.length ? `${summary.decided} von ${summary.hops.length} Fahrten sind gewählt.` : 'Alle Fahrten sind gewählt.'}>
          {canEdit && <button type="button" class="btn secondary" onClick={startNewHop}><Icon name="plus" size={18} />Abschnitt</button>}
        </PageHead>
        <dl class="totals">
          <div><dt>Unterwegs</dt><dd>{duration(summary.total_minutes) || 'offen'}</dd></div>
          <div><dt>Pro Person</dt><dd>{money(summary.price_per_person, summary.currency)}</dd></div>
          {summary.travelers > 1 && <div><dt>Für {summary.travelers} Personen</dt><dd>{money(summary.price_for_group, summary.currency)}</dd></div>}
        </dl>
        {summary.warnings.map((w) => <p class="notice"><Icon name="warn" />{w}</p>)}
        {loadingPaths > 0 && <p class="note" role="status">Der echte Verlauf von Gleisen und Strassen wird geladen.</p>}

        <ol class="journey">
          {summary.hops.map((hop, index) => {
            const any = hop.chosen ?? hop.options[0]
            const open = (leg?: Leg) => setEditing({ leg, hop: hop.hop, from: { name: any.from_name, latitude: any.from_latitude, longitude: any.from_longitude },
              to: { name: any.to_name, latitude: any.to_latitude, longitude: any.to_longitude } })
            const connected = index > 0 && summary.hops[index - 1].to_name === hop.from_name
            const active = selected === hop.hop
            return (
              <>
                {!connected && <li class="stop"><h2>{hop.from_name}</h2></li>}
                <li class={`ride${active ? ' selected' : ''}${hop.chosen ? '' : ' undecided'}`} style={{ '--c': modeColor(any.mode) }} aria-label={`${hop.from_name} nach ${hop.to_name}`}>
                  {hop.chosen
                    ? <ChosenLeg leg={hop.chosen} currency={summary.currency} travelers={summary.travelers} canEdit={canEdit} onEdit={() => open(legOf(hop.chosen!.id))} />
                    : <p class="notice"><Icon name="info" />Noch nichts gewählt. Such unten eine Möglichkeit aus.</p>}
                  {hop.options.length > 0 && (
                    <ul class="options" aria-label="Andere Möglichkeiten">
                      {hop.options.map((o) => <OtherLeg key={o.id} leg={o} chosen={hop.chosen} canEdit={canEdit} onChoose={() => run(`Gewählt: ${o.line || o.mode_label}`, () => api.chooseLeg(o.id))} onEdit={() => open(legOf(o.id))} />)}
                    </ul>
                  )}
                  {hop.nearby.length > 0 && (
                    <details class="ride-more">
                      <summary>{hop.nearby.length} {hop.nearby.length === 1 ? 'Idee liegt' : 'Ideen liegen'} am Weg</summary>
                      <ul class="nearby">
                        {hop.nearby.map((n) => <li><b>{n.name}</b><Facts items={[categoryLabel(n.category || 'other'), n.prio, `${n.distance_km} km neben der Strecke`, n.decision === 'Ja' && 'schon beschlossen']} /></li>)}
                      </ul>
                      <p class="note">Ein Zwischenstopp kostet etwa den doppelten Abstand als Umweg.</p>
                    </details>
                  )}
                  <div class="ride-tools">
                    <button type="button" class="btn quiet" aria-pressed={active} onClick={() => setSelected(active ? null : hop.hop)}>{active ? 'Nicht mehr hervorheben' : 'Auf der Karte'}</button>
                    {canEdit && <button type="button" class="btn quiet" onClick={() => open(undefined)}>Möglichkeit hinzufügen</button>}
                    {canEdit && summary.hops.length > 1 && (
                      <span class="ride-move">
                        <button type="button" class="icon-btn" aria-label={`${hop.from_name} nach ${hop.to_name} früher`} disabled={index === 0} onClick={() => run('Abschnitt verschoben', () => api.moveHop(trip.id, hop.hop, -1))}><Icon name="up" size={18} /></button>
                        <button type="button" class="icon-btn" aria-label={`${hop.from_name} nach ${hop.to_name} später`} disabled={index === summary.hops.length - 1} onClick={() => run('Abschnitt verschoben', () => api.moveHop(trip.id, hop.hop, 1))}><Icon name="down" size={18} /></button>
                      </span>
                    )}
                  </div>
                </li>
                <li class="stop"><h2>{hop.to_name}</h2></li>
              </>
            )
          })}
        </ol>
        <PassCard pass={summary.pass} />
      </div>
      <RouteMap places={data.places} summary={summary} selectedHop={selected} expanded={expanded} onExpand={setExpanded} />
      {dialog}
    </>
  )
}

// MARK: Adding and editing a leg

type Place = { name: string; latitude: number; longitude: number }

function PlaceField(props: { label: string; value: Place; near?: [number, number]; onChange: (p: Place) => void }) {
  const { value } = props
  const pick = (f: FoundPlace) => props.onChange({ name: f.name, latitude: f.latitude, longitude: f.longitude })
  return (
    <fieldset class="facet">
      <legend>{props.label}</legend>
      <Field label="Name"><input value={value.name} required maxLength={200} onInput={(e) => props.onChange({ ...value, name: (e.target as HTMLInputElement).value })} /></Field>
      <PlaceSearch near={props.near} label="Suchen (für die Position auf der Karte)" onPick={pick} />
      <p class="note">{value.latitude || value.longitude ? `Position gesetzt (${value.latitude.toFixed(3)}, ${value.longitude.toFixed(3)}).` : 'Ohne Position erscheint die Linie nicht auf der Karte.'}</p>
    </fieldset>
  )
}

function LegDialog(props: { data: TripData; editing: Editing; reload: () => Promise<void>; onClose: () => void }) {
  const notify = useNotify()
  const { trip } = props.data
  const { leg, hop, from, to } = props.editing
  const blank: Place = { name: '', latitude: 0, longitude: 0 }
  const [start, setStart] = useState<Place>(leg ? { name: leg.from_name, latitude: leg.from_latitude, longitude: leg.from_longitude } : from ?? blank)
  const [end, setEnd] = useState<Place>(leg ? { name: leg.to_name, latitude: leg.to_latitude, longitude: leg.to_longitude } : to ?? blank)
  const [mode, setMode] = useState(leg?.mode ?? 'shinkansen')
  const [line, setLine] = useState(leg?.line ?? '')
  const [hours, setHours] = useState(leg ? String(Math.floor(leg.duration_minutes / 60)) : '')
  const [minutes, setMinutes] = useState(leg ? String(leg.duration_minutes % 60) : '')
  const [price, setPrice] = useState(leg?.price ? String(leg.price) : '')
  const [currency, setCurrency] = useState(leg?.currency_code ?? (trip.country_code === 'JP' ? 'JPY' : trip.currency_code))
  const [departure, setDeparture] = useState(leg?.departure ?? '')
  const [arrival, setArrival] = useState(leg?.arrival ?? '')
  const [notes, setNotes] = useState(leg?.notes ?? '')
  const [source, setSource] = useState(leg?.source ?? '')
  const [sourceUrl, setSourceUrl] = useState(leg?.source_url ?? '')
  const [reference, setReference] = useState(leg?.reference ?? '')
  const [passOk, setPassOk] = useState(!!leg?.pass_ok)
  const [busy, setBusy] = useState(false)
  const near = biasOf(props.data)
  const text = (set: (v: string) => void) => (e: Event) => set((e.target as HTMLInputElement | HTMLTextAreaElement).value)

  const save = async (event: Event) => {
    event.preventDefault()
    setBusy(true)
    try {
      const body: Record<string, unknown> = {
        from_name: start.name, to_name: end.name, mode, line, duration_minutes: Math.max(0, (Number(hours) || 0) * 60 + (Number(minutes) || 0)),
        price: Math.max(0, Number(price.replace(',', '.')) || 0), currency_code: currency.toUpperCase(), departure: departure || null, arrival: arrival || null,
        notes, source, source_url: sourceUrl, reference, pass_ok: passOk,
        ...(start.latitude || start.longitude ? { from_latitude: start.latitude, from_longitude: start.longitude } : {}),
        ...(end.latitude || end.longitude ? { to_latitude: end.latitude, to_longitude: end.longitude } : {}),
      }
      if (leg) await api.patch('leg', leg.id, body)
      else await api.createItem(trip.id, 'leg', { ...body, ...(hop ? { hop } : {}) })
      await props.reload(); props.onClose()
    } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }
  const remove = async () => {
    setBusy(true)
    try { await api.deleteItem('leg', leg!.id); await props.reload(); props.onClose() } catch (error) { notify(messageOf(error), true); setBusy(false) }
  }

  return (
    <Modal title={leg ? 'Etappe bearbeiten' : hop ? 'Weitere Option' : 'Neuer Abschnitt'} onClose={props.onClose}>
      <form onSubmit={save}>
        <PlaceField label="Von" value={start} near={near} onChange={setStart} />
        <PlaceField label="Nach" value={end} near={near} onChange={setEnd} />
        <div class="two">
          <Field label="Verkehrsmittel"><select value={mode} onChange={(e) => setMode((e.target as HTMLSelectElement).value)}>{MODES.map((m) => <option value={m.id}>{m.label}</option>)}</select></Field>
          <Field label="Linie / Zug"><input value={line} onInput={text(setLine)} placeholder="z. B. Nozomi" maxLength={200} /></Field>
        </div>
        <div class="two">
          <Field label="Dauer (Std.)"><input inputMode="numeric" value={hours} onInput={text(setHours)} /></Field>
          <Field label="Dauer (Min.)"><input inputMode="numeric" value={minutes} onInput={text(setMinutes)} /></Field>
        </div>
        <div class="two">
          <Field label="Preis pro Person"><input inputMode="decimal" value={price} onInput={text(setPrice)} /></Field>
          <Field label="Währung"><input value={currency} onInput={text(setCurrency)} maxLength={3} required /></Field>
        </div>
        <div class="two">
          <Field label="Abfahrt (optional)"><input type="datetime-local" value={departure} onInput={text(setDeparture)} /></Field>
          <Field label="Ankunft (optional)"><input type="datetime-local" value={arrival} onInput={text(setArrival)} /></Field>
        </div>
        <Field label="Notizen" hint="Zum Beispiel Reservierung, JR Pass, Umstiege, Gepäck."><textarea rows={3} value={notes} onInput={text(setNotes)} /></Field>
        <div class="two">
          <Field label="Quelle und Stand"><input value={source} onInput={text(setSource)} placeholder="z. B. JR Central, Okt. 2026" maxLength={300} /></Field>
          <Field label="Link zur Quelle"><input type="url" value={sourceUrl} onInput={text(setSourceUrl)} placeholder="https://…" /></Field>
        </div>
        <label class="check"><input type="checkbox" checked={passOk} onChange={(e) => setPassOk((e.target as HTMLInputElement).checked)} />Vom JR Pass gedeckt (Nozomi und Mizuho sind es nicht)</label>
        <Field label="Buchungsreferenz"><input value={reference} onInput={text(setReference)} maxLength={100} /></Field>
        <div class="actions">
          <button class="btn" type="submit" disabled={busy}>{leg ? 'Speichern' : 'Hinzufügen'}</button>
          <button class="btn quiet" type="button" onClick={props.onClose}>Abbrechen</button>
          {leg && <ConfirmButton label="Löschen" onConfirm={remove} disabled={busy} />}
        </div>
      </form>
    </Modal>
  )
}
