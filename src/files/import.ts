import { db, isQuota, putBlob, uid } from '../db/db.ts'
import { newEntry, updateEntry } from '../db/library.ts'
import type { BookFile, Entry, FileFormat, Kind } from '../db/types.ts'
import { saveCover } from '../lib/covers.ts'
import { naturalCompare, normalize, parseVolume, plainText, volumeLabel, type VolumeInfo } from '../lib/text.ts'
import { mapGenres } from '../sources/openlibrary.ts'
import { FileError } from './errors.ts'
import { createZip, isPageImage, openZip, parseComicInfo } from './zip.ts'

export const ACCEPT = '.epub,.pdf,.cbz,.cbr,.cb7,.zip,application/epub+zip,application/pdf,application/vnd.comicbook+zip,application/vnd.comicbook-rar,application/x-cbz,application/x-cbr'

interface Inspected {
  format: FileFormat
  blob: Blob
  kind: Kind
  title: string
  authors: string[]
  synopsis?: string
  genres: string[]
  year?: number
  volume: VolumeInfo
  cover?: Blob | null
  pageCount?: number
}

const one = (v: unknown): string => {
  if (!v) return ''
  if (typeof v === 'string') return v
  if (Array.isArray(v)) return one(v[0])
  const o = v as Record<string, unknown>
  return one('name' in o ? o.name : Object.values(o)[0])
}
const many = (v: unknown): string[] => (Array.isArray(v) ? v : v ? [v] : []).map(one).filter(Boolean)
const baseName = (n: string) => n.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ').trim()

/** CBR y CB7 se convierten una sola vez a CBZ: así el lector solo entiende un formato y va rápido. */
async function convertArchive(file: File): Promise<Blob> {
  const { Archive } = await import('libarchive.js')
  Archive.init({ workerUrl: new URL('vendor/libarchive/worker-bundle.js', document.baseURI).href })
  const archive = await Archive.open(file)
  try {
    if (await archive.hasEncryptedData()) throw new FileError('El archivo tiene contraseña')
    const pages: { name: string; file: File }[] = []
    // Devuelve un árbol de carpetas con los File en las hojas.
    const walk = (node: object, path: string) => {
      for (const [key, value] of Object.entries(node)) {
        const name = path + key
        if (value instanceof File) { if (isPageImage(name)) pages.push({ name, file: value }) }
        else if (value && typeof value === 'object') walk(value, `${name}/`)
      }
    }
    walk(await archive.extractFiles(), '')
    if (!pages.length) throw new FileError('El archivo no contiene imágenes')
    pages.sort((a, b) => naturalCompare(a.name, b.name))
    const zip = createZip('application/vnd.comicbook+zip')
    for (const [i, p] of pages.entries())
      await zip.add(`${String(i + 1).padStart(4, '0')}.${p.name.split('.').pop()!.toLowerCase()}`, p.file)
    return await zip.finish()
  } finally {
    await archive.close().catch(() => {})
  }
}

async function inspectEpub(file: File): Promise<Inspected> {
  const zip = await openZip(file)
  // encryption.xml también se usa para las tipografías: solo es DRM si cifra otra cosa.
  const enc = await zip.text('META-INF/encryption.xml')
  const algorithms = [...(enc ?? '').matchAll(/EncryptionMethod[^>]*Algorithm="([^"]+)"/g)].map(m => m[1])
  const drm = zip.has('META-INF/rights.xml') || algorithms.some(a => !/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(a))
  await zip.close()
  if (drm) throw new FileError('Tiene protección anticopia (DRM) y solo se abre en la app de la tienda')

  const { makeBook } = await import('foliate-js/view.js')
  const book = await makeBook(file)
  const m = book.metadata ?? {}
  const title = one(m.title).trim() || baseName(file.name)
  const fromTitle = parseVolume(title, true)
  const volume = fromTitle.number != null ? fromTitle : parseVolume(file.name, true)
  const cover = await book.getCover?.().catch(() => null)
  book.destroy?.()
  return {
    format: 'epub', blob: file, kind: 'book', title: volume.number != null ? volume.series : title,
    authors: many(m.author).slice(0, 4), synopsis: plainText(one(m.description)) || undefined,
    genres: mapGenres(many(m.subject)), year: Number(one(m.published).slice(0, 4)) || undefined, volume, cover,
  }
}

async function inspectComic(file: File, blob: Blob): Promise<Inspected> {
  const zip = await openZip(blob)
  const pages = zip.pages()
  if (!pages.length) throw new FileError('No contiene un libro ni imágenes que pueda abrir')
  const info = parseComicInfo(await zip.text('ComicInfo.xml'))
  const parsed = parseVolume(file.name)
  const number = info.number ?? parsed.number
  const cover = await zip.blob(pages[0]).catch(() => null)
  await zip.close()
  return {
    format: 'cbz', blob, kind: 'manga', title: info.series || parsed.series,
    authors: info.writer ? info.writer.split(',').map(s => s.trim()).slice(0, 3) : [],
    synopsis: info.summary, genres: [], year: info.year,
    volume: { series: info.series || parsed.series, number, unit: number == null ? null : parsed.unit ?? 'volume' },
    cover, pageCount: pages.length,
  }
}

async function inspectPdf(file: File): Promise<Inspected> {
  const { openPdf } = await import('./pdf.ts')
  const pdf = await openPdf(file)
  try {
    const meta = await pdf.metadata().catch(() => ({ title: '', author: '' }))
    // Muchos PDF llevan como título el nombre del documento de Word.
    const good = meta.title && meta.title.length > 2 && !/\.(docx?|indd|pdf|qxd|rtf|odt)\b|microsoft word|untitled|about:blank|sin título/i.test(meta.title)
    const volume = parseVolume(file.name, true)
    return {
      format: 'pdf', blob: file, kind: 'book',
      title: volume.number != null ? volume.series : good ? meta.title! : baseName(file.name),
      authors: meta.author ? [meta.author] : [], genres: [], volume,
      cover: await pdf.page(0, 600).catch(() => null), pageCount: pdf.count,
    }
  } finally { pdf.close() }
}

async function inspect(file: File): Promise<Inspected> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  const ascii = String.fromCharCode(...head)
  // Se mira el contenido, no la extensión: hay muchos .cbr que en realidad son ZIP.
  if (ascii.startsWith('PK')) {
    const zip = await openZip(file)
    const epub = zip.has('META-INF/container.xml')
    await zip.close()
    return epub ? inspectEpub(file) : inspectComic(file, file)
  }
  if (ascii.includes('%PDF-')) return inspectPdf(file)
  if (ascii.startsWith('Rar!') || ascii.startsWith("7z\xBC\xAF")) return inspectComic(file, await convertArchive(file))
  throw new FileError('Formato no compatible. Uso EPUB, PDF, CBZ y CBR')
}

export interface ImportResult {
  added: string[]
  attached: { entryId: string; title: string; label: string }[]
  duplicates: string[]
  errors: { name: string; message: string }[]
}

const family = (k: Kind) => (k === 'manga' || k === 'comic' ? 'comic' : 'text')

async function findGroup(x: Inspected): Promise<Entry | undefined> {
  const key = normalize(x.title)
  const entries = (await db.entries.toArray()).filter(e => normalize(e.title) === key)
  const wanted = x.format === 'cbz' ? 'comic' : x.format === 'epub' ? 'text' : null
  const hit = entries.find(e => !wanted || family(e.kind) === wanted)
  if (!hit) return undefined
  // Un título que ya tiene archivo solo recibe otro si son volúmenes numerados.
  const files = await db.files.where('entryId').equals(hit.id).count()
  return files === 0 || x.volume.number != null ? hit : undefined
}

const orderOf = (v: VolumeInfo, count: number) =>
  v.number == null ? 1000 + count : v.unit === 'chapter' ? 100_000 + v.number : v.number

async function store(x: Inspected, file: File, entry: Entry, origin: BookFile['origin'], downloadUrl?: string) {
  const count = await db.files.where('entryId').equals(entry.id).count()
  const row: BookFile = {
    id: uid(), entryId: entry.id, name: file.name, label: volumeLabel(x.volume, count ? baseName(file.name) : x.title),
    format: x.format, size: x.blob.size, originalSize: file.size, order: orderOf(x.volume, count), origin, downloadUrl,
    pageCount: x.pageCount, fraction: 0, addedAt: Date.now(),
  }
  // Primero el contenido: si no cabe, no queda una ficha apuntando a nada.
  await putBlob('blobs', row.id, x.blob)
  await db.files.add(row)
  return row
}

/** Pide al navegador que no borre los datos si falta espacio. */
export const persist = () => void navigator.storage?.persist?.().catch(() => false)

async function importOne(file: File, result: ImportResult, target?: string) {
  const same = (await db.files.toArray()).filter(f => f.name === file.name && f.originalSize === file.size)
  for (const f of same) {
    if (target && f.entryId !== target) continue
    if (await db.blobs.get(f.id)) { result.duplicates.push(file.name); return }
    // Venía de una copia de seguridad: se recupera con su progreso y sus marcadores.
    const x = await inspect(file)
    await putBlob('blobs', f.id, x.blob)
    await db.files.update(f.id, { size: x.blob.size })
    const e = await db.entries.get(f.entryId)
    result.attached.push({ entryId: f.entryId, title: e?.title ?? file.name, label: f.label })
    return
  }

  const x = await inspect(file)
  const existing = target ? await db.entries.get(target) : await findGroup(x)
  const entry = existing ?? newEntry({
    kind: x.kind, title: x.title, authors: x.authors, synopsis: x.synopsis, genres: x.genres, year: x.year,
    pages: x.format === 'cbz' ? undefined : x.pageCount,
  })
  const row = await store(x, file, entry, 'import')
  if (existing) {
    if (!existing.coverVersion && !existing.coverUrl && x.cover) await saveCover(existing.id, x.cover).catch(() => {})
    if (existing.shelf === 'finished') await updateEntry(existing.id, { shelf: 'reading', finishedAt: undefined })
    result.attached.push({ entryId: existing.id, title: existing.title, label: row.label })
    return
  }
  await db.entries.add(entry)
  if (x.cover) await saveCover(entry.id, x.cover).catch(() => {})
  result.added.push(entry.id)
}

const message = (e: unknown) => {
  if (e instanceof FileError) return e.message
  if (isQuota(e)) return 'No queda espacio. Borra algún archivo desde Ajustes'
  console.error(e)
  return 'El archivo está dañado o no es compatible'
}

/** Importa archivos. Los volúmenes de una misma serie se agrupan bajo la misma ficha. */
export async function importFiles(files: File[], onProgress: (done: number, name: string) => void, target?: string): Promise<ImportResult> {
  persist()
  const result: ImportResult = { added: [], attached: [], duplicates: [], errors: [] }
  const sorted = [...files].sort((a, b) => naturalCompare(a.name, b.name))
  for (const [i, file] of sorted.entries()) {
    onProgress(i, file.name)
    try { await importOne(file, result, target) } catch (e) { result.errors.push({ name: file.name, message: message(e) }) }
  }
  return result
}

/** Guarda un libro descargado de una fuente legal en una ficha que ya existe. */
export async function attachDownload(entry: Entry, blob: Blob, downloadUrl: string): Promise<BookFile> {
  persist()
  const missing = (await db.files.where('entryId').equals(entry.id).toArray()).find(f => f.origin === 'download')
  if (missing) {
    await putBlob('blobs', missing.id, blob)
    return missing
  }
  const file = new File([blob], `${entry.title.replace(/[\\/:*?"<>|]/g, ' ')}.epub`, { type: 'application/epub+zip' })
  const x = await inspect(file)
  if (!entry.coverVersion && !entry.coverUrl && x.cover) await saveCover(entry.id, x.cover).catch(() => {})
  return store({ ...x, volume: { series: entry.title, number: null, unit: null }, title: entry.title }, file, entry, 'download', downloadUrl)
}

/** Vuelve a poner un archivo que falta (tras pasar la copia a otro móvil). */
export async function relinkFile(f: BookFile, file: File): Promise<string | null> {
  try {
    const x = await inspect(file)
    if (x.format !== f.format) return `Tiene que ser un ${f.format.toUpperCase()}, como el original`
    await putBlob('blobs', f.id, x.blob)
    await db.files.update(f.id, { size: x.blob.size, name: file.name, originalSize: file.size })
    return null
  } catch (e) { return message(e) }
}
