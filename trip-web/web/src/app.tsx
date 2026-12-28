import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { api } from './api'
import { DeleteDialog, ExportDialog, PhaseDialog, ShareDialog, TripForm, TripList } from './trips'
import type { Phase, TripData, TripSummary } from './types'
import { Menu, Modal, Notify, Skeleton, messageOf, useNotify, type MenuItem, type ToastAction } from './ui'
import { Bookings, Budget, Packing } from './lists'
import { Plan } from './plan'
import { Route } from './route'
import { Timeline } from './timeline'
import { deserialize, serialize, type IdeaFilter } from './filters'
import { Ideas } from './ideas'
import { Decide } from './decide'
import { Overview, dateRange } from './overview'
import { undecided, type OpenPoint } from './journey'
import { Decisions, Log, type ViewProps } from './views'
import { Icon } from './icons'

type Tab = 'overview' | 'ideas' | 'route' | 'timeline' | 'decisions' | 'plan' | 'bookings' | 'budget' | 'packing' | 'log'

const LABEL: Record<Tab, string> = {
  overview: 'Übersicht', ideas: 'Ideen', route: 'Route', timeline: 'Zeitplan', decisions: 'Entscheide', plan: 'Tagesplan', bookings: 'Buchungen', budget: 'Budget', packing: 'Packliste', log: 'Verlauf',
}

/** Planning is for collecting ideas and deciding; the day-by-day tools appear once the trip is being built. */
const TABS_FOR: Record<Phase, Tab[]> = {
  planning: ['overview', 'ideas', 'route', 'timeline', 'budget', 'decisions', 'log'],
  building: ['overview', 'plan', 'route', 'timeline', 'ideas', 'bookings', 'budget', 'packing', 'decisions', 'log'],
}
/** What fits into the bar on a phone; everything else is one tap further, under "Mehr". */
const BAR_FOR: Record<Phase, Tab[]> = {
  planning: ['overview', 'ideas', 'route', 'timeline'],
  building: ['overview', 'plan', 'bookings', 'ideas'],
}
const SPLIT: Tab[] = ['ideas', 'route', 'plan']

/** The address bar is the router: `#/` is the list of trips, `#/trip/<id>/<tab>` is one trip, `…/decide` goes through the open ideas. Back and reload keep working. */
function parseHash(): { tripId: string | null; tab: Tab | null; decide: boolean } {
  const match = location.hash.match(/^#\/trip\/([^/]+)(?:\/(\w+))?/)
  const tab = (Object.keys(LABEL) as Tab[]).find((id) => id === match?.[2]) ?? null
  return { tripId: match ? decodeURIComponent(match[1]) : null, tab, decide: match?.[2] === 'decide' }
}

const go = (tripId: string | null, tab?: Tab | 'decide') => { location.hash = tripId ? `#/trip/${encodeURIComponent(tripId)}${tab ? `/${tab}` : ''}` : '#/' }

/** On sign-out the phone must not keep the previous person's trips for offline use. */
function clearOfflineData() {
  try { navigator.serviceWorker?.controller?.postMessage('clear') } catch { /* no service worker */ }
}

export function App() {
  const [route, setRoute] = useState(parseHash)
  const [userName, setUserName] = useState('')
  const [trips, setTrips] = useState<TripSummary[] | null>(null)
  const [message, setMessage] = useState<{ text: string; error: boolean; action?: ToastAction } | null>(null)
  const timer = useRef<number>()

  const notify = useCallback((text: string, error = false, action?: ToastAction) => {
    setMessage({ text, error, action })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(null), error ? 8000 : action ? 9000 : 3500)
  }, [])

  const loadTrips = useCallback(async () => {
    try { setTrips(await api.trips()) } catch (error) { notify(messageOf(error), true) }
  }, [notify])

  useEffect(() => {
    const onHash = () => setRoute(parseHash())
    addEventListener('hashchange', onHash)
    api.me().then((me) => setUserName(me.name)).catch((e) => notify(messageOf(e), true))
    void loadTrips()
    return () => removeEventListener('hashchange', onHash)
  }, [])

  return (
    <Notify.Provider value={notify}>
      <div id="status" role="status" aria-live="polite" class={message ? `toast${message.error ? ' error' : ''}` : 'toast hidden'}>
        <span>{message?.text}</span>
        {message?.action && <button type="button" class="toast-action" onClick={() => { const run = message.action!.run; setMessage(null); run() }}>{message.action.label}</button>}
      </div>
      {trips === null ? <Skeleton lines={5} />
        : route.tripId ? <TripScreen key={route.tripId} tripId={route.tripId} tab={route.tab} decide={route.decide} onTripsChanged={loadTrips} />
        : (
          <TripList trips={trips} onOpen={(id) => go(id)} onChanged={async (openId) => { await loadTrips(); if (openId) go(openId) }}
            footer={<p class="signed-in">Angemeldet als {userName}<a href="/logout" onClick={clearOfflineData}>Abmelden</a></p>} />
        )}
    </Notify.Provider>
  )
}

/** The last data of each trip, so that going back and forth shows it at once while the fresh copy loads. */
const lastSeen = new Map<string, TripData>()

function TripScreen(props: { tripId: string; tab: Tab | null; decide: boolean; onTripsChanged: () => Promise<void> }) {
  const notify = useNotify()
  const [data, setData] = useState<TripData | null>(lastSeen.get(props.tripId) ?? null)
  const [dialog, setDialog] = useState<'edit' | 'share' | 'export' | 'delete' | 'phase' | 'more' | null>(null)
  const storageKey = `ideas-filter:${props.tripId}`
  const [filter, setFilter] = useState<IdeaFilter>(() => { try { return deserialize(localStorage.getItem(storageKey)) } catch { return deserialize(null) } })
  useEffect(() => { try { localStorage.setItem(storageKey, serialize(filter)) } catch { /* private mode */ } }, [filter])
  const revision = useRef(0)

  const load = useCallback(async () => {
    try {
      const next = await api.data(props.tripId)
      revision.current = next.revision
      lastSeen.set(props.tripId, next)
      setData(next)
    } catch (error) {
      notify(messageOf(error), true)
      lastSeen.delete(props.tripId)
      go(null)
    }
  }, [props.tripId])

  const mutate = useCallback((change: (data: TripData) => TripData) => setData((current) => (current ? change(current) : current)), [])

  useEffect(() => { void load() }, [load])

  // The server counts every change; asking for that one number every few seconds is enough to notice what Claude or the family did.
  useEffect(() => {
    const check = async () => {
      if (document.hidden) return
      // Do not swap the data under someone who is typing or has a dialog open; the next check catches up.
      if (document.querySelector('dialog[open], .decide') || document.activeElement?.matches('input:not([type=checkbox]), textarea, select')) return
      try { const { revision: latest } = await api.revision(); if (latest !== revision.current) await load() } catch { /* offline: next time */ }
    }
    const interval = window.setInterval(check, 4000)
    document.addEventListener('visibilitychange', check)
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', check) }
  }, [load])

  useEffect(() => { if (data) document.title = `${data.trip.name} – Reiseplaner`; return () => { document.title = 'Reiseplaner' } }, [data?.trip.name])

  if (!data) return <Skeleton lines={5} />
  const { trip } = data
  const canEdit = data.role !== 'viewer'
  const isOwner = data.role === 'owner'
  const view: ViewProps = { data, canEdit, reload: load, mutate }
  if (props.decide && canEdit) return <Decide {...view} onClose={() => go(props.tripId, 'ideas')} />

  const tabs = TABS_FOR[trip.phase], bar = BAR_FOR[trip.phase]
  const tab = props.tab && tabs.includes(props.tab) ? props.tab : 'overview'
  const otherPhase: Phase = trip.phase === 'planning' ? 'building' : 'planning'
  const show = (id: Tab | 'decide') => { setDialog(null); go(props.tripId, id); scrollTo(0, 0) }
  const openPoint = (target: OpenPoint['target']) => { if (target === 'edit') setDialog('edit'); else show(target) }
  const badge: Partial<Record<Tab, number>> = { ideas: undecided(data.places).length, decisions: data.decisions.filter((d) => d.kind === 'open').length }

  const body = {
    overview: <Overview data={data} canEdit={canEdit} onOpen={openPoint} />,
    ideas: <Ideas {...view} filter={filter} setFilter={setFilter} onDecide={() => show('decide')} />, route: <Route {...view} />, timeline: <Timeline {...view} onOpenIdeas={() => show('ideas')} />, decisions: <Decisions {...view} />, plan: <Plan {...view} />,
    bookings: <Bookings {...view} />, budget: <Budget {...view} />, packing: <Packing {...view} />, log: <Log {...view} />,
  }[tab]

  const actions: MenuItem[] = [
    ...(canEdit ? [{ label: 'Reise bearbeiten', icon: 'edit' as const, onSelect: () => setDialog('edit') }] : []),
    { label: data.members.length > 1 ? `Teilen (${data.members.length} Personen)` : 'Teilen', icon: 'share', onSelect: () => setDialog('share') },
    { label: 'Exportieren', icon: 'export', onSelect: () => setDialog('export') },
    ...(isOwner ? [{ label: 'Reise löschen', icon: 'trash' as const, onSelect: () => setDialog('delete'), danger: true }] : []),
  ]
  const phaseButton = canEdit && (
    <button type="button" class={`btn ${trip.phase === 'planning' ? '' : 'secondary'}`} onClick={() => setDialog('phase')}>{trip.phase === 'planning' ? 'Aufbauphase starten' : 'Zurück zur Planung'}</button>
  )
  const link = (id: Tab) => (
    <button type="button" aria-current={id === tab ? 'page' : undefined} onClick={() => show(id)}>
      <Icon name={id} size={22} /><span>{LABEL[id]}</span>{!!badge[id] && <i class="count" aria-label={`${badge[id]} offen`}>{badge[id]}</i>}
    </button>
  )

  return (
    <div class="shell">
      <aside class="side">
        <a class="side-back" href="#/"><Icon name="back" size={18} />Alle Reisen</a>
        <div class="side-trip"><b>{trip.name}</b><span>{dateRange(trip.start_date, trip.end_date)}</span></div>
        <nav aria-label="Bereiche">{tabs.map(link)}</nav>
        <div class="side-foot">
          {data.role === 'viewer' && <p class="note">Du kannst diese Reise nur ansehen.</p>}
          {actions.map((a) => <button type="button" class={a.danger ? 'danger-text' : ''} onClick={a.onSelect}><Icon name={a.icon!} size={18} />{a.label}</button>)}
          {phaseButton}
        </div>
      </aside>
      <header class="topbar">
        <a class="icon-btn" href="#/" aria-label="Alle Reisen"><Icon name="back" /></a>
        <b>{trip.name}</b>
        <Menu label="Aktionen für diese Reise" icon="more" items={actions} />
      </header>
      <main class={`main tab-${tab}${SPLIT.includes(tab) ? ' split' : ''}`}>{body}</main>
      <nav class="tabbar" aria-label="Bereiche">
        {bar.map(link)}
        <button type="button" aria-current={bar.includes(tab) ? undefined : 'page'} aria-haspopup="dialog" onClick={() => setDialog('more')}><Icon name="more" size={22} /><span>{bar.includes(tab) ? 'Mehr' : LABEL[tab]}</span></button>
      </nav>

      {dialog === 'more' && (
        <Modal title="Mehr" onClose={() => setDialog(null)}>
          <nav class="more-list" aria-label="Weitere Bereiche">{tabs.filter((id) => !bar.includes(id)).map(link)}</nav>
          {data.role === 'viewer' && <p class="note">Du kannst diese Reise nur ansehen.</p>}
          {phaseButton && <div class="actions">{phaseButton}</div>}
        </Modal>
      )}
      {dialog === 'edit' && <TripForm trip={trip} onClose={() => setDialog(null)} onSaved={async () => { setDialog(null); await load(); await props.onTripsChanged() }} />}
      {dialog === 'phase' && <PhaseDialog trip={trip} to={otherPhase} onClose={() => setDialog(null)} onSaved={async () => { await load(); await props.onTripsChanged(); go(props.tripId, otherPhase === 'building' ? 'plan' : 'overview') }} />}
      {dialog === 'share' && <ShareDialog trip={trip} members={data.members} isOwner={isOwner} onClose={() => setDialog(null)} onChanged={load} />}
      {dialog === 'export' && <ExportDialog trip={trip} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteDialog trip={trip} onClose={() => setDialog(null)} onDeleted={async () => { setDialog(null); await props.onTripsChanged(); go(null) }} />}
    </div>
  )
}
