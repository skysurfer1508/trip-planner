import { describe, expect, it } from 'vitest'
import { addDays, countdown, countdownText, datesIn, daysBetween, festivals, localName, openPoints, stationAt, stationsOf, stationsOn, today, weeksOf } from './journey'
import type { Place, Stay, Trip, TripData } from './types'

const trip = { start_date: '2027-07-19', end_date: '2027-08-08', phase: 'planning', travelers: 4, country_code: 'JP' } as Trip
const stay = (name: string, nights: number, sort_order: number) => ({ id: name, name, nights, sort_order, notes: '' }) as Stay
const stays = [stay('Kyoto', 5, 2), stay('Tokyo', 8, 1), stay('Hiroshima', 2, 3), stay('Osaka', 5, 4)]
const place = (over: Partial<Place>) => ({ id: over.name, name: 'x', region: '', category: 'event', description: '', notes: '', decision: 'Offen', prio: 'Gerne', ...over }) as Place
const data = (over: Partial<TripData>) => ({ trip, stays, places: [], decisions: [], legs: [], members: [], bookings: [], days: [], stops: [], checklist: [], ...over }) as unknown as TripData

describe('dates', () => {
  it('adds days over month and daylight-saving borders', () => {
    expect(addDays('2027-07-31', 1)).toBe('2027-08-01')
    expect(addDays('2027-03-27', 2)).toBe('2027-03-29')
    expect(daysBetween('2026-12-28', '2027-07-19')).toBe(203)
  })
  it('takes today from the local calendar', () => expect(today(new Date(2026, 11, 8, 0, 5))).toBe('2026-12-08'))
  it('counts down, through and back', () => {
    expect(countdownText(countdown(trip, '2026-12-28'))).toBe('Noch 203 Tage')
    expect(countdownText(countdown(trip, '2027-07-18'))).toBe('Morgen geht es los')
    expect(countdownText(countdown(trip, '2027-07-19'))).toBe('Tag 1 von 21')
    expect(countdownText(countdown(trip, '2027-08-08'))).toBe('Tag 21 von 21')
    expect(countdownText(countdown(trip, '2027-08-10'))).toBe('Vor 2 Tagen')
  })
  it('covers the trip with whole weeks from Monday', () => {
    const weeks = weeksOf('2027-07-19', '2027-08-08')
    expect(weeks).toHaveLength(3)
    expect(weeks[0][0]).toBe('2027-07-19')
    expect(weeksOf('2026-10-14', '2026-10-18')[0]).toEqual(['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18'])
  })
})

describe('stations', () => {
  const stations = stationsOf(trip, stays)
  it('puts the stays in order and gives each its dates', () => {
    expect(stations.map((s) => [s.name, s.arrive, s.leave])).toEqual([['Tokyo', '2027-07-19', '2027-07-27'], ['Kyoto', '2027-07-27', '2027-08-01'], ['Hiroshima', '2027-08-01', '2027-08-03'], ['Osaka', '2027-08-03', '2027-08-08']])
  })
  it('knows both towns on a travel day but only one for the night', () => {
    expect(stationsOn(stations, '2027-07-27').map((s) => s.name)).toEqual(['Tokyo', 'Kyoto'])
    expect(stationAt(stations, '2027-07-27')?.name).toBe('Kyoto')
    expect(stationAt(stations, '2027-08-08')).toBeNull()
  })
  it('shows Japanese names only in Japan and only when certain', () => {
    expect(localName('Tokyo', 'JP')).toBe('東京')
    expect(localName('Kyōto', 'JP')).toBe('京都')
    expect(localName('Tokyo', 'PL')).toBe('')
    expect(localName('Irgendwo', 'JP')).toBe('')
  })
})

describe('festivals', () => {
  it('reads dates and ranges from a German sentence', () => {
    expect(datesIn('Abende am 14.–16. und 21.–23. Juli, Umzüge am 17. und 24. Juli 2027', 2027).map((d) => d.slice(8))).toEqual(['14', '15', '16', '17', '21', '22', '23', '24'])
    expect(datesIn('voraussichtlich am 31. Juli', 2027)).toEqual(['2027-07-31'])
    expect(datesIn('24./25. Juli', 2027)).toEqual(['2027-07-24', '2027-07-25'])
    expect(datesIn('Saison im Sommer, 20 Minuten', 2027)).toEqual([])
    expect(datesIn('am 31. Juni', 2027)).toEqual([])
  })
  it('says which ones the schedule catches', () => {
    const found = festivals({ trip, stays, places: [
      place({ name: 'Gion', region: 'Kyoto', description: 'am 21.–24. Juli' }), place({ name: 'Bon', region: 'Osaka', description: 'am 5. August' }),
      place({ name: 'Vorher', region: 'Tokyo', description: 'am 3. Juli' }), place({ name: 'Abgelehnt', region: 'Tokyo', description: 'am 20. Juli', decision: 'Nein' }),
    ] })
    expect(found.map((f) => [f.place.name, f.caught.length, f.instead])).toEqual([['Gion', 0, 'Tokyo'], ['Bon', 1, 'Osaka']])
  })
})

describe('open points', () => {
  const ids = (d: TripData, now = '2026-12-28') => openPoints(d, now).map((p) => p.id)
  it('lists only what is really open', () => {
    expect(ids(data({ places: [place({ name: 'A', category: 'sight', decision: 'Ja' })] }))).toEqual([])
    expect(ids(data({ places: [place({ name: 'A', category: 'sight' }), place({ name: 'ZRH', category: 'transport', prio: 'Flughafen' })] }))).toEqual(['decide'])
  })
  it('notices missing nights, unchosen rides and the number of travellers', () => {
    const legs = [{ hop: 1, status: 'chosen', from_name: 'A', to_name: 'B' }, { hop: 1, status: 'option', from_name: 'A', to_name: 'B' }, { hop: 2, status: 'option', from_name: 'B', to_name: 'C' }]
    const points = openPoints(data({ places: [place({ name: 'A', category: 'sight', decision: 'Ja' })], stays: stays.slice(0, 3), legs: legs as never, trip: { ...trip, travelers: 1 } }), '2026-12-28')
    expect(points.map((p) => p.id)).toEqual(['nights', 'route', 'travelers'])
    expect(points[0].title).toBe('5 Nächte sind noch frei')
    expect(points[1].text).toBe('B nach C')
  })
  it('is empty once the trip is over', () => expect(ids(data({ stays: [] }), '2027-09-01')).toEqual([]))
})
