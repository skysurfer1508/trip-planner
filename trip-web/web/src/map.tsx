import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import type { ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { categoryColor, categoryLabel } from './categories'
import { Icon } from './icons'
import type { Place, Prio } from './types'

export type ColorBy = 'prio' | 'category'
export const PRIO_COLOR: Record<Prio, string> = { Muss: '#d8402a', Gerne: '#e39a00', 'Falls Zeit': '#2b6cc4', Flughafen: '#6b7b75' }

export const colorOf = (p: Place, by: ColorBy) => (by === 'prio' ? PRIO_COLOR[p.prio] : categoryColor(p.category || 'other'))

/** The legend for what is on the map right now: only values that occur. */
export function Legend(props: { places: Place[]; by: ColorBy }) {
  const entries = props.by === 'prio'
    ? (Object.keys(PRIO_COLOR) as Prio[]).filter((p) => props.places.some((x) => x.prio === p)).map((p) => [p, PRIO_COLOR[p]] as const)
    : [...new Set(props.places.map((p) => p.category || 'other'))].map((c) => [categoryLabel(c), categoryColor(c)] as const)
  return <div class="legends">{entries.map(([label, color]) => <span class="legend"><i style={{ background: color }} />{label}</span>)}</div>
}

/** Leaflet puts a text tooltip into the page as HTML. Names are typed by people (and Claude), so they go in as an element that only holds text. */
export function label(text: string): HTMLElement {
  const element = document.createElement('span')
  element.textContent = text
  return element
}

/** The Leaflet map in a box: OpenStreetMap tiles, mouse wheel zoom, and it learns when its box changes size (large view, rotating the phone).
 * `onShown` runs when the box gets a size after being hidden, because a map cannot frame anything while it has none. */
export function useLeafletMap(onShown?: () => void) {
  const element = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const shown = useRef(onShown)
  shown.current = onShown
  useEffect(() => {
    const created = L.map(element.current!, { scrollWheelZoom: true, zoomSnap: 0.5, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, zoomControl: false }).setView([36.2, 138.2], 5)
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Hineinzoomen', zoomOutTitle: 'Herauszoomen' }).addTo(created)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(created)
    created.attributionControl.setPrefix(false)
    layer.current = L.layerGroup().addTo(created)
    map.current = created
    let hadSize = element.current!.clientWidth > 0
    const observer = new ResizeObserver(() => {
      created.invalidateSize({ animate: false })
      const hasSize = (element.current?.clientWidth ?? 0) > 0
      if (hasSize && !hadSize) shown.current?.()
      hadSize = hasSize
    })
    observer.observe(element.current!)
    return () => { observer.disconnect(); created.remove(); map.current = null }
  }, [])
  return { element, map, layer }
}

/** The map box with its buttons. On a wide screen it stands next to the list; "Vergrössern" opens it over the whole page (Escape closes it again).
 * `onDemand` keeps it out of the way on a phone until the large view is opened. */
export function MapFrame(props: { element: preact.RefObject<HTMLDivElement>; label: string; expanded: boolean; onExpand: (expanded: boolean) => void;
  onFit: () => void; fitLabel?: string; onDemand?: boolean; children?: ComponentChildren }) {
  useEffect(() => {
    if (!props.expanded) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') props.onExpand(false) }
    document.addEventListener('keydown', close)
    document.body.classList.add('map-open')
    return () => { document.removeEventListener('keydown', close); document.body.classList.remove('map-open') }
  }, [props.expanded])
  const fit = props.fitLabel ?? 'Alle zeigen', size = props.expanded ? 'Karte schliessen' : 'Karte vergrössern'
  return (
    <>
      <div class={`mapwrap${props.expanded ? ' expanded' : ''}${props.onDemand ? ' on-demand' : ''}`}>
        <div ref={props.element} class="map" role="region" aria-label={props.label} />
        <div class="map-tools">
          <button type="button" class="icon-btn float" aria-label={fit} title={fit} onClick={props.onFit}><Icon name="fit" /></button>
          <button type="button" class="icon-btn float" aria-label={size} title={size} aria-pressed={props.expanded} onClick={() => props.onExpand(!props.expanded)}><Icon name={props.expanded ? 'close' : 'expand'} /></button>
        </div>
        {props.children}
      </div>
      {props.onDemand && !props.expanded && <button type="button" class="map-fab" onClick={() => props.onExpand(true)}><Icon name="map" size={18} />Karte</button>}
    </>
  )
}

/** The map of the ideas: coloured by priority or category; a place picked on the map is handed to the parent. */
export function IdeasMap(props: {
  places: Place[]
  colorBy: ColorBy
  focused: string | null
  hovered: string | null
  fitKey: string
  expanded: boolean
  onExpand: (expanded: boolean) => void
  onPick: (id: string) => void
  children?: ComponentChildren
}) {
  const latest = useRef(props)
  latest.current = props
  const { element, map, layer } = useLeafletMap(() => fit(latest.current.places))
  const fitted = useRef('')
  const markers = useRef(new Map<string, L.CircleMarker>())

  const fit = (places: Place[]) => {
    const shown = places.filter((p) => p.has_coordinate)
    if (!map.current || shown.length === 0) return
    // Far-away airports would shrink the real destinations to a dot, so frame the places first.
    const framed = shown.filter((p) => p.prio !== 'Flughafen')
    map.current.fitBounds(L.latLngBounds((framed.length ? framed : shown).map((p) => [p.latitude, p.longitude] as [number, number])), { padding: [40, 40], maxZoom: 14, animate: false })
  }

  useEffect(() => {
    if (!map.current || !layer.current) return
    layer.current.clearLayers()
    markers.current.clear()
    for (const place of props.places.filter((p) => p.has_coordinate)) {
      const selected = place.id === props.focused
      const marker = L.circleMarker([place.latitude, place.longitude], {
        radius: selected ? 13 : 8, color: selected ? '#0d3b33' : '#fff', weight: selected ? 4 : 2,
        fillColor: colorOf(place, props.colorBy), fillOpacity: place.decision === 'Nein' ? 0.4 : 1,
      }).addTo(layer.current).bindTooltip(label(place.name)).on('click', () => latest.current.onPick(place.id))
      markers.current.set(place.id, marker)
    }
    if (fitted.current !== props.fitKey) { fit(props.places); fitted.current = props.fitKey }
  }, [props.places, props.focused, props.colorBy, props.fitKey])

  // Pointing at a card shows where it is, without moving the map.
  useEffect(() => {
    const marker = props.hovered ? markers.current.get(props.hovered) : undefined
    if (!marker || props.hovered === props.focused) return
    marker.setRadius(13).bringToFront().openTooltip()
    return () => { marker.setRadius(8).closeTooltip() }
  }, [props.hovered])

  useEffect(() => {
    const place = props.places.find((p) => p.id === props.focused)
    if (place?.has_coordinate && map.current) map.current.setView([place.latitude, place.longitude], Math.max(map.current.getZoom(), 11), { animate: false })
  }, [props.focused])

  return <MapFrame element={element} label="Karte der Ideen" onDemand expanded={props.expanded} onExpand={props.onExpand} onFit={() => fit(props.places)}>{props.children}</MapFrame>
}
