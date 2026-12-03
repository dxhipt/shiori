import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import type { Work } from '../sources/types.ts'

export const TABS = ['biblioteca', 'buscar', 'estadisticas', 'ajustes'] as const
export type Tab = (typeof TABS)[number]

/** Rutas con almohadilla: funcionan en cualquier alojamiento estático. */
export interface Route { tab: Tab; overlay?: { type: 'ficha' | 'obra' | 'leer'; id: string } }

let lastTab: Tab = 'biblioteca'

function parse(hash: string): Route {
  const [a = '', b] = hash.replace(/^#\/?/, '').split('/')
  if ((a === 'ficha' || a === 'obra' || a === 'leer') && b) return { tab: lastTab, overlay: { type: a, id: decodeURIComponent(b) } }
  lastTab = (TABS as readonly string[]).includes(a) ? (a as Tab) : 'biblioteca'
  return { tab: lastTab }
}

let route = parse(location.hash)
const listeners = new Set<() => void>()

const commit = () => {
  route = parse(location.hash)
  listeners.forEach(l => l())
}

const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l) }
export const useRoute = () => useSyncExternalStore(subscribe, () => route)

const depth = () => (history.state as { depth?: number } | null)?.depth ?? 0

const NAME = 'portada'
const coverIn = (key: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-cover="${CSS.escape(key)}"]`)].find(el => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
      && el.checkVisibility({ visibilityProperty: true })
  })

let coverKey: string | undefined
let running = false

/** Cambia de pantalla animando la portada `coverKey` entre la lista y la ficha, si el navegador sabe. */
function transition(update: () => void, opening: boolean) {
  if (!document.startViewTransition || !coverKey || running || document.hidden) return update()
  const key = coverKey
  const list = opening ? coverIn(key) : undefined
  if (list) list.style.viewTransitionName = NAME
  running = true
  let back: HTMLElement | undefined
  const vt = document.startViewTransition(() => {
    flushSync(update)
    if (list) list.style.viewTransitionName = ''
    if (!opening) {
      back = coverIn(key)
      if (back) back.style.viewTransitionName = NAME
    }
  })
  void vt.finished.catch(() => {}).finally(() => {
    running = false
    if (back) back.style.viewTransitionName = ''
  })
}

export function go(path: string, opts: { cover?: string; replace?: boolean } = {}) {
  const url = `#/${path}`
  if (location.hash === url) return
  const move = () => {
    if (opts.replace) history.replaceState({ depth: depth() }, '', url)
    else history.pushState({ depth: depth() + 1 }, '', url)
    commit()
  }
  if (opts.cover) { coverKey = opts.cover; transition(move, true) } else move()
}

/** Las pestañas no se apilan: «atrás» desde una ficha vuelve a la pestaña de donde vengo. */
export const goTab = (tab: Tab) => go(tab, { replace: true })

export function back() {
  if (depth() > 0) history.back()
  else go(lastTab, { replace: true })
}

addEventListener('popstate', e => {
  const wasFicha = route.overlay && route.overlay.type !== 'leer'
  // Si el gesto de deslizar de iOS ya anima la vuelta, no se anima dos veces.
  const native = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition
  if (wasFicha && !native && !parseIsOverlay()) transition(commit, false)
  else commit()
})
const parseIsOverlay = () => /^#\/(ficha|obra|leer)\//.test(location.hash)

/* ---------- Obras encontradas en la búsqueda (aún sin añadir) ---------- */
const works = new Map<string, Work>()
export const workKey = (w: Work) => `${w.refs[0].provider}:${w.refs[0].id}`

export function openWork(w: Work) {
  const key = workKey(w)
  works.set(key, w)
  try { sessionStorage.setItem('obra', JSON.stringify(w)) } catch { /* da igual */ }
  go(`obra/${encodeURIComponent(key)}`, { cover: key })
}

export function getWork(key: string): Work | undefined {
  const hit = works.get(key)
  if (hit) return hit
  try {
    const w = JSON.parse(sessionStorage.getItem('obra') ?? 'null') as Work | null
    return w && workKey(w) === key ? w : undefined
  } catch { return undefined }
}
