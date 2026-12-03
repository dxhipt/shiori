// La versión «legacy» de pdf.js es la compatible con Safari de iPhones que no están a la última.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { PdfPasswordError } from './errors.ts'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
const vendor = (dir: string) => new URL(`vendor/pdfjs/${dir}/`, document.baseURI).href

/** Lee el PDF por trozos desde el almacenamiento en vez de cargarlo entero. */
class BlobTransport extends pdfjs.PDFDataRangeTransport {
  constructor(private blob: Blob) { super(blob.size, null) }
  override requestDataRange(begin: number, end: number) {
    void this.blob.slice(begin, end).arrayBuffer().then(b => this.onDataRange(begin, new Uint8Array(b)))
  }
}

export async function openPdf(blob: Blob) {
  const task = pdfjs.getDocument({
    range: new BlobTransport(blob), disableAutoFetch: true, disableStream: true,
    cMapUrl: vendor('cmaps'), cMapPacked: true, standardFontDataUrl: vendor('standard_fonts'),
    wasmUrl: vendor('wasm'), iccUrl: vendor('iccs'), isEvalSupported: false,
  } as Parameters<typeof pdfjs.getDocument>[0])
  const doc = await task.promise.catch((e: { name?: string }) => {
    throw e?.name === 'PasswordException' ? new PdfPasswordError() : e
  })
  // pdf.js se lía si se pintan varias páginas grandes a la vez: de una en una.
  let queue: Promise<unknown> = Promise.resolve()

  const render = async (index: number, width: number): Promise<Blob> => {
    const page = await doc.getPage(index + 1)
    const base = page.getViewport({ scale: 1 })
    // Safari limita los lienzos a unos 16 megapíxeles.
    const scale = Math.min(width / base.width, Math.sqrt(12_000_000 / (base.width * base.height)))
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport, background: '#fff' }).promise
    const out = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.92))
    canvas.width = canvas.height = 0
    page.cleanup()
    if (!out) throw new Error('No se ha podido dibujar la página')
    return out
  }

  return {
    count: doc.numPages,
    metadata: async () => {
      const { info } = await doc.getMetadata() as { info: { Title?: string; Author?: string } }
      return { title: info?.Title?.trim(), author: info?.Author?.trim() }
    },
    page: (index: number, width: number) => {
      const job = queue.then(() => render(index, width))
      queue = job.catch(() => {})
      return job
    },
    close: () => void task.destroy(),
  }
}
