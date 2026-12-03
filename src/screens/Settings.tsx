import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronRight } from 'lucide-react'
import { APP_NAME } from '../config.ts'
import { db } from '../db/db.ts'
import { deleteFile, KIND_LABEL } from '../db/library.ts'
import { setPrefs, usePrefs } from '../db/prefs.ts'
import type { ComicMode } from '../db/types.ts'
import { FileError } from '../files/errors.ts'
import { exportJson, exportZip, importBackup, saveFile, wipeAll } from '../lib/backup.ts'
import { formatBytes, plural } from '../lib/text.ts'
import { goTab } from '../lib/router.ts'
import { FONTS, THEMES } from '../reader/theme.ts'
import { ReaderSettings } from '../reader/ReaderSettings.tsx'
import { Button, Field, inputClass, Segmented, Toggle } from '../ui/controls.tsx'
import { confirmDialog, Sheet, toast } from '../ui/overlays.tsx'
import { pickFiles } from '../ui/sheets.tsx'

const Group = ({ title, children }: { title: string; children: ReactNode }) =>
  <section className="mb-8"><h2 className="mb-2 font-title text-lg font-semibold">{title}</h2><div className="rounded-2xl bg-surface px-4">{children}</div></section>

const line = 'flex min-h-14 w-full items-center justify-between gap-4 border-b border-line py-2 text-left last:border-0'

const Link = ({ label, detail, onClick, danger }: { label: string; detail?: ReactNode; onClick: () => void; danger?: boolean }) =>
  <button className={`press ${line} ${danger ? 'text-danger' : ''}`} onClick={onClick}>
    <span className="min-w-0">{label}{detail && <span className="block text-[14px] text-muted">{detail}</span>}</span>
    <ChevronRight size={19} className="shrink-0 text-muted" /></button>

export function Settings() {
  const prefs = usePrefs()
  const [sheet, setSheet] = useState<'reader' | 'space' | 'advanced' | null>(null)
  const [busy, setBusy] = useState('')
  const [ready, setReady] = useState<File | null>(null)
  const [safe, setSafe] = useState<boolean>()
  const space = useLiveQuery(async () => {
    const [files, present, entries] = await Promise.all([db.files.toArray(), db.blobs.toCollection().primaryKeys(), db.entries.toArray()])
    const have = new Set(present), byId = new Map(entries.map(e => [e.id, e]))
    const stored = files.filter(f => have.has(f.id)).map(f => ({ ...f, entry: byId.get(f.entryId) })).sort((a, b) => b.size - a.size)
    const finished = stored.filter(f => f.origin === 'download' && f.entry?.shelf === 'finished')
    const sum = (l: typeof stored) => l.reduce((s, f) => s + f.size, 0)
    return { stored, finished, total: sum(stored), freeable: sum(finished), entries: entries.length }
  }, [])
  useEffect(() => { void navigator.storage?.persisted?.().then(setSafe) }, [space?.stored.length])
  if (!prefs || !space) return null

  const prepare = async (make: () => Promise<File>) => {
    setBusy('Preparando la copia…')
    try { setReady(await make()) } catch (e) { console.error(e); toast('No se ha podido crear la copia. Puede que falte espacio') } finally { setBusy('') }
  }
  const restore = async () => {
    const [file] = await pickFiles(false, '.json,.zip,application/json,application/zip')
    if (!file) return
    setBusy('Recuperando la copia…')
    try {
      const r = await importBackup(file, (i, n) => setBusy(`Recuperando libros: ${i + 1} de ${n}`))
      toast(`${plural(r.entries, 'título recuperado', 'títulos recuperados')}${r.missing ? `. Faltan ${plural(r.missing, 'archivo', 'archivos')}: se añaden desde su ficha` : ''}`)
      goTab('biblioteca')
    } catch (e) {
      if (!(e instanceof FileError)) console.error(e)
      toast(e instanceof FileError ? e.message : 'No se ha podido recuperar la copia')
    } finally { setBusy('') }
  }
  const freeFinished = async () => {
    if (!await confirmDialog({ title: '¿Borrar los descargados ya leídos?', text: `Se liberan ${formatBytes(space.freeable)}. Las fichas y tu valoración se quedan, pero se borran sus marcadores y notas.`, ok: 'Borrar', danger: true })) return
    for (const f of space.finished) await deleteFile(f.id)
    toast('Espacio liberado')
  }
  const wipe = async () => {
    setSheet(null)
    if (!await confirmDialog({ title: '¿Borrar todo?', text: 'Se borran la biblioteca, los archivos, el progreso y los ajustes de este móvil. No se puede deshacer: haz antes una copia.', ok: 'Borrar todo', danger: true })) return
    await wipeAll()
    location.hash = ''
    location.reload()
  }
  const r = prefs.reader

  return <>
    <header className="pt-5 pb-5"><h1 className="font-title text-[30px] leading-none font-bold">Ajustes</h1></header>

    <Group title="Lectura">
      <Link label="Libros y novelas" detail={`${FONTS[r.font].label}, tamaño ${r.fontSize}, tema ${THEMES[r.theme].label.toLowerCase()}`} onClick={() => setSheet('reader')} />
      <div className="border-b border-line py-3"><p className="mb-2">Dirección del manga</p>
        <Segmented<ComicMode> label="Dirección del manga" value={prefs.mangaMode} onChange={mangaMode => void setPrefs({ mangaMode })} options={[['rtl', 'Derecha a izq.'], ['ltr', 'Izq. a derecha'], ['vertical', 'Vertical']]} /></div>
      <div className={line}><span>Pantalla encendida al leer{!('wakeLock' in navigator) && <span className="block text-[14px] text-muted">Este navegador no lo permite</span>}</span>
        <Toggle label="Pantalla encendida al leer" checked={prefs.wakeLock} onChange={wakeLock => void setPrefs({ wakeLock })} /></div>
    </Group>

    <Group title="Aspecto"><div className="py-3"><Segmented label="Aspecto" value={prefs.appTheme} onChange={appTheme => void setPrefs({ appTheme })} options={[['dark', 'Oscuro'], ['light', 'Claro'], ['system', 'Como el móvil']]} /></div></Group>

    <Group title="Copia de seguridad">
      <Link label="Guardar biblioteca y progreso" detail="Un archivo pequeño, sin los libros" onClick={() => void prepare(exportJson)} />
      <Link label="Guardar también los libros" detail={space.total ? `Un ZIP de unos ${formatBytes(space.total)}` : 'Aún no hay archivos'} onClick={() => void prepare(() => exportZip((i, n) => setBusy(`Preparando libros: ${i + 1} de ${n}`)))} />
      <Link label="Recuperar una copia" detail="Se junta con lo que ya tengas" onClick={() => void restore()} />
    </Group>

    <Group title="Espacio">
      <Link label="Archivos guardados" detail={space.stored.length ? `${plural(space.stored.length, 'archivo', 'archivos')}, ${formatBytes(space.total)}` : 'Ninguno'} onClick={() => setSheet('space')} />
      {space.finished.length > 0 && <Link label="Borrar descargados ya leídos" detail={`Libera ${formatBytes(space.freeable)}`} onClick={() => void freeFinished()} />}
      {safe === false && <p className="py-3 text-[14px] text-muted">El navegador podría borrar los datos si falta espacio. Instala la app en la pantalla de inicio y haz copias.</p>}
    </Group>

    <Group title="Más">
      <Link label="Fuentes y conexión" detail="Proxy de descargas y Google Books" onClick={() => setSheet('advanced')} />
      <Link label="Borrar todos los datos" danger onClick={() => void wipe()} />
    </Group>
    <p className="pb-4 text-center text-[13px] text-muted">{APP_NAME} {__APP_VERSION__}. Datos de Open Library, AniList, Google Books, Project Gutenberg y Standard Ebooks.</p>

    {sheet === 'reader' && <Sheet title="Ajustes de lectura" onClose={() => setSheet(null)}>
      <ReaderSettings value={r} onChange={p => void setPrefs({ reader: { ...r, ...p } })} />
      <p className="mt-4 text-[14px] text-muted">Valen para todos los libros, menos los que tengan ajustes propios.</p></Sheet>}
    {sheet === 'space' && <Sheet title={`Archivos: ${formatBytes(space.total)}`} onClose={() => setSheet(null)}>
      {!space.stored.length && <p className="py-8 text-center text-muted">No hay archivos guardados.</p>}
      {space.stored.map(f => <div key={f.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
        <div className="min-w-0 flex-1"><p className="truncate">{f.entry?.title}{f.label !== f.entry?.title && `, ${f.label}`}</p>
          <p className="text-[14px] text-muted">{f.entry && KIND_LABEL[f.entry.kind]}, {formatBytes(f.size)}{f.done && ', leído'}</p></div>
        <button className="press min-h-11 px-1 text-danger" onClick={async () => {
          if (await confirmDialog({ title: '¿Quitar este archivo?', text: 'Se borran también su progreso, sus marcadores y sus notas. La ficha se queda.', ok: 'Quitar', danger: true })) await deleteFile(f.id)
        }}>Quitar</button></div>)}</Sheet>}
    {sheet === 'advanced' && <Sheet title="Fuentes y conexión" onClose={() => setSheet(null)}><Advanced proxy={prefs.proxyUrl} apiKey={prefs.googleBooksKey} onClose={() => setSheet(null)} /></Sheet>}
    {busy && <div className="anim-fade fixed inset-0 z-[60] grid place-items-center bg-black/60 p-8"><p role="status" className="anim-pulse rounded-2xl bg-surface px-7 py-6">{busy}</p></div>}
    {ready && <Sheet title="La copia está lista" onClose={() => setReady(null)}>
      <p className="text-muted">{ready.name}, {formatBytes(ready.size)}. Guárdala en Archivos o en iCloud Drive.</p>
      <Button variant="primary" className="mt-4 w-full" onClick={async () => { if (await saveFile(ready)) setReady(null) }}>Guardar</Button></Sheet>}
  </>
}

function Advanced({ proxy, apiKey, onClose }: { proxy: string; apiKey: string; onClose: () => void }) {
  const [p, setP] = useState(proxy)
  const [k, setK] = useState(apiKey)
  const bad = !!p.trim() && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(p.trim())
  return <form className="flex flex-col gap-5" onSubmit={async e => {
    e.preventDefault()
    if (bad) return
    await setPrefs({ proxyUrl: p.trim().replace(/\/+$/, ''), googleBooksKey: k.trim() })
    localStorage.removeItem('googlebooks-blocked')
    await db.cache.clear()
    toast('Guardado')
    onClose()
  }}>
    <Field label="Dirección del proxy de descargas" hint={bad ? <span className="text-danger">Tiene que empezar por https://</span> : 'Hace falta para descargar de Gutenberg y Standard Ebooks con un toque. Cómo crearlo gratis: archivo LEEME.'}>
      <input className={inputClass} type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="https://shiori-proxy.tu-usuario.workers.dev" value={p} onChange={e => setP(e.target.value)} /></Field>
    <Field label="Clave de Google Books (opcional y gratuita)" hint="Google ya no deja buscar sin clave. Sin ella, los libros salen de Open Library.">
      <input className={inputClass} type="text" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={k} onChange={e => setK(e.target.value)} /></Field>
    <Button type="submit" variant="primary" disabled={bad}>Guardar</Button>
  </form>
}
