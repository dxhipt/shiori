import { cached } from '../lib/net.ts'
import { loose, normalize } from '../lib/text.ts'

// AniList y Kitsu casi no tienen títulos en español: se averigua el inglés y se busca también con él.

const SPANISH = /[ñáéíóú¿¡]|(^| )(el|la|los|las|de|del|un|una|y|en|con|sin|que|mi|tu|su|por|para)( |$)/i
export const looksSpanish = (q: string) => SPANISH.test(q)

// Tipos de Wikidata que son obras para leer: manga, novela, novela ligera, serie de novelas, cómic…
const READABLE = new Set(['Q21198342', 'Q8274', 'Q7725634', 'Q277759', 'Q1667921', 'Q104213567', 'Q747381', 'Q8261', 'Q571', 'Q47461344', 'Q14406742', 'Q1004', 'Q562214', 'Q74262765', 'Q60496358'])

interface Claim { mainsnak: { datavalue?: { value: string | { id?: string } } } }
export interface Entities { entities?: Record<string, { labels?: Record<string, { value: string }>; aliases?: Record<string, { value: string }[]>; claims?: Record<string, Claim[]> }> }

/** Títulos en inglés de las obras de Wikidata que en español se llaman como lo buscado. */
export function fromWikidata(query: string, { entities = {} }: Entities): string[] {
  const q = loose(query)
  return Object.values(entities).flatMap(e => {
    const types = (e.claims?.P31 ?? []).map(c => (c.mainsnak.datavalue?.value as { id?: string } | undefined)?.id ?? '')
    const spanish = [e.labels?.es?.value, ...(e.aliases?.es ?? []).map(a => a.value)].filter((t): t is string => !!t)
    const en = e.labels?.en?.value
    return en && types.some(t => READABLE.has(t)) && spanish.some(t => loose(t).startsWith(q)) ? [en] : []
  })
}

async function wikidata(query: string, signal: AbortSignal) {
  const api = (p: Record<string, string>) => `https://www.wikidata.org/w/api.php?${new URLSearchParams({ format: 'json', origin: '*', ...p })}`
  const found = await cached<{ search?: { id: string }[] }>(`wd:${query}`,
    api({ action: 'wbsearchentities', language: 'es', uselang: 'es', limit: '6', search: query }), { gap: 1000, signal, timeout: 8000 }, 7 * 86400_000)
  const ids = (found.search ?? []).map(x => x.id).join('|')
  if (!ids) return []
  return fromWikidata(query, await cached<Entities>(`wd-e:${ids}`,
    api({ action: 'wbgetentities', props: 'labels|aliases|claims', languages: 'es|en', ids }), { gap: 1000, signal, timeout: 8000 }, 7 * 86400_000))
}

async function myMemory(query: string, signal: AbortSignal) {
  const p = new URLSearchParams({ langpair: 'es|en', q: query })
  const r = await cached<{ responseStatus: number | string; responseData?: { translatedText?: string } }>(
    `mm:${query}`, `https://api.mymemory.translated.net/get?${p}`, { gap: 1000, signal, timeout: 8000 }, 30 * 86400_000)
  const text = r.responseData?.translatedText?.replace(/[.\s]+$/, '')
  return text && Number(r.responseStatus) === 200 ? [text] : []
}

/** Hasta dos títulos en inglés para lo escrito, o ninguno. Primero Wikidata; si no lo conoce, un traductor. */
export async function englishTitles(query: string, signal: AbortSignal): Promise<string[]> {
  let found: string[] = await wikidata(query, signal).catch(() => [])
  if (!found.length && !signal.aborted && looksSpanish(query)) found = await myMemory(query, signal).catch(() => [])
  const seen = new Set([loose(query)])
  return found.filter(t => normalize(t) && !seen.has(loose(t)) && seen.add(loose(t))).slice(0, 2)
}
