import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'
import { Star } from 'lucide-react'

const VARIANT = {
  primary: 'bg-accent text-on-accent font-semibold',
  plain: 'bg-raised text-ink font-medium',
  ghost: 'text-accent font-medium',
  danger: 'bg-raised text-danger font-semibold',
}

export function Button({ variant = 'plain', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT }) {
  return <button type="button" {...p}
    className={`press inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-[16px] leading-tight ${VARIANT[variant]} ${className}`} />
}

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: [T, ReactNode][]; value: T; onChange: (v: T) => void; label: string
}) {
  return <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-bg p-1">
    {options.map(([v, text]) =>
      <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}
        className={`min-h-10 flex-1 rounded-lg px-1.5 text-[14px] leading-tight transition-colors ${v === value ? 'bg-raised font-semibold text-ink' : 'text-muted'}`}>{text}</button>)}
  </div>
}

export function Chips<T extends string>({ options, value, onChange, label }: {
  options: [T, string][]; value: T; onChange: (v: T) => void; label: string
}) {
  return <div role="radiogroup" aria-label={label} className="no-bar -mx-5 flex gap-2 overflow-x-auto px-5">
    {options.map(([v, text]) =>
      <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}
        className={`press min-h-10 shrink-0 rounded-full px-4 text-[15px] ${v === value ? 'bg-ink font-semibold text-bg' : 'bg-surface text-muted'}`}>{text}</button>)}
  </div>
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
    className={`relative h-8 w-[52px] shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-raised'}`}>
    <span className={`absolute top-[3px] left-[3px] size-[26px] rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
  </button>
}

export function Range({ value, min, max, step = 1, onChange, onCommit, label, rtl, text }: {
  value: number; min: number; max: number; step?: number; label: string; rtl?: boolean; text?: string
  onChange: (v: number) => void; onCommit?: (v: number) => void
}) {
  const commit = (e: { currentTarget: HTMLInputElement }) => onCommit?.(Number(e.currentTarget.value))
  return <input type="range" aria-label={label} aria-valuetext={text} dir={rtl ? 'rtl' : undefined} {...{ min, max, step, value }}
    style={{ '--fill': `${max > min ? ((value - min) / (max - min)) * 100 : 100}%` } as CSSProperties}
    onChange={e => onChange(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} />
}

export function Stars({ value, onChange, size = 34 }: { value?: number; onChange?: (v: number | undefined) => void; size?: number }) {
  const icon = (n: number) => <Star size={size} strokeWidth={1.6} className={n <= (value ?? 0) ? 'fill-accent text-accent' : 'text-muted'} />
  if (!onChange) return <span className="flex gap-0.5" role="img" aria-label={`${value ?? 0} de 5 estrellas`}>{[1, 2, 3, 4, 5].map(n => <span key={n}>{icon(n)}</span>)}</span>
  return <div className="flex justify-center" role="group" aria-label="Nota">
    {[1, 2, 3, 4, 5].map(n =>
      <button key={n} type="button" aria-label={`${n} ${n === 1 ? 'estrella' : 'estrellas'}`} aria-pressed={n === value}
        className="press grid size-12 place-items-center" onClick={() => onChange(n === value ? undefined : n)}>{icon(n)}</button>)}
  </div>
}

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) =>
  <label className="block">
    <span className="mb-1.5 block text-[14px] text-muted">{label}</span>
    {children}
    {hint && <span className="mt-1.5 block text-[13px] text-muted">{hint}</span>}
  </label>

export const inputClass = 'block w-full min-h-12 rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink focus:border-accent'

export function Empty({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return <div className="anim-rise mx-auto flex max-w-xs flex-col items-center px-2 py-14 text-center">
    <div className="text-muted">{icon}</div>
    <h2 className="mt-4 font-title text-xl font-semibold">{title}</h2>
    <p className="mt-2 text-[15px] text-muted">{text}</p>
    {children && <div className="mt-6 flex w-full flex-col gap-2.5">{children}</div>}
  </div>
}

export const Bar = ({ value, className = '' }: { value: number; className?: string }) =>
  <div className={`h-1 overflow-hidden rounded-full bg-ink/15 ${className}`}>
    <div className="h-full rounded-full bg-accent" style={{ width: `${value * 100}%` }} />
  </div>
