import { db } from '../db/db.ts'
import { proxyBase } from '../lib/net.ts'

/** Un trozo de texto que se traduce entero: un párrafo, un título o una línea entre saltos. */
export interface Segment { nodes: Text[]; text: string; host: Element }

const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,dt,dd,td,th,blockquote,figcaption,caption,div,section,article,aside,body'
const SKIP = 'script,style,pre,code,svg,math,rt,rp,title'
const NOTE = /^[\s[(]*[\d*†‡]+[\])\s]*$/ // Llamadas a notas: se dejan como están.

export function segments(doc: Document): Segment[] {
  const out: Segment[] = []
  let nodes: Text[] = [], host: Element | null = null
  const flush = () => {
    const text = nodes.map(n => n.data).join('').replace(/\s+/g, ' ').trim()
    if (host && /\p{L}/u.test(text)) out.push({ nodes, text, host })
    nodes = []
  }
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) {
      if ((n as Element).localName === 'br') flush()
      continue
    }
    const t = n as Text, parent = t.parentElement
    if (!parent || parent.closest(SKIP)) continue
    const block = parent.closest(BLOCKS)
    if (block !== host) { flush(); host = block }
    if (NOTE.test(t.data) && parent.closest('a,sup')) continue
    nodes.push(t)
  }
  flush()
  return out
}

/** Todo el texto va a un solo nodo y los demás se vacían: así no cambia la estructura y las posiciones guardadas siguen valiendo. */
export function replaceText(seg: Segment, text: string) {
  const size = (n: Text) => n.data.trim().length
  const direct = seg.nodes.filter(n => n.parentElement === seg.host && size(n))
  const target = (direct.length ? direct : seg.nodes).reduce((a, b) => (size(b) > size(a) ? b : a))
  for (const n of seg.nodes) n.data = n === target ? text : ''
  return target
}

/** Reparte los textos en envíos que el traductor pueda con ellos. */
export function pack<T extends { text: string }>(list: T[], maxChars = 1500, maxItems = 20): T[][] {
  const out: T[][] = []
  let chars = Infinity
  for (const s of list) {
    if (chars + s.text.length > maxChars || out.at(-1)!.length >= maxItems) { out.push([]); chars = 0 }
    out.at(-1)!.push(s)
    chars += s.text.length
  }
  return out
}

/** Huella corta de un texto (cyrb53). */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

export class TranslateError extends Error {}

async function request(title: string, texts: string[], retries = 2): Promise<(string | null)[]> {
  const base = await proxyBase()
  if (!base) throw new TranslateError('Falta la dirección del proxy en Ajustes')
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 60_000)
  let status = 0, detail = ''
  try {
    const res = await fetch(`${base}/translate`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, texts }), signal: ctl.signal,
    })
    if (res.ok) {
      const data = await res.json() as { texts?: unknown }
      if (Array.isArray(data.texts)) return texts.map((_, i) => (typeof (data.texts as unknown[])[i] === 'string' ? (data.texts as string[])[i] : null))
    }
    status = res.status
    detail = await res.text().catch(() => '')
  } catch { /* sin conexión o fuera de tiempo */ } finally { clearTimeout(timer) }
  if (status === 429 && detail === 'cuota') throw new TranslateError('Se ha acabado la traducción gratuita de hoy. Vuelve mañana')
  if ([403, 404, 405, 501].includes(status)) throw new TranslateError('Tu proxy no tiene activada la traducción')
  if (navigator.onLine === false) throw new TranslateError('Sin conexión: solo se ve lo ya traducido')
  if (retries && status !== 400) {
    await new Promise(r => setTimeout(r, 1500))
    return request(title, texts, retries - 1)
  }
  throw new TranslateError('El traductor no responde. Prueba en un rato')
}

interface Page { doc: Document; list: Segment[]; done: Set<Segment>; originals: Map<Text, string>; ready: Promise<void> }

export interface TranslatorOptions {
  fileId: string
  title: string
  /** Parte del documento que se está viendo: se traduce primero. */
  visible: () => Range | null | undefined
  /** Vuelve a colocar la página después de cambiar el texto que se estaba viendo. */
  keep: (range: Range) => void
  /** 0–1 mientras traduce, null cuando no hay nada en marcha. */
  onProgress: (f: number | null) => void
  onError: (message: string) => void
  /** Texto del capítulo siguiente, para adelantarlo. */
  nextDoc: (doc: Document) => Promise<Document | null>
}

export class Translator {
  private page: Page | null = null
  private run = 0
  constructor(private o: TranslatorOptions, public on: boolean) {}

  private key = (text: string) => `${this.o.fileId}:${hash(text)}`

  /** Prepara un capítulo recién abierto. Se resuelve cuando ya se ve lo que estaba traducido de antes. */
  attach(doc: Document): Promise<void> {
    this.page = { doc, list: [], done: new Set(), originals: new Map(), ready: Promise.resolve() }
    this.run++
    this.o.onProgress(null)
    return this.on ? this.start() : this.page.ready
  }

  /** Se resuelve cuando el capítulo abierto enseña lo que ya estaba traducido. */
  get ready() { return this.page?.ready ?? Promise.resolve() }

  enable() {
    this.on = true
    return this.start()
  }

  /** Vuelve al texto original. Lo traducido queda guardado. */
  disable() {
    this.on = false
    this.run++
    this.o.onProgress(null)
    const p = this.page
    if (!p) return
    this.change(() => { for (const [n, text] of p.originals) n.data = text })
    p.originals.clear()
    p.done.clear()
  }

  close() { this.on = false; this.run++; this.page = null }

  private start(): Promise<void> {
    const p = this.page
    if (!p) return Promise.resolve()
    const run = ++this.run
    p.ready = (async () => {
      p.list = segments(p.doc)
      const rows = await db.translations.bulkGet(p.list.map(s => this.key(s.text)))
      if (run !== this.run) return
      this.apply(p, p.list.flatMap((s, i) => (rows[i] ? [[s, rows[i].text] as [Segment, string]] : [])))
    })().catch(e => console.error(e))
    void p.ready.then(() => { if (run === this.run) return this.work(p, run) }).catch(e => console.error(e))
    return p.ready
  }

  private apply(p: Page, pairs: [Segment, string][]) {
    if (!pairs.length) return
    this.change(() => {
      for (const [s, text] of pairs) {
        for (const n of s.nodes) if (!p.originals.has(n)) p.originals.set(n, n.data)
        replaceText(s, text)
        p.done.add(s)
      }
    })
  }

  /** Cambia el texto sin que la página que se está leyendo salte a otro sitio. */
  private change(edit: () => void) {
    const p = this.page, r = this.o.visible()
    if (!p || !r || r.startContainer.ownerDocument !== p.doc) return edit()
    // La página puede empezar en el hueco entre dos párrafos: vale el primer texto que se ve.
    const seg = p.list.find(s => {
      const last = s.nodes.findLast(n => n.data.trim())
      return last && r.comparePoint(last, last.data.length) >= 0 && !(r.startContainer === last && r.startOffset >= last.data.length)
    })
    if (!seg) return edit()
    const total = () => seg.nodes.reduce((n, x) => n + x.data.length, 0)
    const at = seg.nodes.indexOf(r.startContainer as Text)
    const read = at < 0 ? 0 : seg.nodes.slice(0, at).reduce((n, x) => n + x.data.length, 0) + r.startOffset
    const fraction = read / Math.max(1, total())
    const before = seg.nodes.map(n => n.data).join()
    edit()
    if (seg.nodes.map(n => n.data).join() === before) return
    let left = Math.floor(fraction * total())
    const node = seg.nodes.find(n => { if (n.data.trim() && left < n.data.length) return true; left -= n.data.length; return false })
    if (!node) return
    const range = p.doc.createRange()
    range.setStart(node, Math.max(0, left))
    range.setEnd(node, node.data.length)
    this.o.keep(range)
  }

  private async fetchAndStore(batch: { text: string }[]) {
    const got = await request(this.o.title, batch.map(s => s.text))
    const rows = batch.flatMap((s, i) => (got[i] ? [{ key: this.key(s.text), fileId: this.o.fileId, text: got[i] }] : []))
    // Un libro borrado mientras tanto no deja restos.
    if (rows.length && await db.files.get(this.o.fileId)) await db.translations.bulkPut(rows)
    return got
  }

  private async work(p: Page, run: number) {
    const active = () => run === this.run && this.on
    const start = this.o.visible()
    const first = start && start.startContainer.ownerDocument === p.doc
      ? Math.max(0, p.list.findIndex(s => start.comparePoint(s.nodes.at(-1)!, s.nodes.at(-1)!.data.length) >= 0)) : 0
    const todo = [...p.list.slice(first), ...p.list.slice(0, first)].filter(s => !p.done.has(s))
    if (todo.length) {
      let count = p.list.length - todo.length
      this.o.onProgress(count / p.list.length)
      // El primer envío es corto para que la página que se ve cambie cuanto antes.
      const head = pack(todo, 900)[0]
      const queue = [head, ...pack(todo.slice(head.length))]
      const failed = await this.pool(queue, active, async batch => {
        const got = await this.fetchAndStore(batch)
        if (!active()) return
        this.apply(p, batch.flatMap((s, i) => (got[i] ? [[s, got[i]] as [Segment, string]] : [])))
        count += batch.length
        this.o.onProgress(count / p.list.length)
      })
      if (!active()) return
      this.o.onProgress(null)
      if (failed) return this.o.onError(failed)
    }
    // Se adelanta el capítulo siguiente: al llegar ya está en español, también sin conexión.
    const next = await this.o.nextDoc(p.doc).catch(() => null)
    if (!next?.body || !active()) return
    const list = segments(next)
    const rows = await db.translations.bulkGet(list.map(s => this.key(s.text)))
    await this.pool(pack(list.filter((_, i) => !rows[i])), active, async batch => void await this.fetchAndStore(batch))
  }

  /** Tres envíos a la vez. Devuelve el mensaje del primer fallo, si lo hay. */
  private async pool<T>(queue: T[], active: () => boolean, job: (x: T) => Promise<void>): Promise<string | null> {
    let failed: string | null = null
    await Promise.all([0, 1, 2].map(async () => {
      while (queue.length && active() && !failed) {
        try { await job(queue.shift()!) } catch (e) {
          if (!(e instanceof TranslateError)) console.error(e)
          failed ??= e instanceof TranslateError ? e.message : 'No se ha podido traducir'
        }
      }
    }))
    return failed
  }
}
