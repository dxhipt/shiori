import type { Lang, ReadLink } from '../db/types.ts'
import type { Provider, Work } from './types.ts'
import { cached } from '../lib/net.ts'
import { plainText } from '../lib/text.ts'

const FIELDS = `id format status chapters volumes genres synonyms siteUrl
  title { romaji english native } description(asHtml: false)
  externalLinks { site url language type }
  startDate { year } coverImage { extraLarge large }
  staff(perPage: 4, sort: RELEVANCE) { edges { role node { name { full } } } }`

// Una sola petición trae manga y novelas: el límite actual es de 30 por minuto.
const QUERY = `query ($q: String, $manga: Boolean!, $novel: Boolean!) {
  manga: Page(perPage: 20) @include(if: $manga) {
    media(search: $q, type: MANGA, format_in: [MANGA, ONE_SHOT], isAdult: false, sort: SEARCH_MATCH) { ${FIELDS} } }
  novel: Page(perPage: 20) @include(if: $novel) {
    media(search: $q, type: MANGA, format_in: [NOVEL], isAdult: false, sort: SEARCH_MATCH) { ${FIELDS} } }
}`

interface Media {
  id: number; format: 'MANGA' | 'ONE_SHOT' | 'NOVEL'; status: string
  chapters: number | null; volumes: number | null; genres: string[]; synonyms: string[]; siteUrl: string
  title: { romaji: string | null; english: string | null; native: string | null }
  description: string | null; startDate: { year: number | null }
  coverImage: { extraLarge: string | null; large: string | null }
  externalLinks?: { site: string; url: string; language: string | null; type: string }[] | null
  staff: { edges: { role: string; node: { name: { full: string } } }[] }
}

const STATUS: Record<string, string> = {
  RELEASING: 'En emisión', FINISHED: 'Terminado', NOT_YET_RELEASED: 'Sin estrenar', CANCELLED: 'Cancelado', HIATUS: 'En pausa',
}
const GENRE: Record<string, string> = {
  Action: 'Acción', Adventure: 'Aventura', Comedy: 'Comedia', Drama: 'Drama', Fantasy: 'Fantasía', Horror: 'Terror',
  'Mahou Shoujo': 'Chicas mágicas', Mecha: 'Mecha', Music: 'Música', Mystery: 'Misterio', Psychological: 'Psicológico',
  Romance: 'Romance', 'Sci-Fi': 'Ciencia ficción', 'Slice of Life': 'Vida cotidiana', Sports: 'Deportes',
  Supernatural: 'Sobrenatural', Thriller: 'Thriller', Ecchi: 'Ecchi',
}
const EXTRA: Record<string, string> = { 'Science Fiction': 'Ciencia ficción', Historical: 'Histórica', Isekai: 'Isekai', Steampunk: 'Steampunk', 'Martial Arts': 'Artes marciales' }
/** Nombre en español de un género, o undefined si es una etiqueta cualquiera. */
export const genreName = (g: string): string | undefined => GENRE[g] ?? EXTRA[g]

const LANGS: Record<string, Lang> = { Spanish: 'es', English: 'en' }

export function toWork(m: Media): Work {
  const read = (m.externalLinks ?? []).flatMap((l): ReadLink[] => {
    const lang = LANGS[l.language ?? '']
    return lang && l.type !== 'SOCIAL' && /^https?:/.test(l.url) ? [{ site: l.site, url: l.url.replace(/^http:/, 'https:'), lang }] : []
  }).filter((l, i, all) => all.findIndex(x => x.site === l.site && x.lang === l.lang) === i)
    .sort((a, b) => Number(b.lang === 'es') - Number(a.lang === 'es')).slice(0, 5)
  const title = m.title.english || m.title.romaji || m.title.native || 'Sin título'
  const authors = m.staff.edges.filter(e => /story|art|original|author/i.test(e.role) && !/assist|translat|letter|touch/i.test(e.role))
  return {
    kind: m.format === 'NOVEL' ? 'novel' : 'manga',
    title,
    altTitles: [m.title.romaji, m.title.native, ...m.synonyms].filter((t): t is string => !!t && t !== title),
    authors: [...new Set(authors.map(e => e.node.name.full))].slice(0, 3),
    year: m.startDate.year ?? undefined,
    synopsis: plainText(m.description) || undefined,
    genres: m.genres.map(g => GENRE[g] ?? g),
    chapters: m.chapters ?? undefined,
    volumes: m.volumes ?? undefined,
    status: STATUS[m.status],
    coverUrl: m.coverImage.extraLarge ?? m.coverImage.large ?? undefined,
    link: m.siteUrl,
    languages: [...new Set(read.map(r => r.lang))],
    read,
    refs: [{ provider: 'anilist', id: String(m.id) }],
  }
}

export const aniList: Provider = {
  id: 'anilist',
  name: 'AniList',
  filters: ['all', 'manga', 'novel'],
  async search(query, filter, signal) {
    const variables = { q: query, manga: filter !== 'novel', novel: filter !== 'manga' }
    const res = await cached<{ data: { manga?: { media: Media[] }; novel?: { media: Media[] } } }>(
      `al2:${filter}:${query}`, 'https://graphql.anilist.co', {
        gap: 2100, signal,
        init: {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ query: QUERY, variables }),
        },
      })
    // Se intercalan para que las novelas no queden siempre detrás de los mangas.
    const manga = res.data.manga?.media ?? [], novel = res.data.novel?.media ?? []
    return Array.from({ length: Math.max(manga.length, novel.length) }, (_, i) => [manga[i], novel[i]])
      .flat().filter(Boolean).map(toWork)
  },
}
