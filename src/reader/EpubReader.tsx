import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bookmark, ChevronDown, ChevronLeft, Copy, Languages, List, MessageSquareText, Trash2, Type } from 'lucide-react'
import 'foliate-js/view.js'
import type { FoliateView, Location, TocItem } from 'foliate-js/view.js'
import { Overlayer } from 'foliate-js/overlayer.js'
import { collapse, compare } from 'foliate-js/epubcfi.js'
import { db, uid } from '../db/db.ts'
import { saveFilePosition, updateEntry } from '../db/library.ts'
import { DEFAULT_PREFS, getPrefs, setPrefs, usePrefs } from '../db/prefs.ts'
import type { Annotation, ReaderPrefs } from '../db/types.ts'
import { proxyBase } from '../lib/net.ts'
import { go } from '../lib/router.ts'
import { learnSpeed, minutesLeft, percent, wholePixelGap } from '../lib/progress.ts'
import { Button, inputClass, Range, Segmented, Toggle } from '../ui/controls.tsx'
import { confirmDialog, Sheet, toast } from '../ui/overlays.tsx'
import { useReadingSession, useWakeLock } from './hooks.ts'
import type { ReaderProps } from './Reader.tsx'
import { ReaderSettings } from './ReaderSettings.tsx'
import { Translator } from './translator.ts'
import { bookCss, HIGHLIGHTS, THEMES } from './theme.ts'

const BYTES_PER_PAGE = 1500 // Lo que foliate-js considera una página.
const BYTES_PER_TIME = 1600 // Unidad en la que devuelve lo que queda de capítulo.

/** La misma posición, pero al principio del párrafo: vale igual en el original y en la traducción. */
const paragraphStart = (cfi: string) => cfi.replace(/:\d+/g, ':0')

/**
 * Lleva el principio a la primera letra. Si la posición cae en el espacio del corte de página,
 * WebKit unas veces lo da por la página anterior y otras por la siguiente.
 */
function skipSpaces(range: Range): Range {
  const r = range.cloneRange()
  const node = r.startContainer
  if (node.nodeType !== Node.TEXT_NODE) return r
  const { data } = node as Text
  let i = r.startOffset
  while (i < data.length && /s/.test(data[i])) i++
  // Con la palabra entera el rectángulo es siempre el de su línea.
  if (i < data.length) { r.setStart(node, i); if (r.collapsed) r.setEnd(node, i + 1) }
  return r
}

interface Selected { cfi: string; text: string }

function Toc({ items, current, onGo, depth = 0 }: { items: TocItem[]; current?: number; onGo: (href: string) => void; depth?: number }) {
  return <ul>{items.map((t, i) => <li key={t.id ?? i}>
    <button ref={el => { if (el && t.id === current && current != null) el.scrollIntoView({ block: 'center' }) }} aria-current={t.id === current && current != null ? 'location' : undefined}
      onClick={() => onGo(t.href)} style={{ paddingLeft: depth * 18 }}
      className={`min-h-12 w-full border-b border-line py-2.5 text-left leading-snug ${t.id === current && current != null ? 'font-semibold text-accent' : ''}`}>{t.label?.trim() || 'Sin título'}</button>
    {!!t.subitems?.length && <Toc items={t.subitems} current={current} onGo={onGo} depth={depth + 1} />}
  </li>)}</ul>
}

export default function EpubReader({ file, entry, blob, onEnd, onClose }: ReaderProps) {
  const prefs = usePrefs() ?? DEFAULT_PREFS
  const settings = useMemo<ReaderPrefs>(() => ({ ...prefs.reader, ...entry.readerPrefs }), [prefs.reader, entry.readerPrefs])
  const theme = THEMES[settings.theme]
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<FoliateView | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [loc, setLoc] = useState<Location | null>(null)
  const [bars, setBars] = useState(false)
  const [sheet, setSheet] = useState<'settings' | 'contents' | null>(null)
  const [tab, setTab] = useState<'toc' | 'bookmark' | 'highlight'>('toc')
  const [slider, setSlider] = useState<number | null>(null)
  const [selected, setSelected] = useState<Selected | null>(null)
  const [editing, setEditing] = useState<Annotation | null>(null)
  const [chapterEnd, setChapterEnd] = useState(false)
  const [translating, setTranslating] = useState<number | null>(null)
  const [noProxy, setNoProxy] = useState(false)
  const translator = useRef<Translator | null>(null)
  const session = useReadingSession(entry.id)
  useWakeLock(prefs.wakeLock)

  const annotations = useLiveQuery(() => db.annotations.where('fileId').equals(file.id).sortBy('fraction'), [file.id])
  // Los manejadores del iframe se registran una vez y leen siempre lo último de aquí.
  const live = useRef({ annotations, settings, onEnd, bars, selected })
  live.current = { annotations, settings, onEnd, bars, selected }
  const doneAsked = useRef(!!file.done)

  /** Va a una posición guardada, se hiciera sobre el original o sobre la traducción. */
  const goToCfi = useCallback(async (cfi: string, translated = false) => {
    const v = view.current, t = translator.current
    if (!v) return
    const precise = async () => {
      await v.goTo(cfi)
      const { index, anchor } = v.resolveNavigation(cfi)
      const doc = v.renderer.getContents().find(c => c.index === index)?.doc
      const range = doc && anchor(doc)
      if (range && typeof range === 'object' && 'startContainer' in range) await v.renderer.scrollToAnchor(skipSpaces(range))
    }
    if (!t?.on && !translated) return precise()
    await v.goTo(paragraphStart(cfi))
    await t?.ready
    // Si el texto es el mismo que entonces, se afina hasta la palabra exacta.
    if (!!t?.on === translated && view.current === v) await precise().catch(() => {})
  }, [])

  /** Dibuja los subrayados que corresponden al texto que se ve. */
  const drawHighlights = useCallback((all = live.current.annotations ?? []) => {
    for (const a of all) if (a.type === 'highlight' && a.cfi) {
      const show = !!a.translated === !!translator.current?.on
      void (show ? view.current?.addAnnotation({ value: a.cfi, color: a.color }) : view.current?.deleteAnnotation({ value: a.cfi }))?.catch(() => {})
    }
  }, [])

  const lastCss = useRef('')
  const applyStyles = useCallback((p: ReaderPrefs) => {
    const r = view.current?.renderer
    if (!r) return
    r.setAttribute('flow', p.flow)
    r.setAttribute('gap', `${wholePixelGap(host.current?.clientWidth ?? 0, p.margin * 2).toFixed(6)}%`)
    r.setAttribute('margin', '14px')
    r.setAttribute('max-inline-size', '720px')
    r.toggleAttribute('animated', !matchMedia('(prefers-reduced-motion: reduce)').matches)
    // Repetir los mismos estilos recarga la letra y, por un instante, el texto mide distinto y la página salta.
    const css = bookCss(p)
    if (css === lastCss.current) return
    lastCss.current = css
    r.setStyles?.(css)
  }, [])

  const turn = useCallback((dir: 'left' | 'right' | 'next' | 'prev') => {
    const v = view.current
    if (!v) return
    const forward = dir === 'next' || dir === (v.book.dir === 'rtl' ? 'left' : 'right')
    if (forward && v.renderer.atEnd) { doneAsked.current = true; return live.current.onEnd() }
    setBars(false)
    setChapterEnd(false)
    void (forward ? v.next() : v.prev())
  }, [])

  const tap = useCallback((x: number) => {
    if (live.current.bars) return setBars(false)
    const side = innerWidth * 0.28
    if (live.current.settings.flow === 'paginated' || view.current?.isFixedLayout) {
      if (x < side) return turn('left')
      if (x > innerWidth - side) return turn('right')
    }
    setBars(true)
  }, [turn])

  useEffect(() => {
    const v = document.createElement('foliate-view') as FoliateView
    view.current = v
    lastCss.current = ''
    Object.assign(v.style, { display: 'block', width: '100%', height: '100%' })
    host.current!.append(v)
    let alive = true
    let opened = false
    let hitAnnotation = false
    let previous: { bytes: number; at: number } | null = null
    let unread = 0

    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element | null)?.closest?.('input, textarea, [role=dialog]')) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') turn(e.key === 'ArrowRight' ? 'right' : 'next')
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(e.key === 'ArrowLeft' ? 'left' : 'prev')
    }

    const onRelocate = (reason: string | null) => {
      const l = v.lastLocation
      if (!alive || !l) return
      setLoc({ ...l })
      setChapterEnd(false)
      // Lo que mueve la propia maquetación (girar, cambiar la letra) no toca la posición guardada.
      if (!opened || reason === 'anchor') return
      const fraction = Math.min(1, l.fraction)
      void saveFilePosition(file, { cfi: l.cfi, translated: !!translator.current?.on, fraction })

      const total = l.location.total * BYTES_PER_PAGE
      const bytes = fraction * total
      const now = Date.now()
      if (previous) {
        const delta = bytes - previous.bytes
        if (delta > 0 && delta < 12000) {
          unread += delta
          const pages = Math.floor(unread / BYTES_PER_PAGE)
          if (pages) { session.addPages(pages); unread -= pages * BYTES_PER_PAGE }
          const seconds = (now - previous.at) / 1000
          void getPrefs().then(p => {
            const speed = learnSpeed(p.readingSpeed, delta, seconds)
            if (speed !== p.readingSpeed) void setPrefs({ readingSpeed: speed })
          })
        }
      }
      previous = { bytes, at: now }
      session.touch()
    }

    const tr = translator.current = new Translator({
      fileId: file.id, title: entry.title,
      visible: () => v.lastLocation?.range,
      keep: range => void v.renderer.scrollToAnchor(skipSpaces(range)).catch(() => {}),
      onProgress: f => { if (alive) setTranslating(f) },
      onError: message => { if (alive) toast(message) },
      nextDoc: async () => {
        const index = v.renderer.getContents()[0]?.index ?? -1
        const next = v.book.sections.slice(index + 1).find(s => s.linear !== 'no')
        return await next?.createDocument?.() ?? null
      },
    }, !!entry.translate)

    v.addEventListener('load', e => {
      const { doc, index } = (e as CustomEvent<{ doc: Document; index: number }>).detail
      if (!v.isFixedLayout) void tr.attach(doc)
      // Al llegar la tipografía el texto se recoloca: se vuelve a la misma palabra.
      doc.fonts?.addEventListener('loadingdone', () => { if (alive && v.renderer.getContents().some(c => c.doc === doc)) v.renderer.render?.() })
      let start: { x: number; y: number; t: number; selecting: boolean; top: boolean; end: boolean } | null = null
      const hasSelection = () => !(doc.getSelection()?.isCollapsed ?? true)
      doc.addEventListener('keydown', onKey)
      doc.addEventListener('touchstart', ev => {
        const t = ev.changedTouches[0], r = v.renderer
        session.touch()
        start = {
          x: t.screenX, y: t.screenY, t: ev.timeStamp, selecting: hasSelection(),
          top: r.scrolled && r.start <= 2, end: r.scrolled ? r.viewSize - r.end <= 4 : r.atEnd,
        }
      }, { passive: true })
      // En captura sobre la ventana para ir antes que foliate-js.
      doc.defaultView!.addEventListener('touchend', ev => {
        if (!start || start.selecting || hasSelection()) return
        const t = ev.changedTouches[0]
        const dx = t.screenX - start.x, dy = t.screenY - start.y
        const r = v.renderer
        if (!r.scrolled && !v.isFixedLayout && Math.hypot(dx, dy) < 10) {
          // Un toque no es un deslizamiento: si foliate lanza su animación de «encajar página»,
          // compite con la de pasar página y la deja a medias en Safari.
          r.containerPosition = Math.round(r.containerPosition / r.size) * r.size
          ev.stopPropagation()
          return
        }
        if (r.scrolled) {
          // En scroll, tirar más allá del borde pasa de capítulo.
          if (start.end && dy < -70 && Math.abs(dx) < 60) turn('next')
          else if (start.top && dy > 90 && Math.abs(dx) < 60) turn('prev')
        } else if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
          const forward = dx < 0 !== (v.book.dir === 'rtl')
          if (v.isFixedLayout) turn(dx < 0 ? 'right' : 'left')
          else if (forward && start.end) { doneAsked.current = true; live.current.onEnd() }
          else setBars(false)
        }
      }, { passive: true, capture: true })
      let wasSelecting = false
      doc.addEventListener('pointerdown', () => { wasSelecting = hasSelection(); session.touch() })
      doc.addEventListener('click', ev => {
        if ((ev.target as Element).closest('a[href]')) return
        const x = ev.clientX + (doc.defaultView!.frameElement?.getBoundingClientRect().left ?? 0)
        // El aviso de «has tocado un subrayado» llega justo después.
        setTimeout(() => {
          if (hitAnnotation) { hitAnnotation = false; return }
          if (wasSelecting || hasSelection()) return
          tap(x)
        })
      })
      doc.addEventListener('contextmenu', ev => { if (matchMedia('(hover: none)').matches) ev.preventDefault() })
      let timer: ReturnType<typeof setTimeout>
      doc.addEventListener('selectionchange', () => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          const sel = doc.getSelection()
          const text = sel?.toString().trim()
          if (!sel?.rangeCount || sel.isCollapsed || !text) return setSelected(null)
          setBars(false)
          setSelected({ cfi: v.getCFI(index, sel.getRangeAt(0)), text })
        }, 250)
      })
    })
    v.addEventListener('create-overlay', () => {
      // Con la traducción puesta hay que esperar a que el texto sea el definitivo.
      if (tr.on) void tr.ready.then(() => { if (alive) drawHighlights() })
      else drawHighlights()
    })
    v.addEventListener('draw-annotation', e => {
      const { draw, annotation } = (e as CustomEvent).detail
      draw(Overlayer.highlight, { color: HIGHLIGHTS[annotation.color] ?? HIGHLIGHTS.amarillo })
    })
    v.addEventListener('show-annotation', e => {
      hitAnnotation = true
      const hit = live.current.annotations?.find(a => a.cfi === (e as CustomEvent).detail.value)
      if (hit) setEditing(hit)
    })

    void (async () => {
      try {
        // El EPUB tiene que llegar como File: foliate mira el nombre y el tipo.
        await v.open(new File([blob], 'libro.epub', { type: 'application/epub+zip' }))
        if (!alive) return
        v.renderer.addEventListener('relocate', e => onRelocate((e as CustomEvent<{ reason: string | null }>).detail.reason))
        v.renderer.addEventListener('scroll', () => {
          const r = v.renderer
          session.touch()
          if (r.scrolled) setChapterEnd(r.viewSize - r.end <= 4 && r.viewSize > 0)
        })
        applyStyles(live.current.settings)
        // Abrir por la palabra exacta solo es seguro si el texto es el mismo que cuando se guardó.
        const loose = file.cfi && (entry.translate || file.translated)
        await v.init({ lastLocation: loose ? paragraphStart(file.cfi!) : file.cfi, showTextStart: !file.cfi })
        if (file.cfi) await goToCfi(file.cfi, file.translated)
        if (!alive) return
        opened = true
        const l = v.lastLocation
        if (l) previous = { bytes: l.fraction * l.location.total * BYTES_PER_PAGE, at: Date.now() }
        // Deja constancia de que se ha abierto sin mover la posición exacta.
        void saveFilePosition(file, file.cfi ? { fraction: file.fraction } : { fraction: l?.fraction ?? 0, cfi: l?.cfi, translated: tr.on })
        setReady(true)
      } catch (e) {
        console.error(e)
        if (alive) setFailed(true)
      }
    })()
    addEventListener('keydown', onKey)
    return () => {
      alive = false
      tr.close()
      removeEventListener('keydown', onKey)
      try { v.close() } catch { /* aún no se había abierto */ }
      v.book?.destroy?.()
      v.remove()
      view.current = null
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    applyStyles(settings)
    // Al girar el móvil cambia el ancho y hay que recalcular el margen.
    let width = host.current!.clientWidth
    const ro = new ResizeObserver(() => {
      if (host.current && host.current.clientWidth !== width) { width = host.current.clientWidth; applyStyles(settings) }
    })
    ro.observe(host.current!)
    return () => ro.disconnect()
  }, [settings, ready, applyStyles])

  const goTo = (target: string) => { setSheet(null); setBars(false); void view.current?.goTo(target) }
  const goToAnnotation = (a: Annotation) => { setSheet(null); setBars(false); void goToCfi(a.cfi!, a.translated) }

  const toggleTranslation = async () => {
    const t = translator.current
    if (!t) return
    if (!t.on) {
      if (!await proxyBase()) return setNoProxy(true)
      if (!prefs.translateOk) {
        if (!await confirmDialog({
          title: '¿Traducir al español?', ok: 'Traducir',
          text: 'El texto de cada capítulo se envía a tu proxy de Cloudflare, que lo traduce con inteligencia artificial. Puede tener errores. Lo traducido se guarda en el móvil.',
        })) return
        await setPrefs({ translateOk: true })
      }
    }
    const on = !t.on
    setBars(false)
    if (on) await t.enable()
    else t.disable()
    await updateEntry(entry.id, { translate: on })
    drawHighlights()
  }

  // Se lee de la base y no de la pantalla: dos toques seguidos no se pisan.
  const changeSettings = async (patch: Partial<ReaderPrefs>) => {
    const own = (await db.entries.get(entry.id))?.readerPrefs
    if (own) await updateEntry(entry.id, { readerPrefs: { ...own, ...patch } })
    else await setPrefs({ reader: { ...(await getPrefs()).reader, ...patch } })
  }

  const bookmark = loc && annotations?.find(a => {
    if (a.type !== 'bookmark' || !a.cfi) return false
    return compare(a.cfi, collapse(loc.cfi)) >= 0 && compare(a.cfi, collapse(loc.cfi, true)) <= 0
  })
  const base = () => ({ id: uid(), entryId: entry.id, fileId: file.id, createdAt: Date.now(), translated: !!translator.current?.on, chapter: loc?.tocItem?.label?.trim() })
  const toggleBookmark = async () => {
    if (!loc) return
    if (bookmark) return void db.annotations.delete(bookmark.id)
    const text = loc.range?.toString().replace(/\s+/g, ' ').trim().slice(0, 140)
    await db.annotations.add({ ...base(), type: 'bookmark', cfi: collapse(loc.cfi), fraction: loc.fraction, text })
  }
  const highlight = async (color: string, note = false) => {
    if (!selected) return
    const old = annotations?.find(a => a.cfi === selected.cfi && a.type === 'highlight')
    const a: Annotation = old ? { ...old, color } : { ...base(), type: 'highlight', cfi: selected.cfi, text: selected.text, color, fraction: loc?.fraction ?? 0 }
    await db.annotations.put(a)
    void view.current?.addAnnotation({ value: a.cfi!, color })
    view.current?.deselect()
    setSelected(null)
    if (note) setEditing(a)
  }
  const removeAnnotation = async (a: Annotation) => {
    await db.annotations.delete(a.id)
    if (a.type === 'highlight') void view.current?.deleteAnnotation({ value: a.cfi! }).catch(() => {})
  }
  const close = () => {
    // Al salir en las últimas páginas también se ofrece marcarlo como terminado.
    if (loc && loc.fraction >= 0.985 && !doneAsked.current) { doneAsked.current = true; return onEnd() }
    onClose()
  }

  if (failed) return <div className="absolute inset-0 grid place-items-center bg-bg p-8 text-center">
    <div><p className="font-title text-xl font-semibold">No puedo abrir este libro</p><p className="mt-2 text-muted">El archivo parece dañado.</p><Button className="mt-6" onClick={onClose}>Volver</Button></div></div>

  const left = loc ? minutesLeft(loc.time.section * BYTES_PER_TIME, prefs.readingSpeed) : 0
  const shown = slider ?? loc?.fraction ?? 0
  const list = annotations?.filter(a => a.type === tab) ?? []
  const bar = { background: theme.bg, color: theme.ink, borderColor: `color-mix(in srgb, ${theme.ink} 16%, transparent)` } as CSSProperties
  const iconButton = 'press grid size-12 place-items-center'

  return <div className="absolute inset-0 overflow-hidden" style={{ background: theme.bg, color: theme.ink }}>
    <div className="absolute inset-0 flex flex-col pt-[var(--safe-t)] pb-[max(6px,calc(var(--safe-b)-10px))]"
      onClick={e => { if (!(e.target as Element).closest('button')) tap(e.clientX) }}>
      <p className="h-7 shrink-0 truncate px-8 pt-2 text-center text-[12px] opacity-55">{loc?.tocItem?.label?.trim() || entry.title}</p>
      <div ref={host} className={`min-h-0 flex-1 transition-opacity duration-300 ${ready ? '' : 'opacity-0'}`} />
      <div className="flex h-6 shrink-0 items-center justify-between px-6 text-[12px] tabular-nums opacity-55">
        <span role="status">{translating != null ? `Traduciendo el capítulo, ${percent(translating)} %` : loc && `${left} min para acabar el capítulo`}</span><span>{loc && `${percent(loc.fraction)} %`}</span>
      </div>
    </div>
    {!ready && <p className="anim-pulse absolute inset-0 grid place-items-center opacity-60">Abriendo…</p>}

    {chapterEnd && !bars && <button onClick={() => turn('next')} style={{ background: theme.ink, color: theme.bg }}
      className="anim-rise press absolute bottom-[calc(34px+var(--safe-b))] left-1/2 flex min-h-11 -translate-x-1/2 items-center gap-1.5 rounded-full px-5 text-[15px] font-semibold shadow-lg">
      {view.current?.renderer.atEnd ? 'Terminar' : 'Siguiente capítulo'}<ChevronDown size={18} /></button>}

    <div inert={!bars} className={`absolute inset-x-0 top-0 z-10 border-b pt-[var(--safe-t)] transition-transform duration-250 ${bars ? '' : '-translate-y-full'}`} style={bar}>
      <div className="flex h-13 items-center px-1">
        <button aria-label="Cerrar el libro" className={iconButton} onClick={close}><ChevronLeft size={27} /></button>
        <p className="min-w-0 flex-1 truncate text-center font-title font-semibold">{entry.title}</p>
        <button aria-label={bookmark ? 'Quitar marcador' : 'Poner marcador'} aria-pressed={!!bookmark} className={iconButton} onClick={() => void toggleBookmark()}>
          <Bookmark size={23} className={bookmark ? 'fill-[#f2644b] text-[#f2644b]' : ''} /></button>
      </div>
    </div>
    <div inert={!bars} className={`absolute inset-x-0 bottom-0 z-10 border-t pb-[var(--safe-b)] transition-transform duration-250 ${bars ? '' : 'translate-y-full'}`} style={bar}>
      <div className="px-6 pt-2">
        <Range label="Posición en el libro" min={0} max={1} step={0.001} value={shown} text={`${percent(shown)} %`} onChange={setSlider}
          onCommit={v => { void view.current?.goToFraction(v).then(() => setSlider(null)) }} />
      </div>
      <div className="flex h-13 items-center justify-between px-3">
        <button aria-label="Índice, marcadores y notas" className={iconButton} onClick={() => setSheet('contents')}><List size={24} /></button>
        <span className="text-[14px] tabular-nums">{percent(shown)} %</span>
        {!view.current?.isFixedLayout && <button aria-label={entry.translate ? 'Ver el texto original' : 'Traducir al español'} aria-pressed={!!entry.translate} className={`${iconButton} rounded-full ${entry.translate ? 'text-[#f2644b]' : ''}`} onClick={() => void toggleTranslation()}><Languages size={23} /></button>}
        <button aria-label="Ajustes de lectura" className={iconButton} onClick={() => setSheet('settings')}><Type size={23} /></button>
      </div>
    </div>

    {selected && <div className="anim-rise absolute inset-x-3 bottom-[calc(14px+var(--safe-b))] z-20 mx-auto flex max-w-md items-center justify-around rounded-2xl border px-2 py-1.5 shadow-2xl" style={bar}>
      {Object.entries(HIGHLIGHTS).map(([name, color]) =>
        <button key={name} aria-label={`Subrayar en ${name}`} className="press grid size-12 place-items-center" onClick={() => void highlight(name)}><span className="size-7 rounded-full" style={{ background: color }} /></button>)}
      <button aria-label="Subrayar y añadir una nota" className={iconButton} onClick={() => void highlight('amarillo', true)}><MessageSquareText size={22} /></button>
      <button aria-label="Copiar" className={iconButton} onClick={() => {
        void navigator.clipboard?.writeText(selected.text).then(() => toast('Copiado'))
        view.current?.deselect()
        setSelected(null)
      }}><Copy size={21} /></button>
    </div>}

    {sheet === 'settings' && <Sheet title="Ajustes de lectura" dim={false} onClose={() => setSheet(null)}>
      <ReaderSettings value={settings} onChange={p => void changeSettings(p)} />
      <div className="mt-4 flex min-h-12 items-center justify-between border-t border-line pt-3">
        <span>Solo para este libro</span>
        <Toggle label="Solo para este libro" checked={!!entry.readerPrefs} onChange={on => void updateEntry(entry.id, { readerPrefs: on ? { ...settings } : undefined })} />
      </div>
    </Sheet>}

    {noProxy && <Sheet title="Falta activar la traducción" onClose={() => setNoProxy(false)}>
      <p className="text-muted">La traducción la hace tu proxy de Cloudflare. Pega su dirección en Ajustes, en «Fuentes y conexión», y vuelve a probar.</p>
      <Button variant="primary" className="mt-4 w-full" onClick={() => go('ajustes', { replace: true })}>Ir a Ajustes</Button>
    </Sheet>}

    {sheet === 'contents' && <Sheet title={entry.title} className="h-[88%]" onClose={() => setSheet(null)}>
      <div className="sticky top-0 z-10 bg-surface pb-3"><Segmented label="Contenido" value={tab} onChange={setTab} options={[['toc', 'Índice'], ['bookmark', 'Marcadores'], ['highlight', 'Subrayados']]} /></div>
      {tab === 'toc'
        ? view.current?.book.toc?.length
          ? <Toc items={view.current.book.toc} current={loc?.tocItem?.id} onGo={goTo} />
          : <p className="py-10 text-center text-muted">Este libro no trae índice.</p>
        : <>
          {!list.length && <p className="py-10 text-center text-muted">{tab === 'bookmark' ? 'Toca el marcapáginas de arriba para guardar una página.' : 'Mantén pulsado un texto para subrayarlo o añadir una nota.'}</p>}
          {list.map(a => <div key={a.id} className="flex items-start border-b border-line last:border-0">
            <button className="min-w-0 flex-1 py-3 text-left" onClick={() => goToAnnotation(a)}>
              <span className={`line-clamp-3 text-[15px] leading-snug ${a.type === 'highlight' ? 'border-l-4 pl-3' : ''}`} style={{ borderColor: HIGHLIGHTS[a.color ?? ''] }}>{a.text || 'Página guardada'}</span>
              {a.note && <span className="mt-1.5 line-clamp-4 block text-[15px] whitespace-pre-line">{a.note}</span>}
              <span className="mt-1 block text-[13px] text-muted">{[a.chapter, `${percent(a.fraction)} %`].filter(Boolean).join(', ')}</span>
            </button>
            {a.type === 'highlight' && <button aria-label="Editar nota" className="grid size-11 place-items-center text-muted" onClick={() => { setSheet(null); setEditing(a) }}><MessageSquareText size={18} /></button>}
            <button aria-label="Borrar" className="-mr-2 grid size-11 place-items-center text-muted" onClick={() => void removeAnnotation(a)}><Trash2 size={18} /></button>
          </div>)}
        </>}
    </Sheet>}

    {editing && <NoteSheet annotation={editing} onClose={() => setEditing(null)} onDelete={() => { void removeAnnotation(editing); setEditing(null) }}
      onSave={async (note, color) => {
        await db.annotations.update(editing.id, { note: note.trim() || undefined, color })
        if (!!editing.translated === !!translator.current?.on) void view.current?.addAnnotation({ value: editing.cfi!, color }).catch(() => {})
        setEditing(null)
      }} />}
  </div>
}

function NoteSheet({ annotation, onSave, onDelete, onClose }: {
  annotation: Annotation; onSave: (note: string, color: string) => void; onDelete: () => void; onClose: () => void
}) {
  const [note, setNote] = useState(annotation.note ?? '')
  const [color, setColor] = useState(annotation.color ?? 'amarillo')
  return <Sheet title="Subrayado" onClose={onClose}>
    <p className="line-clamp-4 border-l-4 pl-3 text-[15px] text-muted" style={{ borderColor: HIGHLIGHTS[color] }}>{annotation.text}</p>
    <div className="mt-3 flex gap-1" role="radiogroup" aria-label="Color">
      {Object.entries(HIGHLIGHTS).map(([name, c]) =>
        <button key={name} role="radio" aria-checked={name === color} aria-label={name} onClick={() => setColor(name)} className="press grid size-12 place-items-center">
          <span className={`size-7 rounded-full ${name === color ? 'outline-2 outline-offset-3 outline-ink' : ''}`} style={{ background: c }} /></button>)}
    </div>
    <textarea aria-label="Nota" placeholder="Escribe una nota (opcional)" rows={4} value={note} onChange={e => setNote(e.target.value)} className={`${inputClass} mt-2 resize-none`} />
    <div className="mt-4 grid grid-cols-2 gap-2"><Button variant="danger" onClick={onDelete}>Borrar</Button><Button variant="primary" onClick={() => onSave(note, color)}>Guardar</Button></div>
  </Sheet>
}
