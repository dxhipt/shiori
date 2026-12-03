import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LoadedPage, PageCache } from '../files/pages.ts'

/** Una página de la tira. Solo carga la imagen cuando está cerca de la pantalla. */
const Strip = memo(function Strip({ index, cache, ratio, near, onRatio }: {
  index: number; cache: PageCache; ratio: number; near: boolean; onRatio: (i: number, r: number) => void
}) {
  const [page, setPage] = useState<LoadedPage | null>(null)
  useEffect(() => {
    if (!near) return setPage(null)
    let alive = true
    cache.get(index).then(p => { if (alive) { setPage(p); onRatio(index, p.height / p.width) } }, () => {})
    return () => { alive = false }
  }, [near, index, cache, onRatio])
  return <div data-page={index} className="relative w-full" style={{ paddingBottom: `${ratio * 100}%` }}>
    {page && <img src={page.url} alt={`Página ${index + 1}`} draggable={false} className="absolute inset-0 size-full" />}
  </div>
})

interface Props {
  cache: PageCache; count: number; page: number; jump: number
  onPage: (page: number, last: number) => void; onEnd: () => void; onToggle: () => void; endLabel: string
}

/** Lector vertical continuo (webtoon y manhwa). */
export function VerticalView({ cache, count, page, jump, onPage, onEnd, onToggle, endLabel }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const ratios = useRef<number[]>([])
  const [drawn, redraw] = useState(0)
  const [near, setNear] = useState<[number, number]>([page - 1, page + 3])
  const [zoom, setZoom] = useState(1)
  const anchor = useRef({ page, offset: 0 })
  const restoring = useRef(false)
  const known = ratios.current.filter(Boolean)
  const guess = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1.45

  const child = (i: number) => strip.current?.children[i] as HTMLElement | undefined

  /** Qué página ocupa el centro de la pantalla y cuánto se ha avanzado en ella. */
  const measure = useCallback(() => {
    const el = box.current!
    const mid = el.scrollTop + el.clientHeight / 2
    let lo = 0, hi = count - 1
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1
      if (child(m)!.offsetTop <= mid) lo = m
      else hi = m - 1
    }
    const c = child(lo)!
    return { page: lo, offset: (mid - c.offsetTop) / Math.max(1, c.offsetHeight) }
  }, [count])

  const restore = useCallback(() => {
    const el = box.current, c = child(anchor.current.page)
    if (!el || !c) return
    const top = Math.round(c.offsetTop + anchor.current.offset * c.offsetHeight - el.clientHeight / 2)
    // Tocar scrollTop corta la inercia en iOS: solo si de verdad se ha movido algo.
    if (Math.abs(el.scrollTop - top) < 2) return
    restoring.current = true
    el.scrollTop = top
  }, [])

  // Ir a una página (al abrir o con el deslizador): su borde de arriba, arriba.
  useLayoutEffect(() => {
    const el = box.current!, c = child(page)
    if (!c) return
    el.scrollTop = c.offsetTop
    anchor.current = { page, offset: Math.min(1, el.clientHeight / 2 / Math.max(1, c.offsetHeight)) }
    setNear([page - 1, page + 3])
  }, [jump])

  const pending = useRef(false)
  const onRatio = useCallback((i: number, r: number) => {
    if (ratios.current[i] && Math.abs(ratios.current[i] - r) < 0.001) return
    ratios.current[i] = r
    if (pending.current) return
    pending.current = true
    requestAnimationFrame(() => { pending.current = false; anchor.current = measure(); redraw(n => n + 1) })
  }, [measure])
  // Cuando una página de arriba toma su alto real, se compensa para que el texto no salte (Safari no lo hace).
  useLayoutEffect(restore, [drawn, restore])

  useEffect(() => {
    const el = box.current!
    let frame = 0
    const scroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (restoring.current) { restoring.current = false; return }
        const m = measure()
        const changed = m.page !== anchor.current.page
        anchor.current = m
        if (changed) {
          setNear([m.page - 2, m.page + 4])
          onPage(m.page, m.page)
        }
      })
    }
    const ro = new ResizeObserver(restore)
    ro.observe(el)
    el.addEventListener('scroll', scroll, { passive: true })
    return () => { cancelAnimationFrame(frame); ro.disconnect(); el.removeEventListener('scroll', scroll) }
  }, [measure, onPage, restore])

  /* Zoom: ensancha la tira y conserva el punto que está bajo los dedos. */
  const zoomRef = useRef(1)
  const zoomTo = useCallback((z: number, x: number) => {
    const el = box.current!
    const next = Math.min(3, Math.max(1, z))
    const left = ((el.scrollLeft + x) / zoomRef.current) * next - x
    zoomRef.current = next
    strip.current!.style.width = `${next * 100}%`
    restore()
    el.scrollLeft = left
  }, [restore])

  useEffect(() => {
    const el = box.current!
    let pinch: { d: number; z: number } | null = null
    let start: { x: number; y: number; t: number } | null = null
    let lastTap = 0
    let timer: ReturnType<typeof setTimeout>
    const dist = (t: TouchList) => Math.max(1, Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY))
    const ts = (e: TouchEvent) => {
      if (e.touches.length === 2) { e.preventDefault(); pinch = { d: dist(e.touches), z: zoomRef.current } }
    }
    const tm = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return
      e.preventDefault()
      zoomTo(pinch.z * (dist(e.touches) / pinch.d), (e.touches[0].clientX + e.touches[1].clientX) / 2)
    }
    const te = (e: TouchEvent) => {
      if (pinch && e.touches.length < 2) { pinch = null; start = null; setZoom(zoomRef.current) }
    }
    const down = (e: PointerEvent) => { start = { x: e.clientX, y: e.clientY, t: e.timeStamp } }
    const up = (e: PointerEvent) => {
      if (!start || (e.target as Element).closest('button') || e.timeStamp - start.t > 350 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 9) return
      clearTimeout(timer)
      if (e.timeStamp - lastTap < 300) {
        lastTap = 0
        zoomTo(zoomRef.current > 1.05 ? 1 : 2, e.clientX)
        setZoom(zoomRef.current)
      } else {
        lastTap = e.timeStamp
        timer = setTimeout(onToggle, 260)
      }
    }
    el.addEventListener('touchstart', ts, { passive: false })
    el.addEventListener('touchmove', tm, { passive: false })
    el.addEventListener('touchend', te)
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointerup', up)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('touchstart', ts)
      el.removeEventListener('touchmove', tm)
      el.removeEventListener('touchend', te)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointerup', up)
    }
  }, [zoomTo, onToggle])

  return <div ref={box} className="no-bar absolute inset-0 touch-pan-y overflow-auto overscroll-contain select-none [overflow-anchor:none]" style={{ touchAction: 'pan-x pan-y' }}>
    <div ref={strip} className="relative mx-auto" style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? 800 : undefined }}>
      {Array.from({ length: count }, (_, i) =>
        <Strip key={i} index={i} cache={cache} ratio={ratios.current[i] ?? guess} near={i >= near[0] && i <= near[1]} onRatio={onRatio} />)}
    </div>
    <div className="sticky left-0 grid h-96 w-full place-items-start justify-center pt-20">
      <button onClick={onEnd} className="press min-h-12 rounded-full bg-white px-7 font-semibold text-black">{endLabel}</button>
    </div>
  </div>
}
