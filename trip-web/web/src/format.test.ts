import { describe, expect, it } from 'vitest'
import { changeText, mapsUrl } from './format'

describe('mapsUrl', () => {
  it('centres the search on the position when there is one', () => {
    expect(mapsUrl({ name: 'Senso-ji', latitude: 35.7148, longitude: 139.7967 })).toBe('https://www.google.com/maps/search/Senso-ji/@35.7148,139.7967,17z')
  })
  it('escapes the name', () => {
    expect(mapsUrl({ name: 'Café & Bar/Terrasse', latitude: 47.37, longitude: 8.54 })).toContain('/search/Caf%C3%A9%20%26%20Bar%2FTerrasse/@47.37,8.54')
  })
  it('searches by name and address when the place has no position', () => {
    const url = new URL(mapsUrl({ name: 'Hotel Sonne', address: 'Bahnhofstrasse 1, Zürich', latitude: 0, longitude: 0 }))
    expect(url.searchParams.get('query')).toBe('Hotel Sonne Bahnhofstrasse 1, Zürich')
    expect(url.searchParams.get('api')).toBe('1')
  })
})

describe('changeText', () => {
  it('says in words what changed', () => {
    expect(changeText('Ort geändert: Mazda Museum (latitude, longitude)')).toBe('Ort geändert: Mazda Museum (Position)')
    expect(changeText('Stopp geändert: Torello (italienisch) (name, planned_time)')).toBe('Stopp geändert: Torello (italienisch) (Name, Uhrzeit)')
  })
  it('cuts long lists', () => {
    expect(changeText('Stopp geändert: MEI (address, duration_minutes, name, notes, phone)')).toBe('Stopp geändert: MEI (Adresse, Dauer und 3 weitere Angaben)')
  })
  it('leaves names with a bracket alone', () => {
    expect(changeText('Ort hinzugefügt: Expo City (Suita)')).toBe('Ort hinzugefügt: Expo City (Suita)')
    expect(changeText('Ort hinzugefügt: Garten (klein)')).toBe('Ort hinzugefügt: Garten (klein)')
    expect(changeText('')).toBe('Änderung')
  })
})
