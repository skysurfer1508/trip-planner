import { useEffect, useState } from 'preact/hooks'
import { mapsUrl, safeUrl } from './format'
import { api } from './api'
import { CATEGORIES, categoryColor, categoryLabel } from './categories'
import { biasOf, PlaceDialog } from './edit'
import {
  DURATIONS, NO_REGION, PRIOS, SORTS, VERDICTS, activeCount, clearFilter, facetCounts, filterPlaces, groupByRegion, sortPlaces,
  type Facet, type IdeaFilter, type SortKey,
} from './filters'
import { Icon } from './icons'
import { undecided } from './journey'
import { Legend, IdeasMap, PRIO_COLOR, type ColorBy } from './map'
import { PlacePhoto } from './photo'
import type { Place, Verdict, Vote } from './types'
import { Empty, Facts, Field, Modal, PageHead, Segments, messageOf, useNotify } from './ui'
import type { ViewProps } from './views'

const remembered = (key: string): string | null => { try { return localStorage.getItem(key) } catch { return null } }
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* private mode */ } }

const toggled = <T,>(set: Set<T>, value: T): Set<T> => { const next = new Set(set); if (next.has(value)) next.delete(value); else next.add(value); return next }

// MARK: Filters

/** One group of filter chips. Each chip shows how many places it would give, given everything else that is chosen. */
function FacetChips(props: { title: string; facet: Facet; places: Place[]; filter: IdeaFilter; set: (f: IdeaFilter) => void; order?: readonly string[];
  label?: (value: string) => string; dot?: (value: string) => string; row?: boolean }) {
  const selected = props.filter[props.facet] as Set<string>
  let entries = facetCounts(props.places, props.filter, props.facet)
  if (props.order) entries = [...entries].sort((a, b) => props.order!.indexOf(a[0]) - props.order!.indexOf(b[0]))
  if (props.row) entries = [...entries].sort((a, b) => b[1] - a[1])
  if (entries.length === 0 || (entries.length === 1 && selected.size === 0 && props.facet !== 'verdicts')) return null
  const chips = entries.map(([value, count]) => (
    <button type="button" class={`chip${count === 0 && !selected.has(value) ? ' none' : ''}`} aria-pressed={selected.has(value)}
      onClick={() => props.set({ ...props.filter, [props.facet]: toggled(selected, value) })}>
      {props.dot && <i class="dot" style={{ background: props.dot(value) }} />}
      {props.label ? props.label(value) : value}<span class="chip-count">{count}</span>
    </button>
  ))
  if (props.row) return <div class="chip-row" role="group" aria-label={props.title}>{chips}</div>
  return <fieldset class="facet"><legend>{props.title}</legend><div class="chips">{chips}</div></fieldset>
}

function FilterDialog(props: { places: Place[]; shown: number; filter: IdeaFilter; set: (f: IdeaFilter) => void; onClose: () => void }) {
  const { places, filter, set } = props
  const common = { places, filter, set }
  return (
    <Modal title="Filtern und sortieren" onClose={props.onClose}>
      <form onSubmit={(e) => { e.preventDefault(); props.onClose() }}>
        <div class="two">
          <Field label="Sortieren nach">
            <select value={filter.sort} onChange={(e) => set({ ...filter, sort: (e.target as HTMLSelectElement).value as SortKey })}>
              {SORTS.map(([key, label]) => <option value={key}>{label}</option>)}
            </select>
          </Field>
          <label class="check low"><input type="checkbox" checked={filter.group} onChange={(e) => set({ ...filter, group: (e.target as HTMLInputElement).checked })} /> Nach Region gruppieren</label>
        </div>
        <FacetChips {...common} title="Entscheid" facet="verdicts" order={VERDICTS} />
        <FacetChips {...common} title="Priorität" facet="prios" order={PRIOS} dot={(v) => PRIO_COLOR[v as keyof typeof PRIO_COLOR]} />
        <FacetChips {...common} title="Kategorie" facet="categories" order={CATEGORIES.map((c) => c.id)} label={categoryLabel} dot={categoryColor} />
        <FacetChips {...common} title="Region" facet="regions" />
        <FacetChips {...common} title="Dauer" facet="durations" order={DURATIONS} />
        <FacetChips {...common} title="Für wen" facet="forWhom" />
        <FacetChips {...common} title="Wunsch von" facet="wishedBy" />
        <label class="check"><input type="checkbox" checked={filter.positionOnly} onChange={(e) => set({ ...filter, positionOnly: (e.target as HTMLInputElement).checked })} /> Nur Orte, die auf der Karte sind</label>
        <div class="actions">
          <button type="submit" class="btn">{props.shown} {props.shown === 1 ? 'Ort' : 'Orte'} zeigen</button>
          {activeCount(filter) > 0 && <button type="button" class="btn quiet" onClick={() => set(clearFilter(filter))}>Alle Filter entfernen</button>}
        </div>
      </form>
    </Modal>
  )
}

// MARK: Voting and deciding

/** Everyone's thumbs: your own vote is highlighted, the names of the others show on hover or long press. */
function VoteBar(props: { place: Place; votes: Vote[]; me: string; onVote: (value: -1 | 0 | 1) => void }) {
  const mine = props.votes.find((v) => v.voter === props.me)?.value ?? 0
  const people = (value: number) => {
    const seen = new Map<string, string>()
    for (const v of props.votes) if (v.value === value && !seen.has(v.name.toLowerCase())) seen.set(v.name.toLowerCase(), v.name)
    return [...seen.values()]
  }
  const button = (value: 1 | -1, icon: 'like' | 'dislike', names: string[]) => (
    <button type="button" class="vote" aria-pressed={mine === value} title={names.join(', ') || 'Noch keine Stimme'}
      aria-label={`${value === 1 ? 'Gefällt mir' : 'Gefällt mir nicht'}, ${names.length} ${names.length === 1 ? 'Stimme' : 'Stimmen'}${names.length ? `: ${names.join(', ')}` : ''}`} onClick={() => props.onVote(mine === value ? 0 : value)}>
      <Icon name={icon} size={18} />{names.length > 0 && names.length}
    </button>
  )
  return <div class="votes" role="group" aria-label={`Abstimmung für ${props.place.name}`}>{button(1, 'like', people(1))}{button(-1, 'dislike', people(-1))}</div>
}

/** Ja and Nein; tapping the active one takes it back. */
function Rating(props: { place: Place; onChange: (v: Verdict) => void }) {
  const button = (v: 'Ja' | 'Nein') => (
    <button type="button" class={`rate ${v === 'Ja' ? 'yes' : 'no'}`} aria-pressed={props.place.decision === v} onClick={() => props.onChange(props.place.decision === v ? 'Offen' : v)}>
      <Icon name={v === 'Ja' ? 'check' : 'close'} size={16} />{v}
    </button>
  )
  return <div class="rating" role="group" aria-label={`Entscheid für ${props.place.name}`}>{button('Ja')}{button('Nein')}</div>
}

const Prio = ({ place }: { place: Place }) => <span class="prio"><i class="dot" style={{ background: PRIO_COLOR[place.prio] }} />{place.prio}</span>

const mapsLink = (p: Place) => mapsUrl({ name: p.name, latitude: p.has_coordinate ? p.latitude : undefined, longitude: p.has_coordinate ? p.longitude : undefined })

function IdeaDialog(props: { place: Place; votes: Vote[]; me: string; canEdit: boolean; onVote: (v: -1 | 0 | 1) => void; onRate: (v: Verdict) => void; onEdit: () => void; onShowOnMap?: () => void; onClose: () => void }) {
  const p = props.place
  const website = safeUrl(p.website)
  const fact = (label: string, value: string) => value && <div><dt>{label}</dt><dd>{value}</dd></div>
  return (
    <Modal title={p.name} wide onClose={props.onClose} cover={<PlacePhoto place={p} large credit="long" />}>
      <Facts items={[p.region, categoryLabel(p.category || 'other'), <Prio place={p} />]} />
      {p.description && <p>{p.description}</p>}
      <dl class="details">
        {fact('Dauer', p.duration)}{fact('Sommerhitze', p.heat)}{fact('Für wen', p.for_whom)}{fact('Wunsch von', p.wished_by)}
      </dl>
      {p.notes && <p class="note">{p.notes}</p>}
      <div class="links">
        <a href={mapsLink(p)} target="_blank" rel="noopener noreferrer"><Icon name="pin" size={18} />Google Maps</a>
        {website && <a href={website} target="_blank" rel="noopener noreferrer"><Icon name="link" size={18} />Webseite</a>}
      </div>
      <div class="actions spread">
        {props.canEdit && <Rating place={p} onChange={props.onRate} />}
        <VoteBar place={p} votes={props.votes} me={props.me} onVote={props.onVote} />
        <span class="grow" />
        {props.onShowOnMap && <button type="button" class="btn secondary" onClick={props.onShowOnMap}>Auf der Karte</button>}
        {props.canEdit && <button type="button" class="btn secondary" onClick={props.onEdit}><Icon name="edit" size={18} />Bearbeiten</button>}
      </div>
    </Modal>
  )
}

// MARK: The screen

/** How the ideas are shown. The stored names are from when this was only the size of the pictures. */
export type PhotoSize = 'large' | 'small' | 'off'

export function Ideas(props: ViewProps & { filter: IdeaFilter; setFilter: (f: IdeaFilter) => void; onDecide: () => void }) {
  const { data, canEdit, filter } = props
  const { places } = data
  const notify = useNotify()
  const [focused, setFocused] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const [editing, setEditing] = useState<Place | 'new' | null>(null)
  const [panel, setPanel] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [colorBy, setColorBy] = useState<ColorBy>(remembered('ideas-color') === 'category' ? 'category' : 'prio')
  const [photoSize, setPhotoSize] = useState<PhotoSize>(() => { const saved = remembered('ideas-photos'); return saved === 'small' || saved === 'off' ? saved : 'large' })
  useEffect(() => remember('ideas-photos', photoSize), [photoSize])
  useEffect(() => remember('ideas-color', colorBy), [colorBy])
  const [folded, setFolded] = useState<Set<string>>(new Set())

  const setDecision = async (place: Place, decision: Verdict) => {
    props.mutate((d) => ({ ...d, places: d.places.map((p) => (p.id === place.id ? { ...p, decision } : p)) }))
    try { await api.patch('place', place.id, { decision }) } catch (error) { notify(messageOf(error), true) }
    await props.reload()
  }
  const dialog = editing && <PlaceDialog tripId={data.trip.id} place={editing === 'new' ? undefined : editing} regions={[...new Set(places.map((p) => p.region).filter(Boolean))]} near={biasOf(data)} onClose={() => setEditing(null)} onSaved={props.reload} />

  if (places.length === 0) {
    return (
      <div class="pane">
        <PageHead title="Ideen" />
        <Empty icon="ideas" title="Was wollt ihr sehen?" text="Sammelt hier Orte, stimmt darüber ab und entscheidet gemeinsam. Du kannst auch Claude bitten, Orte einzutragen.">
          {canEdit && <button type="button" class="btn" onClick={() => setEditing('new')}>Ort hinzufügen</button>}
        </Empty>
        {dialog}
      </div>
    )
  }

  const votesOf = (id: string) => data.votes.filter((v) => v.place_id === id)
  const score: Record<string, number> = {}
  for (const p of places) { const seen = new Map<string, number>(); for (const v of votesOf(p.id)) if (!seen.has(v.name.toLowerCase())) seen.set(v.name.toLowerCase(), v.value); score[p.id] = [...seen.values()].reduce((a, b) => a + b, 0) }
  const vote = async (place: Place, value: -1 | 0 | 1) => {
    const mine = data.votes.find((v) => v.place_id === place.id && v.voter === data.me)
    props.mutate((d) => ({ ...d, votes: [...d.votes.filter((v) => !(v.place_id === place.id && v.voter === d.me)),
      ...(value === 0 ? [] : [{ place_id: place.id, voter: d.me, name: mine?.name ?? d.members.find((m) => m.sub === d.me)?.name ?? '', value }])] }))
    try { await api.vote(place.id, value); await props.reload() } catch (error) { notify(messageOf(error), true); await props.reload() }
  }
  const shown = sortPlaces(filterPlaces(places, filter), filter.sort, score)
  const groups = filter.group ? groupByRegion(shown) : [{ region: '', places: shown }]
  // The region has its own row and the search its own field, so the button counts only what is hidden behind it.
  const hiddenFilters = activeCount({ ...filter, q: '', regions: new Set() })
  const waiting = undecided(places).length
  const selected = places.find((p) => p.id === focused) ?? null
  const open = places.find((p) => p.id === opened) ?? null
  // The map follows the filter, but not every little edit: it frames the places again only when the filter itself changes.
  const fitKey = [filter.q, filter.positionOnly, ...(['regions', 'categories', 'prios', 'verdicts', 'durations', 'forWhom', 'wishedBy'] as const).map((f) => [...(filter[f] as Set<string>)].join('|'))].join('~')

  const pick = (id: string) => {
    setFocused(id)
    if (!expanded) document.querySelector<HTMLElement>(`[data-place="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const card = (p: Place) => (
    <li class={`idea${p.decision === 'Nein' ? ' dim' : ''}${p.id === focused ? ' focus' : ''}`} data-place={p.id} onMouseEnter={() => setHovered(p.id)} onMouseLeave={() => setHovered(null)}>
      {photoSize !== 'off' && <PlacePhoto place={p}>{p.decision === 'Ja' && <span class="stamp"><Icon name="check" size={16} />Ja</span>}</PlacePhoto>}
      <div class="idea-text">
        {/* The button's hit area covers the picture and the text (see .idea-open::after), so the whole card opens the details. */}
        <h3><button type="button" class="idea-open" onClick={() => setOpened(p.id)}>{p.name}</button></h3>
        <Facts items={[<Prio place={p} />, !filter.group && p.region, p.duration]} />
        {p.description && <p>{p.description}</p>}
      </div>
      <div class="idea-actions">
        {canEdit && <Rating place={p} onChange={(v) => setDecision(p, v)} />}
        <VoteBar place={p} votes={votesOf(p.id)} me={data.me} onVote={(v) => vote(p, v)} />
      </div>
    </li>
  )

  const colorSwitch = <Segments label="Karte einfärben nach" value={colorBy} onChange={setColorBy} options={[{ id: 'prio', label: 'Priorität' }, { id: 'category', label: 'Kategorie' }]} />

  return (
    <>
      <div class="pane">
        <PageHead title="Ideen" text={waiting > 0 ? `${places.length} Orte, bei ${waiting} fehlt noch euer Entscheid.` : `${places.length} Orte, alle entschieden.`}>
          {canEdit && <button type="button" class="btn secondary" onClick={() => setEditing('new')}><Icon name="plus" size={18} />Ort hinzufügen</button>}
          {canEdit && waiting > 0 && <button type="button" class="btn" onClick={props.onDecide}>{waiting} durchgehen</button>}
        </PageHead>

        <div class="toolbar">
          <label class="searchbox"><Icon name="search" /><input type="search" placeholder="Orte suchen" aria-label="Orte suchen" value={filter.q} onInput={(e) => props.setFilter({ ...filter, q: (e.target as HTMLInputElement).value })} /></label>
          <button type="button" class="btn secondary" aria-haspopup="dialog" onClick={() => setPanel(true)}><Icon name="filter" size={18} />Filter{hiddenFilters > 0 && <i class="count">{hiddenFilters}</i>}</button>
          <Segments label="Ansicht" value={photoSize} onChange={setPhotoSize} options={[{ id: 'large', label: 'Karten mit grossen Bildern', icon: 'grid' }, { id: 'small', label: 'Liste mit kleinen Bildern', icon: 'rows' }, { id: 'off', label: 'Liste ohne Bilder', icon: 'text' }]} />
        </div>
        <FacetChips places={places} filter={filter} set={props.setFilter} title="Region" facet="regions" row />
        <p class="note" role="status">
          {shown.length} von {places.length} Orten{activeCount(filter) > 0 && <> <button type="button" class="link" onClick={() => props.setFilter(clearFilter(filter))}>Alle zeigen</button></>}
        </p>

        {shown.length === 0 && <p class="note">Kein Ort passt zu diesen Filtern.</p>}
        {groups.map((group) => {
          const closed = folded.has(group.region)
          return (
            <section class="idea-group" key={group.region}>
              {filter.group && (
                <button type="button" class="group-head" aria-expanded={!closed} onClick={() => setFolded(toggled(folded, group.region))}>
                  <Icon name={closed ? 'forward' : 'down'} size={18} /><span>{group.region || NO_REGION}</span><i class="count">{group.places.length}</i>
                </button>
              )}
              {!closed && <ul class={`ideas ${photoSize}`}>{group.places.map(card)}</ul>}
            </section>
          )
        })}
      </div>

      <IdeasMap places={shown} colorBy={colorBy} focused={focused} hovered={hovered} fitKey={fitKey} expanded={expanded} onExpand={setExpanded} onPick={pick}>
        <div class="map-panel">
          <div class="map-legend"><Legend places={shown} by={colorBy} />{colorSwitch}</div>
          {selected && (
            <div class="map-card">
              <PlacePhoto place={selected} credit="none" />
              <div>
                <b>{selected.name}</b>
                <Facts items={[selected.region, selected.duration, selected.prio]} />
                <button type="button" class="link" onClick={() => setOpened(selected.id)}>Details ansehen</button>
              </div>
              <button type="button" class="icon-btn" aria-label="Auswahl aufheben" onClick={() => setFocused(null)}><Icon name="close" size={18} /></button>
            </div>
          )}
        </div>
      </IdeasMap>

      {panel && <FilterDialog places={places} shown={shown.length} filter={filter} set={props.setFilter} onClose={() => setPanel(false)} />}
      {open && !editing && (
        <IdeaDialog key={open.id} place={open} votes={votesOf(open.id)} me={data.me} canEdit={canEdit} onVote={(v) => vote(open, v)} onRate={(v) => setDecision(open, v)} onEdit={() => { setOpened(null); setEditing(open) }}
          onShowOnMap={open.has_coordinate ? () => { setOpened(null); setFocused(open.id); if (!matchMedia('(min-width: 1000px)').matches) setExpanded(true) } : undefined} onClose={() => setOpened(null)} />
      )}
      {dialog}
    </>
  )
}
