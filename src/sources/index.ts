import type { Provider, SearchFilter, Source, Work } from './types.ts'
import { openLibrary } from './openlibrary.ts'
import { googleBooks } from './googlebooks.ts'
import { aniList } from './anilist.ts'
import { kitsu } from './kitsu.ts'
import { gutenberg } from './gutendex.ts'
import { standardEbooks } from './standardebooks.ts'
import { exact, mergeResults } from './merge.ts'
import { SourceError } from '../lib/net.ts'
import { englishTitles, looksSpanish } from './translate.ts'

/** Buscadores de fichas. El orden decide quién manda al juntar duplicados. */
export const PROVIDERS: Provider[] = [aniList, kitsu, openLibrary, googleBooks]

/** Fuentes de lectura legales. Añade aquí las nuevas. */
export const SOURCES: Source[] = [gutenberg, standardEbooks]

/** Los catálogos que casi no conocen títulos en español. */
const EXTRA: Provider[] = [aniList, kitsu]
const EXTRA_NAME = 'título en inglés'

export const sourceById = (id: string) => SOURCES.find(s => s.id === id)

export interface SearchState { works: Work[]; pending: string[]; errors: { name: string; message: string }[] }

/** Busca en todas las APIs a la vez y va avisando según llegan resultados. */
export async function searchAll(
  query: string, filter: SearchFilter, signal: AbortSignal, onUpdate: (s: SearchState) => void,
) {
  const list = [...PROVIDERS, ...SOURCES].filter(p => p.filters.includes(filter))
  const lists: Work[][] = list.map(() => [])
  const pending = new Set(list.map(p => p.name))
  const errors: SearchState['errors'] = []
  let english: string[] = []
  const extra = EXTRA.filter(p => p.filters.includes(filter))
  if (extra.length) pending.add(EXTRA_NAME)
  const update = () => { if (!signal.aborted) onUpdate({ works: mergeResults(lists, query, english), pending: [...pending], errors: [...errors] }) }
  const primary = Promise.all(list.map(async (p, i) => {
    try {
      lists[i] = await p.search(query, filter, signal)
    } catch (e) {
      if (signal.aborted) return
      if (!(e instanceof SourceError)) console.error(p.name, e)
      errors.push({ name: p.name, message: e instanceof SourceError ? e.message : 'ha devuelto datos que no entiendo' })
    }
    pending.delete(p.name)
    update()
  }))
  // Lo escrito en español se busca también con su título en inglés. Lo demás, solo si no ha salido tal cual.
  if (!looksSpanish(query)) await primary
  if (extra.length && !signal.aborted && (looksSpanish(query) || !lists.flat().some(w => exact(w, query)))) {
    english = await englishTitles(query, signal)
    await Promise.all(english.flatMap(q => extra.map(async p => {
      const works = await p.search(q, filter, signal).catch(() => [])
      if (works.length) { lists.push(works); update() }
    })))
  }
  await primary
  if (pending.delete(EXTRA_NAME)) update()
}

/** Pide a las APIs lo que la búsqueda no trae. */
export async function loadDetails(work: Pick<Work, 'refs' | 'synopsis'>, signal: AbortSignal): Promise<Partial<Work>> {
  if (work.synopsis) return {}
  for (const ref of work.refs) {
    const p = [...PROVIDERS, ...SOURCES].find(x => x.id === ref.provider)
    if (!p?.details) continue
    try {
      const d = await p.details(ref.id, signal)
      if (d.synopsis) return d
    } catch { /* sin sinopsis no pasa nada */ }
  }
  return {}
}
