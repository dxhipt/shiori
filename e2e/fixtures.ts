// Crea los archivos de prueba (contenido inventado) la primera vez que se lanzan los tests.
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js'

export const DIR = 'e2e/fixtures'
const enc = new TextEncoder()

async function zip(files: [string, string | Uint8Array][]) {
  const w = new ZipWriter(new Uint8ArrayWriter())
  for (const [name, data] of files) await w.add(name, new Uint8ArrayReader(typeof data === 'string' ? enc.encode(data) : data), { level: name === 'mimetype' ? 0 : 5 })
  return w.close()
}

/** RAR 4 sin comprimir, hecho a mano: cabecera, archivos y fin. */
function rar(files: [string, Uint8Array][]) {
  const block = (type: number, flags: number, extra: Buffer, data = Buffer.alloc(0)) => {
    const h = Buffer.alloc(7 + extra.length)
    h.writeUInt8(type, 2)
    h.writeUInt16LE(flags, 3)
    h.writeUInt16LE(h.length, 5)
    extra.copy(h, 7)
    h.writeUInt16LE(crc32(h.subarray(2)) & 0xffff, 0)
    return Buffer.concat([h, data])
  }
  return Buffer.concat([
    Buffer.from('526172211a0700', 'hex'),
    block(0x73, 0, Buffer.alloc(6)),
    ...files.map(([name, data]) => {
      const n = Buffer.from(name), e = Buffer.alloc(25 + n.length)
      e.writeUInt32LE(data.length, 0)
      e.writeUInt32LE(data.length, 4)
      e.writeUInt8(3, 8)
      e.writeUInt32LE(crc32(data), 9)
      e.writeUInt32LE(0x5a210000, 13)
      e.writeUInt8(20, 17)
      e.writeUInt8(0x30, 18)
      e.writeUInt16LE(n.length, 19)
      e.writeUInt32LE(0x81a4, 21)
      n.copy(e, 25)
      return block(0x74, 0x8000, e, Buffer.from(data))
    }),
    block(0x7b, 0x4000, Buffer.alloc(0)),
  ])
}

const WORDS = 'la lluvia caía despacio sobre el tejado de la estación mientras Irene contaba los trenes que no paraban y pensaba en la carta que nadie había abierto todavía junto al viejo reloj del andén'.split(' ')
const paragraph = (seed: number) => {
  const s = Array.from({ length: 70 }, (_, i) => WORDS[(seed * 7 + i * (1 + (seed % 5))) % WORDS.length]).join(' ')
  return s[0].toUpperCase() + s.slice(1) + '.'
}

const chapter = (n: number) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="es"><head><title>${n}</title>
<script>parent.document.title = 'HACKEADO'; parent.__pwned = true</script></head>
<body onload="parent.__pwned = true"><h1>Capítulo ${n}</h1>${Array.from({ length: 18 }, (_, i) => `<p>${n}.${i + 1} ${paragraph(n * 31 + i)}</p>`).join('')}</body></html>`

export async function makeFixtures() {
  mkdirSync(DIR, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 800, height: 1200 } })
  const draw = async (n: number, color: string, w = 800, h = 1200) => {
    await page.setViewportSize({ width: w, height: h })
    await page.setContent(`<body style="margin:0;height:100vh;box-sizing:border-box;border:14px solid #222;background:${color};display:grid;place-items:center;font:700 300px Georgia;color:#222">${n}</body>`)
    return new Uint8Array(await page.screenshot({ type: 'jpeg', quality: 70 }))
  }
  const pages = async (count: number, color: string, wide = -1) => {
    const out: [string, Uint8Array][] = []
    // Sin ceros a la izquierda a propósito: 10.jpg tiene que ir detrás de 9.jpg.
    for (let i = 1; i <= count; i++) out.push([`${i}.jpg`, await draw(i, color, i === wide ? 1600 : 800)])
    return out
  }

  const cover = await draw(1, '#c9d7e8')
  writeFileSync(`${DIR}/estacion.epub`, await zip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['OEBPS/c.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">prueba-1</dc:identifier><dc:title>La estación de Irene</dc:title><dc:creator>Autora de Prueba</dc:creator><dc:language>es</dc:language><dc:subject>Fantasy</dc:subject></metadata>
      <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cov" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>${[1, 2, 3].map(n => `<item id="c${n}" href="c${n}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest>
      <spine>${[1, 2, 3].map(n => `<itemref idref="c${n}"/>`).join('')}</spine></package>`],
    ['OEBPS/nav.xhtml', `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${[1, 2, 3].map(n => `<li><a href="c${n}.xhtml">Capítulo ${n}</a></li>`).join('')}</ol></nav></body></html>`],
    ['OEBPS/cover.jpg', cover],
    ...[1, 2, 3].map((n): [string, string] => [`OEBPS/c${n}.xhtml`, chapter(n)]),
  ]))
  writeFileSync(`${DIR}/Kaze v01.cbz`, await zip(await pages(12, '#f3e3c3', 6)))
  writeFileSync(`${DIR}/Kaze v02.cbz`, await zip(await pages(4, '#cfe8d5')))
  writeFileSync(`${DIR}/Nube 1.cbr`, rar(await pages(3, '#e6d0ea')))
  writeFileSync(`${DIR}/roto.cbz`, 'esto no es un cómic')
  await page.setContent('<title>Apuntes de prueba</title><h1>Página uno</h1><p>Hola</p><div style="break-before:page"><h1>Página dos</h1></div><div style="break-before:page"><h1>Página tres</h1></div>')
  writeFileSync(`${DIR}/apuntes.pdf`, await page.pdf({ format: 'A5' }))
  await browser.close()
}

export default makeFixtures
