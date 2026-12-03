import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, Check, Search, Sparkles } from 'lucide-react'
import { db } from '../db/db.ts'
import { completeWith, finishEntry, KIND_LABEL, newEntry, SHELF_LABEL, SHELVES, setShelf, updateEntry } from '../db/library.ts'
import type { Entry, Kind, Shelf } from '../db/types.ts'
import { ACCEPT, importFiles, type ImportResult } from '../files/import.ts'
import { saveCover } from '../lib/covers.ts'
import { plural } from '../lib/text.ts'
import { searchAll, type SearchState } from '../sources/index.ts'
import { go, workKey } from '../lib/router.ts'
import type { SearchFilter } from '../sources/types.ts'
import { Button, Field, inputClass, Segmented, Stars } from './controls.tsx'
import { Cover, CoverImage } from './Cover.tsx'
import { Sheet, toast } from './overlays.tsx'

const KINDS = Object.entries(KIND_LABEL) as [Kind, string][]

/** Abre el selector de archivos del sistema. */
export function pickFiles(multiple: boolean, accept = ACCEPT): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = multiple
    // iOS pone en gris los CBZ y CBR si se filtra por extensión: allí se deja elegir cualquiera.
    if (!/iPhone|iPad|Macintosh/.test(navigator.userAgent)) input.accept = accept
    input.style.display = 'none'
    const done = (files: File[]) => { input.remove(); resolve(files) }
    input.onchange = () => done([...(input.files ?? [])])
    input.oncancel = () => done([])
    document.body.append(input)
    input.click()
  })
}

export function ShelfSheet({ value, onPick, onClose }: { value?: Shelf; onPick: (s: Shelf) => void; onClose: () => void }) {
  return <Sheet title="¿En qué estantería?" onClose={onClose}>
    {SHELVES.map(s =>
      <button key={s} onClick={() => { onPick(s); onClose() }} className="press flex min-h-13 w-full items-center justify-between border-b border-line text-left text-[17px] last:border-0">
        {SHELF_LABEL[s]}{s === value && <Check size={20} className="text-accent" />}
      </button>)}
  </Sheet>
}

export function FinishSheet({ entry, onClose, onDone }: { entry: Entry; onClose: () => void; onDone?: () => void }) {
  const [rating, setRating] = useState(entry.rating)
  const [review, setReview] = useState(entry.review ?? '')
  const finished = entry.shelf === 'finished'
  return <Sheet title={finished ? 'Tu valoración' : '¿Lo marco como terminado?'} onClose={onClose}>
    <div className="flex flex-col items-center gap-3 pt-1 text-center">
      {!finished && <p className="text-muted">Has llegado al final de <span className="text-ink">{entry.title}</span>.</p>}
      <Stars value={rating} onChange={setRating} size={36} />
    </div>
    <textarea value={review} onChange={e => setReview(e.target.value)} rows={3} maxLength={1000} aria-label="Reseña"
      placeholder="¿Qué te ha parecido? (opcional)" className={`${inputClass} mt-3 resize-none`} />
    <div className="mt-4 flex flex-col gap-2">
      <Button variant="primary" onClick={async () => { await finishEntry(entry.id, rating, review); onDone?.(); onClose() }}>
        {finished ? 'Guardar' : 'Marcar como terminado'}</Button>
      {!finished && <Button variant="ghost" onClick={onClose}>Todavía no</Button>}
    </div>
  </Sheet>
}

const num = (s: string) => { const n = parseInt(s, 10); return n > 0 ? n : undefined }

export function EditSheet({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const [f, setF] = useState({
    title: entry.title, authors: entry.authors.join(', '), kind: entry.kind, year: String(entry.year ?? ''),
    chapters: String(entry.chapters ?? ''), volumes: String(entry.volumes ?? ''), pages: String(entry.pages ?? ''),
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    if (!f.title.trim()) return
    await updateEntry(entry.id, {
      title: f.title.trim(), authors: f.authors.split(',').map(s => s.trim()).filter(Boolean), kind: f.kind,
      year: num(f.year), chapters: num(f.chapters), volumes: num(f.volumes), pages: num(f.pages),
    })
    onClose()
  }
  return <Sheet title="Editar ficha" onClose={onClose}>
    <div className="flex flex-col gap-4 pt-1">
      <Field label="Título"><input className={inputClass} value={f.title} onChange={set('title')} /></Field>
      <Field label="Autor (varios, separados por comas)"><input className={inputClass} value={f.authors} onChange={set('authors')} /></Field>
      <Segmented label="Tipo" options={KINDS} value={f.kind} onChange={kind => setF({ ...f, kind })} />
      <div className="grid grid-cols-2 gap-3">
        {([['chapters', 'Capítulos'], ['volumes', 'Volúmenes'], ['pages', 'Páginas'], ['year', 'Año']] as const).map(([k, label]) =>
          <Field key={k} label={label}><input className={inputClass} inputMode="numeric" value={f[k]} onChange={set(k)} /></Field>)}
      </div>
      <Button onClick={async () => {
        const [img] = await pickFiles(false, 'image/*')
        if (!img) return
        try { await saveCover(entry.id, img); toast('Portada cambiada') } catch { toast('No puedo abrir esa imagen') }
      }}>Cambiar portada</Button>
      <Button variant="primary" disabled={!f.title.trim()} onClick={() => void save()}>Guardar</Button>
    </div>
  </Sheet>
}

/** Para lo que no sale en ningún catálogo. */
export function ManualSheet({ title, kind, onClose }: { title: string; kind: Kind; onClose: () => void }) {
  const [f, setF] = useState({ title, kind, author: '', chapters: '' })
  const add = async () => {
    const entry = newEntry({
      title: f.title.trim(), kind: f.kind, authors: f.author.split(',').map(s => s.trim()).filter(Boolean), chapters: num(f.chapters),
    })
    await db.entries.add(entry)
    onClose()
    go(`ficha/${entry.id}`)
  }
  return <Sheet title="Añadir a mano" onClose={onClose}>
    <form className="flex flex-col gap-4 pt-1" onSubmit={e => { e.preventDefault(); if (f.title.trim()) void add() }}>
      <Field label="Título"><input className={inputClass} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></Field>
      <Segmented label="Tipo" options={KINDS} value={f.kind} onChange={k => setF({ ...f, kind: k })} />
      <Field label="Autor (opcional)"><input className={inputClass} value={f.author} onChange={e => setF({ ...f, author: e.target.value })} /></Field>
      <Field label="Capítulos en total (opcional)"><input className={inputClass} inputMode="numeric" value={f.chapters} onChange={e => setF({ ...f, chapters: e.target.value })} /></Field>
      <Button type="submit" variant="primary" disabled={!f.title.trim()}>Añadir a «Quiero leer»</Button>
      <p className="text-center text-[14px] text-muted">La portada se pone después, en «Editar ficha».</p>
    </form>
  </Sheet>
}

/** Busca la ficha en las APIs para completar un título importado. */
export function MatchSheet({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const [q, setQ] = useState(entry.title)
  const [state, setState] = useState<SearchState | null>(null)
  const [busy, setBusy] = useState(false)
  const ctl = useRef<AbortController>(null)
  const run = (text: string) => {
    ctl.current?.abort()
    if (text.trim().length < 2) return
    ctl.current = new AbortController()
    setState({ works: [], pending: ['…'], errors: [] })
    const filter: SearchFilter = entry.kind === 'manga' ? 'manga' : entry.kind === 'novel' ? 'novel' : 'all'
    void searchAll(text.trim(), filter, ctl.current.signal, setState)
  }
  useEffect(() => { run(q); return () => ctl.current?.abort() }, [])
  return <Sheet title="Buscar la ficha" onClose={onClose}>
    <form className="flex gap-2" onSubmit={e => { e.preventDefault(); run(q) }}>
      <input type="search" enterKeyHint="search" aria-label="Título" className={inputClass} value={q} onChange={e => setQ(e.target.value)} />
      <Button type="submit" aria-label="Buscar"><Search size={20} /></Button>
    </form>
    <div className="mt-3 min-h-40">
      {state?.works.slice(0, 12).map(w =>
        <button key={workKey(w)} disabled={busy} className="press flex w-full gap-3 border-b border-line py-3 text-left last:border-0"
          onClick={async () => {
            setBusy(true)
            await completeWith(entry, w)
            toast('Ficha completada')
            onClose()
          }}>
          <CoverImage title={w.title} url={w.coverUrl} className="w-12 shrink-0 !rounded-md" />
          <span className="min-w-0">
            <span className="line-clamp-2 font-medium">{w.title}</span>
            <span className="line-clamp-1 text-[14px] text-muted">{[KIND_LABEL[w.kind], w.authors[0], w.year].filter(Boolean).join(', ')}</span>
          </span>
        </button>)}
      {!!state?.pending.length && <p className="anim-pulse py-4 text-center text-muted">Buscando…</p>}
      {state && !state.pending.length && !state.works.length && <p className="py-4 text-center text-muted">Sin resultados. Prueba con el título original.</p>}
    </div>
  </Sheet>
}

function NewEntryRow({ id }: { id: string }) {
  const entry = useLiveQuery(() => db.entries.get(id), [id])
  const [match, setMatch] = useState(false)
  if (!entry) return null
  return <div className="border-b border-line py-4 last:border-0">
    <div className="flex gap-3.5">
      <Cover entry={entry} className="w-16 shrink-0 self-start !rounded-lg" />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 font-title font-semibold">{entry.title}</p>
        <p className="line-clamp-1 text-[14px] text-muted">{entry.authors.join(', ') || 'Autor desconocido'}</p>
        <button className="press mt-1 flex min-h-10 items-center gap-1.5 text-[15px] font-medium text-accent" onClick={() => setMatch(true)}>
          <Sparkles size={16} />{entry.refs.length ? 'Cambiar la ficha' : 'Completar la ficha'}</button>
      </div>
    </div>
    <div className="mt-3"><Segmented label="Tipo" options={KINDS} value={entry.kind} onChange={kind => void updateEntry(id, { kind })} /></div>
    <div className="relative mt-2"><select aria-label="Estantería" value={entry.shelf} onChange={e => void setShelf(entry, e.target.value as Shelf)} className={`${inputClass} appearance-none pr-10`}>
      {SHELVES.map(s => <option key={s} value={s}>{SHELF_LABEL[s]}</option>)}
    </select>
      <ChevronDown size={18} className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-muted" /></div>
    {match && <MatchSheet entry={entry} onClose={() => setMatch(false)} />}
  </div>
}

/**
 * Importa archivos con su progreso y, al acabar, deja revisar las fichas nuevas.
 * El destino puede ser una función: iOS exige abrir el selector en el mismo toque,
 * así que la ficha se crea después de elegir.
 */
export function useImport() {
  const [progress, setProgress] = useState<{ done: number; total: number; name: string } | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  const start = async (to?: string | (() => Promise<string>)) => {
    const files = await pickFiles(true)
    if (!files.length) return
    setProgress({ done: 0, total: files.length, name: files[0].name })
    const target = typeof to === 'function' ? await to() : to
    const r = await importFiles(files, (done, name) => setProgress({ done, total: files.length, name }), target)
    setProgress(null)
    if (r.added.length || r.errors.length) return setResult(r)
    const n = r.attached.length
    toast(n ? `${plural(n, 'archivo añadido', 'archivos añadidos')} a ${r.attached[0].title}` : 'Ya tenías este archivo en la biblioteca')
  }

  const node = <>
    {progress && <div className="anim-fade fixed inset-0 z-[60] grid place-items-center bg-black/60 p-8">
      <div role="status" className="w-full max-w-xs rounded-2xl bg-surface p-6 text-center">
        <p className="font-title text-lg font-semibold">Importando{progress.total > 1 ? ` ${progress.done + 1} de ${progress.total}` : ''}</p>
        <p className="mt-1 truncate text-[14px] text-muted">{progress.name}</p>
        <div className="mt-4 h-1 overflow-hidden rounded-full bg-raised"><div className="anim-pulse h-full bg-accent transition-all" style={{ width: `${((progress.done + 0.5) / progress.total) * 100}%` }} /></div>
      </div>
    </div>}
    {result && <Sheet title={result.added.length ? 'Añadido a tu biblioteca' : 'No se ha podido importar'} onClose={() => setResult(null)}>
      {result.errors.map(e => <p key={e.name} className="mb-2 rounded-xl bg-bg px-4 py-3 text-[14px]"><span className="block truncate font-medium">{e.name}</span><span className="text-danger">{e.message}</span></p>)}
      {result.added.map(id => <NewEntryRow key={id} id={id} />)}
      {result.attached.length > 0 && <p className="py-2 text-[14px] text-muted">{plural(result.attached.length, 'volumen agrupado', 'volúmenes agrupados')} con su serie.</p>}
      {result.duplicates.length > 0 && <p className="py-2 text-[14px] text-muted">{plural(result.duplicates.length, 'archivo repetido omitido', 'archivos repetidos omitidos')}.</p>}
      <Button variant="primary" className="mt-3 w-full" onClick={() => setResult(null)}>Listo</Button>
    </Sheet>}
  </>
  return { start, node }
}
