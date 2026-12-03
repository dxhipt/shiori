import { expect, test, type Page } from '@playwright/test'
import { DIR } from './fixtures.ts'

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `e2e/capturas/${test.info().project.name}-${name}.png` })

async function importFiles(page: Page, files: string[], button: string | RegExp = /Importar/) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button }).first().click()
  await (await chooser).setFiles(files.map(f => `${DIR}/${f}`))
}
const tapAt = (page: Page, fx: number, fy = 0.5) => {
  const v = page.viewportSize()!
  return page.touchscreen.tap(v.width * fx, v.height * fy)
}
const frameText = (page: Page) => page.evaluate(() => {
  const view = document.querySelector('foliate-view') as any
  return view.lastLocation.range.toString().trim().slice(0, 60) as string
})
const pageText = (page: Page) => page.evaluate(() => (document.querySelector('foliate-view') as any).lastLocation.range.toString() as string)
/** Abre la ficha desde la biblioteca y entra a leer. */
async function openAndRead(page: Page, title: RegExp) {
  await page.getByRole('button', { name: title }).first().click()
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
  await page.getByRole('article').getByRole('button', { name: 'Leer', exact: true }).click()
}
const rows = (page: Page, table: string) => page.evaluate(name => new Promise<any[]>((ok, no) => {
  const r = indexedDB.open('shiori')
  r.onerror = () => no(r.error)
  r.onsuccess = () => {
    const q = r.result.transaction(name).objectStore(name).getAll()
    q.onsuccess = () => { r.result.close(); ok(q.result) }
  }
}), table)

test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  ;(page as any).errors = errors
  // El menú «Compartir» del sistema no existe en las pruebas.
  await page.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  // Nada de llamar a las APIs de verdad desde las pruebas.
  await page.route(u => u.protocol === 'https:', r => r.abort())
  await page.goto('/')
})
test.afterEach(({ page }) => { 
  // foliate-js deja pendiente algún repintado (tipografías, tamaño) cuando se cierra el libro; no afecta a nada.
  const leftovers = /null.*(docBackground|'expand'|documentElement)|(docBackground|'expand'|documentElement).*null/
  expect((page as any).errors.filter((e: string) => !leftovers.test(e))).toEqual([])
 })

test('EPUB: importar, leer, volver al mismo sitio, subrayar y terminar', async ({ page }) => {
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible()
  await shot(page, '01-vacia')
  await importFiles(page, ['estacion.epub'])
  await expect(page.getByRole('dialog')).toContainText('La estación de Irene')
  await expect(page.getByRole('dialog')).toContainText('Autora de Prueba')
  await shot(page, '02-importado')
  await page.getByRole('button', { name: 'Listo' }).click()
  await page.getByRole('button', { name: /La estación de Irene/ }).first().click()
  await expect(page.getByRole('heading', { name: 'La estación de Irene' })).toBeVisible()
  await page.waitForTimeout(500)
  await shot(page, '03-ficha')
  await page.getByRole('button', { name: 'Leer', exact: true }).last().click()
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  await page.waitForTimeout(700)
  await shot(page, '04-epub')
  expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined()
  expect(await page.title()).toBe('Shiori')

  // Tocar a la derecha pasa página; a la izquierda vuelve.
  const first = await frameText(page)
  await tapAt(page, 0.92)
  await expect.poll(() => frameText(page)).not.toBe(first)
  await page.waitForTimeout(500)
  await tapAt(page, 0.08)
  await expect.poll(() => frameText(page)).toBe(first)
  for (let i = 0; i < 3; i++) { await page.waitForTimeout(500); await tapAt(page, 0.92) }
  await page.waitForTimeout(700)
  const here = await frameText(page)
  expect(here).not.toBe(first)

  // Recargar por completo y volver a abrir: mismo texto.
  await page.reload()
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  await expect.poll(() => frameText(page)).toBe(here)

  // Cambiar letra, tema y modo no pierde la posición.
  const saved = (await rows(page, 'files'))[0].cfi
  await tapAt(page, 0.5)
  await page.getByRole('button', { name: 'Ajustes de lectura' }).click()
  await page.getByRole('radio', { name: 'Sepia' }).click()
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Letra más grande' }).click()
  await page.waitForTimeout(400)
  await shot(page, '05-ajustes')
  await page.getByRole('switch', { name: 'Solo para este libro' }).click()
  await page.getByRole('radio', { name: 'Negro' }).click()
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await page.waitForTimeout(500)
  expect((await rows(page, 'files'))[0].cfi).toBe(saved)
  expect((await rows(page, 'entries'))[0].readerPrefs.theme).toBe('black')
  expect((await rows(page, 'prefs'))[0].value.reader.theme).toBe('sepia')

  // Marcador, subrayado y nota.
  await page.getByRole('button', { name: 'Poner marcador' }).click()
  await expect(page.getByRole('button', { name: 'Quitar marcador' })).toBeVisible()
  await shot(page, '06-barras')
  await page.evaluate(() => {
    const { range } = (document.querySelector('foliate-view') as any).lastLocation
    const doc = range.startContainer.ownerDocument as Document
    const p = [...doc.querySelectorAll('p')].find(x => range.intersectsNode(x) && range.comparePoint(x, 0) >= 0)!
    const r = doc.createRange()
    r.setStart(p.firstChild!, 0)
    r.setEnd(p.firstChild!, 40)
    doc.getSelection()!.removeAllRanges()
    doc.getSelection()!.addRange(r)
  })
  await page.getByRole('button', { name: 'Subrayar y añadir una nota' }).click()
  await page.getByRole('textbox', { name: 'Nota' }).fill('Importante')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await page.waitForTimeout(400)
  await shot(page, '07-subrayado')
  await tapAt(page, 0.5, 0.8)
  await page.getByRole('button', { name: 'Índice, marcadores y notas' }).click()
  await page.getByRole('radio', { name: 'Subrayados' }).click()
  await expect(page.getByRole('dialog')).toContainText('Importante')
  await page.getByRole('radio', { name: 'Índice' }).click()
  await page.getByRole('button', { name: 'Capítulo 3' }).click()
  await expect.poll(() => frameText(page)).toContain('Capítulo 3')

  // Al final pregunta si lo marco como terminado.
  await page.waitForTimeout(500)
  await tapAt(page, 0.5)
  await page.waitForTimeout(500)
  await page.getByLabel('Posición en el libro').press('End')
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'Cerrar el libro' }).click()
  await page.getByRole('button', { name: '4 estrellas' }).click()
  await page.getByLabel('Reseña').fill('Muy buena')
  await shot(page, '08-terminar')
  await page.getByRole('button', { name: 'Marcar como terminado' }).click()
  await expect(page.getByRole('button', { name: /Tu valoración/ })).toContainText('Muy buena')
  expect((await rows(page, 'entries'))[0]).toMatchObject({ shelf: 'finished', rating: 4 })
})

// Sin service worker: en WebKit se saltaría la simulación del traductor después de recargar.
test.describe(() => {
test.use({ serviceWorkers: 'block' })
test('traducir al español: cambia el texto, se guarda y se puede volver al original', async ({ page }) => {
  let calls = 0, quota = false
  await page.route('**/__proxy/translate', async r => {
    calls++
    if (quota) return r.fulfill({ status: 429, body: 'cuota' })
    const { texts } = r.request().postDataJSON() as { texts: string[] }
    await r.fulfill({ json: { texts: texts.map(t => `ESP ${t} y además un poco más largo`) } })
  })
  await importFiles(page, ['estacion.epub'])
  await page.getByRole('button', { name: 'Listo' }).click()
  await openAndRead(page, /La estación de Irene/)
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  await page.waitForTimeout(700)
  for (let i = 0; i < 3; i++) { await tapAt(page, 0.92); await page.waitForTimeout(600) }
  const original = await pageText(page)
  expect(original).not.toContain('ESP')
  const here = () => page.evaluate(() => {
    const { range } = (document.querySelector('foliate-view') as any).lastLocation
    const p = [...range.startContainer.ownerDocument.querySelectorAll('p')].find(x => range.comparePoint(x, x.childNodes.length) > 0 || (range.intersectsNode(x) && x.contains(range.startContainer)))
    return (p as Element).textContent!.match(/d.d+/)?.[0]
  })
  const paragraph = await here()

  await tapAt(page, 0.5)
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Traducir al español' }).click()
  await page.getByRole('button', { name: 'Traducir', exact: true }).click()
  await expect.poll(() => pageText(page)).toContain('ESP')
  // Sigo en el mismo párrafo aunque el texto mida distinto.
  await page.waitForTimeout(1500)
  expect(await here()).toBe(paragraph)
  await shot(page, '09-traducido')
  // Con este capítulo y el siguiente ya traducidos no hacen falta más peticiones.
  const translations = async () => (await rows(page, 'translations')).length
  await expect.poll(translations).toBeGreaterThanOrEqual(38)
  for (let i = 0; i < 2; i++) { await tapAt(page, 0.92); await page.waitForTimeout(600) }
  const reading = await frameText(page), done = calls

  // Al volver a abrir: mismo sitio, en español y sin gastar cuota.
  await page.reload()
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  await expect.poll(() => frameText(page)).toBe(reading)
  expect(calls).toBe(done)

  // Un subrayado sobre la traducción no se pinta sobre el original.
  await page.evaluate(() => {
    const { range } = (document.querySelector('foliate-view') as any).lastLocation
    const doc = range.startContainer.ownerDocument as Document
    const p = [...doc.querySelectorAll('p')].find(x => range.intersectsNode(x) && range.comparePoint(x, 0) >= 0)!
    const t = [...p.childNodes].find(n => n.textContent!.trim())!
    const r = doc.createRange(); r.setStart(t, 0); r.setEnd(t, 20)
    doc.getSelection()!.removeAllRanges(); doc.getSelection()!.addRange(r)
  })
  await page.getByRole('button', { name: 'Subrayar en amarillo' }).click()
  await expect.poll(async () => (await rows(page, 'annotations'))[0]?.translated).toBe(true)

  await page.waitForTimeout(600)
  await tapAt(page, 0.5)
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Ver el texto original' }).click()
  await expect.poll(() => pageText(page)).not.toContain('ESP')
  expect((await rows(page, 'entries'))[0].translate).toBe(false)
  await page.reload()
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  expect(await pageText(page)).not.toContain('ESP')

  // Sin cuota: avisa y se queda el original en lo que falte.
  await tapAt(page, 0.5)
  await page.waitForTimeout(400)
  quota = true
  await page.getByRole('button', { name: 'Traducir al español' }).click()
  await expect.poll(() => pageText(page)).toContain('ESP')
  await tapAt(page, 0.5)
  await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Índice, marcadores y notas' }).click()
  await page.getByRole('button', { name: 'Capítulo 3' }).click()
  await expect(page.getByText('Se ha acabado la traducción gratuita de hoy')).toBeVisible()
  expect(await frameText(page)).toContain('Capítulo 3')
})
})

test('EPUB en scroll continuo: cambia de capítulo', async ({ page }) => {
  await importFiles(page, ['estacion.epub'])
  await page.getByRole('button', { name: 'Listo' }).click()
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('button', { name: /Libros y novelas/ }).click()
  await page.getByRole('radio', { name: 'Scroll continuo' }).click()
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await openAndRead(page, /La estación de Irene/)
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  await page.waitForTimeout(600)
  await page.evaluate(() => { const r = (document.querySelector('foliate-view') as any).renderer; r.containerPosition = r.viewSize })
  await page.getByRole('button', { name: 'Siguiente capítulo' }).click()
  await expect.poll(() => frameText(page)).toContain('Capítulo 2')
})

test('manga: agrupar volúmenes, sentido, doble página, zoom, vertical y siguiente', async ({ page }) => {
  await importFiles(page, ['Kaze v02.cbz', 'Kaze v01.cbz'])
  await expect(page.getByRole('dialog')).toContainText('Kaze')
  await page.getByRole('button', { name: 'Listo' }).click()
  expect(await rows(page, 'entries')).toHaveLength(1)
  await page.getByRole('button', { name: /Kaze/ }).first().click()
  await expect(page.getByText('2 volúmenes')).toBeVisible()
  await page.getByRole('button', { name: 'Leer: Volumen 1' }).click()
  const img = (n: number) => page.getByRole('img', { name: `Página ${n}`, exact: true })
  const pageNow = async () => (await rows(page, 'files')).find(f => f.label === 'Volumen 1').page
  await expect(img(1)).toBeInViewport()

  // Derecha a izquierda: la izquierda avanza.
  await tapAt(page, 0.08)
  await expect.poll(pageNow).toBe(1)
  await page.waitForTimeout(300)
  await tapAt(page, 0.92)
  await expect.poll(pageNow).toBe(0)
  await page.waitForTimeout(300)

  // Doble toque en el centro amplía y vuelve.
  await tapAt(page, 0.5); await tapAt(page, 0.5)
  await page.waitForTimeout(500)
  expect((await img(1).boundingBox())!.width).toBeGreaterThan(700)
  await tapAt(page, 0.5); await tapAt(page, 0.5)
  await page.waitForTimeout(500)
  expect((await img(1).boundingBox())!.width).toBeLessThan(400)

  // En horizontal, dos páginas: la 2 a la derecha de la 3.
  await tapAt(page, 0.08)
  await expect.poll(pageNow).toBe(1)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForTimeout(600)
  await expect(img(2)).toBeInViewport()
  await expect(img(3)).toBeInViewport()
  expect((await img(2).boundingBox())!.x).toBeGreaterThan((await img(3).boundingBox())!.x)
  await shot(page, '10-doble')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)

  // Barras, miniaturas y modo vertical, que se recuerda.
  await tapAt(page, 0.5)
  await expect(page.getByRole('button', { name: 'Ir a la página 4' })).toBeVisible()
  await page.waitForTimeout(900)
  await shot(page, '11-manga-barras')
  await page.getByRole('button', { name: 'Ir a la página 10' }).click()
  await expect.poll(pageNow).toBe(9)
  await expect(img(10)).toBeInViewport()
  await page.getByRole('button', { name: 'Modo de lectura' }).click()
  await page.getByRole('radio', { name: 'Vertical' }).click()
  await page.getByRole('button', { name: 'Cerrar', exact: true }).last().click()
  await page.waitForTimeout(700)
  await expect(img(10)).toBeInViewport()
  await shot(page, '12-vertical')
  expect((await rows(page, 'entries'))[0].comicMode).toBe('vertical')
  await img(10).evaluate(el => { const s = el.closest('.no-bar')!; s.scrollTop = s.scrollHeight })
  await page.waitForTimeout(900)
  await img(12).evaluate(el => { const s = el.closest('.no-bar')!; s.scrollTop = s.scrollHeight })
  await page.getByRole('button', { name: 'Terminar' }).click()
  await page.getByRole('button', { name: 'Abrir Volumen 2' }).click()
  await expect.poll(() => page.url()).toContain((await rows(page, 'files')).find(f => f.label === 'Volumen 2').id)
  await expect(img(1)).toBeInViewport()
  expect((await rows(page, 'files')).find(f => f.label === 'Volumen 1').done).toBe(true)
})

test('CBR, PDF y archivos rotos', async ({ page }) => {
  await importFiles(page, ['Nube 1.cbr', 'apuntes.pdf', 'roto.cbz'])
  await expect(page.getByRole('dialog')).toContainText('Formato no compatible')
  await expect(page.getByRole('dialog')).toContainText('Nube')
  await page.getByRole('button', { name: 'Listo' }).click()
  const files = await rows(page, 'files')
  expect(files.map(f => [f.format, f.pageCount]).sort()).toEqual([['cbz', 3], ['pdf', 3]])
  for (const title of [/Nube/, /apuntes|Página/i]) {
    await openAndRead(page, title)
    await expect(page.getByRole('img', { name: 'Página 1', exact: true })).toBeInViewport()
    await page.waitForTimeout(400)
    await tapAt(page, 0.5)
    await page.waitForTimeout(400)
    await shot(page, `13-${title.source.slice(0, 4)}`)
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
    await page.getByRole('button', { name: 'Volver' }).click()
  }
})

const media = (id: number, format: string, title: string, chapters: number | null) => ({
  id, format, status: chapters ? 'FINISHED' : 'RELEASING', chapters, volumes: null, genres: ['Fantasy'], synonyms: [], siteUrl: `https://anilist.co/manga/${id}`,
  title: { romaji: title, english: title, native: null }, description: 'Una <b>historia</b><br>larga', startDate: { year: 2012 }, coverImage: { extraLarge: null, large: null },
  staff: { edges: [{ role: 'Story & Art', node: { name: { full: 'Ana Autora' } } }] },
})

test('lo que no sale en ningún catálogo se añade a mano', async ({ page }) => {
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).fill('Novela inventada')
  await page.getByRole('button', { name: 'Añadirlo a mano' }).click()
  await page.getByLabel('Capítulos en total').fill('120')
  await page.waitForTimeout(300)
  await shot(page, '24-a-mano')
  await page.getByRole('button', { name: 'Añadir a «Quiero leer»' }).click()
  await expect(page.getByRole('heading', { name: 'Novela inventada', level: 1 })).toBeVisible()
  expect((await rows(page, 'entries'))[0]).toMatchObject({ kind: 'novel', shelf: 'want', chapters: 120 })
})

test('buscar, añadir, +1 capítulo, estadísticas y copia en otro móvil', async ({ page, browser }) => {
  const json = { access: { 'access-control-allow-origin': '*' } }
  await page.route('https://graphql.anilist.co/**', r => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 204, headers: { ...json.access, 'access-control-allow-headers': '*' } })
    : r.fulfill({ headers: json.access, json: { data: { manga: { media: [media(1, 'MANGA', 'Viento', 3)] }, novel: { media: [media(2, 'NOVEL', 'Viento', null)] } } } }))
  await page.route('https://openlibrary.org/**', r => r.fulfill({ headers: json.access, json: { docs: [{ key: '/works/1', title: 'Viento', author_name: ['Autora Ana'], first_publish_year: 2012, number_of_pages_median: 210 }] } }))
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).fill('viento')
  await expect(page.getByRole('button', { name: /Viento.*Manga/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Viento.*Novela ligera/ })).toBeVisible()
  await expect(page.getByText('Project Gutenberg')).toBeVisible()
  await page.getByRole('button', { name: /Viento.*Manga/ }).click()
  await expect(page.getByText('Una historia')).toBeVisible()
  await page.getByRole('button', { name: 'Añadir a la biblioteca' }).click()
  await page.getByRole('button', { name: 'Quiero leer' }).click()
  await page.getByRole('button', { name: /En «Quiero leer»/ }).click()
  await page.waitForTimeout(400)
  await shot(page, '20-seguimiento')
  await page.getByRole('button', { name: '+1 capítulo' }).click()
  await expect(page.getByLabel('Capítulo', { exact: true })).toHaveValue('1')
  await page.getByRole('button', { name: 'Volver' }).click()
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await page.getByRole('button', { name: 'Más un capítulo de Viento' }).click()
  await expect(page.getByText('Cap. 2 de 3').first()).toBeVisible()
  await page.waitForTimeout(300)
  await shot(page, '21-biblioteca')
  await page.getByRole('button', { name: 'Más un capítulo de Viento' }).click()
  await page.getByRole('button', { name: '5 estrellas' }).click()
  await page.getByRole('button', { name: 'Marcar como terminado' }).click()

  await page.getByRole('button', { name: 'Estadísticas' }).click()
  await expect(page.getByText('1 día')).toBeVisible()
  await page.getByRole('radio', { name: 'Capítulos' }).click()
  await expect(page.getByText('3 capítulos', { exact: true })).toBeVisible()
  await page.waitForTimeout(300)
  await shot(page, '22-estadisticas')

  // Copia con libros → móvil nuevo.
  await page.getByRole('button', { name: 'Biblioteca', exact: true }).click()
  await importFiles(page, ['estacion.epub'])
  await page.getByRole('button', { name: 'Listo' }).click()
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await page.waitForTimeout(300)
  await shot(page, '23-ajustes')
  const save = async (name: RegExp) => {
    await page.getByRole('button', { name }).click()
    const dl = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    const path = test.info().outputPath((await dl).suggestedFilename())
    await (await dl).saveAs(path)
    return path
  }
  const json1 = await save(/Guardar biblioteca/)
  const zip1 = await save(/Guardar también los libros/)
  const other = await browser.newContext({ ...(test.info().project.use as object), baseURL: 'http://localhost:4173' })
  const p2 = await other.newPage()
  const restore = async (path: string) => {
    await p2.getByRole('button', { name: 'Ajustes', exact: true }).click()
    const chooser = p2.waitForEvent('filechooser')
    await p2.getByRole('button', { name: /Recuperar una copia/ }).click()
    await (await chooser).setFiles(path)
  }
  await p2.goto('/')
  await restore(json1)
  await expect(p2.getByText('2 títulos recuperados. Falta')).toBeVisible()
  expect(await rows(p2, 'blobs')).toHaveLength(0)
  await restore(zip1)
  await expect.poll(async () => (await rows(p2, 'blobs')).length).toBe(1)
  expect((await rows(p2, 'entries')).find(e => e.title === 'Viento')).toMatchObject({ rating: 5, shelf: 'finished', track: { chapter: 3 } })
  await openAndRead(p2, /La estación de Irene/)
  await expect(p2.getByText('min para acabar el capítulo')).toBeVisible()
  await other.close()

  // Borrar todo, con confirmación propia.
  await page.getByRole('button', { name: 'Borrar todos los datos' }).click()
  await page.getByRole('button', { name: 'Borrar todo', exact: true }).click()
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible()
})

test('sin conexión se abren la app y los libros', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright no simula el modo sin conexión con service worker en WebKit')
  await importFiles(page, ['estacion.epub', 'apuntes.pdf'])
  await page.getByRole('button', { name: 'Listo' }).click()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await openAndRead(page, /La estación de Irene/)
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  await page.goto('/#/biblioteca')
  await openAndRead(page, /apuntes|Página/i)
  await expect(page.getByRole('img', { name: 'Página 1', exact: true })).toBeInViewport()
})

test('gratis para leer: descarga por el proxy, con espejo de reserva', async ({ page }) => {
  const cors = { 'access-control-allow-origin': '*' }
  await page.route('https://gutendex.com/**', r => r.fulfill({ headers: cors, json: { results: [{ id: 77, title: 'La estación', authors: [{ name: 'Prueba, Autora de' }], subjects: ['Fantasy'], languages: ['es'], summaries: [], formats: { 'application/epub+zip': 'x' } }] } }))
  const asked: string[] = []
  await page.route('**/__proxy/**', r => {
    const url = new URL(r.request().url()).searchParams.get('url')!
    asked.push(url)
    if (url.includes('feeds')) return r.fulfill({ status: 503 })
    return url.includes('www.gutenberg') ? r.fulfill({ status: 503, body: 'mantenimiento' }) : r.fulfill({ path: `${DIR}/estacion.epub` })
  })
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await page.getByRole('radio', { name: 'Gratis para leer' }).click()
  await page.getByRole('textbox', { name: 'Buscar', exact: true }).fill('estacion')
  await page.getByRole('button', { name: /La estación.*Gratis/ }).click()
  await page.getByRole('button', { name: 'Leer ahora' }).click()
  await expect(page.getByText('min para acabar el capítulo')).toBeVisible()
  expect(asked.filter(u => !u.includes('feeds'))).toEqual(['https://www.gutenberg.org/ebooks/77.epub3.images', 'https://gutenberg.pglaf.org/cache/epub/77/pg77-images-3.epub'])
  expect((await rows(page, 'files'))[0].origin).toBe('download')
})
