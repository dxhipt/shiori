import type { Provider, Work } from './types.ts'
import { cached, SourceError } from '../lib/net.ts'
import { getPrefs } from '../db/prefs.ts'
import { plainText } from '../lib/text.ts'
import { mapGenres } from './openlibrary.ts'

interface Volume {
  id: string
  volumeInfo: {
    title: string; subtitle?: string; authors?: string[]; publishedDate?: string; description?: string
    pageCount?: number; categories?: string[]; imageLinks?: { thumbnail?: string }; infoLink?: string; language?: string
  }
}

/** Google da cuota 0 a quien no lleva clave: si la rechaza, no se insiste hasta el día siguiente. */
const BLOCK = 'googlebooks-blocked'
const blocked = () => Number(localStorage.getItem(BLOCK) ?? 0) > Date.now() - 86400_000

export const toWork = ({ id, volumeInfo: v }: Volume): Work => ({
  kind: 'book',
  title: v.title,
  altTitles: v.subtitle ? [`${v.title}: ${v.subtitle}`] : [],
  authors: (v.authors ?? []).slice(0, 3),
  year: Number(v.publishedDate?.slice(0, 4)) || undefined,
  synopsis: plainText(v.description) || undefined,
  pages: v.pageCount || undefined,
  genres: mapGenres(v.categories),
  coverUrl: v.imageLinks?.thumbnail?.replace(/^http:/, 'https:').replace('&edge=curl', ''),
  link: v.infoLink?.replace(/^http:/, 'https:'),
  languages: v.language === 'es' || v.language === 'en' ? [v.language] : [],
  refs: [{ provider: 'googlebooks', id }],
})

export const googleBooks: Provider = {
  id: 'googlebooks',
  name: 'Google Books',
  filters: ['all', 'book'],
  async search(query, _filter, signal) {
    const { googleBooksKey: key } = await getPrefs()
    if (!key && blocked()) return []
    const p = new URLSearchParams({ q: query, maxResults: '20', printType: 'books', ...(key ? { key } : {}) })
    try {
      const data = await cached<{ items?: Volume[] }>(
        `gb:${query}`, `https://www.googleapis.com/books/v1/volumes?${p}`, { gap: 1000, signal })
      return (data.items ?? []).filter(v => /^(es|en)/.test(v.volumeInfo.language ?? 'es')).map(toWork)
    } catch (e) {
      if (!key && e instanceof SourceError) {
        // Sin clave es lo normal: Open Library cubre los libros, así que no se molesta con un aviso.
        localStorage.setItem(BLOCK, String(Date.now()))
        return []
      }
      throw e
    }
  },
}
