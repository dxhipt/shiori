import { db } from '../db/db.ts'
import { getPrefs } from '../db/prefs.ts'

export class SourceError extends Error {}

const DAY = 86400_000
const lastCall = new Map<string, Promise<void>>()

/** Separa las peticiones a un mismo servicio para respetar su límite de uso. */
async function throttle(host: string, gap: number, signal?: AbortSignal) {
  const previous = lastCall.get(host) ?? Promise.resolve()
  let release!: () => void
  const mine = new Promise<void>(r => { release = r })
  lastCall.set(host, previous.then(() => mine))
  await previous
  // Una búsqueda cancelada mientras esperaba turno no gasta petición.
  if (signal?.aborted) { release(); signal.throwIfAborted() }
  setTimeout(release, gap)
}

export interface FetchOptions { gap: number; signal?: AbortSignal; init?: RequestInit; timeout?: number; text?: boolean }

async function request(url: string, { gap, signal, init, timeout = 20000, text }: FetchOptions): Promise<unknown> {
  await throttle(new URL(url, location.href).host, gap, signal)
  // A mano y no con AbortSignal.any/timeout: en WebKit a veces no llegan a saltar y la búsqueda se queda colgada.
  const ctl = new AbortController()
  const cancel = () => ctl.abort()
  let late = false
  const timer = setTimeout(() => { late = true; ctl.abort() }, timeout)
  signal?.addEventListener('abort', cancel)
  if (signal?.aborted) cancel()
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal })
    if (res.status === 429) throw new SourceError('demasiadas búsquedas seguidas, espera un minuto')
    if (!res.ok) throw new SourceError(`no disponible ahora mismo (${res.status})`)
    return await (text ? res.text() : res.json())
  } catch (e) {
    if (signal?.aborted || e instanceof SourceError || e instanceof SyntaxError) throw e
    throw new SourceError(navigator.onLine === false ? 'sin conexión' : late ? 'tarda demasiado en responder' : 'no responde')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

/** Petición con caché en el móvil: repetir una búsqueda no vuelve a llamar a la API. */
export async function cached<T>(key: string, url: string, opts: FetchOptions, ttl = DAY): Promise<T> {
  const hit = await db.cache.get(key)
  if (hit && Date.now() - hit.at < ttl) return hit.data as T
  const data = await request(url, opts) as T
  void db.cache.put({ key, at: Date.now(), data }).then(trimCache).catch(() => {})
  return data
}

async function trimCache() {
  const extra = (await db.cache.count()) - 250
  if (extra > 0) await db.cache.orderBy('at').limit(extra).delete()
}

/** Proxy configurado: el de Ajustes, el de la compilación o el local de desarrollo. */
export async function proxyBase(): Promise<string> {
  const { proxyUrl } = await getPrefs()
  return (proxyUrl || import.meta.env.VITE_PROXY_URL || (import.meta.env.DEV ? '/__proxy' : '')).replace(/\/+$/, '')
}

export const viaProxy = (base: string, url: string) => `${base}/?url=${encodeURIComponent(url)}`

export class NeedsProxyError extends Error {}

const isZip = async (b: Blob) => {
  const a = new Uint8Array(await b.slice(0, 4).arrayBuffer())
  return a[0] === 0x50 && a[1] === 0x4b
}

/** Descarga un EPUB probando las direcciones en orden, con aviso de progreso (0–1 o null). */
export async function downloadEpub(urls: string[], onProgress: (f: number | null) => void, signal?: AbortSignal): Promise<Blob> {
  const base = await proxyBase()
  if (!base) throw new NeedsProxyError()
  let last = 'No se ha podido descargar'
  for (const url of urls) {
    try {
      const res = await fetch(viaProxy(base, url), { signal })
      if (!res.ok || !res.body) { last = `La fuente no está disponible ahora mismo (${res.status})`; continue }
      const total = Number(res.headers.get('x-file-size')) || 0
      const reader = res.body.getReader()
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let got = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        got += value.length
        onProgress(total ? Math.min(1, got / total) : null)
      }
      const blob = new Blob(chunks, { type: 'application/epub+zip' })
      if (await isZip(blob)) return blob
      last = 'La fuente no ha devuelto un EPUB válido'
    } catch (e) {
      if (signal?.aborted) throw e
      last = 'Se ha cortado la conexión durante la descarga'
    }
  }
  throw new SourceError(last)
}
