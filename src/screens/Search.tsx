import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookmarkCheck, ExternalLink, Search as SearchIcon, X } from 'lucide-react'
import { db } from '../db/db.ts'
import { KIND_LABEL } from '../db/library.ts'
import { openWork, workKey } from '../lib/router.ts'
import { plural } from '../lib/text.ts'
import { searchAll, SOURCES, type SearchState } from '../sources/index.ts'
import { latest } from '../sources/standardebooks.ts'
import type { SearchFilter, Work } from '../sources/types.ts'
import { Chips, Empty } from '../ui/controls.tsx'
import { CoverImage } from '../ui/Cover.tsx'
import { ManualSheet } from '../ui/sheets.tsx'

const FILTERS: [SearchFilter, string][] = [
  ['all', 'Todo'], ['book', 'Libros'], ['manga', 'Manga'], ['novel', 'Novelas ligeras'], ['free', 'Gratis para leer'],
]

function Row({ work, saved }: { work: Work; saved: boolean }) {
  const facts = [
    work.year,
    work.chapters && plural(work.chapters, 'capítulo', 'capítulos'),
    work.volumes && plural(work.volumes, 'volumen', 'volúmenes'),
    work.kind !== 'book' && !work.chapters && work.status?.toLowerCase(),
  ].filter(Boolean)
  return <button onClick={() => openWork(work)} className="press flex w-full gap-4 py-3 text-left">
    <CoverImage title={work.title} author={work.authors[0]} url={work.coverUrl} coverKey={workKey(work)} className="w-[84px] shrink-0 self-start !rounded-lg" />
    <span className="min-w-0 flex-1 pt-0.5">
      <span className="line-clamp-2 font-title text-[17px] leading-snug font-semibold">{work.title}</span>
      <span className="mt-0.5 line-clamp-1 text-[15px] text-muted">{work.authors.join(', ')}</span>
      <span className="mt-1.5 block text-[14px] text-muted"><span className="text-ink">{KIND_LABEL[work.kind]}</span>{facts.length > 0 && <>, {facts.join(', ')}</>}</span>
      {work.free && <span className="mt-1.5 block text-[14px] font-medium text-accent">Gratis{work.status && `, en ${work.status.toLowerCase()}`}</span>}
      {!work.free && work.languages?.includes('es') && <span className="mt-1.5 block text-[14px] font-medium text-accent">En español</span>}
      {saved && <span className="mt-1.5 flex items-center gap-1 text-[14px]"><BookmarkCheck size={16} className="text-accent" />En tu biblioteca</span>}
    </span>
  </button>
}

export function Search() {
  const [text, setText] = useState('')
  const [filter, setFilter] = useState<SearchFilter>('all')
  const [state, setState] = useState<SearchState | null>(null)
  const [fresh, setFresh] = useState<Work[]>([])
  const saved = useLiveQuery(async () => new Set((await db.entries.toArray()).flatMap(e => e.refs.map(r => `${r.provider}:${r.id}`))), [])
  const [manual, setManual] = useState(false)
  const query = text.trim().replace(/\s+/g, ' ')
  const ready = query.length >= 2

  useEffect(() => {
    if (!ready) return setState(null)
    const ctl = new AbortController()
    setState({ works: [], pending: ['…'], errors: [] })
    // Espera a que deje de escribir para no malgastar peticiones.
    const t = setTimeout(() => void searchAll(query, filter, ctl.signal, setState), 500)
    return () => { clearTimeout(t); ctl.abort() }
  }, [query, filter, ready])

  useEffect(() => {
    if (filter !== 'free' || ready || fresh.length) return
    const ctl = new AbortController()
    latest(ctl.signal).then(setFresh, () => {})
    return () => ctl.abort()
  }, [filter, ready, fresh.length])

  const loading = !!state?.pending.length
  const isSaved = (w: Work) => w.refs.some(r => saved?.has(`${r.provider}:${r.id}`))

  return <>
    <header className="pt-5 pb-4"><h1 className="font-title text-[30px] leading-none font-bold">Buscar</h1></header>
    <div className="sticky top-0 z-10 -mx-5 bg-bg px-5 pb-3">
      <form role="search" className="relative" onSubmit={e => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur() }}>
        <SearchIcon size={20} className="absolute top-3.5 left-4 text-muted" />
        <input type="text" inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} aria-label="Buscar" placeholder="Título o autor"
          value={text} onChange={e => setText(e.target.value)} className="min-h-12 w-full rounded-xl bg-surface pr-12 pl-12" />
        {text && <button type="button" aria-label="Borrar" className="absolute top-0.5 right-0.5 grid size-11 place-items-center text-muted" onClick={() => setText('')}><X size={19} /></button>}
      </form>
      <div className="mt-3"><Chips label="Tipo" options={FILTERS} value={filter} onChange={setFilter} /></div>
    </div>

    {manual && <ManualSheet title={query} kind={filter === 'all' || filter === 'free' ? 'novel' : filter} onClose={() => setManual(false)} />}
    {!ready && (filter === 'free' && fresh.length > 0
      ? <section className="anim-rise"><h2 className="pt-2 pb-1 font-title text-xl font-semibold">Novedades de Standard Ebooks</h2>
        {fresh.map(w => <Row key={workKey(w)} work={w} saved={isSaved(w)} />)}</section>
      : <Empty icon={<SearchIcon size={46} strokeWidth={1.3} />}
        title={filter === 'free' ? 'Clásicos gratis y legales' : '¿Qué te apetece leer?'}
        text={filter === 'free' ? 'Libros de dominio público de Project Gutenberg y Standard Ebooks, para leer aquí mismo.' : 'Busca un libro, un manga o una novela ligera y añádelo a tu biblioteca.'} />)}

    {ready && state && <div aria-busy={loading}>
      {state.works.map(w => <Row key={workKey(w)} work={w} saved={isSaved(w)} />)}
      {loading && !state.works.length && [0, 1, 2, 3, 4].map(i => <div key={i} className="anim-pulse flex gap-4 py-3">
        <div className="aspect-[2/3] w-[84px] rounded-lg bg-surface" />
        <div className="flex-1 space-y-3 pt-2"><div className="h-5 w-4/5 rounded bg-surface" /><div className="h-4 w-1/2 rounded bg-surface" /></div>
      </div>)}
      {loading && state.works.length > 0 && <p role="status" className="anim-pulse py-4 text-center text-[14px] text-muted">Buscando en más sitios…</p>}
      {!loading && !state.works.length && !state.errors.length && <p className="py-12 text-center text-muted">No encuentro nada con «{query}». Prueba con el título original o con el autor.</p>}
      {state.errors.map(e => <p key={e.name} className="mt-2 rounded-xl bg-surface px-4 py-3 text-[14px] text-muted"><span className="font-medium text-ink">{e.name}</span>: {e.message}.</p>)}
      {filter !== 'free' && !loading && <div className="mt-4 border-t border-line pt-4 text-center">
        <p className="text-[15px] text-muted">¿No está lo que buscas?</p>
        <button className="press min-h-11 px-4 font-medium text-accent" onClick={() => setManual(true)}>Añadirlo a mano</button>
      </div>}
      {filter === 'free' && !loading && <div className="mt-4 text-[15px]">
        <p className="text-muted">También puedes buscar «{query}» en sus webs, descargar el EPUB e importarlo aquí:</p>
        {SOURCES.map(s => <a key={s.id} href={s.browseUrl(query)} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 font-medium text-accent">{s.name}<ExternalLink size={15} /></a>)}
      </div>}
    </div>}
  </>
}
