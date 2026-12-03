import type { Work } from './types.ts'
import { loose, normalize } from '../lib/text.ts'

const nameKey = (n: string) => normalize(n).split(' ').filter(w => w.length > 1)

/** Compara nombres sin importar el orden: «Maruyama Kugane» = «Kugane Maruyama». */
const sameAuthor = (a: Work, b: Work) =>
  !a.authors.length || !b.authors.length ||
  a.authors.some(x => b.authors.some(y => {
    const kx = nameKey(x), ky = nameKey(y)
    return kx.filter(w => ky.includes(w)).length >= Math.min(2, kx.length, ky.length)
  }))

const titles = (w: Work) => new Set([w.title, ...w.altTitles].map(normalize).filter(Boolean))

const sharesRef = (a: Work, b: Work) =>
  a.refs.some(r => b.refs.some(s => r.provider === s.provider && r.id === s.id))

function sameWork(a: Work, b: Work): boolean {
  // Un manga y su novela original comparten título y autor, pero son obras distintas.
  if (a.kind !== b.kind && a.kind !== 'book' && b.kind !== 'book') return false
  if (sharesRef(a, b)) return true
  if (a.kind !== 'book' && b.kind !== 'book') {
    // Dos fichas de un mismo catálogo son siempre dos obras.
    if (a.refs.some(r => b.refs.some(s => r.provider === s.provider))) return false
    // Y una nueva versión del mismo cómic, años después, también.
    if (a.year && b.year && Math.abs(a.year - b.year) > 1) return false
  }
  // Dos textos gratuitos distintos son dos ediciones (por ejemplo, en dos idiomas).
  if (a.free && b.free) return false
  const ta = titles(a)
  return [...titles(b)].some(t => ta.has(t)) && sameAuthor(a, b)
}

function merge(a: Work, b: Work): Work {
  // La ficha de manga o novela ligera manda sobre la de libro genérica.
  const [x, y] = a.kind === 'book' && b.kind !== 'book' ? [b, a] : [a, b]
  return {
    ...x,
    altTitles: [...new Set([...x.altTitles, y.title, ...y.altTitles])].filter(t => t !== x.title),
    authors: x.authors.length ? x.authors : y.authors,
    year: x.kind === 'book' && x.year && y.year ? Math.min(x.year, y.year) : x.year ?? y.year,
    synopsis: x.synopsis || y.synopsis,
    genres: x.genres.length ? x.genres : y.genres,
    pages: x.pages ?? y.pages,
    chapters: x.chapters ?? y.chapters,
    volumes: x.volumes ?? y.volumes,
    status: x.status ?? y.status,
    coverUrl: x.coverUrl ?? y.coverUrl,
    link: x.link ?? y.link,
    languages: [...new Set([...x.languages ?? [], ...y.languages ?? []])],
    read: x.read?.length ? x.read : y.read,
    refs: [...x.refs, ...y.refs.filter(r => !x.refs.some(s => s.provider === r.provider && s.id === r.id))],
    free: x.free ?? y.free,
  }
}

function score(w: Work, query: string): number {
  const q = loose(query)
  let best = 0
  for (const t of new Set([w.title, ...w.altTitles].map(loose))) {
    if (t === q) best = Math.max(best, 100)
    else if (t.startsWith(q + ' ')) best = Math.max(best, 70)
    else if (` ${t} `.includes(` ${q} `)) best = Math.max(best, 50)
    else if (t.includes(q)) best = Math.max(best, 40)
  }
  const hay = normalize([w.title, ...w.altTitles, ...w.authors].join(' '))
  const words = q.split(' ')
  return best + 30 * (words.filter(x => hay.includes(x)).length / words.length)
    + (w.languages?.includes('es') ? 6 : 0) + (w.coverUrl ? 8 : 0) + (w.synopsis ? 2 : 0)
}

/** Al menos la mitad de las palabras buscadas están en sus títulos o autores. */
function related(w: Work, query: string): boolean {
  const all = loose(query).split(' ')
  const long = all.filter(x => x.length > 3)
  const words = long.length ? long : all
  const hay = normalize([w.title, ...w.altTitles, ...w.authors].join(' '))
  return words.filter(x => hay.includes(x)).length >= words.length / 2
}

/** ¿Se llama exactamente como lo buscado, en cualquiera de sus títulos? */
export const exact = (w: Work, query: string) => [w.title, ...w.altTitles].some(t => loose(t) === loose(query))

/** Junta las listas de cada API, quita duplicados y ordena por parecido con lo buscado. */
export function mergeResults(lists: Work[][], query: string, english: string[] = []): Work[] {
  const out: { work: Work; position: number }[] = []
  for (const list of lists) list.forEach((w, position) => {
    const hit = out.find(o => sameWork(o.work, w))
    if (hit) {
      hit.work = merge(hit.work, w)
      hit.position = Math.min(hit.position, position)
    } else out.push({ work: w, position })
  })
  // Los catálogos rellenan con parecidos lejanos: se quitan, salvo que no haya otra cosa.
  const good = out.filter(o => [query, ...english].some(q => related(o.work, q)))
  return (good.length ? good : out)
    .map(o => ({ work: o.work, rank: Math.max(score(o.work, query), ...english.map(q => score(o.work, q) - 4)) - o.position * 1.5 }))
    .sort((a, b) => b.rank - a.rank)
    .map(o => o.work)
}
