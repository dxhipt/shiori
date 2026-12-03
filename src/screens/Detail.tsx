import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, Check, ChevronDown, ChevronLeft, Download, Ellipsis, ExternalLink, FilePlus2, Minus, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { db } from '../db/db.ts'
import { addWork, deleteEntry, deleteFile, findByRefs, KIND_LABEL, restartEntry, setShelf, setTrack, SHELF_LABEL, updateEntry } from '../db/library.ts'
import type { BookFile, Entry, Lang, Shelf, Track } from '../db/types.ts'
import { attachDownload, relinkFile } from '../files/import.ts'
import { entryProgress, nextFile, percent, sortFiles, trackLimit } from '../lib/progress.ts'
import { back, getWork, go } from '../lib/router.ts'
import { downloadEpub, NeedsProxyError } from '../lib/net.ts'
import { formatBytes, plural } from '../lib/text.ts'
import { loadDetails, sourceById } from '../sources/index.ts'
import type { Work } from '../sources/types.ts'
import { Button, Stars } from '../ui/controls.tsx'
import { Cover, CoverImage } from '../ui/Cover.tsx'
import { confirmDialog, Sheet, toast } from '../ui/overlays.tsx'
import { EditSheet, FinishSheet, MatchSheet, pickFiles, ShelfSheet, useImport } from '../ui/sheets.tsx'

type Info = Pick<Entry, 'kind' | 'title' | 'authors' | 'year' | 'synopsis' | 'genres' | 'pages' | 'chapters' | 'volumes' | 'status' | 'link' | 'languages' | 'read' | 'refs'>

const LANG_LABEL: Record<Lang, string> = { es: 'español', en: 'inglés' }

const spanishShops = ({ title }: Info): [string, string][] => {
  const q = encodeURIComponent(title)
  return [
    ['Casa del Libro', `https://www.casadellibro.com/?query=${q}`],
    ['Google Play Libros', `https://play.google.com/store/search?q=${q}&c=books&hl=es`],
    ['Amazon', `https://www.amazon.es/s?k=${encodeURIComponent(`${title} español`)}&i=stripbooks`],
  ]
}

function Frame({ info, cover, menu, children }: { info: Info; cover: ReactNode; menu?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const long = (info.synopsis?.length ?? 0) > 320
  const facts: [string, ReactNode][] = ([
    ['Tipo', KIND_LABEL[info.kind]], ['Año', info.year], ['Capítulos', info.chapters], ['Volúmenes', info.volumes],
    ['Páginas', info.pages], [info.kind === 'book' ? 'Idioma' : 'Estado', info.status],
    ['Publicado en', info.languages?.map(l => LANG_LABEL[l]).join(' e ')],
  ] as [string, ReactNode][]).filter(([, v]) => v)
  const isFree = info.refs.some(r => sourceById(r.provider))
  return <div className="fixed inset-0 z-30 bg-bg">
    <div className="scroller absolute inset-0 pb-[calc(32px+var(--safe-b))]">
      <div className="sticky top-0 z-10 flex justify-between bg-linear-to-b from-bg via-bg/85 to-transparent px-2 pt-[calc(6px+var(--safe-t))] pb-4">
        <button aria-label="Volver" onClick={back} className="press grid size-11 place-items-center"><ChevronLeft size={28} /></button>
        {menu}
      </div>
      <article className="mx-auto max-w-xl px-5">
        <div className="mx-auto w-[58%] max-w-60">{cover}</div>
        <h1 className="mt-6 text-center font-title text-[26px] leading-tight font-bold text-balance">{info.title}</h1>
        {info.authors.length > 0 && <p className="mt-1.5 text-center text-muted">{info.authors.join(', ')}</p>}
        {children}
        {info.synopsis && <section className="mt-8">
          <h2 className="mb-2 font-title text-lg font-semibold">Sinopsis</h2>
          <p className={`whitespace-pre-line text-[16px] leading-relaxed text-ink/90 ${long && !open ? 'line-clamp-6' : ''}`}>{info.synopsis}</p>
          {long && <button className="min-h-11 font-medium text-accent" onClick={() => setOpen(!open)}>{open ? 'Ver menos' : 'Ver más'}</button>}
        </section>}
        {info.genres.length > 0 && <ul aria-label="Géneros" className="mt-5 flex flex-wrap gap-2">
          {info.genres.map(g => <li key={g} className="rounded-full bg-surface px-3 py-1.5 text-[14px]">{g}</li>)}</ul>}
        <dl className="mt-7 grid grid-cols-2 gap-x-6">
          {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-line py-2.5 text-[15px]"><dt className="text-muted">{k}</dt><dd className="text-right">{v}</dd></div>)}
        </dl>
        {!!info.read?.length && <section className="mt-8">
          <h2 className="font-title text-lg font-semibold">Webs oficiales</h2>
          {info.read.map(r => <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-between border-b border-line last:border-0">
            <span>{r.site}<span className="text-muted">, en {LANG_LABEL[r.lang]}</span></span><ExternalLink size={16} className="text-accent" /></a>)}
        </section>}
        {!isFree && <section className="mt-8">
          <h2 className="font-title text-lg font-semibold">Buscarlo en español</h2>
          <p className="mt-1 text-[14px] text-muted">Tiendas donde mirar si hay edición en español.</p>
          {spanishShops(info).map(([name, url]) => <a key={name} href={url} target="_blank" rel="noreferrer" className="flex min-h-12 items-center justify-between border-b border-line last:border-0">
            {name}<ExternalLink size={16} className="text-accent" /></a>)}
        </section>}
        {info.link && <a href={info.link} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-[15px] text-accent">Ver la ficha original<ExternalLink size={15} /></a>}
      </article>
    </div>
  </div>
}

/** Descarga un libro de dominio público y lo abre. */
function useDownload() {
  const [progress, setProgress] = useState<number | null | undefined>()
  const [blocked, setBlocked] = useState<string | null>(null)
  const ctl = useRef<AbortController>(null)
  useEffect(() => () => ctl.current?.abort(), [])
  const start = async (sourceId: string, data: string, getEntry: () => Promise<Entry>) => {
    const urls = sourceById(sourceId)?.downloadUrls(data)
    if (!urls) return
    ctl.current = new AbortController()
    const { signal } = ctl.current
    setProgress(null)
    try {
      const blob = await downloadEpub(urls, setProgress, signal)
      const file = await attachDownload(await getEntry(), blob, urls[0])
      if (!signal.aborted) go(`leer/${file.id}`)
    } catch (e) {
      if (signal.aborted) return
      if (e instanceof NeedsProxyError) setBlocked(urls[0])
      else toast(e instanceof Error ? e.message : 'No se ha podido descargar')
    } finally {
      if (!signal.aborted) setProgress(undefined)
    }
  }
  const node = blocked && <Sheet title="Descárgalo con Safari" onClose={() => setBlocked(null)}>
    <p className="text-muted">Esta fuente no deja descargar desde otras webs. Descarga el EPUB, vuelve aquí y añádelo con «Adjuntar mi archivo».</p>
    <a href={blocked} target="_blank" rel="noreferrer" onClick={() => setBlocked(null)} className="press mt-4 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent font-semibold text-on-accent"><Download size={19} />Descargar el EPUB</a>
    <p className="mt-4 text-[14px] text-muted">Para leerlo con un solo toque, configura el proxy gratuito: lo explica el archivo LEEME.</p>
  </Sheet>
  const label = progress === undefined ? 'Leer ahora' : progress === null ? 'Descargando…' : `Descargando ${percent(progress)} %`
  return { start, node, label, busy: progress !== undefined }
}

export function WorkDetail({ id }: { id: string }) {
  const [work, setWork] = useState<Work | undefined>(() => getWork(id))
  const saved = useLiveQuery(() => work ? findByRefs(work.refs) : undefined, [id])
  const [shelves, setShelves] = useState(false)
  const download = useDownload()
  const importer = useImport()
  const synced = useRef(false)

  useEffect(() => {
    if (!work) return go('buscar', { replace: true })
    const ctl = new AbortController()
    void loadDetails(work, ctl.signal).then(d => { if (d.synopsis && !ctl.signal.aborted) setWork({ ...work, ...d }) })
    return () => ctl.abort()
  }, [id])
  // Si se añadió antes de que llegara la sinopsis, se completa después.
  useEffect(() => {
    if (!saved || saved.synopsis || !work?.synopsis || synced.current) return
    synced.current = true
    void updateEntry(saved.id, { synopsis: work.synopsis })
  }, [saved, work])

  if (!work) return null
  const { free } = work
  const add = (shelf: Shelf) => addWork(work, shelf)
  return <Frame info={work} cover={<CoverImage hero title={work.title} author={work.authors[0]} url={work.coverUrl} className="w-full" />}>
    <div className="mt-6 flex flex-col gap-2.5">
      {free && <Button variant="primary" disabled={download.busy} onClick={() => void download.start(free.sourceId, free.data, () => add('reading'))}><BookOpen size={20} />{download.label}</Button>}
      {saved
        ? <Button variant={free ? 'plain' : 'primary'} onClick={() => go(`ficha/${saved.id}`, { replace: true })}><Check size={20} />En «{SHELF_LABEL[saved.shelf]}». Ver</Button>
        : <Button variant={free ? 'plain' : 'primary'} onClick={() => setShelves(true)}><Plus size={20} />Añadir a la biblioteca</Button>}
      <Button onClick={() => void importer.start(async () => (await add('want')).id)}><FilePlus2 size={19} />Adjuntar mi archivo</Button>
    </div>
    {shelves && <ShelfSheet onClose={() => setShelves(false)} onPick={async s => { await add(s); toast(`Añadido a «${SHELF_LABEL[s]}»`) }} />}
    {download.node}{importer.node}
  </Frame>
}

const UNITS: [keyof Track, string, string][] = [['chapter', 'Capítulo', 'capítulo'], ['volume', 'Volumen', 'volumen'], ['page', 'Página', 'página']]

/** Seguimiento manual de lo que leo en otro sitio. */
function Tracker({ entry, onEnd }: { entry: Entry; onEnd: () => void }) {
  const units = entry.kind === 'book' ? [UNITS[2]] : UNITS.slice(0, 2)
  const change = async (field: keyof Track, f: (n: number) => number) => { if (await setTrack(entry.id, field, f)) onEnd() }
  const [main, , mainName] = units[0]
  return <section aria-label="Seguimiento" className="mt-6 rounded-2xl bg-surface p-4">
    {units.map(([field, label]) => {
      const total = trackLimit(entry, field)
      return <div key={field} className="flex items-center justify-between py-1">
        <span>{label}{total ? <span className="text-muted"> de {total}</span> : null}</span>
        <span className="flex items-center">
          <button aria-label={`Quitar un ${label.toLowerCase()}`} className="press grid size-11 place-items-center text-muted" onClick={() => void change(field, n => n - 1)}><Minus size={20} /></button>
          <input key={entry.track[field]} aria-label={label} inputMode="numeric" defaultValue={entry.track[field]} onFocus={e => e.target.select()}
            onBlur={e => { const v = parseInt(e.target.value, 10); if (v >= 0 && v !== entry.track[field]) void change(field, () => v); else e.target.value = String(entry.track[field]) }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
            className="h-11 w-16 rounded-lg bg-bg text-center font-semibold tabular-nums" />
          <button aria-label={`Sumar un ${label.toLowerCase()}`} className="press grid size-11 place-items-center text-muted" onClick={() => void change(field, n => n + 1)}><Plus size={20} /></button>
        </span>
      </div>
    })}
    <Button variant="primary" className="mt-3 w-full" onClick={() => void change(main, n => n + 1)}>{`+1 ${mainName}`}</Button>
  </section>
}

export function EntryDetail({ id }: { id: string }) {
  const data = useLiveQuery(async () => {
    const entry = await db.entries.get(id)
    if (!entry) return null
    const files = sortFiles(await db.files.where('entryId').equals(id).toArray())
    const present = new Set(await db.blobs.where('fileId').anyOf(files.map(f => f.id)).primaryKeys())
    return { entry, files, present }
  }, [id])
  const [sheet, setSheet] = useState<'shelf' | 'menu' | 'edit' | 'match' | 'finish' | null>(null)
  const [fileMenu, setFileMenu] = useState<BookFile | null>(null)
  const importer = useImport()
  const download = useDownload()
  const close = () => setSheet(null)

  useEffect(() => { if (data === null) go('biblioteca', { replace: true }) }, [data])
  if (!data) return <div className="fixed inset-0 z-30 bg-bg" />
  const { entry, files, present } = data
  const progress = entryProgress(entry, files)
  const next = nextFile(files.filter(f => present.has(f.id)))
  const free = entry.refs.map(r => {
    const source = sourceById(r.provider)
    const stored = files.find(f => f.origin === 'download')?.downloadUrl
    const value = r.provider === 'gutenberg' ? r.id : stored ?? (r.provider === 'standardebooks' ? standardEpub(r.id) : undefined)
    return source && value ? { sourceId: source.id, data: value } : null
  }).find(Boolean)

  const restore = async (f: BookFile) => {
    if (f.origin === 'download' && free) return download.start(free.sourceId, free.data, async () => entry)
    const [file] = await pickFiles(false)
    if (file) toast(await relinkFile(f, file) ?? 'Archivo recuperado, con su progreso')
  }
  const remove = async () => {
    close()
    if (await confirmDialog({ title: '¿Borrar de la biblioteca?', text: `Se borran «${entry.title}», sus archivos, marcadores y notas.`, ok: 'Borrar', danger: true })) {
      await deleteEntry(id)
      back()
      toast('Borrado de la biblioteca')
    }
  }
  const row = 'press flex min-h-13 w-full items-center gap-3 border-b border-line text-left last:border-0'

  return <Frame info={entry} cover={<Cover hero entry={entry} className="w-full" />}
    menu={<button aria-label="Más opciones" onClick={() => setSheet('menu')} className="press grid size-11 place-items-center"><Ellipsis size={24} /></button>}>
    {files.length > 0 && progress != null && progress > 0 && progress < 1 && <div className="mx-auto mt-5 max-w-60">
      <div className="h-1 overflow-hidden rounded-full bg-raised"><div className="h-full bg-accent" style={{ width: `${progress * 100}%` }} /></div>
      <p className="mt-1.5 text-center text-[14px] text-muted">{percent(progress)} % leído</p>
    </div>}
    <div className="mt-6 flex flex-col gap-2.5">
      {next
        ? <Button variant="primary" onClick={() => go(`leer/${next.id}`)}><BookOpen size={20} /><span className="truncate">{next.fraction > 0 && !next.done ? 'Seguir leyendo' : 'Leer'}{files.length > 1 ? `: ${next.label}` : ''}</span></Button>
        : free && <Button variant="primary" disabled={download.busy} onClick={() => void download.start(free.sourceId, free.data, async () => entry)}><BookOpen size={20} />{download.label}</Button>}
      <Button onClick={() => setSheet('shelf')}>{SHELF_LABEL[entry.shelf]}<ChevronDown size={18} className="text-muted" /></Button>
    </div>
    {!files.length && entry.shelf !== 'finished' && <Tracker entry={entry} onEnd={() => setSheet('finish')} />}
    {(entry.shelf === 'finished' || entry.rating || entry.review) &&
      <button onClick={() => setSheet('finish')} className="press mt-6 w-full rounded-2xl bg-surface p-4 text-left">
        <span className="flex items-center justify-between"><span className="font-medium">Tu valoración</span><Stars value={entry.rating} size={20} /></span>
        <span className="mt-1.5 block whitespace-pre-line text-[15px] text-muted">{entry.review ?? 'Toca para poner una nota o escribir una reseña'}</span>
      </button>}

    <section className="mt-7" aria-label="Archivos">
      {files.length > 0 && <><h2 className="mb-1 font-title text-lg font-semibold">{files.length > 1 ? plural(files.length, 'volumen', 'volúmenes') : 'Archivo'}</h2>
        {files.map(f => <div key={f.id} className="flex items-center border-b border-line last:border-0">
          <button className="press min-w-0 flex-1 py-3 text-left" onClick={() => present.has(f.id) ? go(`leer/${f.id}`) : void restore(f)}>
            <span className="block truncate">{f.label}</span>
            <span className={`block text-[14px] ${present.has(f.id) ? 'text-muted' : 'text-danger'}`}>
              {present.has(f.id) ? `${f.format.toUpperCase()}, ${formatBytes(f.size)}${f.done ? ', leído' : f.fraction > 0 ? `, ${percent(f.fraction)} %` : ''}`
                : f.origin === 'download' ? 'No está en este móvil. Toca para descargarlo' : 'No está en este móvil. Toca para volver a añadirlo'}</span>
          </button>
          <button aria-label={`Opciones de ${f.label}`} onClick={() => setFileMenu(f)} className="press -mr-2 grid size-11 place-items-center text-muted"><Ellipsis size={20} /></button>
        </div>)}</>}
      <button className="press flex min-h-12 w-full items-center gap-2.5 font-medium text-accent" onClick={() => void importer.start(id)}><FilePlus2 size={19} />{files.length ? 'Añadir otro volumen' : 'Adjuntar mi archivo'}</button>
    </section>

    {sheet === 'shelf' && <ShelfSheet value={entry.shelf} onClose={close} onPick={s => {
      if (s === 'finished' && entry.shelf !== 'finished') setTimeout(() => setSheet('finish'))
      else void setShelf(entry, s)
    }} />}
    {sheet === 'finish' && <FinishSheet entry={entry} onClose={close} />}
    {sheet === 'edit' && <EditSheet entry={entry} onClose={close} />}
    {sheet === 'match' && <MatchSheet entry={entry} onClose={close} />}
    {sheet === 'menu' && <Sheet title="Opciones" onClose={close}>
      <button className={row} onClick={() => setSheet('edit')}>Editar ficha y totales</button>
      <button className={row} onClick={() => setSheet('match')}>Buscar la ficha en internet</button>
      {(progress === null || progress > 0) && <button className={row} onClick={async () => {
        close()
        if (await confirmDialog({ title: '¿Empezar de nuevo?', text: 'El progreso vuelve a cero. Los marcadores y la valoración se conservan.', ok: 'Empezar' })) await restartEntry(id)
      }}><RotateCcw size={19} />Leer otra vez desde el principio</button>}
      <button className={`${row} text-danger`} onClick={() => void remove()}><Trash2 size={19} />Borrar de la biblioteca</button>
    </Sheet>}
    {fileMenu && <Sheet title={fileMenu.label} onClose={() => setFileMenu(null)}>
      <p className="mb-2 truncate text-[14px] text-muted">{fileMenu.name}</p>
      <button className={row} onClick={async () => { await db.files.update(fileMenu.id, { done: !fileMenu.done }); setFileMenu(null) }}>{fileMenu.done ? 'Marcar como no leído' : 'Marcar como leído'}</button>
      <button className={`${row} text-danger`} onClick={async () => {
        const f = fileMenu
        setFileMenu(null)
        if (await confirmDialog({ title: '¿Quitar este archivo?', text: 'Se borran también su progreso, sus marcadores y sus notas.', ok: 'Quitar', danger: true })) await deleteFile(f.id)
      }}><Trash2 size={19} />Quitar archivo</button>
    </Sheet>}
    {importer.node}{download.node}
  </Frame>
}

/** El EPUB de Standard Ebooks se deduce de la dirección de la ficha. */
const standardEpub = (url: string) => {
  const path = url.split('/ebooks/')[1]
  return path ? `${url}/downloads/${path.replaceAll('/', '_')}.epub?source=feed` : undefined
}
