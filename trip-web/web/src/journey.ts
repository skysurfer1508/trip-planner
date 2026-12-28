import type { Place, Stay, Trip, TripData } from './types'

/** The trip as a line with stations: which place on which date, what is still open, and which festivals the family would catch.
 * Pure functions on local dates ("2027-07-19"), so they can be tested without a browser. */

const DAY = 86400000
const utc = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) }

export const addDays = (iso: string, n: number) => new Date(utc(iso) + n * DAY).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY)

/** Today in this browser's own calendar (not UTC, which is a day off around midnight). */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

// MARK: Stations

/** Line colours, told apart by hue and by lightness. A station keeps its colour on every screen. */
export const LINE_COLORS = ['#0f7b6c', '#d8402a', '#2b56a6', '#e39a00', '#8c3f86', '#0093b8', '#8a5a3b', '#d4527c', '#5c7a1f'] as const
export const lineColor = (index: number) => LINE_COLORS[index % LINE_COLORS.length]

export interface Station {
  id: string
  name: string
  nights: number
  arrive: string
  leave: string
  color: string
  notes: string
}

export function stationsOf(trip: Pick<Trip, 'start_date'>, stays: Stay[]): Station[] {
  let cursor = trip.start_date.slice(0, 10)
  return [...stays].sort((a, b) => a.sort_order - b.sort_order).map((stay, index) => {
    const nights = Math.max(0, stay.nights || 0)
    const arrive = cursor
    cursor = addDays(cursor, nights)
    return { id: stay.id, name: stay.name, nights, arrive, leave: cursor, color: lineColor(index), notes: stay.notes }
  })
}

/** Where the family sleeps in the night that starts on this date. */
export const stationAt = (stations: Station[], date: string): Station | null => stations.find((s) => s.arrive <= date && date < s.leave) ?? null

/** Everywhere they are on this date: on a travel day that is both the place they leave and the one they reach. */
export const stationsOn = (stations: Station[], date: string): Station[] => stations.filter((s) => s.arrive <= date && date <= s.leave)

export const samePlace = (a: string, b: string): boolean => {
  const x = a.trim().toLowerCase(), y = b.trim().toLowerCase()
  return x !== '' && y !== '' && (x.includes(y) || y.includes(x))
}

/** What the sign on the platform says. Only for places whose name is certain; everything else shows no characters. */
const JAPANESE: Record<string, string> = {
  tokyo: '東京', kyoto: '京都', osaka: '大阪', hiroshima: '広島', nara: '奈良', kobe: '神戸', himeji: '姫路', nikko: '日光', kamakura: '鎌倉', hakone: '箱根',
  uji: '宇治', yokohama: '横浜', nagoya: '名古屋', kanazawa: '金沢', takayama: '高山', sapporo: '札幌', fukuoka: '福岡', nagasaki: '長崎', kawaguchiko: '河口湖',
  miyajima: '宮島', matsumoto: '松本', nagano: '長野', sendai: '仙台', okayama: '岡山', shinjuku: '新宿',
}
export function localName(name: string, country: string | undefined): string {
  if (country !== 'JP') return ''
  return JAPANESE[name.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')] ?? ''
}

// MARK: Time

export type Countdown = { state: 'before'; days: number } | { state: 'during'; day: number; of: number } | { state: 'after'; days: number }

export function countdown(trip: Pick<Trip, 'start_date' | 'end_date'>, now: string): Countdown {
  if (now < trip.start_date.slice(0, 10)) return { state: 'before', days: daysBetween(now, trip.start_date) }
  if (now > trip.end_date.slice(0, 10)) return { state: 'after', days: daysBetween(trip.end_date, now) }
  return { state: 'during', day: daysBetween(trip.start_date, now) + 1, of: daysBetween(trip.start_date, trip.end_date) + 1 }
}

export function countdownText(c: Countdown): string {
  if (c.state === 'before') return c.days === 1 ? 'Morgen geht es los' : `Noch ${c.days} Tage`
  if (c.state === 'during') return `Tag ${c.day} von ${c.of}`
  if (c.days === 1) return 'Gestern zu Ende'
  return c.days < 60 ? `Vor ${c.days} Tagen` : `Vor ${Math.round(c.days / 30)} Monaten`
}

/** Whole weeks, Monday to Sunday, that cover the trip. */
export function weeksOf(start: string, end: string): string[][] {
  const weekday = (new Date(utc(start)).getUTCDay() + 6) % 7
  const weeks: string[][] = []
  for (let monday = addDays(start, -weekday); monday <= end.slice(0, 10); monday = addDays(monday, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)))
  return weeks
}

// MARK: Festivals

const MONTHS = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']

/** The dates written in a German sentence: "am 14.–16. und 21.–23. Juli" gives six dates. The year comes from the trip. */
export function datesIn(text: string, year: number): string[] {
  const found = new Set<string>()
  const day = String.raw`\d{1,2}\.(?:\s*(?:[–-]|bis)\s*\d{1,2}\.)?`
  const pattern = new RegExp(String.raw`(?<!\d)(${day}(?:\s*(?:,|/|und)\s*${day})*)\s*(${MONTHS.join('|')})`, 'gi')
  for (const match of text.matchAll(pattern)) {
    const month = MONTHS.indexOf(match[2].toLowerCase()) + 1
    for (const range of match[1].matchAll(/(\d{1,2})\.(?:\s*(?:[–-]|bis)\s*(\d{1,2})\.)?/g)) {
      const from = Number(range[1]), to = Number(range[2] ?? range[1])
      for (let d = from; d <= Math.min(to, 31); d++) {
        const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        if (d >= 1 && addDays(iso, 0) === iso) found.add(iso)
      }
    }
  }
  return [...found].sort()
}

export interface Festival {
  place: Place
  /** Its dates that fall into the trip. */
  dates: string[]
  /** The dates on which the family is in that town, going by the schedule. */
  caught: string[]
  /** Where they are instead on the first date. */
  instead: string
}

export function festivals(data: Pick<TripData, 'trip' | 'places' | 'stays'>): Festival[] {
  const { trip } = data
  const stations = stationsOf(trip, data.stays)
  return data.places.filter((p) => p.category === 'event' && p.decision !== 'Nein').flatMap((place) => {
    const dates = datesIn(`${place.description} ${place.notes}`, Number(trip.start_date.slice(0, 4))).filter((d) => d >= trip.start_date.slice(0, 10) && d <= trip.end_date.slice(0, 10))
    if (dates.length === 0) return []
    const caught = dates.filter((d) => stationsOn(stations, d).some((s) => samePlace(s.name, place.region)))
    return [{ place, dates, caught, instead: stationAt(stations, dates[0])?.name ?? '' }]
  }).sort((a, b) => a.dates[0].localeCompare(b.dates[0]))
}

// MARK: What is still open

export type PointTarget = 'decide' | 'decisions' | 'timeline' | 'route' | 'ideas' | 'plan' | 'bookings' | 'packing' | 'edit'
export interface OpenPoint { id: string; title: string; text: string; action: string; target: PointTarget }

export const undecided = (places: Place[]) => places.filter((p) => p.decision === 'Offen' && p.prio !== 'Flughafen')
const names = (list: string[], max = 3) => list.slice(0, max).join(', ') + (list.length > max ? ` und ${list.length - max} weitere` : '')

/** The next steps, most useful first. Nothing is stored: each point disappears by itself once it is done. */
export function openPoints(data: TripData, now: string): OpenPoint[] {
  const { trip } = data
  if (countdown(trip, now).state === 'after') return []
  const points: OpenPoint[] = []
  const stations = stationsOf(trip, data.stays)
  const waiting = undecided(data.places)
  if (data.places.length === 0 && trip.phase === 'planning') points.push({ id: 'collect', title: 'Ideen sammeln', text: 'Noch steht kein Ort auf der Liste.', action: 'Ideen öffnen', target: 'ideas' })
  if (waiting.length > 0) points.push({ id: 'decide', title: `${waiting.length} ${waiting.length === 1 ? 'Idee wartet' : 'Ideen warten'} auf ein Ja oder Nein`, text: names(waiting.filter((p) => p.prio === 'Muss').concat(waiting.filter((p) => p.prio !== 'Muss')).map((p) => p.name)), action: 'Durchgehen', target: 'decide' })

  const missed = festivals(data).filter((f) => f.caught.length === 0)
  if (missed.length > 0 && stations.length > 0) points.push({ id: 'festivals', title: missed.length === 1 ? `${missed[0].place.name} passt nicht in den Zeitplan` : `${missed.length} Feste passen nicht in den Zeitplan`, text: `${names(missed.map((f) => f.place.name))}: Ihr seid dann in einer anderen Stadt.`, action: 'Im Zeitplan ansehen', target: 'timeline' })

  const questions = data.decisions.filter((d) => d.kind === 'open')
  if (questions.length > 0) points.push({ id: 'questions', title: `${questions.length} offene ${questions.length === 1 ? 'Frage' : 'Fragen'}`, text: names(questions.map((q) => q.title)), action: 'Entscheiden', target: 'decisions' })

  const available = daysBetween(trip.start_date, trip.end_date), planned = stations.reduce((sum, s) => sum + s.nights, 0)
  if (stations.length === 0 && trip.phase === 'planning') points.push({ id: 'nights', title: 'Nächte verteilen', text: `${available} Nächte sind noch nicht auf Orte verteilt.`, action: 'Zeitplan öffnen', target: 'timeline' })
  else if (stations.length > 0 && planned !== available) points.push({ id: 'nights', title: planned < available ? `${available - planned} ${available - planned === 1 ? 'Nacht ist' : 'Nächte sind'} noch frei` : `${planned - available} ${planned - available === 1 ? 'Nacht' : 'Nächte'} zu viel`, text: `${planned} von ${available} Nächten sind verplant.`, action: 'Zeitplan öffnen', target: 'timeline' })

  const hops = new Map<number, { label: string; chosen: boolean }>()
  for (const leg of data.legs) { const hop = hops.get(leg.hop); hops.set(leg.hop, { label: `${leg.from_name} nach ${leg.to_name}`, chosen: (hop?.chosen ?? false) || leg.status !== 'option' }) }
  const open = [...hops.values()].filter((h) => !h.chosen)
  if (open.length > 0) points.push({ id: 'route', title: open.length === 1 ? 'Eine Fahrt ist noch nicht gewählt' : `${open.length} Fahrten sind noch nicht gewählt`, text: names(open.map((h) => h.label)), action: 'Route öffnen', target: 'route' })

  if (trip.travelers <= 1 && (data.members.length > 1 || data.legs.length > 0)) points.push({ id: 'travelers', title: 'Für wie viele Personen plant ihr?', text: 'Eingestellt ist 1 Person. Danach richten sich alle Fahrpreise.', action: 'Anpassen', target: 'edit' })

  if (trip.phase === 'building') {
    if (!data.bookings.some((b) => b.kind_raw === 'hotel')) points.push({ id: 'hotel', title: 'Noch keine Unterkunft eingetragen', text: 'Das Hotel ist der Startpunkt für jeden Tag.', action: 'Buchungen öffnen', target: 'bookings' })
    const empty = data.days.filter((d) => !data.stops.some((s) => s.day_id === d.id)).length
    if (empty > 0) points.push({ id: 'days', title: `${empty} ${empty === 1 ? 'Tag ist' : 'Tage sind'} noch leer`, text: 'Leg Stopps aus euren Ideen darauf.', action: 'Plan öffnen', target: 'plan' })
    const left = data.checklist.filter((c) => !c.is_done).length
    const c = countdown(trip, now)
    if (left > 0 && c.state === 'before' && c.days <= 14) points.push({ id: 'packing', title: `Noch ${left} ${left === 1 ? 'Sache' : 'Sachen'} zu packen`, text: `Abreise in ${c.days} ${c.days === 1 ? 'Tag' : 'Tagen'}.`, action: 'Packliste öffnen', target: 'packing' })
  }
  return points
}
