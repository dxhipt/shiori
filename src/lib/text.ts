export const normalize = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Sin artículos: «Lord of Mysteries» y «Lord of the Mysteries» son lo mismo para quien busca. */
export const loose = (s: string) => normalize(s).replace(/(^| )(the|a|an|el|la|los|las)(?= )/g, '').trim()

/** Convierte una sinopsis con HTML en texto plano seguro. */
export function plainText(html: string | null | undefined): string {
  if (!html) return ''
  const withBreaks = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n')
  const text = typeof DOMParser === 'undefined'
    ? withBreaks.replace(/<[^>]+>/g, '')
    : new DOMParser().parseFromString(withBreaks, 'text/html').body.textContent ?? ''
  return text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export const naturalCompare = new Intl.Collator('es', { numeric: true, sensitivity: 'base' }).compare

export interface VolumeInfo { series: string; number: number | null; unit: 'volume' | 'chapter' | null }

const VOLUME = /(?:^|[\s._\-([,])(?:v|vol|volumen|volume|tomo|t|libro|book)[\s._]*(\d{1,4}(?:\.\d+)?)(?=$|[\s._\-)\],])/i
const CHAPTER = /(?:^|[\s._\-([,])(?:c|ch|cap|capitulo|capítulo|chapter|ep)[\s._]*(\d{1,4}(?:\.\d+)?)(?=$|[\s._\-)\],])/i
const TRAILING = /[\s._-]+#?(\d{1,3}(?:\.\d+)?)$/

/**
 * «Berserk v03 (2004).cbz» → serie «Berserk», volumen 3.
 * En modo estricto no basta con acabar en número: «Fahrenheit 451» no es un volumen 451.
 */
export function parseVolume(filename: string, strict = false): VolumeInfo {
  const base = filename.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ')
  const clean = base.replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim() || base
  const tidy = (s: string) => s.replace(/[\s\-–—_,.:#]+$/, '').replace(/^[\s\-–—_,.]+/, '').trim()
  for (const [re, unit] of [[VOLUME, 'volume'], [CHAPTER, 'chapter']] as const) {
    const m = re.exec(clean)
    if (m && m.index > 0) return { series: tidy(clean.slice(0, m.index)) || clean, number: Number(m[1]), unit }
  }
  const t = strict ? null : TRAILING.exec(clean)
  if (t && t.index > 0) return { series: tidy(clean.slice(0, t.index)), number: Number(t[1]), unit: 'volume' }
  return { series: clean, number: null, unit: null }
}

export const volumeLabel = (v: VolumeInfo, fallback: string) =>
  v.number == null ? fallback : `${v.unit === 'chapter' ? 'Capítulo' : 'Volumen'} ${v.number}`

export function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60)
  if (seconds > 0 && m === 0) return '< 1 min'
  if (m < 60) return `${m} min`
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let n = bytes / 1024, i = 0
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  return `${n.toLocaleString('es', { maximumFractionDigits: n < 10 ? 1 : 0 })} ${units[i]}`
}

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`
