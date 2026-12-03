/**
 * Proxy mínimo para descargar libros de dominio público que no permiten CORS.
 * Solo GET/HEAD y solo las rutas de esta lista blanca. No guarda nada.
 *
 * Uso:  https://<worker>/?url=https%3A%2F%2Fwww.gutenberg.org%2Febooks%2F2000.epub3.images
 * Variable opcional ALLOWED_ORIGINS: orígenes permitidos separados por comas.
 */
const ALLOWED = [
  { host: 'www.gutenberg.org', path: /^\/(ebooks\/\d+\.|cache\/epub\/\d+\/|files\/\d+\/)/ },
  { host: 'gutenberg.pglaf.org', path: /^\/cache\/epub\/\d+\// },
  { host: 'standardebooks.org', path: /^\/(feeds\/atom\/new-releases$|ebooks\/[^?]+\/downloads\/[^/]+$)/ },
]
const MAX_REDIRECTS = 4

export const isAllowed = value => {
  let url
  try { url = new URL(value) } catch { return false }
  return url.protocol === 'https:' && !url.port && !url.username
    && ALLOWED.some(a => a.host === url.hostname && a.path.test(url.pathname))
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin')
    const origins = (env?.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean)
    const cors = {
      'access-control-allow-origin': origins.length ? (origins.includes(origin) ? origin : origins[0]) : '*',
      'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-expose-headers': 'x-file-size',
      vary: 'origin',
    }
    const fail = (status, text) => new Response(text, { status, headers: cors })

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'Método no permitido')
    if (origins.length && !origins.includes(origin)) return fail(403, 'Origen no permitido')

    let target = new URL(request.url).searchParams.get('url')
    if (!target || !isAllowed(target)) return fail(403, 'Dirección no permitida')

    try {
      // Las redirecciones se siguen a mano para que ninguna salga de la lista blanca.
      for (let i = 0; i <= MAX_REDIRECTS; i++) {
        const res = await fetch(target, {
          method: request.method,
          redirect: 'manual',
          headers: { 'user-agent': 'ShioriReader/1.0 (personal reading app)' },
        })
        const location = res.headers.get('location')
        if (res.status >= 300 && res.status < 400 && location) {
          const next = new URL(location, target)
          if (next.protocol === 'http:') next.protocol = 'https:'
          target = next.href
          if (!isAllowed(target)) return fail(403, 'Redirección no permitida')
          continue
        }
        const headers = new Headers(cors)
        headers.set('content-type', res.headers.get('content-type') ?? 'application/octet-stream')
        headers.set('cache-control', res.ok ? 'public, max-age=3600' : 'no-store')
        headers.set('x-content-type-options', 'nosniff')
        // Para que la app enseñe el porcentaje (el tamaño comprimido no serviría).
        const size = res.headers.get('content-length')
        if (size && !res.headers.get('content-encoding')) headers.set('x-file-size', size)
        return new Response(res.body, { status: res.status, headers })
      }
      return fail(508, 'Demasiadas redirecciones')
    } catch {
      return fail(502, 'La fuente no responde')
    }
  },
}
