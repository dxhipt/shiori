import type { Source, Work } from './types.ts'
import { cached, proxyBase, viaProxy } from '../lib/net.ts'
import { normalize, plainText } from '../lib/text.ts'
import { mapGenres } from './openlibrary.ts'

// El catálogo OPDS completo es solo para mecenas; el de novedades está abierto a todos.
const FEED = 'https://standardebooks.org/feeds/atom/new-releases'

export function parseFeed(xml: string): Work[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const all = (el: Element | Document, tag: string) => Array.from(el.getElementsByTagNameNS('*', tag))
  return all(doc, 'entry').flatMap((e): Work[] => {
    const text = (tag: string) => all(e, tag)[0]?.textContent?.trim() ?? ''
    const epub = all(e, 'link').find(l => l.getAttribute('rel') === 'enclosure'
      && l.getAttribute('type') === 'application/epub+zip')?.getAttribute('href')
    if (!epub?.startsWith('https://standardebooks.org/')) return []
    return [{
      kind: 'book',
      title: text('title'),
      altTitles: [],
      authors: all(e, 'author').map(a => all(a, 'name')[0]?.textContent?.trim() ?? '').filter(Boolean),
      synopsis: plainText(text('content')) || text('summary'),
      genres: mapGenres(all(e, 'category').map(c => c.getAttribute('term') ?? '')),
      status: 'Inglés',
      coverUrl: all(e, 'thumbnail')[0]?.getAttribute('url') ?? undefined,
      link: text('id'),
      refs: [{ provider: 'standardebooks', id: text('id') }],
      free: { sourceId: 'standardebooks', data: epub },
    }]
  })
}

// Standard Ebooks rechaza las peticiones que salen de Cloudflare. No es un fallo del que avisar en
// cada búsqueda: se deja de intentar hasta reabrir la app y queda el enlace a su web.
let refused = false

export const latest = async (signal?: AbortSignal): Promise<Work[]> => {
  const base = await proxyBase()
  if (!base || refused) return []
  try {
    return parseFeed(await cached<string>('se:new', viaProxy(base, FEED), { gap: 1000, signal, text: true }, 12 * 3600_000))
  } catch (e) {
    if (signal?.aborted) throw e
    refused = true
    return []
  }
}

export const standardEbooks: Source = {
  id: 'standardebooks',
  name: 'Standard Ebooks',
  filters: ['all', 'free'],
  async search(query, _filter, signal) {
    const words = normalize(query).split(' ')
    return (await latest(signal)).filter(w => {
      const hay = normalize(`${w.title} ${w.authors.join(' ')}`)
      return words.every(x => hay.includes(x))
    })
  },
  browseUrl: q => `https://standardebooks.org/ebooks?query=${encodeURIComponent(q)}`,
  downloadUrls: url => [url],
}
