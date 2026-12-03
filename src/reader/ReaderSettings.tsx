import { AArrowDown, AArrowUp } from 'lucide-react'
import type { ReaderPrefs } from '../db/types.ts'
import { Button, Range, Segmented, Toggle } from '../ui/controls.tsx'
import { FONTS, THEMES } from './theme.ts'

/** Ajustes de lectura; los usan el lector y la pantalla de Ajustes. */
export function ReaderSettings({ value, onChange }: { value: ReaderPrefs; onChange: (p: Partial<ReaderPrefs>) => void }) {
  const size = (d: number) => onChange({ fontSize: Math.min(34, Math.max(13, value.fontSize + d)) })
  return <div className="flex flex-col gap-5">
    <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Tema">
      {(Object.keys(THEMES) as ReaderPrefs['theme'][]).map(k =>
        <button key={k} role="radio" aria-checked={value.theme === k} onClick={() => onChange({ theme: k })} style={{ background: THEMES[k].bg, color: THEMES[k].ink }}
          className={`press min-h-14 rounded-xl text-[14px] font-medium outline-offset-2 ${value.theme === k ? 'outline-2 outline-accent' : 'border border-line'}`}>{THEMES[k].label}</button>)}
    </div>
    <div className="flex items-center gap-3">
      <Button aria-label="Letra más pequeña" className="flex-1" onClick={() => size(-1)}><AArrowDown size={22} /></Button>
      <span className="w-12 text-center tabular-nums" aria-live="polite">{value.fontSize}</span>
      <Button aria-label="Letra más grande" className="flex-1" onClick={() => size(1)}><AArrowUp size={24} /></Button>
    </div>
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Fuente">
      {(Object.keys(FONTS) as ReaderPrefs['font'][]).map(k =>
        <button key={k} role="radio" aria-checked={value.font === k} onClick={() => onChange({ font: k })} style={{ fontFamily: FONTS[k].css.replaceAll(' Lector', k === 'literata' ? ' Variable' : ' Hyperlegible') }}
          className={`press min-h-12 rounded-xl bg-bg ${value.font === k ? 'outline-2 outline-accent' : ''}`}>{FONTS[k].label}</button>)}
    </div>
    <div>
      {([['lineHeight', 'Interlineado', 1.2, 2.2, 0.1], ['margin', 'Márgenes', 2, 16, 1]] as const).map(([k, label, min, max, step]) =>
        <div key={k} className="grid grid-cols-[7rem_1fr] items-center"><span>{label}</span>
          <Range label={label} value={value[k]} min={min} max={max} step={step} onChange={v => onChange({ [k]: Math.round(v * 10) / 10 })} /></div>)}
      <div className="flex min-h-12 items-center justify-between"><span>Texto justificado</span><Toggle label="Texto justificado" checked={value.justify} onChange={justify => onChange({ justify })} /></div>
    </div>
    <Segmented label="Modo de lectura" value={value.flow} onChange={flow => onChange({ flow })} options={[['paginated', 'Por páginas'], ['scrolled', 'Scroll continuo']]} />
  </div>
}
