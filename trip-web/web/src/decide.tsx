import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { api } from './api'
import { categoryLabel } from './categories'
import { mapsUrl } from './format'
import { Icon } from './icons'
import { samePlace, stationsOf, undecided } from './journey'
import { PlacePhoto, shotOf, versionOf } from './photo'
import type { Place, Verdict } from './types'
import { Facts, messageOf, useNotify } from './ui'
import type { ViewProps } from './views'

const PRIO_ORDER = ['Muss', 'Gerne', 'Falls Zeit']

/** Goes through the undecided ideas one by one: a big picture, the facts, and Ja or Nein. Works with buttons, arrow keys and by swiping. */
export function Decide({ data, reload, mutate, onClose }: ViewProps & { onClose: () => void }) {
  const notify = useNotify()
  // The pile is fixed at the start, so that a decision (or a change by someone else) does not shuffle the cards underneath.
  const pile = useMemo(() => {
    const stations = stationsOf(data.trip, data.stays)
    const stop = (p: Place) => { const i = stations.findIndex((s) => samePlace(s.name, p.region)); return i < 0 ? stations.length : i }
    return undecided(data.places).sort((a, b) => stop(a) - stop(b) || a.region.localeCompare(b.region, 'de') || PRIO_ORDER.indexOf(a.prio) - PRIO_ORDER.indexOf(b.prio) || a.sort_order - b.sort_order).map((p) => p.id)
  }, [])
  const [at, setAt] = useState(0)
  const [made, setMade] = useState<Record<string, Verdict>>({})
  const [offset, setOffset] = useState(0)
  const start = useRef<{ x: number; y: number } | null>(null)
  const saving = useRef<Promise<unknown>>(Promise.resolve())

  const byId = new Map(data.places.map((p) => [p.id, p]))
  const place = byId.get(pile[at])
  const next = byId.get(pile[at + 1])
  useEffect(() => { if (next) void shotOf(next.id, versionOf(next), true) }, [next?.id])
  // An idea that was deleted meanwhile is skipped.
  useEffect(() => { if (at < pile.length && !place) setAt(at + 1) }, [at, place])

  const save = (id: string, decision: Verdict) => {
    mutate((d) => ({ ...d, places: d.places.map((p) => (p.id === id ? { ...p, decision } : p)) }))
    // One after the other, so that a quick "back" cannot overtake the decision it takes back.
    saving.current = saving.current.then(() => api.patch('place', id, { decision })).catch(async (error) => { notify(messageOf(error), true); await reload() })
  }
  const decide = (decision: Verdict) => {
    if (!place) return
    if (decision !== 'Offen') save(place.id, decision)
    setMade({ ...made, [place.id]: decision }); setAt(at + 1); setOffset(0)
  }
  const back = () => {
    if (at === 0) return
    const id = pile[at - 1]
    if (made[id] && made[id] !== 'Offen') save(id, 'Offen')
    setMade(Object.fromEntries(Object.entries(made).filter(([key]) => key !== id))); setAt(at - 1)
  }
  const close = async () => { await saving.current; await reload(); onClose() }

  // Before the next key can arrive, so that quick presses never act on the idea before.
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const run = ({ ArrowRight: () => decide('Ja'), j: () => decide('Ja'), ArrowLeft: () => decide('Nein'), n: () => decide('Nein'), ArrowDown: () => decide('Offen'), ArrowUp: back, Backspace: back, Escape: () => void close() } as Record<string, () => void>)[e.key]
      if (run) { e.preventDefault(); run() }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  const count = (v: Verdict) => Object.values(made).filter((x) => x === v).length
  const swipe = {
    onPointerDown: (e: PointerEvent) => { if (e.pointerType !== 'mouse' && !(e.target as Element).closest('a, button')) start.current = { x: e.clientX, y: e.clientY } },
    onPointerMove: (e: PointerEvent) => { if (start.current) setOffset(e.clientX - start.current.x) },
    onPointerUp: () => { if (!start.current) return; start.current = null; if (offset > 110) decide('Ja'); else if (offset < -110) decide('Nein'); else setOffset(0) },
    onPointerCancel: () => { start.current = null; setOffset(0) },
  }

  return (
    <div class="decide">
      <header class="decide-head">
        <button type="button" class="icon-btn" aria-label="Schliessen" onClick={close}><Icon name="close" /></button>
        <div class="decide-progress" role="status">
          <span>{Math.min(at + (place ? 1 : 0), pile.length)} von {pile.length}</span>
          <div class="meter"><span style={{ width: `${pile.length ? (at / pile.length) * 100 : 100}%` }} /></div>
        </div>
        <button type="button" class="btn quiet" disabled={at === 0} onClick={back}><Icon name="undo" size={18} />Zurück</button>
      </header>

      {place ? (
        <>
          <article key={place.id} class="decide-card" style={{ transform: offset ? `translateX(${offset}px) rotate(${offset / 40}deg)` : undefined }} {...swipe}>
            <PlacePhoto place={place} large credit="long">
              {offset > 40 && <span class="verdict-hint yes">Ja</span>}
              {offset < -40 && <span class="verdict-hint no">Nein</span>}
            </PlacePhoto>
            <div class="decide-text">
              <h1>{place.name}</h1>
              <Facts items={[place.region, categoryLabel(place.category || 'other'), place.duration, place.prio]} />
              {place.description && <p>{place.description}</p>}
              {place.heat && <p><b>Sommerhitze:</b> {place.heat}</p>}
              {place.for_whom && <p><b>Für wen:</b> {place.for_whom}</p>}
              {place.notes && <p class="note">{place.notes}</p>}
              <a href={mapsUrl({ name: place.name, latitude: place.has_coordinate ? place.latitude : undefined, longitude: place.has_coordinate ? place.longitude : undefined })} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={18} />In Google Maps ansehen</a>
            </div>
          </article>
          <footer class="decide-actions">
            <button type="button" class="verdict-btn no" onClick={() => decide('Nein')}><Icon name="close" size={26} />Nein</button>
            <button type="button" class="verdict-btn later" onClick={() => decide('Offen')}>Später</button>
            <button type="button" class="verdict-btn yes" onClick={() => decide('Ja')}><Icon name="check" size={26} />Ja</button>
          </footer>
          <p class="decide-keys note">Tastatur: Pfeil rechts für Ja, links für Nein, runter für Später, rauf für Zurück.</p>
        </>
      ) : (
        <div class="decide-done">
          <h1>{pile.length === 0 ? 'Alles entschieden' : 'Durch!'}</h1>
          <p>{pile.length === 0 ? 'Es gibt keine Idee mehr, die auf ein Ja oder Nein wartet.' : `${count('Ja')} Mal Ja, ${count('Nein')} Mal Nein, ${count('Offen')} für später.`}</p>
          <button type="button" class="btn" onClick={close}>Zu den Ideen</button>
        </div>
      )}
    </div>
  )
}
