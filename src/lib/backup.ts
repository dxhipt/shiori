import { APP_NAME } from '../config.ts'
import { asBlob, db, putBlob } from '../db/db.ts'
import { getPrefs } from '../db/prefs.ts'
import type { Annotation, BookFile, Entry, Kind, Lang, Prefs, Session, Shelf } from '../db/types.ts'
import { createZip, openZip } from '../files/zip.ts'
import { FileError } from '../files/errors.ts'
import { dayKey } from './stats.ts'

const FORMAT = 'shiori-backup'
const VERSION = 1

export interface Backup {
  format: typeof FORMAT
  version: number
  exportedAt: string
  entries: Entry[]
  files: BookFile[]
  annotations: Annotation[]
  sessions: Session[]
  prefs: Partial<Prefs>
  covers: Record<string, string>
}

/* ---------- Lógica pura ---------- */

const KINDS: Kind[] = ['book', 'manga', 'novel', 'comic']
const SHELVES: Shelf[] = ['reading', 'want', 'finished', 'paused', 'dropped']
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const hasId = (v: unknown): v is { id: string } => isObj(v) && typeof v.id === 'string' && !!v.id
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const n = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const list = (v: unknown) => (Array.isArray(v) ? v.filter(hasId) : [])
// Solo direcciones web: nada de javascript: ni similares llegadas en un archivo ajeno.
const web = (v: unknown) => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : undefined)

/** Comprueba un archivo de copia y descarta lo que no se entienda. */
export function parseBackup(text: string): Backup {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new FileError('El archivo no es una copia de seguridad válida') }
  if (!isObj(raw) || raw.format !== FORMAT) throw new FileError(`El archivo no es una copia de ${APP_NAME}`)
  if (n(raw.version) > VERSION) throw new FileError('La copia es de una versión más nueva. Actualiza la app primero')

  const entries = list(raw.entries).map((e): Entry => {
    const x = e as Partial<Entry> & { id: string }
    return {
      ...x,
      title: typeof x.title === 'string' && x.title ? x.title : 'Sin título',
      kind: KINDS.includes(x.kind!) ? x.kind! : 'book',
      shelf: SHELVES.includes(x.shelf!) ? x.shelf! : 'want',
      authors: strings(x.authors), genres: strings(x.genres),
      refs: Array.isArray(x.refs) ? x.refs.filter(r => isObj(r) && typeof r.provider === 'string' && typeof r.id === 'string') : [],
      track: { chapter: n(x.track?.chapter), volume: n(x.track?.volume), page: n(x.track?.page) },
      coverUrl: web(x.coverUrl), link: web(x.link),
      languages: strings(x.languages).filter((l): l is Lang => l === 'es' || l === 'en'),
      read: Array.isArray(x.read) ? x.read.filter(r => isObj(r) && typeof r.site === 'string' && web(r.url) && (r.lang === 'es' || r.lang === 'en')) : [],
      addedAt: n(x.addedAt, Date.now()), updatedAt: n(x.updatedAt),
    }
  })
  const ids = new Set(entries.map(e => e.id))
  const owned = <T extends { entryId?: unknown }>(v: unknown) => (list(v) as unknown as T[]).filter(x => ids.has(x.entryId as string))
  const files = owned<BookFile>(raw.files).map(f => ({ ...f, fraction: n(f.fraction), order: n(f.order), size: n(f.size), addedAt: n(f.addedAt), downloadUrl: web(f.downloadUrl) }))
  const fileIds = new Set(files.map(f => f.id))
  return {
    format: FORMAT, version: VERSION, exportedAt: String(raw.exportedAt ?? ''),
    entries, files,
    annotations: owned<Annotation>(raw.annotations).filter(a => fileIds.has(a.fileId)),
    // Las sesiones de títulos ya borrados también cuentan en las estadísticas.
    sessions: (list(raw.sessions) as unknown as Session[]).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s.day))
      .map(s => ({ ...s, seconds: n(s.seconds), pages: n(s.pages), chapters: n(s.chapters) })),
    prefs: isObj(raw.prefs) ? raw.prefs as Partial<Prefs> : {},
    covers: isObj(raw.covers) ? Object.fromEntries(Object.entries(raw.covers).filter((c): c is [string, string] => ids.has(c[0]) && /^data:image\//.test(String(c[1])))) : {},
  }
}

/** Junta dos listas por id. Si un elemento está en las dos, se queda el más reciente. */
export function mergeById<T extends { id: string }>(mine: T[], theirs: T[], stamp: (x: T) => number): T[] {
  const map = new Map(mine.map(x => [x.id, x]))
  for (const t of theirs) {
    const m = map.get(t.id)
    if (!m || stamp(t) > stamp(m)) map.set(t.id, t)
  }
  return [...map.values()]
}

/* ---------- Exportar ---------- */

const toDataUrl = (b: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(r.result as string)
  r.onerror = () => reject(r.error)
  r.readAsDataURL(b)
})

export async function createBackup(): Promise<Backup> {
  const [entries, files, annotations, sessions, covers, prefs] = await Promise.all([
    db.entries.toArray(), db.files.toArray(), db.annotations.toArray(), db.sessions.toArray(), db.covers.toArray(), getPrefs(),
  ])
  // La clave de Google no sale del móvil.
  const { googleBooksKey: _, ...safe } = prefs
  return {
    format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), entries, files, annotations, sessions, prefs: safe,
    covers: Object.fromEntries(await Promise.all(covers.map(async c => [c.entryId, await toDataUrl(asBlob(c.blob, 'image/jpeg'))] as const))),
  }
}

const fileName = (suffix: string) => `${APP_NAME.toLowerCase()}-${suffix}-${dayKey()}`

export const exportJson = async () =>
  new File([JSON.stringify(await createBackup())], `${fileName('biblioteca')}.json`, { type: 'application/json' })

/** ZIP con la biblioteca y los archivos de los libros. */
export async function exportZip(onProgress: (done: number, total: number) => void) {
  const zip = createZip()
  await zip.add('biblioteca.json', new Blob([JSON.stringify(await createBackup())], { type: 'application/json' }))
  const ids = await db.blobs.toCollection().primaryKeys()
  for (const [i, id] of ids.entries()) {
    onProgress(i, ids.length)
    const [row, file] = await Promise.all([db.blobs.get(id), db.files.get(id)])
    if (row && file) await zip.add(`archivos/${id}.${file.format}`, asBlob(row.blob))
  }
  return new File([await zip.finish()], `${fileName('libros')}.zip`, { type: 'application/zip' })
}

/** En el iPhone abre «Compartir» (Guardar en Archivos); en el PC, descarga. Llamar desde un toque. */
export async function saveFile(file: File) {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true } catch (e) { if ((e as Error).name === 'AbortError') return false }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  return true
}

/* ---------- Importar ---------- */

async function restore(b: Backup) {
  const covers = await Promise.all(Object.entries(b.covers).map(async ([id, url]) => [id, await dataUrlToBlob(url)] as const))
  const have = new Set((await db.covers.toCollection().primaryKeys()))
  await db.transaction('rw', [db.entries, db.files, db.annotations, db.sessions, db.prefs], async () => {
    const empty = !(await db.entries.count())
    await db.entries.bulkPut(mergeById(await db.entries.toArray(), b.entries, e => Math.max(e.updatedAt, e.lastReadAt ?? 0)))
    await db.files.bulkPut(mergeById(await db.files.toArray(), b.files, f => f.lastReadAt ?? 0))
    await db.annotations.bulkPut(mergeById(await db.annotations.toArray(), b.annotations, a => a.createdAt))
    await db.sessions.bulkPut(mergeById(await db.sessions.toArray(), b.sessions, s => s.seconds + s.pages))
    // Los ajustes solo se traen a un móvil vacío: si ya la usas, mandan los tuyos.
    if (empty) {
      const row = await db.prefs.get('main')
      await db.prefs.put({ id: 'main', value: { ...b.prefs, ...(row?.value.googleBooksKey ? { googleBooksKey: row.value.googleBooksKey } : {}) } })
    }
  })
  for (const [id, blob] of covers) if (!have.has(id)) await putBlob('covers', id, blob)
}

// Sin fetch: la política de seguridad de la página podría no dejar abrir direcciones data:.
async function dataUrlToBlob(url: string) {
  const [head, body] = url.split(',', 2)
  const bytes = Uint8Array.from(atob(body ?? ''), c => c.charCodeAt(0))
  return new Blob([bytes], { type: head.slice(5).split(';')[0] })
}

export interface ImportSummary { entries: number; books: number; missing: number }

export async function importBackup(file: File, onProgress: (done: number, total: number) => void): Promise<ImportSummary> {
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  const isZip = magic[0] === 0x50 && magic[1] === 0x4b
  let backup: Backup
  let books = 0
  if (isZip) {
    const zip = await openZip(file)
    const text = await zip.text('biblioteca.json')
    if (!text) throw new FileError(`El ZIP no es una copia de ${APP_NAME}`)
    backup = parseBackup(text)
    await restore(backup)
    const known = new Set(backup.files.map(f => f.id))
    const items = zip.entries.filter(e => e.filename.startsWith('archivos/'))
    for (const [i, e] of items.entries()) {
      onProgress(i, items.length)
      const id = e.filename.slice(9).split('.')[0]
      if (!known.has(id) || await db.blobs.get(id)) continue
      await putBlob('blobs', id, await zip.blob(e))
      books++
    }
    await zip.close()
  } else {
    backup = parseBackup(await file.text())
    await restore(backup)
  }
  const present = new Set(await db.blobs.toCollection().primaryKeys())
  return { entries: backup.entries.length, books, missing: backup.files.filter(f => !present.has(f.id)).length }
}

export async function wipeAll() {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map(t => t.clear())))
  localStorage.clear()
  sessionStorage.clear()
  await caches?.delete('portadas').catch(() => {})
}
