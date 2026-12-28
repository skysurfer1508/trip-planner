import { shortDate } from './format'
import { localName, type Station } from './journey'

/** The signature of the site: a trip is a railway line. The diagram shows it whole, the sign shows one station the way it hangs on the platform. */

const nights = (n: number) => `${n} ${n === 1 ? 'Nacht' : 'Nächte'}`

/** The whole trip as one line, every stay as long as its nights. */
export function LineDiagram(props: { stations: Pick<Station, 'id' | 'name' | 'nights' | 'color'>[]; end?: string; free?: number; onPick?: (id: string) => void; compact?: boolean }) {
  const { stations, onPick } = props
  return (
    <ol class={`line${props.compact ? ' compact' : ''}`}>
      {stations.map((s) => {
        const inside = <><span class="line-name">{s.name}</span><span class="line-note">{nights(s.nights)}</span></>
        return (
          <li style={{ '--c': s.color, flexGrow: Math.max(s.nights, 0.5) }}>
            <i class="line-track" />
            {onPick ? <button type="button" onClick={() => onPick(s.id)}>{inside}</button> : <div>{inside}</div>}
          </li>
        )
      })}
      {(props.free ?? 0) > 0 && <li class="line-free" style={{ flexGrow: props.free }}><i class="line-track" /><div><span class="line-name">Noch frei</span><span class="line-note">{nights(props.free!)}</span></div></li>}
      <li class="line-end"><i class="line-track" /><div><span class="line-name">{props.end ? 'Heimreise' : ''}</span>{props.end && <span class="line-note">{shortDate(props.end)}</span>}</div></li>
    </ol>
  )
}

/** A station sign: the place large, a band in the colour of its line, the neighbours left and right. */
export function StationSign(props: { station: Station; number: number; previous?: Station; next?: Station; country?: string; end?: string; onGo?: (id: string) => void }) {
  const { station: s, previous, next, country } = props
  const local = localName(s.name, country)
  const neighbour = (n: Station | undefined, side: 'left' | 'right') => {
    if (!n) return <span class={`sign-end ${side}`}>{side === 'left' ? 'Anreise' : 'Heimreise'}</span>
    const other = localName(n.name, country)
    const body = <><b>{n.name}</b>{other && <span lang="ja">{other}</span>}</>
    return props.onGo
      ? <button type="button" class={`sign-next ${side}`} aria-label={`${side === 'left' ? 'Vorher' : 'Danach'}: ${n.name}`} onClick={() => props.onGo!(n.id)}>{body}</button>
      : <span class={`sign-next ${side}`}>{body}</span>
  }
  return (
    <div class="sign" style={{ '--c': s.color, '--from': previous?.color ?? s.color, '--to': next?.color ?? s.color }}>
      <div class="sign-top">
        <span class="sign-number" aria-hidden="true">{props.number}</span>
        <h3 class="sign-name">{s.name}{local && <span lang="ja">{local}</span>}</h3>
      </div>
      <div class="sign-band" aria-hidden="true"><i /></div>
      <div class="sign-bottom">{neighbour(previous, 'left')}{neighbour(next, 'right')}</div>
    </div>
  )
}
