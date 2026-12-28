import type { ComponentChildren } from 'preact'
import { createContext } from 'preact'
import { useContext, useEffect, useRef, useState } from 'preact/hooks'
import { Icon, type IconName } from './icons'

/** A dialog on the browser's own <dialog>: focus stays inside, Escape closes it, and screen readers announce the title. On a phone it comes up from the bottom. */
export function Modal(props: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean; cover?: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])
  return (
    <dialog
      ref={ref}
      class={`modal${props.wide ? ' wide' : ''}`}
      aria-labelledby="modal-title"
      onClose={props.onClose}
      onClick={(event) => { if (event.target === ref.current) props.onClose() }}
    >
      {props.cover}
      <div class="modal-head">
        <h2 id="modal-title">{props.title}</h2>
        <button type="button" class="icon-btn" aria-label="Schliessen" onClick={props.onClose}><Icon name="close" /></button>
      </div>
      <div class="modal-body">{props.children}</div>
    </dialog>
  )
}

export function Field(props: { label: string; hint?: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span class="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span class="note">{props.hint}</span>}
    </label>
  )
}

/** The heading of a section, with its main actions. */
export function PageHead(props: { title: string; text?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <header class="page-head">
      <div>
        <h1>{props.title}</h1>
        {props.text && <p>{props.text}</p>}
      </div>
      {props.children && <div class="page-actions">{props.children}</div>}
    </header>
  )
}

/** Short facts next to each other, set apart by space. Empty ones are left out. */
export function Facts(props: { items: ComponentChildren[]; class?: string }) {
  const items = props.items.filter((x) => x !== '' && x !== null && x !== undefined && x !== false && x !== 0)
  if (items.length === 0) return null
  return <div class={`facts${props.class ? ` ${props.class}` : ''}`}>{items.map((item) => <span>{item}</span>)}</div>
}

export function Empty(props: { icon: IconName; title: string; text: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <Icon name={props.icon} size={32} />
      <h2>{props.title}</h2>
      <p>{props.text}</p>
      {props.children && <div class="actions">{props.children}</div>}
    </div>
  )
}

/** One place to show "that did not work" and "done" without blocking pop-ups. */
export interface ToastAction { label: string; run: () => void }
export const Notify = createContext<(text: string, isError?: boolean, action?: ToastAction) => void>(() => {})
export const useNotify = () => useContext(Notify)

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export interface MenuItem { label: string; onSelect: () => void; danger?: boolean; icon?: IconName }

/** A small menu for the less common actions. It closes after a choice, on Escape and when you click elsewhere. */
export function Menu(props: { label: string; ariaLabel?: string; icon?: IconName; items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const items = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
  useEffect(() => {
    if (!open) return
    items()[0]?.focus({ preventScroll: true })
    const away = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); root.current?.querySelector<HTMLButtonElement>('[aria-haspopup]')?.focus(); return }
      const list = items()
      const at = list.indexOf(document.activeElement as HTMLButtonElement)
      if (event.key === 'ArrowDown') { event.preventDefault(); list[(at + 1) % list.length]?.focus() }
      if (event.key === 'ArrowUp') { event.preventDefault(); list[(at - 1 + list.length) % list.length]?.focus() }
      if (event.key === 'Home') { event.preventDefault(); list[0]?.focus() }
      if (event.key === 'End') { event.preventDefault(); list[list.length - 1]?.focus() }
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div class="menu" ref={root}>
      <button type="button" class={props.icon ? 'icon-btn' : 'btn secondary'} aria-label={props.ariaLabel ?? (props.icon ? props.label : undefined)} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {props.icon ? <Icon name={props.icon} /> : <>{props.label}<Icon name="down" size={16} /></>}
      </button>
      {open && (
        <div class="menu-items" role="menu">
          {props.items.map((item) => (
            <button type="button" role="menuitem" class={item.danger ? 'danger-text' : ''} onClick={() => { setOpen(false); item.onSelect() }}>{item.icon && <Icon name={item.icon} size={18} />}{item.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}

/** A few choices side by side, one of them active. */
export function Segments<T extends string>(props: { label: string; value: T; options: { id: T; label: string; icon?: IconName }[]; onChange: (value: T) => void }) {
  return (
    <div class="seg" role="group" aria-label={props.label}>
      {props.options.map((o) => (
        <button type="button" aria-pressed={props.value === o.id} aria-label={o.icon ? o.label : undefined} title={o.icon ? o.label : undefined} onClick={() => props.onChange(o.id)}>{o.icon ? <Icon name={o.icon} /> : o.label}</button>
      ))}
    </div>
  )
}

/** A grey placeholder while data loads, so the page does not jump when it arrives. */
export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div class="skeleton" role="status" aria-label="Lädt">
      {Array.from({ length: lines }, (_, i) => <div class="skeleton-line" style={{ width: `${90 - i * 14}%` }} />)}
    </div>
  )
}

/** A destructive button that asks once: the first tap turns it into "Wirklich …?", the second does it. It relaxes again after a few seconds. */
export function ConfirmButton(props: { label: string; confirmLabel?: string; onConfirm: () => void; disabled?: boolean; class?: string }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => { if (!armed) return; const timer = window.setTimeout(() => setArmed(false), 4000); return () => window.clearTimeout(timer) }, [armed])
  return (
    <button type="button" class={armed ? 'btn danger' : (props.class ?? 'btn quiet')} disabled={props.disabled} onClick={() => (armed ? props.onConfirm() : setArmed(true))}>
      {armed ? (props.confirmLabel ?? 'Wirklich löschen?') : props.label}
    </button>
  )
}
