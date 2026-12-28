import { ago, changeText, dayLabel, shortDate, timeLabel } from './format'
import { countdown, countdownText, openPoints, stationsOf, today, type OpenPoint } from './journey'
import { LineDiagram } from './line'
import { Mosaic, PlacePhoto } from './photo'
import type { TripData } from './types'
import { Icon } from './icons'
import { Facts } from './ui'

export const dateRange = (start: string, end: string) => `${shortDate(start)} bis ${shortDate(end)} ${end.slice(0, 4)}`

/** Which places make the cover (the same choice as `trip_cards` on the server): the best of every region first, so it does not show one corner twice. */
export function coverOf(data: TripData): string[] {
  const turns = new Map<string, number>()
  return data.places.filter((p) => p.decision !== 'Nein' && p.prio !== 'Flughafen')
    .sort((a, b) => Number(b.prio === 'Muss') - Number(a.prio === 'Muss') || Number(b.decision === 'Ja') - Number(a.decision === 'Ja') || a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    .map((p) => { const turn = turns.get(p.region) ?? 0; turns.set(p.region, turn + 1); return { id: p.id, turn } })
    .sort((a, b) => a.turn - b.turn).slice(0, 8).map((p) => p.id)
}

export function Overview(props: { data: TripData; canEdit: boolean; onOpen: (target: OpenPoint['target']) => void }) {
  const { data, onOpen } = props
  const { trip } = data
  const now = today()
  const count = countdown(trip, now)
  const stations = stationsOf(trip, data.stays)
  const points = openPoints(data, now)
  const musts = data.places.filter((p) => p.prio === 'Muss' && p.decision !== 'Nein')
  const cover = coverOf(data)
  const planned = data.stops.filter((s) => data.days.some((d) => d.id === s.day_id))
  const todayPlan = count.state === 'during' ? data.days.find((d) => d.date === now) : undefined
  const todayStops = todayPlan ? data.stops.filter((s) => s.day_id === todayPlan.id).sort((a, b) => a.sort_order - b.sort_order) : []
  const news = data.log.filter((entry) => entry.via !== 'app').slice(0, 5)

  return (
    <div class="overview">
      <header class={`hero${cover.length ? '' : ' plain'}`}>
        <div class="hero-text">
          <h1>{trip.name}</h1>
          <p class="hero-dates">{dateRange(trip.start_date, trip.end_date)}</p>
          <p class="hero-count">{countdownText(count)}</p>
        </div>
        <Mosaic ids={cover} count={3} />
      </header>

      {stations.length > 0 && (
        <section class="hero-line" aria-label="Die Reise im Überblick">
          <LineDiagram stations={stations} end={trip.end_date} onPick={() => onOpen('timeline')} />
        </section>
      )}

      <div class="overview-body">
        {todayPlan && (
          <section class="block" aria-labelledby="today">
            <div class="block-head"><h2 id="today">Heute, {dayLabel(now)}</h2><button type="button" class="btn secondary" onClick={() => onOpen('plan')}>Ganzer Plan</button></div>
            {todayStops.length === 0 && <p class="note">Für heute ist nichts geplant.</p>}
            <ul class="plain-list">{todayStops.map((s) => <li class={s.is_done ? 'done' : ''}><span class="time">{s.planned_time ? timeLabel(s.planned_time) : ''}</span><b class="title">{s.name}</b></li>)}</ul>
          </section>
        )}

        {count.state !== 'after' ? (
          <section class="block" aria-labelledby="open">
            <h2 id="open">{points.length ? 'Als Nächstes' : 'Nichts mehr offen'}</h2>
            {points.length === 0 && <p class="note">Alle Ideen sind entschieden, der Zeitplan geht auf und die Fahrten sind gewählt.</p>}
            <ul class="points">
              {points.map((p) => (
                <li>
                  <div><b>{p.title}</b><p>{p.text}</p></div>
                  {(props.canEdit || !['decide', 'edit'].includes(p.target)) && <button type="button" class={`btn ${p.target === 'decide' ? '' : 'secondary'}`} onClick={() => onOpen(p.target)}>{p.action}</button>}
                </li>
              ))}
            </ul>
          </section>
        ) : planned.length > 0 && (
          <section class="block" aria-labelledby="recap">
            <div class="block-head"><h2 id="recap">So war es</h2><button type="button" class="btn secondary" onClick={() => onOpen('plan')}>Ganzer Plan</button></div>
            <p class="recap">{planned.filter((s) => s.is_done).length} von {planned.length} Stopps besucht, an {new Set(planned.map((s) => s.day_id)).size} Tagen.</p>
            <ul class="recap-days">
              {data.days.map((day) => {
                const stops = planned.filter((s) => s.day_id === day.id).sort((a, b) => a.sort_order - b.sort_order)
                return stops.length > 0 && <li><b>{dayLabel(day.date)}</b><p>{stops.filter((s) => s.is_done || !stops.some((x) => x.is_done)).map((s) => s.name).join(', ')}</p></li>
              })}
            </ul>
          </section>
        )}

        {news.length > 0 && (
          <section class="block" aria-labelledby="news">
            <h2 id="news">Zuletzt geändert</h2>
            <ul class="news">{news.map((entry) => <li><span>{changeText(entry.summary)}</span><Facts items={[entry.actor, entry.via === 'claude' && 'mit Claude', ago(entry.created_at)]} /></li>)}</ul>
          </section>
        )}
      </div>

      {musts.length > 0 && (
        <section class="musts" aria-labelledby="musts">
          <div class="block-head"><h2 id="musts">Das wollt ihr unbedingt</h2><button type="button" class="btn secondary" onClick={() => onOpen('ideas')}>Alle Ideen</button></div>
          <ul class="strip">
            {musts.map((p) => (
              <li>
                <PlacePhoto place={p}>{p.decision === 'Ja' && <span class="stamp"><Icon name="check" size={16} />Ja</span>}</PlacePhoto>
                <b>{p.name}</b>
                <Facts items={[p.region, p.duration]} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
