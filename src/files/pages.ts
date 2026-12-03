import type { BookFile } from '../db/types.ts'
import { FileError } from './errors.ts'
import { openZip } from './zip.ts'

/** Cualquier cosa que se lee como una lista de imágenes: CBZ o PDF. */
export interface PageSource {
  count: number
  /** `width` es el ancho deseado en píxeles; un CBZ devuelve siempre el original. */
  page(index: number, width: number): Promise<Blob>
  close(): void
}

export async function openPages(format: BookFile['format'], blob: Blob): Promise<PageSource> {
  if (format === 'pdf') return (await import('./pdf.ts')).openPdf(blob)
  const zip = await openZip(blob)
  const pages = zip.pages()
  if (!pages.length) throw new FileError('El archivo no contiene imágenes')
  return { count: pages.length, page: i => zip.blob(pages[i]), close: () => void zip.close() }
}

export interface LoadedPage { url: string; width: number; height: number }

/**
 * Páginas ya decodificadas y listas para pintar. Guarda las cercanas y suelta las
 * lejanas para que iOS no cierre la app por memoria.
 */
export class PageCache {
  private map = new Map<number, Promise<LoadedPage>>()
  private used: number[] = []
  private closed = false
  constructor(private source: PageSource, private width: number, private limit = 10) {}

  get(index: number): Promise<LoadedPage> {
    this.used = [...this.used.filter(i => i !== index), index]
    let p = this.map.get(index)
    if (!p) {
      p = this.load(index)
      this.map.set(index, p)
      p.catch(() => this.map.delete(index))
      this.trim()
    }
    return p
  }

  private async load(index: number): Promise<LoadedPage> {
    const blob = await this.source.page(index, this.width)
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.src = url
    try { await img.decode() } catch {
      if (!img.naturalWidth) { URL.revokeObjectURL(url); throw new FileError('Imagen dañada') }
    }
    if (this.closed) URL.revokeObjectURL(url)
    return { url, width: img.naturalWidth, height: img.naturalHeight }
  }

  private trim() {
    while (this.used.length > this.limit) {
      const old = this.used.shift()!
      const p = this.map.get(old)
      this.map.delete(old)
      void p?.then(l => URL.revokeObjectURL(l.url)).catch(() => {})
    }
  }

  close() {
    this.closed = true
    for (const p of this.map.values()) void p.then(l => URL.revokeObjectURL(l.url)).catch(() => {})
    this.map.clear()
  }
}
