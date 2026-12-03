import type { Provider, SearchFilter, Source, Work } from './types.ts'
import { openLibrary } from './openlibrary.ts'
import { googleBooks } from './googlebooks.ts'
import { aniList } from './anilist.ts'
import { kitsu } from './kitsu.ts'
import { gutenberg } from './gutendex.ts'
import { standardEbooks } from './standardebooks.ts'
import { mergeResults } from './merge.ts'
import { SourceError } from '../lib/net.ts'

/** Buscadores de fichas. El orden decide quién manda al juntar duplicados. */
export const PROVIDERS: Provider[] = [aniList, kitsu, openLibrary, googleBooks]

/** Fuentes de lectura legales. Añade aquí las nuevas. */
export const SOURCES: Source[] = [gutenberg, standardEbooks]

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
  await Promise.all(list.map(async (p, i) => {
    try {
      lists[i] = await p.search(query, filter, signal)
    } catch (e) {
      if (signal.aborted) return
      if (!(e instanceof SourceError)) console.error(p.name, e)
      errors.push({ name: p.name, message: e instanceof SourceError ? e.message : 'ha devuelto datos que no entiendo' })
    }
    pending.delete(p.name)
    if (!signal.aborted) onUpdate({ works: mergeResults(lists, query), pending: [...pending], errors: [...errors] })
  }))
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
