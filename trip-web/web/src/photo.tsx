import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Icon, categoryIcon } from './icons'
import { categoryColor } from './categories'
import type { Place } from './types'

/** Pictures of places. The server finds them (Wikipedia) and keeps them; here they are asked for politely, once each, and only when somebody can see them. */
export interface Shot { src: string; title: string; page: string }

/** The first lookup of a picture is slow on the server, so only a few run at once and "busy" is tried again. */
const queue: (() => void)[] = []
let running = 0
const schedule = <T,>(job: () => Promise<T>): Promise<T> => new Promise((resolve, reject) => {
  const start = () => { running++; job().then(resolve, reject).finally(() => { running--; queue.shift()?.() }) }
  if (running < 4) start(); else queue.push(start)
})
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function load(id: string, large: boolean): Promise<Shot | null> {
  const url = `/api/places/${encodeURIComponent(id)}/photo`
  for (let attempt = 0; attempt < 6; attempt++) {
    const reply = await fetch(large ? `${url}?size=large` : url)
    if (reply.ok) {
      const source = await fetch(`${url}/source`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      return { src: URL.createObjectURL(await reply.blob()), title: source?.title ?? '', page: source?.page ?? '' }
    }
    if (reply.status !== 503) return null // 404: there is no picture for this place
    await wait(Math.min(Number(reply.headers.get('retry-after')) || 5, 30) * 1000)
  }
  return null
}

/** `version` changes when the place is renamed or moved, because then it is a different picture. */
const cache = new Map<string, Promise<Shot | null>>()
export function shotOf(id: string, version = '', large = false): Promise<Shot | null> {
  const key = `${id}|${version}|${large ? 'l' : 's'}`
  let found = cache.get(key)
  if (!found) {
    found = schedule(() => load(id, large)).catch(() => { cache.delete(key); return null })
    cache.set(key, found)
  }
  return found
}
export const versionOf = (p: Place) => `${p.name}|${p.region}|${p.latitude}|${p.longitude}`

function Credit({ shot, long }: { shot: Shot; long?: boolean }) {
  if (!shot.page) return null
  return (
    <a class={`credit${long ? ' long' : ''}`} href={shot.page} target="_blank" rel="noopener noreferrer" title={`Foto: ${shot.title} (Wikipedia)`} aria-label={`Fotoquelle: ${shot.title} (Wikipedia)`} onClick={(e) => e.stopPropagation()}>
      {long ? `Foto: ${shot.title}, Wikipedia` : '©'}
    </a>
  )
}

/** The picture of an idea. Until it is there, and when there is none, a plate in the colour of its category stands in, so the layout never jumps. */
export function PlacePhoto({ place, large, credit = 'short', children }: { place: Place; large?: boolean; credit?: 'short' | 'long' | 'none'; children?: ComponentChildren }) {
  const box = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(false)
  const [shot, setShot] = useState<Shot | null>(null)
  const version = versionOf(place)
  useEffect(() => {
    const element = box.current
    if (!element || seen) return
    if (!('IntersectionObserver' in window)) { setSeen(true); return }
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); observer.disconnect() } }, { rootMargin: '400px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [seen])
  useEffect(() => {
    setShot(null)
    if (!seen) return
    let gone = false
    // The normal size is usually there already; it fills the frame while the large one loads.
    void shotOf(place.id, version).then((s) => { if (!gone) setShot((now) => now ?? s) })
    if (large) void shotOf(place.id, version, true).then((s) => { if (!gone && s) setShot(s) })
    return () => { gone = true }
  }, [seen, large, place.id, version])
  const category = place.category || 'other'
  return (
    <figure ref={box} class="photo" style={{ '--c': categoryColor(category) }}>
      <span class="photo-plate"><Icon name={categoryIcon(category)} size={large ? 72 : 36} /></span>
      {shot && <img src={shot.src} alt="" decoding="async" />}
      {shot && credit !== 'none' && <Credit shot={shot} long={credit === 'long'} />}
      {children}
    </figure>
  )
}

/** The cover of a trip: the first few of its places that have a picture. Shows nothing at all when there is none. */
export function Mosaic({ ids, count }: { ids: string[]; count: number }) {
  const [shots, setShots] = useState<Shot[]>([])
  const key = ids.join()
  useEffect(() => {
    let gone = false
    void (async () => {
      const found: Shot[] = []
      // Two at a time: one failing lookup does not hold up the others for long.
      for (let i = 0; i < ids.length && found.length < count; i += 2) {
        for (const shot of await Promise.all(ids.slice(i, i + 2).map((id, n) => shotOf(id, '', i + n < 2)))) {
          if (gone) return
          if (shot && found.length < count && !found.some((f) => f.page === shot.page)) { found.push(shot); setShots([...found]) }
        }
      }
    })()
    return () => { gone = true }
  }, [key, count])
  if (ids.length === 0) return null
  return (
    <div class={`mosaic n${Math.max(1, Math.min(shots.length, count))}`}>
      {shots.map((shot) => <figure class="photo" key={shot.page}><img src={shot.src} alt="" /><Credit shot={shot} /></figure>)}
      {shots.length === 0 && <figure class="photo" />}
    </div>
  )
}
