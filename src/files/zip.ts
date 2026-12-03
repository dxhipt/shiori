import { BlobReader, BlobWriter, configure, TextWriter, ZipReader, ZipWriter, type Entry as ZipEntry, type FileEntry } from '@zip.js/zip.js'
import { naturalCompare } from '../lib/text.ts'

configure({ useWebWorkers: false })

const MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', jxl: 'image/jxl',
}
const ext = (n: string) => n.split('.').pop()!.toLowerCase()
export const isPageImage = (n: string) => ext(n) in MIME && !/(^|\/)(__MACOSX|\.)/.test(n)

const isFile = (e: ZipEntry): e is FileEntry => !e.directory

/** Abre un ZIP leyendo solo lo necesario: un CBZ de 300 MB no se carga entero en memoria. */
export async function openZip(blob: Blob) {
  const reader = new ZipReader(new BlobReader(blob))
  const entries = (await reader.getEntries()).filter(isFile)
  const find = (name: string) => entries.find(e => e.filename.toLowerCase() === name.toLowerCase())
  return {
    entries,
    has: (name: string) => !!find(name),
    text: async (name: string) => { const e = find(name); return e ? e.getData(new TextWriter()) : null },
    blob: (e: FileEntry, type = MIME[ext(e.filename)] ?? '') => e.getData(new BlobWriter(type)),
    pages: () => entries.filter(e => isPageImage(e.filename)).sort((a, b) => naturalCompare(a.filename, b.filename)),
    close: () => reader.close(),
  }
}

/** Crea un ZIP sin comprimir: las imágenes y los EPUB ya vienen comprimidos. */
export function createZip(type = 'application/zip') {
  const writer = new ZipWriter(new BlobWriter(type), { level: 0 })
  return {
    add: (name: string, data: Blob) => writer.add(name, new BlobReader(data)),
    finish: () => writer.close(),
  }
}

export interface ComicInfo { series?: string; title?: string; number?: number; volume?: number; writer?: string; summary?: string; year?: number; rtl?: boolean }

export function parseComicInfo(xml: string | null): ComicInfo {
  if (!xml) return {}
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const get = (t: string) => doc.getElementsByTagName(t)[0]?.textContent?.trim() || undefined
  const num = (t: string) => { const n = Number(get(t)); return Number.isFinite(n) && n > 0 ? n : undefined }
  return {
    series: get('Series'), title: get('Title'), number: num('Number'), volume: num('Volume'), writer: get('Writer'),
    summary: get('Summary'), year: num('Year'), rtl: get('Manga') === 'YesAndRightToLeft',
  }
}
