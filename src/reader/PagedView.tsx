import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComicFit } from '../db/types.ts'
import type { LoadedPage, PageCache } from '../files/pages.ts'
import { buildSpreads } from '../lib/progress.ts'

const MAX_ZOOM = 5
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))

/** Tamaño del pliego (una o dos páginas a la misma altura) según el ajuste elegido. */
function layout(pages: LoadedPage[], W: number, H: number, fit: ComicFit) {
  const ratio = pages.reduce((s, p) => s + p.width / p.height, 0)
  const byWidth = W / ratio
  const h = fit === 'width' ? byWidth : fit === 'height' ? H : Math.min(H, byWidth)
  return { w: h * ratio, h }
}

interface SlideProps {
  pages: number[]; cache: PageCache; W: number; H: number; fit: ComicFit; rtl: boolean
  onSize: (pages: LoadedPage[]) => void; innerRef?: (el: HTMLDivElement | null) => void
}

function Slide({ pages, cache, W, H, fit, rtl, onSize, innerRef }: SlideProps) {
  const [loaded, setLoaded] = useState<LoadedPage[] | null>(null)
  const [error, setError] = useState(false)
  const key = pages.join()
  useEffect(() => {
    let alive = true
    Promise.all(pages.map(i => cache.get(i))).then(
      l => { if (alive) { setLoaded(l); onSize(l) } }, () => { if (alive) setError(true) })
    return () => { alive = false }
  }, [key, cache])
  if (error) return <p className="absolute inset-0 grid place-items-center text-white/60">Esta página está dañada</p>
  if (!loaded) return <p className="anim-pulse absolute inset-0 grid place-items-center text-white/50">Cargando…</p>
  const { w, h } = layout(loaded, W, H, fit)
  return <div ref={innerRef} className={`absolute top-0 left-0 flex origin-top-left ${rtl ? 'flex-row-reverse' : ''}`}
    style={{ width: w, height: h, transform: rest(w, h, W, H, rtl) }}>
    {loaded.map((p, i) => <img key={pages[i]} src={p.url} alt={`Página ${pages[i] + 1}`} draggable={false} className="h-full w-auto flex-none" style={{ width: h * (p.width / p.height) }} />)}
  </div>
}

/** Posición inicial: centrada si cabe; si no, arriba y por el lado donde se empieza a leer. */
const restOffset = (w: number, h: number, W: number, H: number, rtl: boolean) =>
  ({ x: w <= W ? (W - w) / 2 : rtl ? W - w : 0, y: h <= H ? (H - h) / 2 : 0 })
const rest = (w: number, h: number, W: number, H: number, rtl: boolean) => {
  const o = restOffset(w, h, W, H, rtl)
  return `translate(${o.x}px, ${o.y}px) scale(1)`
}

interface Props {
  cache: PageCache; count: number; page: number; fit: ComicFit; rtl: boolean
  onPage: (page: number, last: number) => void; onEnd: () => void; onToggle: () => void
}

/** Lector por páginas: deslizar, tocar los lados, pellizcar y doble toque. */
export function PagedView({ cache, count, page, fit, rtl, onPage, onEnd, onToggle }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement | null>(null)
  const [{ W, H }, setBox] = useState({ W: innerWidth, H: innerHeight })
  const [wide, setWide] = useState<ReadonlySet<number>>(new Set())
  const double = W > H
  const spreads = useMemo(() => buildSpreads(count, double, wide), [count, double, wide])
  const current = Math.max(0, spreads.findIndex(s => s.includes(page)))
  const dir = rtl ? -1 : 1

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setBox({ W: e.contentRect.width, H: e.contentRect.height }))
    ro.observe(root.current!)
    return () => ro.disconnect()
  }, [])

  // Precarga las siguientes (y la anterior) para que pasar página sea instantáneo.
  useEffect(() => {
    const pages = [1, 2, -1, 3].flatMap(d => spreads[current + d] ?? [])
    void (async () => { for (const p of pages) await cache.get(p).catch(() => {}) })()
  }, [current, spreads, cache])

  const view = useRef({ z: 1, x: 0, y: 0, w: 0, h: 0 })
  const state = useRef({ W, H, current, spreads, dir, rtl, fit, onPage, onEnd, onToggle })
  state.current = { W, H, current, spreads, dir, rtl, fit, onPage, onEnd, onToggle }
  const turning = useRef(false)

  const paint = useCallback((animate = false) => {
    const v = view.current, el = content.current
    if (!el) return
    el.style.transition = animate ? 'transform .22s ease-out' : 'none'
    el.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`
  }, [])

  const bound = useCallback(() => {
    const v = view.current, { W, H } = state.current
    const w = v.w * v.z, h = v.h * v.z
    v.x = w <= W ? (W - w) / 2 : clamp(v.x, W - w, 0)
    v.y = h <= H ? (H - h) / 2 : clamp(v.y, H - h, 0)
  }, [])

  const reset = useCallback((pages?: LoadedPage[]) => {
    const { W, H, fit, rtl } = state.current
    const v = view.current
    if (pages) Object.assign(v, layout(pages, W, H, fit))
    Object.assign(v, { z: 1 }, restOffset(v.w, v.h, W, H, rtl))
  }, [])

  const zoomAt = useCallback((z: number, cx: number, cy: number, animate = false) => {
    const v = view.current
    const next = clamp(z, 1, MAX_ZOOM)
    v.x = cx - ((cx - v.x) / v.z) * next
    v.y = cy - ((cy - v.y) / v.z) * next
    v.z = next
    bound()
    paint(animate)
  }, [bound, paint])

  const slideTo = useCallback((x: number, ms: number) => new Promise<void>(resolve => {
    const el = track.current!
    el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.8,.3,1)` : 'none'
    el.style.transform = `translateX(${x}px)`
    if (ms) setTimeout(resolve, ms)
    else resolve()
  }), [])

  const turn = useCallback(async (delta: 1 | -1) => {
    const s = state.current
    if (turning.current) return
    const target = s.spreads[s.current + delta]
    if (!target) {
      void slideTo(0, 180)
      if (delta > 0) s.onEnd()
      return
    }
    turning.current = true
    await slideTo(-s.dir * delta * s.W, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 210)
    s.onPage(target[0], target.at(-1)!)
  }, [slideTo])

  // Al cambiar de pliego, la tira vuelve al centro sin que se note.
  useLayoutEffect(() => {
    turning.current = false
    if (track.current) { track.current.style.transition = 'none'; track.current.style.transform = 'translateX(0)' }
    let alive = true
    const pages = spreads[current]
    if (pages) void Promise.all(pages.map(i => cache.get(i))).then(l => { if (alive) { reset(l); paint() } }, () => {})
    return () => { alive = false }
  }, [current, spreads, W, H, fit, rtl, cache, reset, paint])

  useEffect(() => {
    const el = root.current!
    const pointers = new Map<number, { x: number; y: number }>()
    let mode: 'idle' | 'wait' | 'swipe' | 'pan' | 'pinch' = 'idle'
    let start = { x: 0, y: 0, t: 0 }, last = { x: 0, y: 0, t: 0 }, speed = { x: 0, y: 0 }
    let pinch = { d: 1, z: 1 }
    let tapTimer: ReturnType<typeof setTimeout> | undefined
    let lastTap = { t: 0, x: 0, y: 0 }
    let glide = 0

    const two = () => {
      const [a, b] = [...pointers.values()]
      return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button) return
      cancelAnimationFrame(glide)
      try { el.setPointerCapture(e.pointerId) } catch { /* puntero ya soltado */ }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (turning.current) { mode = 'idle'; return }
      if (pointers.size === 1) {
        mode = 'wait'
        start = last = { x: e.clientX, y: e.clientY, t: e.timeStamp }
        speed = { x: 0, y: 0 }
      } else if (pointers.size === 2) {
        if (mode === 'swipe') void slideTo(0, 0)
        mode = 'pinch'
        pinch = { d: two().d, z: view.current.z }
        last = { ...two(), t: e.timeStamp }
      }
    }
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const v = view.current, s = state.current
      if (mode === 'pinch' && pointers.size >= 2) {
        const c = two()
        v.x += c.x - last.x
        v.y += c.y - last.y
        last = { x: c.x, y: c.y, t: e.timeStamp }
        zoomAt(pinch.z * (c.d / pinch.d), c.x, c.y)
        return
      }
      const dx = e.clientX - last.x, dy = e.clientY - last.y
      if (mode === 'wait') {
        const tx = e.clientX - start.x, ty = e.clientY - start.y
        if (Math.hypot(tx, ty) < 8) return
        const wider = v.w * v.z > s.W + 1
        // Con la página ampliada solo se pasa de página tirando desde su borde.
        const atEdge = tx > 0 ? v.x >= -1 : v.x <= s.W - v.w * v.z + 1
        mode = Math.abs(tx) > Math.abs(ty) && (!wider || atEdge) ? 'swipe' : 'pan'
      }
      if (mode === 'swipe') {
        const total = e.clientX - start.x
        const exists = s.spreads[s.current + (total * s.dir < 0 ? 1 : -1)]
        void slideTo(exists ? total : total / 3, 0)
      } else if (mode === 'pan') {
        v.x += dx
        v.y += dy
        bound()
        paint()
      }
      const dt = Math.max(1, e.timeStamp - last.t)
      speed = { x: speed.x * 0.4 + (dx / dt) * 0.6, y: speed.y * 0.4 + (dy / dt) * 0.6 }
      last = { x: e.clientX, y: e.clientY, t: e.timeStamp }
    }
    const tap = (x: number, y: number, t: number) => {
      const s = state.current, v = view.current
      const r = el.getBoundingClientRect()
      const px = x - r.left, py = y - r.top
      const side = s.W * 0.28
      // Los lados responden al instante; el centro espera por si es un doble toque.
      if (v.z === 1 && (px < side || px > s.W - side)) return void turn((px < side) === s.rtl ? 1 : -1)
      if (t - lastTap.t < 300 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) {
        clearTimeout(tapTimer)
        lastTap.t = 0
        return zoomAt(v.z > 1.05 ? 1 : 2.4, px, py, true)
      }
      lastTap = { t, x, y }
      tapTimer = setTimeout(() => state.current.onToggle(), 260)
    }
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return
      const s = state.current, v = view.current
      if (mode === 'pinch') {
        if (pointers.size === 1) {
          // Al levantar un dedo, el otro sigue arrastrando.
          const p = [...pointers.values()][0]
          start = last = { ...p, t: e.timeStamp }
          speed = { x: 0, y: 0 }
          mode = 'pan'
        } else if (!pointers.size) mode = 'idle'
        if (v.z < 1.06) { v.z = 1; bound(); paint(true) }
        return
      }
      const was = mode
      mode = 'idle'
      if (e.type === 'pointercancel') { if (was === 'swipe') void slideTo(0, 180); return }
      if (was === 'wait' && e.timeStamp - start.t < 350) return tap(e.clientX, e.clientY, e.timeStamp)
      if (was === 'swipe') {
        const total = e.clientX - start.x
        const fast = Math.abs(speed.x) > 0.35 && Math.sign(speed.x) === Math.sign(total)
        if (Math.abs(total) > s.W * 0.22 || (fast && Math.abs(total) > 18)) void turn(total * s.dir < 0 ? 1 : -1)
        else void slideTo(0, 180)
      } else if (was === 'pan' && e.timeStamp - last.t < 60) {
        let before = performance.now()
        const step = (now: number) => {
          const dt = now - before
          before = now
          v.x += speed.x * dt
          v.y += speed.y * dt
          bound()
          paint()
          const f = Math.exp(-dt / 260)
          speed = { x: speed.x * f, y: speed.y * f }
          if (Math.hypot(speed.x, speed.y) > 0.02) glide = requestAnimationFrame(step)
        }
        glide = requestAnimationFrame(step)
      }
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = view.current, r = el.getBoundingClientRect()
      if (e.ctrlKey) return zoomAt(v.z * Math.exp(-e.deltaY / 200), e.clientX - r.left, e.clientY - r.top)
      v.x -= e.deltaX
      v.y -= e.deltaY
      bound()
      paint()
    }
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element | null)?.closest?.('input, [role=dialog]')) return
      if (e.key === 'ArrowRight') void turn(state.current.rtl ? -1 : 1)
      if (e.key === 'ArrowLeft') void turn(state.current.rtl ? 1 : -1)
      if (e.key === ' ') void turn(1)
    }
    // Evita que el gesto de «atrás» de iOS se lleve el deslizamiento desde el borde.
    const edge = (e: TouchEvent) => { if (e.touches[0].clientX < 24 || e.touches[0].clientX > innerWidth - 24) e.preventDefault() }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('touchstart', edge, { passive: false })
    addEventListener('keydown', key)
    return () => {
      clearTimeout(tapTimer)
      cancelAnimationFrame(glide)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('touchstart', edge)
      removeEventListener('keydown', key)
    }
  }, [bound, paint, slideTo, turn, zoomAt])

  return <div ref={root} className="absolute inset-0 touch-none overflow-hidden select-none">
    <div ref={track} className="absolute inset-0">
      {[-1, 0, 1].map(d => {
        const pages = spreads[current + d]
        return pages && <div key={pages[0]} className="absolute inset-0 overflow-hidden" style={{ transform: `translateX(${d * dir * W}px)` }}>
          <Slide pages={pages} cache={cache} W={W} H={H} fit={fit} rtl={rtl} innerRef={d === 0 ? el => { content.current = el } : undefined}
            onSize={loaded => {
              const found = pages.filter((p, i) => loaded[i].width > loaded[i].height && !wide.has(p))
              if (found.length && double) setWide(w => new Set([...w, ...found]))
            }} />
        </div>
      })}
    </div>
  </div>
}
