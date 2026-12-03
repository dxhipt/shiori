import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownUp, BookOpen, Check, LayoutGrid, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { db } from '../db/db.ts'
import { KIND_LABEL, SHELF_LABEL, SHELVES, setTrack } from '../db/library.ts'
import { setPrefs, usePrefs } from '../db/prefs.ts'
import type { BookFile, Entry, Kind, Prefs, Shelf } from '../db/types.ts'
import { entryProgress, nextFile, progressLabel } from '../lib/progress.ts'
import { naturalCompare, normalize } from '../lib/text.ts'
import { go, goTab } from '../lib/router.ts'
import { Button, Chips, Empty } from '../ui/controls.tsx'
import { Cover } from '../ui/Cover.tsx'
import { Sheet } from '../ui/overlays.tsx'
import { FinishSheet, useImport } from '../ui/sheets.tsx'

interface Item { entry: Entry; files: BookFile[]; progress: number | null }

const SORTS: [Prefs['librarySort'], string][] = [
  ['recent', 'Último leído'], ['added', 'Fecha añadida'], ['title', 'Título'], ['author', 'Autor'], ['progress', 'Progreso'],
]

const compare: Record<Prefs['librarySort'], (a: Item, b: Item) => number> = {
  recent: (a, b) => (b.entry.lastReadAt ?? 0) - (a.entry.lastReadAt ?? 0) || b.entry.addedAt - a.entry.addedAt,
  added: (a, b) => b.entry.addedAt - a.entry.addedAt,
  title: (a, b) => naturalCompare(a.entry.title, b.entry.title),
  author: (a, b) => naturalCompare(a.entry.authors[0] ?? 'zzz', b.entry.authors[0] ?? 'zzz') || naturalCompare(a.entry.title, b.entry.title),
  progress: (a, b) => (b.progress ?? 0) - (a.progress ?? 0),
}

const open = (id: string) => go(`ficha/${id}`, { cover: id })

/** Botón rápido para lo que leo en otro sitio. */
function PlusOne({ item, onEnd, className = '' }: { item: Item; onEnd: (e: Entry) => void; className?: string }) {
  const { entry, files } = item
  if (files.length || entry.kind === 'book' || entry.shelf === 'finished' || entry.shelf === 'dropped') return null
  return <button aria-label={`Más un capítulo de ${entry.title}`}
    onClick={async () => { if (await setTrack(entry.id, 'chapter', n => n + 1)) onEnd(entry) }}
    className={`press grid place-items-center rounded-full bg-black/75 text-[15px] font-semibold text-white ${className}`}>+1</button>
}

function Continue({ items, onEnd }: { items: Item[]; onEnd: (e: Entry) => void }) {
  return <section className="mb-5" aria-label="Seguir leyendo">
    <h2 className="mb-3 font-title text-xl font-semibold">Seguir leyendo</h2>
    <div className="no-bar -mx-5 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-4">
      {items.map(item => {
        const { entry, files, progress } = item
        const file = nextFile(files)
        const unit = entry.kind === 'book' ? 'page' : 'chapter'
        return <div key={entry.id} className="flex w-[84%] max-w-80 shrink-0 snap-start gap-4 rounded-2xl bg-surface p-3.5">
          <button aria-label={`Ficha de ${entry.title}`} onClick={() => open(entry.id)} className="press w-[44%] shrink-0"><Cover entry={entry} className="w-full" /></button>
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="line-clamp-3 font-title text-[17px] leading-snug font-semibold">{entry.title}</p>
            <p className="mt-1 line-clamp-1 text-[13px] text-muted">{file && files.length > 1 ? file.label : entry.authors[0]}</p>
            <div className="mt-auto">
              <p className="mb-1.5 text-[14px] text-muted">{progressLabel(entry, files)}</p>
              {progress != null && <div className="mb-3 h-1 overflow-hidden rounded-full bg-raised"><div className="h-full bg-accent" style={{ width: `${progress * 100}%` }} /></div>}
              {file
                ? <Button variant="primary" className="w-full !px-2" onClick={() => go(`leer/${file.id}`)}>Leer</Button>
                : <Button className="w-full !px-1 !text-[15px]" onClick={async () => { if (await setTrack(entry.id, unit, n => n + 1)) onEnd(entry) }}>
                  {unit === 'page' ? '+1 página' : '+1 capítulo'}</Button>}
            </div>
          </div>
        </div>
      })}
    </div>
  </section>
}

export function Library() {
  const prefs = usePrefs()
  const data = useLiveQuery(async () => {
    const [entries, files] = await Promise.all([db.entries.toArray(), db.files.toArray()])
    const by = new Map<string, BookFile[]>()
    for (const f of files) by.set(f.entryId, [...(by.get(f.entryId) ?? []), f])
    return entries.map((entry): Item => {
      const own = by.get(entry.id) ?? []
      return { entry, files: own, progress: entryProgress(entry, own) }
    })
  }, [])
  const [shelf, setShelf] = useState<Shelf | 'all'>('all')
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [menu, setMenu] = useState(false)
  const [ended, setEnded] = useState<Entry | null>(null)
  const importer = useImport()

  const sort = prefs?.librarySort ?? 'recent'
  const items = useMemo(() => {
    const q = normalize(query)
    return (data ?? [])
      .filter(({ entry: e }) => (shelf === 'all' || e.shelf === shelf) && (kind === 'all' || e.kind === kind)
        && (!q || normalize(`${e.title} ${e.authors.join(' ')}`).includes(q)))
      .sort(compare[sort])
  }, [data, shelf, kind, query, sort])
  const current = useMemo(() =>
    (data ?? []).filter(i => i.entry.shelf === 'reading' && i.entry.lastReadAt).sort(compare.recent).slice(0, 8), [data])

  if (!data || !prefs) return null
  const filtering = shelf !== 'all' || kind !== 'all' || !!query
  const count = (s: Shelf) => data.filter(i => i.entry.shelf === s).length

  return <>
    <header className="flex items-center justify-between pt-5 pb-4">
      <h1 className="font-title text-[30px] leading-none font-bold">Biblioteca</h1>
      {data.length > 0 && <div className="-mr-2 flex">
        <button aria-label="Buscar en la biblioteca" aria-expanded={searching} className="press grid size-11 place-items-center" onClick={() => { setSearching(!searching); setQuery('') }}><Search size={22} /></button>
        <button aria-label="Ordenar y filtrar" className="press relative grid size-11 place-items-center" onClick={() => setMenu(true)}>
          <SlidersHorizontal size={22} />{kind !== 'all' && <span className="absolute top-2 right-2 size-2 rounded-full bg-accent" />}</button>
        <button aria-label="Importar archivos" className="press grid size-11 place-items-center" onClick={() => void importer.start()}><Plus size={26} /></button>
      </div>}
    </header>

    {!data.length
      ? <Empty icon={<BookOpen size={52} strokeWidth={1.3} />} title="Tu biblioteca está vacía" text="Busca algo para leer o importa un archivo.">
        <Button variant="primary" onClick={() => goTab('buscar')}>Buscar algo para leer</Button>
        <Button onClick={() => void importer.start()}>Importar EPUB, PDF o CBZ</Button>
      </Empty>
      : <>
        {searching && <div className="anim-rise relative mb-4">
          <Search size={19} className="absolute top-3.5 left-3.5 text-muted" />
          <input autoFocus type="text" enterKeyHint="search" aria-label="Buscar en la biblioteca" placeholder="Título o autor" value={query} onChange={e => setQuery(e.target.value)}
            className="min-h-12 w-full rounded-xl bg-surface pr-12 pl-11" />
          {query && <button aria-label="Borrar" className="absolute top-0.5 right-0.5 grid size-11 place-items-center text-muted" onClick={() => setQuery('')}><X size={18} /></button>}
        </div>}
        {!filtering && current.length > 0 && <Continue items={current} onEnd={setEnded} />}
        <div className="mb-5">
          <Chips label="Estantería" value={shelf} onChange={setShelf}
            options={[['all', 'Todo'], ...SHELVES.filter(s => count(s) || s === shelf).map(s => [s, `${SHELF_LABEL[s]} ${count(s)}`] as [Shelf, string])]} />
        </div>
        {!items.length && <p className="py-12 text-center text-muted">No hay nada con estos filtros.</p>}
        {prefs.libraryView === 'grid'
          ? <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
            {items.map(item => <li key={item.entry.id} className="relative min-w-0">
              <button className="press block w-full text-left" onClick={() => open(item.entry.id)}>
                <Cover entry={item.entry} progress={item.progress} className="w-full" />
                <p className="mt-2.5 line-clamp-2 text-[15px] leading-snug font-medium">{item.entry.title}</p>
                <p className="mt-0.5 text-[13px] text-muted">{progressLabel(item.entry, item.files)}</p>
              </button>
              <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]"><PlusOne item={item} onEnd={setEnded} className="pointer-events-auto absolute right-2 bottom-3.5 size-11" /></div>
            </li>)}
          </ul>
          : <ul>
            {items.map(item => <li key={item.entry.id} className="flex items-center gap-3 border-b border-line last:border-0">
              <button className="press flex min-w-0 flex-1 gap-3.5 py-3 text-left" onClick={() => open(item.entry.id)}>
                <Cover entry={item.entry} progress={item.progress} className="w-14 shrink-0 !rounded-md" />
                <span className="min-w-0 self-center">
                  <span className="line-clamp-2 leading-snug font-medium">{item.entry.title}</span>
                  <span className="line-clamp-1 text-[14px] text-muted">{item.entry.authors[0] ?? KIND_LABEL[item.entry.kind]}</span>
                  <span className="block text-[13px] text-muted">{progressLabel(item.entry, item.files)}</span>
                </span>
              </button>
              <PlusOne item={item} onEnd={setEnded} className="size-11 shrink-0 !bg-raised !text-ink" />
            </li>)}
          </ul>}
      </>}

    {menu && <Sheet title="Ordenar y filtrar" onClose={() => setMenu(false)}>
      <h3 className="mb-2 text-[14px] text-muted">Tipo</h3>
      <Chips label="Tipo" value={kind} onChange={setKind} options={[['all', 'Todos'], ...(Object.entries(KIND_LABEL) as [Kind, string][])]} />
      <h3 className="mt-5 mb-1 flex items-center gap-1.5 text-[14px] text-muted"><ArrowDownUp size={14} />Ordenar por</h3>
      {SORTS.map(([v, label]) => <button key={v} aria-pressed={v === sort} onClick={() => void setPrefs({ librarySort: v })} className="flex min-h-12 w-full items-center justify-between border-b border-line last:border-0">
        {label}{v === sort && <Check size={19} className="text-accent" />}</button>)}
      <h3 className="mt-5 mb-2 text-[14px] text-muted">Vista</h3>
      <div className="grid grid-cols-2 gap-2">
        <Button aria-pressed={prefs.libraryView === 'grid'} variant={prefs.libraryView === 'grid' ? 'primary' : 'plain'} onClick={() => void setPrefs({ libraryView: 'grid' })}><LayoutGrid size={18} />Portadas</Button>
        <Button aria-pressed={prefs.libraryView === 'list'} variant={prefs.libraryView === 'list' ? 'primary' : 'plain'} onClick={() => void setPrefs({ libraryView: 'list' })}><List size={18} />Lista</Button>
      </div>
    </Sheet>}
    {ended && <FinishSheet entry={ended} onClose={() => setEnded(null)} />}
    {importer.node}
  </>
}
