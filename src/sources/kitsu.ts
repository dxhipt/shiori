import type { Provider, SearchFilter, Work } from './types.ts'
import { cached } from '../lib/net.ts'
import { plainText } from '../lib/text.ts'
import { genreName } from './anilist.ts'

// Completa a AniList, que deja fuera muchas novelas web chinas, coreanas e inglesas.
const COMICS = 'manga,manhwa,manhua,oneshot,oel'
const SUBTYPES: Partial<Record<SearchFilter, string>> = { all: `novel,${COMICS}`, novel: 'novel', manga: COMICS }

interface Node {
  type: string; id: string
  attributes: Record<string, any>
  relationships?: Record<string, { data?: { type: string; id: string } | { type: string; id: string }[] | null }>
}
export interface KitsuResponse { data: Node[]; included?: Node[] }

const STATUS: Record<string, string> = { current: 'En emisión', finished: 'Terminado', tba: 'Sin estrenar', unreleased: 'Sin estrenar', upcoming: 'Sin estrenar' }

export function parseKitsu({ data, included = [] }: KitsuResponse): Work[] {
  const nodes = new Map(included.map(n => [`${n.type}:${n.id}`, n]))
  const related = (n: Node | undefined, name: string): Node[] =>
    [n?.relationships?.[name]?.data ?? []].flat().flatMap(r => nodes.get(`${r.type}:${r.id}`) ?? [])
  return data.filter(d => d.attributes.ageRating !== 'R18').map((d): Work => {
    const a = d.attributes
    const names: Record<string, string | null> = a.titles ?? {}
    const title = names.en || names.en_us || a.canonicalTitle || 'Sin título'
    const anilist = related(d, 'mappings').find(m => m.attributes.externalSite === 'anilist/manga')?.attributes.externalId
    const authors = related(d, 'staff').filter(s => /story|art|author/i.test(s.attributes.role ?? ''))
      .flatMap(s => related(s, 'person')).map(p => p.attributes.name as string).filter(Boolean)
    return {
      kind: a.subtype === 'novel' ? 'novel' : 'manga',
      title,
      altTitles: [...new Set([a.canonicalTitle, ...Object.values(names), ...(a.abbreviatedTitles ?? [])])]
        .filter((t): t is string => !!t && t !== title),
      authors: [...new Set(authors)].slice(0, 3),
      year: Number(a.startDate?.slice(0, 4)) || undefined,
      synopsis: plainText(a.synopsis) || undefined,
      // Trae decenas de etiquetas: solo se quedan los géneros de verdad.
      genres: related(d, 'categories').flatMap(c => genreName(c.attributes.title) ?? []).slice(0, 6),
      chapters: a.chapterCount || undefined,
      volumes: a.volumeCount || undefined,
      status: STATUS[a.status],
      coverUrl: a.posterImage?.large ?? a.posterImage?.original ?? undefined,
      link: `https://kitsu.io/manga/${a.slug}`,
      refs: [{ provider: 'kitsu', id: d.id }, ...(anilist ? [{ provider: 'anilist', id: String(anilist) }] : [])],
    }
  })
}

export const kitsu: Provider = {
  id: 'kitsu',
  name: 'Kitsu',
  filters: ['all', 'manga', 'novel'],
  async search(query, filter, signal) {
    const p = new URLSearchParams({
      'filter[text]': query, 'filter[subtype]': SUBTYPES[filter] ?? SUBTYPES.all!, 'page[limit]': '20',
      include: 'mappings,categories,staff.person',
      'fields[manga]': 'titles,abbreviatedTitles,canonicalTitle,status,startDate,chapterCount,volumeCount,ageRating,subtype,slug,posterImage,synopsis,mappings,categories,staff',
      'fields[categories]': 'title', 'fields[mappings]': 'externalSite,externalId', 'fields[mediaStaff]': 'role,person', 'fields[people]': 'name',
    })
    return parseKitsu(await cached<KitsuResponse>(`kitsu:${filter}:${query}`, `https://kitsu.io/api/edge/manga?${p}`, { gap: 1000, signal }))
  },
}
