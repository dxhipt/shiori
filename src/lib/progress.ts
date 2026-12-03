import type { BookFile, Entry, Shelf, Track } from '../db/types.ts'

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)

/** Progreso de 0 a 1, o null si no se puede saber (seguimiento sin total conocido). */
export function entryProgress(entry: Entry, files: BookFile[]): number | null {
  if (entry.shelf === 'finished') return 1
  if (files.length) return clamp01(files.reduce((s, f) => s + (f.done ? 1 : clamp01(f.fraction)), 0) / files.length)
  const { track } = entry
  if (entry.chapters && track.chapter) return clamp01(track.chapter / entry.chapters)
  if (entry.volumes && track.volume) return clamp01(track.volume / entry.volumes)
  if (entry.pages && track.page) return clamp01(track.page / entry.pages)
  if (track.chapter || track.volume || track.page) return null
  return 0
}

/** Porcentaje entero sin enseñar 100 % antes de acabar ni 0 % si ya se ha empezado. */
export function percent(p: number): number {
  if (p <= 0) return 0
  if (p >= 1) return 100
  return Math.min(99, Math.max(1, Math.round(p * 100)))
}

export function progressLabel(entry: Entry, files: BookFile[]): string {
  if (entry.shelf === 'finished') return 'Terminado'
  const p = entryProgress(entry, files)
  if (files.length) return p ? `${percent(p)} %` : 'Sin empezar'
  const { track } = entry
  const of = (n: number, total?: number) => (total ? `${n} de ${total}` : String(n))
  if (track.chapter) return `Cap. ${of(track.chapter, entry.chapters)}`
  if (track.volume) return `Vol. ${of(track.volume, entry.volumes)}`
  if (track.page) return `Pág. ${of(track.page, entry.pages)}`
  return 'Sin empezar'
}

export const trackLimit = (entry: Entry, field: keyof Track) =>
  ({ chapter: entry.chapters, volume: entry.volumes, page: entry.pages })[field]

export interface TrackChange { track: Track; shelf: Shelf; delta: number; reachedEnd: boolean }

/** Aplica un cambio manual respetando el total y empezando el título si estaba pendiente. */
export function applyTrack(entry: Entry, field: keyof Track, value: number): TrackChange {
  const max = trackLimit(entry, field) || 99999
  const next = Math.min(max, Math.max(0, Math.floor(Number.isFinite(value) ? value : 0)))
  const delta = next - entry.track[field]
  const total = trackLimit(entry, field)
  return {
    track: { ...entry.track, [field]: next },
    shelf: delta > 0 && entry.shelf !== 'finished' ? 'reading' : entry.shelf,
    delta,
    reachedEnd: delta > 0 && !!total && next >= total && entry.shelf !== 'finished',
  }
}

/** El archivo por el que seguir: el último abierto sin acabar o, si no, el primero pendiente. */
export function nextFile(files: BookFile[]): BookFile | undefined {
  const sorted = sortFiles(files)
  const open = sorted.filter(f => !f.done && f.lastReadAt).sort((a, b) => b.lastReadAt! - a.lastReadAt!)[0]
  return open ?? sorted.find(f => !f.done) ?? sorted[0]
}

export const sortFiles = (files: BookFile[]) =>
  [...files].sort((a, b) => a.order - b.order || a.addedAt - b.addedAt)

export function fileAfter(files: BookFile[], id: string): BookFile | undefined {
  const sorted = sortFiles(files)
  const i = sorted.findIndex(f => f.id === id)
  return i < 0 ? undefined : sorted[i + 1]
}

export const DEFAULT_SPEED = 1600

/**
 * Aprende mi velocidad de lectura. Ignora los saltos, las páginas pasadas sin leer
 * y las pausas largas, y suaviza el resto.
 */
export function learnSpeed(speed: number, bytes: number, seconds: number): number {
  if (bytes < 150 || bytes > 12000 || seconds < 4 || seconds > 240) return speed
  const sample = bytes / (seconds / 60)
  if (sample < 200 || sample > 9000) return speed
  return Math.round(speed * 0.92 + sample * 0.08)
}

export const minutesLeft = (bytes: number, speed: number) => Math.max(0, Math.ceil(bytes / Math.max(200, speed)))

/**
 * Margen (en %) que deja la columna de texto en píxeles enteros. Safari redondea el
 * desplazamiento: con 335,4 px de ancho, el paginador se atasca y no pasa de página.
 */
export function wholePixelGap(width: number, percent: number): number {
  if (width <= 0) return percent
  // Cada lado se lleva la mitad del margen; el pelín de más evita que el redondeo
  // interno a 1/64 de píxel se quede corto.
  const side = Math.round((width * percent) / 200)
  return ((side + 0.004) * 200) / width
}

/**
 * Agrupa las páginas en pliegos. A doble página, la portada va sola y las
 * ilustraciones apaisadas (ya dobles) también.
 */
export function buildSpreads(count: number, double: boolean, wide: ReadonlySet<number>): number[][] {
  if (!double) return Array.from({ length: count }, (_, i) => [i])
  const out: number[][] = []
  for (let i = 0; i < count;) {
    if (i === 0 || wide.has(i) || i + 1 >= count || wide.has(i + 1)) out.push([i++])
    else { out.push([i, i + 1]); i += 2 }
  }
  return out
}
