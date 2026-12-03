import Dexie, { type EntityTable, type Table } from 'dexie'
import { DB_NAME } from '../config.ts'
import type { Annotation, Blobs, BookFile, CacheRow, CoverRow, Entry, Prefs, Session, TranslationRow } from './types.ts'

export const db = new Dexie(DB_NAME) as Dexie & {
  entries: EntityTable<Entry, 'id'>
  files: EntityTable<BookFile, 'id'>
  blobs: EntityTable<Blobs, 'fileId'>
  covers: EntityTable<CoverRow, 'entryId'>
  annotations: EntityTable<Annotation, 'id'>
  sessions: EntityTable<Session, 'id'>
  cache: EntityTable<CacheRow, 'key'>
  translations: EntityTable<TranslationRow, 'key'>
  prefs: Table<{ id: string; value: Partial<Prefs> }, string>
}

db.version(1).stores({
  entries: 'id, shelf, kind, lastReadAt, addedAt',
  files: 'id, entryId',
  blobs: 'fileId',
  covers: 'entryId',
  annotations: 'id, fileId, entryId',
  sessions: 'id, day, entryId',
  cache: 'key, at',
  prefs: 'id',
})
db.version(2).stores({ translations: 'key, fileId' })

/** Sin crypto.randomUUID: no existe al probar por http en la red local. */
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')

/**
 * Los Blob se guardan tal cual (Safari los deja en disco y no llenan la memoria).
 * Si el navegador no admite Blob en IndexedDB, se guarda el contenido en bruto.
 */
export async function putBlob(table: 'blobs' | 'covers', id: string, blob: Blob) {
  const row = (b: Blob | ArrayBuffer) =>
    table === 'blobs' ? db.blobs.put({ fileId: id, blob: b }) : db.covers.put({ entryId: id, blob: b })
  try {
    await row(blob)
  } catch (e) {
    if (isQuota(e)) throw e
    await row(await blob.arrayBuffer())
  }
}

export const asBlob = (b: Blob | ArrayBuffer, type = '') => (b instanceof Blob ? b : new Blob([b], { type }))

export async function getFileBlob(fileId: string): Promise<Blob | null> {
  const row = await db.blobs.get(fileId)
  return row ? asBlob(row.blob) : null
}

export const isQuota = (e: unknown): boolean => {
  const err = e as { name?: string; inner?: { name?: string } } | null
  return err?.name === 'QuotaExceededError' || err?.inner?.name === 'QuotaExceededError'
}
