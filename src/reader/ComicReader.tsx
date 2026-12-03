import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bookmark, ChevronLeft, SlidersHorizontal } from 'lucide-react'
import { db, uid } from '../db/db.ts'
import { saveFilePosition, updateEntry } from '../db/library.ts'
import { DEFAULT_PREFS, usePrefs } from '../db/prefs.ts'
import type { ComicFit, ComicMode } from '../db/types.ts'
import { FileError } from '../files/errors.ts'
import { openPages, PageCache, type PageSource } from '../files/pages.ts'
import { shrinkImage } from '../lib/covers.ts'
import { Button, Range, Segmented } from '../ui/controls.tsx'
import { Sheet } from '../ui/overlays.tsx'
import { useReadingSession, useWakeLock } from './hooks.ts'
import { PagedView } from './PagedView.tsx'
import type { ReaderProps } from './Reader.tsx'
import { VerticalView } from './VerticalView.tsx'

/** Miniaturas en pequeño, de una en una y solo las que se ven. */
class Thumbs {
  private map = new Map<number, Promise<string>>()
  private queue: Promise<unknown> = Promise.resolve()
  private closed = false
  constructor(private source: PageSource) {}
  get(i: number) {
    let p = this.map.get(i)
    if (!p) {
      p = this.queue.then(async () => {
        if (this.closed) throw new Error('cerrado')
        return URL.createObjectURL(await shrinkImage(await this.source.page(i, 140), 140, 0.7))
      })
      this.queue = p.catch(() => {})
      this.map.set(i, p)
      p.catch(() => this.map.delete(i))
    }
    return p
  }
  close() {
    this.closed = true
    for (const p of this.map.values()) void p.then(u => URL.revokeObjectURL(u)).catch(() => {})
  }
}

function Thumb({ index, thumbs, active, marked, onPick }: { index: number; thumbs: Thumbs; active: boolean; marked: boolean; onPick: (i: number) => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      thumbs.get(index).then(setUrl, () => {})
    }, { rootMargin: '0px 120px' })
    io.observe(ref.current!)
    return () => io.disconnect()
  }, [index, thumbs])
  return <button ref={ref} data-thumb={index} aria-label={`Ir a la página ${index + 1}`} aria-current={active ? 'page' : undefined} onClick={() => onPick(index)}
    className={`relative h-20 w-14 shrink-0 overflow-hidden rounded-md bg-white/10 ${active ? 'outline-2 outline-[#f2644b]' : ''}`}>
    {url && <img src={url} alt="" className="size-full object-cover" />}
    {marked && <Bookmark size={15} className="absolute -top-0.5 right-0.5 fill-[#f2644b] text-[#f2644b]" />}
    <span className="absolute inset-x-0 bottom-0 bg-black/65 text-center text-[11px] text-white tabular-nums">{index + 1}</span>
  </button>
}

export default function ComicReader({ file, entry, blob, onEnd, onClose }: ReaderProps) {
  const prefs = usePrefs() ?? DEFAULT_PREFS
  const [book, setBook] = useState<{ source: PageSource; cache: PageCache; thumbs: Thumbs } | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(file.page ?? 0)
  const [jump, setJump] = useState(0)
  const [slider, setSlider] = useState<number | null>(null)
  const [bars, setBars] = useState(false)
  const [sheet, setSheet] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const seen = useRef(new Set<number>())
  const asked = useRef(!!file.done)
  const session = useReadingSession(entry.id)
  useWakeLock(prefs.wakeLock)
  const marks = useLiveQuery(() => db.annotations.where('fileId').equals(file.id).toArray(), [file.id])

  const mode: ComicMode = entry.comicMode ?? (entry.kind === 'manga' ? prefs.mangaMode : 'ltr')
  const fit: ComicFit = entry.comicFit ?? 'screen'
  const rtl = mode === 'rtl'
  const count = book?.source.count ?? 0

  useEffect(() => {
    let alive = true
    let opened: { source: PageSource; cache: PageCache; thumbs: Thumbs } | undefined
    openPages(file.format, blob).then(source => {
      if (!alive) return source.close()
      // Los PDF se dibujan con margen para que el zoom siga nítido.
      const width = Math.min(2400, Math.round(Math.min(innerWidth, innerHeight) * devicePixelRatio * 1.7))
      opened = { source, cache: new PageCache(source, width), thumbs: new Thumbs(source) }
      setPage(p => Math.min(p, source.count - 1))
      setBook(opened)
    }).catch(e => {
      console.error(e)
      if (alive) setError(e instanceof FileError ? e.message : 'El archivo parece dañado')
    })
    return () => {
      alive = false
      opened?.cache.close()
      opened?.thumbs.close()
      opened?.source.close()
    }
  }, [file.id])

  const visit = useCallback((first: number, last: number, total: number) => {
    for (let i = first; i <= last; i++) if (!seen.current.has(i)) { seen.current.add(i); session.addPages(1) }
    session.touch()
    void saveFilePosition(file, { page: first, fraction: (last + 1) / total, pageCount: total })
  }, [file, session.addPages, session.touch])

  useEffect(() => { if (count) visit(Math.min(page, count - 1), Math.min(page, count - 1), count) }, [count])

  const onPage = useCallback((first: number, last: number) => { setPage(first); visit(first, last, count) }, [visit, count])
  // En vertical, seguir bajando esconde las barras.
  const onScrollPage = useCallback((first: number, last: number) => { setBars(false); onPage(first, last) }, [onPage])
  const toggle = useCallback(() => { session.touch(); setBars(b => !b) }, [session.touch])
  const finish = useCallback(() => { asked.current = true; onEnd() }, [onEnd])
  const goTo = (i: number) => { onPage(i, i); setJump(j => j + 1); setSlider(null) }

  useEffect(() => {
    if (bars) strip.current?.querySelector(`[data-thumb="${page}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [bars, page, mode])

  const close = () => {
    if (count && page >= count - 1 && !asked.current) return finish()
    onClose()
  }
  const mark = marks?.find(m => m.page === page)
  const toggleMark = async () => {
    if (mark) return void db.annotations.delete(mark.id)
    await db.annotations.add({ id: uid(), entryId: entry.id, fileId: file.id, type: 'bookmark', page, fraction: (page + 1) / count, createdAt: Date.now() })
  }

  if (error) return <div className="absolute inset-0 grid place-items-center bg-bg p-8 text-center">
    <div><p className="font-title text-xl font-semibold">No puedo abrirlo</p><p className="mt-2 text-muted">{error}</p><Button className="mt-6" onClick={onClose}>Volver</Button></div></div>

  const shown = slider ?? page
  const iconButton = 'press grid size-12 place-items-center'
  return <div className="absolute inset-0 overflow-hidden bg-black text-white">
    {!book && <p className="anim-pulse absolute inset-0 grid place-items-center text-white/60">Abriendo…</p>}
    {book && (mode === 'vertical'
      ? <VerticalView cache={book.cache} count={count} page={page} jump={jump} onPage={onScrollPage} onToggle={toggle} onEnd={finish} endLabel="Terminar" />
      : <PagedView cache={book.cache} count={count} page={page} fit={fit} rtl={rtl} onPage={onPage} onToggle={toggle} onEnd={finish} />)}

    <div inert={!bars} className={`absolute inset-x-0 top-0 z-10 bg-[#15181de8] pt-[var(--safe-t)] backdrop-blur-md transition-transform duration-250 ${bars ? '' : '-translate-y-full'}`}>
      <div className="flex h-13 items-center px-1">
        <button aria-label="Cerrar" className={iconButton} onClick={close}><ChevronLeft size={27} /></button>
        <div className="min-w-0 flex-1 text-center"><p className="truncate font-title font-semibold">{entry.title}</p>
          {file.label !== entry.title && <p className="truncate text-[12px] text-white/65">{file.label}</p>}</div>
        <button aria-label={mark ? 'Quitar marcador' : 'Poner marcador'} aria-pressed={!!mark} className={iconButton} onClick={() => void toggleMark()}><Bookmark size={23} className={mark ? 'fill-[#f2644b] text-[#f2644b]' : ''} /></button>
      </div>
    </div>
    {book && <div inert={!bars} className={`absolute inset-x-0 bottom-0 z-10 bg-[#15181de8] pb-[var(--safe-b)] backdrop-blur-md transition-transform duration-250 ${bars ? '' : 'translate-y-full'}`}>
      <div ref={strip} dir={rtl ? 'rtl' : 'ltr'} className="no-bar flex gap-2 overflow-x-auto px-4 pt-3 pb-1">
        {bars && Array.from({ length: count }, (_, i) => <Thumb key={i} index={i} thumbs={book.thumbs} active={i === page} marked={!!marks?.some(m => m.page === i)} onPick={goTo} />)}
        {!bars && <div className="h-20" />}
      </div>
      <div className="flex items-center gap-3 pr-1 pl-5">
        <div className="flex-1"><Range label="Página" rtl={rtl} min={0} max={Math.max(1, count - 1)} value={shown} text={`Página ${shown + 1} de ${count}`} onChange={setSlider} onCommit={goTo} /></div>
        <span className="min-w-16 text-center text-[14px] tabular-nums">{shown + 1} / {count}</span>
        <button aria-label="Modo de lectura" className={iconButton} onClick={() => setSheet(true)}><SlidersHorizontal size={22} /></button>
      </div>
    </div>}

    {sheet && <Sheet title="Modo de lectura" onClose={() => setSheet(false)}>
      <p className="mb-2 text-[14px] text-muted">Dirección</p>
      <Segmented label="Dirección" value={mode} onChange={comicMode => { void updateEntry(entry.id, { comicMode }); setJump(j => j + 1) }}
        options={[['rtl', 'Derecha a izquierda'], ['ltr', 'Izquierda a derecha'], ['vertical', 'Vertical']]} />
      {mode !== 'vertical' && <><p className="mt-5 mb-2 text-[14px] text-muted">Ajuste de página</p>
        <Segmented label="Ajuste de página" value={fit} onChange={comicFit => void updateEntry(entry.id, { comicFit })} options={[['screen', 'Pantalla'], ['width', 'Ancho'], ['height', 'Alto']]} />
        <p className="mt-4 text-[14px] text-muted">Con el móvil en horizontal se ven dos páginas a la vez.</p></>}
      <p className="mt-2 text-[14px] text-muted">Se recuerda para este título.</p>
    </Sheet>}
  </div>
}
