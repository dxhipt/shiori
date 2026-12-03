import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from './controls.tsx'

/** Panel que sale desde abajo. Se cierra tocando fuera, con la X o arrastrando hacia abajo. */
export function Sheet({ title, onClose, children, className = '', dim = true }: {
  title?: ReactNode; onClose: () => void; children: ReactNode; className?: string; dim?: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; t: number } | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (!panel.current?.contains(before)) panel.current?.focus({ preventScroll: true })
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeRef.current() } }
    document.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('keydown', esc, true); before?.focus?.({ preventScroll: true }) }
  }, [])
  const move = (y: number) => {
    if (drag.current && panel.current) panel.current.style.transform = `translateY(${Math.max(0, y - drag.current.y)}px)`
  }
  const end = (y: number, t: number) => {
    if (!drag.current || !panel.current) return
    const dy = y - drag.current.y
    const fast = dy / Math.max(1, t - drag.current.t) > 0.6 && dy > 30
    drag.current = null
    if (dy > 110 || fast) onClose()
    else { panel.current.style.transition = 'transform .2s'; panel.current.style.transform = '' }
  }
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      <div className={`anim-fade absolute inset-0 ${dim ? 'bg-black/55' : ''}`} onClick={onClose} />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1}
        className={`anim-sheet relative mx-auto flex max-h-[88%] w-full max-w-xl flex-col rounded-t-2xl bg-surface text-ink shadow-2xl outline-none ${className}`}>
        <div className="shrink-0 touch-none px-5 pt-2.5"
          onPointerDown={e => {
            if ((e.target as Element).closest('button')) return
            e.currentTarget.setPointerCapture(e.pointerId)
            if (panel.current) panel.current.style.transition = 'none'
            drag.current = { y: e.clientY, t: e.timeStamp }
          }}
          onPointerMove={e => move(e.clientY)}
          onPointerUp={e => end(e.clientY, e.timeStamp)}
          onPointerCancel={e => end(e.clientY, e.timeStamp)}>
          <div className="mx-auto h-1 w-9 rounded-full bg-muted/50" />
          <div className="flex items-center justify-between gap-3 pt-1">
            <h2 className="min-w-0 truncate py-2 font-title text-lg font-semibold">{title}</h2>
            <button aria-label="Cerrar" onClick={onClose} className="press -mr-2 grid size-11 shrink-0 place-items-center text-muted"><X size={21} /></button>
          </div>
        </div>
        <div className="scroller min-h-0 px-5 pt-1 pb-[calc(20px+var(--safe-b))]">{children}</div>
      </div>
    </div>, document.body)
}

/* ---------- Avisos y confirmaciones ---------- */
interface ToastState { id: number; text: string; action?: { label: string; run: () => void }; sticky?: boolean }
interface ConfirmState { title: string; text: string; ok: string; danger?: boolean; resolve: (v: boolean) => void }

function store<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set: (v: T) => { value = v; subs.forEach(s => s()) },
    sub: (s: () => void) => { subs.add(s); return () => void subs.delete(s) },
  }
}
const toastStore = store<ToastState | null>(null)
const confirmStore = store<ConfirmState | null>(null)
let timer: ReturnType<typeof setTimeout>

export function toast(text: string, action?: ToastState['action'], sticky = false) {
  clearTimeout(timer)
  const id = Date.now()
  toastStore.set({ id, text, action, sticky })
  if (!sticky) timer = setTimeout(() => toastStore.set(null), action ? 6000 : 3600)
}

export const confirmDialog = (o: Omit<ConfirmState, 'resolve'>) =>
  new Promise<boolean>(resolve => confirmStore.set({ ...o, resolve }))

export function Overlays() {
  const t = useSyncExternalStore(toastStore.sub, toastStore.get)
  const c = useSyncExternalStore(confirmStore.sub, confirmStore.get)
  const answer = (v: boolean) => { c?.resolve(v); confirmStore.set(null) }
  return <>
    {t && <div key={t.id} role="status"
      className="anim-rise fixed inset-x-4 bottom-[calc(var(--tabbar)+12px)] z-[70] mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-line bg-raised px-4 py-3 text-[15px] text-ink shadow-xl">
      <span>{t.text}</span>
      {t.action && <button className="press -my-2 min-h-11 shrink-0 px-2 font-semibold text-accent"
        onClick={() => { t.action!.run(); toastStore.set(null) }}>{t.action.label}</button>}
    </div>}
    {c && createPortal(
      <div className="anim-fade fixed inset-0 z-[80] grid place-items-center bg-black/60 p-7" onClick={() => answer(false)}>
        <div role="alertdialog" aria-modal="true" aria-label={c.title} className="anim-rise w-full max-w-sm rounded-2xl bg-surface p-5 shadow-2xl" onClick={e => e.stopPropagation()}>
          <h2 className="font-title text-lg font-semibold">{c.title}</h2>
          <p className="mt-2 text-[15px] text-muted">{c.text}</p>
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <Button autoFocus onClick={() => answer(false)}>Cancelar</Button>
            <Button variant={c.danger ? 'danger' : 'primary'} onClick={() => answer(true)}>{c.ok}</Button>
          </div>
        </div>
      </div>, document.body)}
  </>
}
