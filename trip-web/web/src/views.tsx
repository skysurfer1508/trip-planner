import { useState } from 'preact/hooks'
import { api } from './api'
import { ago, changeText, dayLabel } from './format'
import { DecisionDialog } from './edit'
import { Icon } from './icons'
import { today } from './journey'
import type { ChangeEntry, Decision, TripData } from './types'
import { Empty, Facts, PageHead, messageOf, useNotify } from './ui'

export interface ViewProps {
  data: TripData
  canEdit: boolean
  reload: () => Promise<void>
  /** Shows a change on screen at once; the server call follows and `reload` puts things right if it fails. */
  mutate: (change: (data: TripData) => TripData) => void
}

// MARK: Decisions

export function Decisions({ data, canEdit, reload }: ViewProps) {
  const notify = useNotify()
  const [editing, setEditing] = useState<Decision | 'new' | null>(null)
  const move = async (d: Decision) => {
    try { await api.patch('decision', d.id, { kind: d.kind === 'open' ? 'decided' : 'open' }); await reload() } catch (error) { notify(messageOf(error), true) }
  }
  const open = data.decisions.filter((x) => x.kind === 'open'), decided = data.decisions.filter((x) => x.kind === 'decided')
  const item = (x: Decision) => (
    <li key={x.id}>
      {canEdit
        ? <button type="button" class="tick" aria-pressed={x.kind === 'decided'} aria-label={x.kind === 'open' ? `${x.title}: ist entschieden` : `${x.title}: wieder öffnen`} title={x.kind === 'open' ? 'Ist entschieden' : 'Wieder öffnen'} onClick={() => move(x)}><Icon name="check" size={18} /></button>
        : <span class="tick" aria-pressed={x.kind === 'decided'}><Icon name="check" size={18} /></span>}
      <div><h3>{x.title}</h3>{x.detail && <p>{x.detail}</p>}</div>
      {canEdit && <button type="button" class="icon-btn" aria-label={`${x.title} bearbeiten`} onClick={() => setEditing(x)}><Icon name="edit" size={18} /></button>}
    </li>
  )
  return (
    <>
      <PageHead title="Entscheide" text={open.length ? `${open.length} ${open.length === 1 ? 'Frage ist' : 'Fragen sind'} noch offen. Hak sie ab, sobald ihr euch einig seid.` : undefined}>
        {canEdit && <button type="button" class="btn" onClick={() => setEditing('new')}><Icon name="plus" size={18} />Frage oder Entscheid</button>}
      </PageHead>
      {data.decisions.length === 0 && <Empty icon="decisions" title="Noch nichts festgehalten" text="Schreib auf, was ihr noch klären müsst und worauf ihr euch geeinigt habt." />}
      {data.decisions.length > 0 && (
        <div class="decisions">
          <section class="open"><h2>Noch offen</h2>{open.length ? <ul>{open.map(item)}</ul> : <p class="note">Alles geklärt.</p>}</section>
          <section><h2>Entschieden</h2>{decided.length ? <ul>{decided.map(item)}</ul> : <p class="note">Noch nichts entschieden.</p>}</section>
        </div>
      )}
      {editing && <DecisionDialog tripId={data.trip.id} decision={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  )
}

// MARK: History

const VIA: Record<string, string> = { web: 'auf der Website', claude: 'mit Claude', import: 'beim Import', app: 'in der App' }

interface LogGroup { date: string; entries: { entry: ChangeEntry; times: number }[] }

/** By day, newest first. The app reports every sync, even an empty one; several in a row become one line. */
export function groupLog(log: ChangeEntry[]): LogGroup[] {
  const groups: LogGroup[] = []
  for (const entry of log) {
    const date = today(new Date(entry.created_at))
    let group = groups[groups.length - 1]
    if (group?.date !== date) { group = { date, entries: [] }; groups.push(group) }
    const last = group.entries[group.entries.length - 1]
    if (last && entry.via === 'app' && last.entry.via === 'app' && last.entry.actor === entry.actor) last.times++
    else group.entries.push({ entry, times: 1 })
  }
  return groups
}

export function Log({ data, canEdit, reload }: ViewProps) {
  const notify = useNotify()
  const undo = async (id: string) => {
    try { await api.undo(id); await reload() } catch (error) { notify(messageOf(error), true) }
  }
  const undoable = (e: ChangeEntry) => canEdit && !e.undone_at && !e.summary.startsWith('Rückgängig') && e.via !== 'import' && e.via !== 'app' && !e.summary.startsWith('Reise ')
  return (
    <>
      <PageHead title="Verlauf" text="Wer was geändert hat. Fast alles lässt sich rückgängig machen." />
      {data.log.length === 0 && <p class="note">Noch keine Änderungen.</p>}
      {groupLog(data.log).map((group) => (
        <section class="block" key={group.date}>
          <h2>{dayLabel(group.date)}</h2>
          <ul class="history">
            {group.entries.map(({ entry, times }) => (
              <li class={entry.undone_at ? 'undone' : ''}>
                <span class={`avatar${entry.via === 'claude' ? ' claude' : ''}`} aria-hidden="true">{(entry.actor || '?').slice(0, 1).toUpperCase()}</span>
                <div>
                  <b>{times > 1 ? `${times}-mal mit der App abgeglichen` : changeText(entry.summary)}</b>
                  <Facts items={[entry.actor && `${entry.actor} ${VIA[entry.via]}`, ago(entry.created_at), entry.undone_at && 'rückgängig gemacht']} />
                </div>
                {undoable(entry) && <button type="button" class="btn quiet" onClick={() => undo(entry.id)}>Rückgängig</button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
