import type { Source, Work } from './types.ts'
import { cached } from '../lib/net.ts'
import { mapGenres, searchGutenberg } from './openlibrary.ts'

interface Book {
  id: number; title: string; authors: { name: string }[]; subjects: string[]; languages: string[]
  summaries?: string[]; formats: Record<string, string>
}

const LANG: Record<string, string> = {
  es: 'Español', en: 'Inglés', fr: 'Francés', pt: 'Portugués', it: 'Italiano', de: 'Alemán', ca: 'Catalán',
}

/** «Cervantes Saavedra, Miguel de» → «Miguel de Cervantes Saavedra». */
export const flipName = (n: string) => {
  const [last, first, ...rest] = n.replace(/\s*\([^)]*\)/g, '').split(',').map(s => s.trim())
  return first && !rest.length ? `${first} ${last}` : n
}

export const toWork = (b: Book): Work => ({
  kind: 'book',
  title: b.title.replace(/\s*[;:]?\s*\$b\s.*$/, ''),
  altTitles: [],
  authors: b.authors.map(a => flipName(a.name)).slice(0, 3),
  synopsis: b.summaries?.[0]?.replace(/\s*\(This is an automatically generated summary\.\)\s*$/, ''),
  genres: mapGenres(b.subjects),
  status: b.languages.map(l => LANG[l] ?? l.toUpperCase()).join(', '),
  coverUrl: b.formats['image/jpeg'],
  link: `https://www.gutenberg.org/ebooks/${b.id}`,
  refs: [{ provider: 'gutenberg', id: String(b.id) }],
  free: { sourceId: 'gutenberg', data: String(b.id) },
})

/** Si Gutendex falla, no se le vuelve a esperar hasta pasado un rato. */
let downUntil = 0

export const gutenberg: Source = {
  id: 'gutenberg',
  name: 'Project Gutenberg',
  filters: ['all', 'free'],
  async search(query, _filter, signal) {
    const p = new URLSearchParams({ search: query.toLowerCase(), copyright: 'false', languages: 'en,es' })
    // Gutendex es un servidor pequeño: caché de una semana.
    if (Date.now() < downUntil) return searchGutenberg(query, signal)
    let data: { results: Book[] }
    try {
      data = await cached<{ results: Book[] }>(
      `gx2:${query}`, `https://gutendex.com/books/?${p}`, { gap: 1500, signal, timeout: 9000 }, 7 * 86400_000)
    } catch (e) {
      if (signal?.aborted) throw e
      downUntil = Date.now() + 10 * 60_000
      // Gutendex se cae a menudo. Open Library también sabe qué libros están en Gutenberg, aunque menos.
      const works = await searchGutenberg(query, signal).catch(() => [])
      if (works.length) return works
      throw e
    }
    return data.results
      .filter(b => Object.keys(b.formats).some(f => f.startsWith('application/epub')))
      .sort((a, b) => Number(b.languages.includes('es')) - Number(a.languages.includes('es')))
      .map(toWork)
  },
  browseUrl: q => `https://www.gutenberg.org/ebooks/search/?query=${encodeURIComponent(q)}`,
  // pglaf.org es el espejo oficial de la propia fundación: sirve cuando la web está en mantenimiento.
  downloadUrls: id => [
    `https://www.gutenberg.org/ebooks/${id}.epub3.images`,
    `https://gutenberg.pglaf.org/cache/epub/${id}/pg${id}-images-3.epub`,
    `https://gutenberg.pglaf.org/cache/epub/${id}/pg${id}.epub`,
  ],
}
