import type { Lang } from '../db/types.ts'
import type { Provider, Work } from './types.ts'
import { cached } from '../lib/net.ts'
import { plainText } from '../lib/text.ts'

// Límite sin identificarse: 1 petición por segundo. https://openlibrary.org/developers/api
const GAP = 1100

interface Doc {
  key: string
  title: string
  author_name?: string[]
  first_publish_year?: number
  number_of_pages_median?: number
  cover_i?: number
  subject?: string[]
  language?: string[]
  id_project_gutenberg?: string[]
  editions?: { docs: { title?: string; cover_i?: number; language?: string[] }[] }
}

const GENRES: [RegExp, string][] = [
  [/science.?fiction|ciencia.?ficci/i, 'Ciencia ficción'], [/fantas/i, 'Fantasía'],
  [/myster|detective|misterio/i, 'Misterio'], [/horror|terror/i, 'Terror'], [/romance|love stor/i, 'Romance'],
  [/thriller|suspense/i, 'Thriller'], [/adventure|aventura/i, 'Aventura'], [/historical fiction|novela hist/i, 'Histórica'],
  [/juvenile|young adult|juvenil/i, 'Juvenil'], [/poetry|poes/i, 'Poesía'], [/humor/i, 'Humor'],
  [/classic|clásic/i, 'Clásicos'], [/biograph/i, 'Biografía'], [/drama|theater/i, 'Teatro'],
]

/** Las materias de las bibliotecas son un caos: se reducen a unos pocos géneros en español. */
export const mapGenres = (subjects: string[] = []) =>
  GENRES.filter(([re]) => subjects.some(s => re.test(s))).map(([, g]) => g).slice(0, 5)

const latin = (s: string) => /\p{Script=Latin}/u.test(s)
const langs = (codes: string[] = []): Lang[] => [...(codes.includes('spa') ? ['es' as const] : []), ...(codes.includes('eng') ? ['en' as const] : [])]

export const toWork = (d: Doc): Work => {
  const docs = d.editions?.docs ?? []
  // Se enseña la edición española; si no hay, la inglesa solo cuando el título está en otra escritura.
  const ed = docs.find(e => e.language?.includes('spa')) ?? (latin(d.title) ? undefined : docs.find(e => e.title && latin(e.title)))
  const cover = ed?.cover_i ?? d.cover_i
  // Las ediciones bilingües vienen como «Título / Title».
  const title = ed?.title?.split(/\s*\/\s*/)[0].trim() || d.title
  return {
    kind: 'book',
    title,
    altTitles: [d.title, ed?.title ?? ''].filter(t => t && t !== title),
    authors: (d.author_name ?? []).slice(0, 3),
    year: d.first_publish_year,
    pages: d.number_of_pages_median,
    genres: mapGenres(d.subject),
    coverUrl: cover && cover > 0 ? `https://covers.openlibrary.org/b/id/${cover}-L.jpg` : undefined,
    link: `https://openlibrary.org${d.key}`,
    languages: langs(d.language),
    refs: [{ provider: 'openlibrary', id: d.key }],
  }
}

export const openLibrary: Provider = {
  id: 'openlibrary',
  name: 'Open Library',
  filters: ['all', 'book'],
  async search(query, _filter, signal) {
    const p = new URLSearchParams({
      q: `${query} language:(spa OR eng)`, lang: 'es', limit: '24',
      fields: 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,subject,language,editions,editions.title,editions.cover_i,editions.language',
    })
    const data = await cached<{ docs: Doc[] }>(`ol2:${query}`, `https://openlibrary.org/search.json?${p}`, { gap: GAP, signal })
    return data.docs.map(toWork).filter(w => latin(w.title))
  },
  async details(id, signal) {
    const d = await cached<{ description?: string | { value: string } }>(
      `ol-d:${id}`, `https://openlibrary.org${id}.json`, { gap: GAP, signal })
    const text = plainText(typeof d.description === 'string' ? d.description : d.description?.value)
    // Muchas descripciones acaban con enlaces y notas de edición.
    return { synopsis: text.split(/\n-{3,}|\(\[source\]|\n\s*(?:Also contained in|Contains):/i)[0].trim() || undefined }
  },
}

/** Libros que Open Library enlaza con Project Gutenberg. */
export async function searchGutenberg(query: string, signal?: AbortSignal): Promise<Work[]> {
  const p = new URLSearchParams({
    q: `${query} id_project_gutenberg:*`, limit: '20',
    fields: 'key,title,author_name,first_publish_year,cover_i,subject,id_project_gutenberg',
  })
  const data = await cached<{ docs: Doc[] }>(`ol-pg:${query}`, `https://openlibrary.org/search.json?${p}`, { gap: GAP, signal })
  return data.docs.filter(d => d.id_project_gutenberg?.length).map(d => {
    const id = d.id_project_gutenberg![0]
    return {
      ...toWork(d),
      languages: undefined,
      link: `https://www.gutenberg.org/ebooks/${id}`,
      refs: [{ provider: 'gutenberg', id }, { provider: 'openlibrary', id: d.key }],
      free: { sourceId: 'gutenberg', data: id },
    }
  })
}
