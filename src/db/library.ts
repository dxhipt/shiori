import { db, uid } from './db.ts'
import type { BookFile, Entry, Kind, Shelf, Track } from './types.ts'
import type { Work } from '../sources/types.ts'
import { applyTrack } from '../lib/progress.ts'
import { dayKey } from '../lib/stats.ts'
import { saveCoverFromUrl } from '../lib/covers.ts'

export const KIND_LABEL: Record<Kind, string> = { book: 'Libro', manga: 'Manga', novel: 'Novela ligera', comic: 'Cómic' }
export const SHELF_LABEL: Record<Shelf, string> = {
  reading: 'Leyendo', want: 'Quiero leer', finished: 'Terminados', paused: 'En pausa', dropped: 'Abandonados',
}
export const SHELVES = Object.keys(SHELF_LABEL) as Shelf[]

export const newEntry = (data: Partial<Entry> & Pick<Entry, 'title' | 'kind'>): Entry => ({
  id: uid(), authors: [], genres: [], refs: [], shelf: 'want',
  track: { chapter: 0, volume: 0, page: 0 }, addedAt: Date.now(), updatedAt: Date.now(), ...data,
})

export const fromWork = (w: Work) => ({
  kind: w.kind, title: w.title, authors: w.authors, year: w.year, synopsis: w.synopsis, genres: w.genres,
  pages: w.pages, chapters: w.chapters, volumes: w.volumes, status: w.status, coverUrl: w.coverUrl,
  refs: w.refs, link: w.link, languages: w.languages, read: w.read,
})

export async function findByRefs(refs: Entry['refs']): Promise<Entry | undefined> {
  const keys = new Set(refs.map(r => `${r.provider}:${r.id}`))
  return (await db.entries.toArray()).find(e => e.refs.some(r => keys.has(`${r.provider}:${r.id}`)))
}

export const updateEntry = (id: string, patch: Partial<Entry>) =>
  db.entries.update(id, { ...patch, updatedAt: Date.now() })

const shelfPatch = (shelf: Shelf): Partial<Entry> & { shelf: Shelf } =>
  ({ shelf, finishedAt: shelf === 'finished' ? Date.now() : undefined })

export async function addWork(w: Work, shelf: Shelf): Promise<Entry> {
  const existing = await findByRefs(w.refs)
  if (existing) return existing
  const entry = newEntry({ ...fromWork(w), ...shelfPatch(shelf) })
  await db.entries.add(entry)
  if (w.coverUrl) void saveCoverFromUrl(entry.id, w.coverUrl)
  return entry
}

export async function setShelf(entry: Entry, shelf: Shelf) {
  if (entry.shelf !== shelf) await updateEntry(entry.id, shelfPatch(shelf))
}

/** Rellena una ficha existente con los datos de una API sin tocar mi progreso ni mi valoración. */
export async function completeWith(entry: Entry, w: Work) {
  const data = Object.fromEntries(Object.entries(fromWork(w)).filter(([k, v]) =>
    v !== undefined && v !== '' && !(Array.isArray(v) && !v.length) && k !== 'refs'))
  const refs = [...entry.refs, ...w.refs.filter(r => !entry.refs.some(x => x.provider === r.provider && x.id === r.id))]
  await updateEntry(entry.id, { ...data, refs })
  if (w.coverUrl) await saveCoverFromUrl(entry.id, w.coverUrl)
}

/** Seguimiento manual. Devuelve true si con este cambio se llega al final. */
export async function setTrack(entryId: string, field: keyof Track, value: (current: number) => number) {
  return db.transaction('rw', db.entries, db.sessions, async () => {
    const entry = await db.entries.get(entryId)
    if (!entry) return false
    const change = applyTrack(entry, field, value(entry.track[field]))
    if (!change.delta) return false
    await updateEntry(entryId, { track: change.track, shelf: change.shelf, lastReadAt: Date.now() })
    // Una corrección grande (poner «voy por el 120») no es haber leído 120 capítulos hoy.
    if (field !== 'volume' && Math.abs(change.delta) <= (field === 'page' ? 100 : 5)) {
      await db.sessions.add({
        id: uid(), entryId, day: dayKey(), startedAt: Date.now(), seconds: 0,
        pages: field === 'page' ? change.delta : 0, chapters: field === 'chapter' ? change.delta : 0,
      })
    }
    return change.reachedEnd
  })
}

export async function saveFilePosition(file: BookFile, pos: Pick<BookFile, 'fraction'> & Partial<BookFile>) {
  const now = Date.now()
  await db.transaction('rw', db.files, db.entries, async () => {
    await db.files.update(file.id, { ...pos, lastReadAt: now })
    const entry = await db.entries.get(file.entryId)
    if (!entry) return
    const start = entry.shelf === 'want' || entry.shelf === 'paused' || entry.shelf === 'dropped'
    await updateEntry(entry.id, { lastReadAt: now, ...(start ? { shelf: 'reading' as const } : {}) })
  })
}

export async function finishEntry(id: string, rating: number | undefined, review: string) {
  await db.transaction('rw', db.entries, db.files, async () => {
    const entry = await db.entries.get(id)
    if (!entry) return
    await updateEntry(id, {
      shelf: 'finished', finishedAt: entry.finishedAt ?? Date.now(), rating, review: review.trim() || undefined,
    })
    await db.files.where('entryId').equals(id).modify({ done: true })
  })
}

/** Volver a leer desde el principio. */
export async function restartEntry(id: string) {
  await db.transaction('rw', db.entries, db.files, async () => {
    await updateEntry(id, { shelf: 'reading', finishedAt: undefined, track: { chapter: 0, volume: 0, page: 0 } })
    await db.files.where('entryId').equals(id)
      .modify({ done: false, fraction: 0, cfi: undefined, page: undefined, lastReadAt: undefined })
  })
}

export async function deleteFile(id: string) {
  await db.transaction('rw', db.files, db.blobs, db.annotations, db.translations, async () => {
    await db.translations.where('fileId').equals(id).delete()
    await db.annotations.where('fileId').equals(id).delete()
    await db.blobs.delete(id)
    await db.files.delete(id)
  })
}

export async function deleteEntry(id: string) {
  await db.transaction('rw', [db.entries, db.files, db.blobs, db.covers, db.annotations, db.translations], async () => {
    const ids = await db.files.where('entryId').equals(id).primaryKeys()
    await db.translations.where('fileId').anyOf(ids).delete()
    await db.blobs.bulkDelete(ids)
    await db.files.bulkDelete(ids)
    await db.annotations.where('entryId').equals(id).delete()
    await db.covers.delete(id)
    await db.entries.delete(id)
    // Las sesiones se conservan: el tiempo leído sigue contando en las estadísticas.
  })
}
