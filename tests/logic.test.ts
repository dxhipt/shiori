import { describe, expect, it } from 'vitest'
import { applyTrack, buildSpreads, entryProgress, fileAfter, learnSpeed, minutesLeft, nextFile, percent, progressLabel, wholePixelGap } from '../src/lib/progress.ts'
import { bestStreak, dayKey, finishedByMonth, goalPace, lastDays, streak, topGenres, totals } from '../src/lib/stats.ts'
import { formatBytes, formatDuration, parseVolume, volumeLabel } from '../src/lib/text.ts'
import { mergeById, parseBackup } from '../src/lib/backup.ts'
import { fromWikidata, looksSpanish } from '../src/sources/translate.ts'
import { toWork as openLibraryWork } from '../src/sources/openlibrary.ts'
import { parseKitsu } from '../src/sources/kitsu.ts'
import { mergeResults } from '../src/sources/merge.ts'
import { flipName, toWork as gutenbergWork } from '../src/sources/gutendex.ts'
import { hash, pack } from '../src/reader/translator.ts'
import type { BookFile, Entry, Session } from '../src/db/types.ts'
import type { Work } from '../src/sources/types.ts'
// @ts-expect-error: el Worker es JavaScript sin tipos
import worker, { isAllowed, parseNumbered } from '../proxy/worker.js'

const entry = (p: Partial<Entry> = {}): Entry => ({
  id: 'e', kind: 'manga', title: 'T', authors: [], genres: [], refs: [], shelf: 'reading',
  track: { chapter: 0, volume: 0, page: 0 }, addedAt: 0, updatedAt: 0, ...p,
})
const file = (p: Partial<BookFile>): BookFile => ({
  id: 'f', entryId: 'e', name: 'a', label: 'a', format: 'cbz', size: 1, originalSize: 1, order: 1, origin: 'import', fraction: 0, addedAt: 0, ...p,
})
const session = (day: string, seconds = 600, p: Partial<Session> = {}): Session =>
  ({ id: day + Math.random(), entryId: 'e', day, startedAt: 0, seconds, pages: 0, chapters: 0, ...p })

describe('progreso', () => {
  it('con archivos, hace la media y cuenta los leídos enteros', () => {
    expect(entryProgress(entry(), [file({ fraction: 0.5 })])).toBe(0.5)
    expect(entryProgress(entry(), [file({ done: true, fraction: 0.9 }), file({ fraction: 0 })])).toBe(0.5)
    expect(entryProgress(entry(), [file({ fraction: NaN })])).toBe(0)
  })
  it('en seguimiento, usa el total o devuelve null si no se conoce', () => {
    expect(entryProgress(entry({ chapters: 200, track: { chapter: 50, volume: 0, page: 0 } }), [])).toBe(0.25)
    expect(entryProgress(entry({ track: { chapter: 50, volume: 0, page: 0 } }), [])).toBeNull()
    expect(entryProgress(entry(), [])).toBe(0)
    expect(entryProgress(entry({ shelf: 'finished' }), [])).toBe(1)
  })
  it('no enseña 100 % antes de acabar ni 0 % si ya he empezado', () => {
    expect([0, 0.001, 0.5, 0.999, 1].map(percent)).toEqual([0, 1, 50, 99, 100])
  })
  it('etiqueta el progreso', () => {
    expect(progressLabel(entry({ chapters: 120, track: { chapter: 45, volume: 0, page: 0 } }), [])).toBe('Cap. 45 de 120')
    expect(progressLabel(entry({ track: { chapter: 45, volume: 0, page: 0 } }), [])).toBe('Cap. 45')
  })
  it('+1 capítulo empieza el título, respeta el total y avisa al final', () => {
    const a = applyTrack(entry({ shelf: 'want', chapters: 2 }), 'chapter', 1)
    expect(a).toMatchObject({ shelf: 'reading', delta: 1, reachedEnd: false, track: { chapter: 1 } })
    expect(applyTrack(entry({ chapters: 2, track: { chapter: 1, volume: 0, page: 0 } }), 'chapter', 5)).toMatchObject({ delta: 1, reachedEnd: true, track: { chapter: 2 } })
    expect(applyTrack(entry(), 'chapter', -3)).toMatchObject({ delta: 0, reachedEnd: false, track: { chapter: 0 } })
  })
  it('elige el volumen por el que seguir', () => {
    const fs = [file({ id: 'c', order: 3 }), file({ id: 'a', order: 1, done: true }), file({ id: 'b', order: 2 })]
    expect(nextFile(fs)?.id).toBe('b')
    expect(nextFile([...fs, file({ id: 'd', order: 4, lastReadAt: 9 })])?.id).toBe('d')
    expect(fileAfter(fs, 'a')?.id).toBe('b')
    expect(fileAfter(fs, 'c')).toBeUndefined()
  })
  it('aprende mi velocidad sin dejarse engañar por saltos ni pausas', () => {
    expect(learnSpeed(1600, 1500, 1)).toBe(1600)
    expect(learnSpeed(1600, 1500, 900)).toBe(1600)
    expect(learnSpeed(1600, 900_000, 30)).toBe(1600)
    const faster = learnSpeed(1600, 1500, 30)
    expect(faster).toBeGreaterThan(1600)
    expect(faster).toBeLessThan(3000)
    expect(minutesLeft(3201, 1600)).toBe(3)
  })
  it('deja la columna de texto en píxeles enteros', () => {
    for (const w of [375, 390, 393, 430, 844]) for (const m of [4, 14, 32]) {
      const column = w - 2 * Math.floor(w * (Number(wholePixelGap(w, m).toFixed(6)) / 200) * 64) / 64
      expect(Number.isInteger(column), `${w} con ${m} %: ${column}`).toBe(true)
    }
  })
  it('agrupa a doble página con la portada y las apaisadas solas', () => {
    expect(buildSpreads(5, false, new Set())).toEqual([[0], [1], [2], [3], [4]])
    expect(buildSpreads(6, true, new Set())).toEqual([[0], [1, 2], [3, 4], [5]])
    expect(buildSpreads(6, true, new Set([2]))).toEqual([[0], [1], [2], [3, 4], [5]])
  })
})

describe('estadísticas', () => {
  const now = new Date(2026, 2, 4, 20) // miércoles
  it('suma hoy, la semana desde el lunes y el total', () => {
    expect(totals([session('2026-03-04', 60), session('2026-03-02', 120), session('2026-03-01', 240)], now)).toEqual({ today: 60, week: 180, total: 420 })
  })
  it('la racha sigue viva aunque hoy aún no haya leído, y cruza de mes', () => {
    const s = [session('2026-03-03'), session('2026-03-02'), session('2026-03-01'), session('2026-02-28'), session('2026-02-26')]
    expect(streak(s, now)).toBe(4)
    expect(streak([...s, session('2026-03-04')], now)).toBe(5)
    expect(streak([session('2026-03-01')], now)).toBe(0)
    expect(bestStreak(s)).toBe(4)
  })
  it('abrir un libro unos segundos no cuenta, marcar un capítulo sí', () => {
    expect(streak([session('2026-03-04', 10)], now)).toBe(0)
    expect(streak([session('2026-03-04', 0, { chapters: 1 })], now)).toBe(1)
    expect(streak([session('2026-03-04', 0, { chapters: 1 }), session('2026-03-04', 0, { chapters: -1 })], now)).toBe(0)
  })
  it('rellena con ceros los días sin leer', () => {
    const d = lastDays([session('2026-03-02', 60)], 4, now)
    expect(d.map(x => [x.day, x.seconds])).toEqual([['2026-03-01', 0], ['2026-03-02', 60], ['2026-03-03', 0], ['2026-03-04', 0]])
  })
  it('usa el día local, no el UTC', () => expect(dayKey(new Date(2026, 0, 1, 0, 5))).toBe('2026-01-01'))
  it('cuenta terminados por mes, géneros y ritmo del reto', () => {
    const es = [
      entry({ shelf: 'finished', finishedAt: +new Date(2026, 1, 3), genres: ['Fantasía', 'Drama'] }),
      entry({ shelf: 'finished', finishedAt: +new Date(2025, 1, 3), genres: ['Fantasía'] }),
      entry({ shelf: 'want', genres: ['Terror'] }),
    ]
    expect(finishedByMonth(es, 2026).slice(0, 3)).toEqual([0, 1, 0])
    expect(topGenres(es)).toEqual([{ genre: 'Fantasía', count: 2 }, { genre: 'Drama', count: 1 }])
    expect(goalPace(6, 12, new Date(2026, 6, 4))).toBe(0)
    expect(goalPace(2, 12, new Date(2026, 6, 3))).toBe(-4)
  })
})

describe('nombres de archivo', () => {
  it.each([
    ['Berserk v03 (2004) (Digital).cbz', 'Berserk', 3],
    ['[Grupo] One Piece - Tomo 12.cbz', 'One Piece', 12],
    ['Akira_Vol.2.cbz', 'Akira', 2],
    ['Akira 04.cbz', 'Akira', 4],
    ['Solo Leveling Cap. 110.5.cbz', 'Solo Leveling', 110.5],
    ['Planetes.cbz', 'Planetes', null],
  ])('%s', (name, series, number) => expect(parseVolume(name)).toMatchObject({ series, number }))
  it('un título que acaba en número no es un volumen', () => {
    expect(parseVolume('Fahrenheit 451', true).number).toBeNull()
    expect(parseVolume('Overlord, Vol. 1', true)).toMatchObject({ series: 'Overlord', number: 1 })
  })
  it('pone etiquetas y formatos en español', () => {
    expect(volumeLabel(parseVolume('X cap 3.cbz'), 'z')).toBe('Capítulo 3')
    expect([0, 20, 90, 3600, 5400].map(formatDuration)).toEqual(['0 min', '< 1 min', '2 min', '1 h', '1 h 30 min'])
    expect(formatBytes(1536)).toBe('1,5 KB')
  })
})

describe('búsqueda', () => {
  const w = (p: Partial<Work>): Work => ({ kind: 'book', title: 'X', altTitles: [], authors: [], genres: [], refs: [{ provider: 'p', id: String(Math.random()) }], ...p })
  it('junta la misma obra de dos APIs aunque el autor venga al revés', () => {
    const r = mergeResults([
      [w({ kind: 'novel', title: 'Overlord', authors: ['Kugane Maruyama'], volumes: 16, refs: [{ provider: 'anilist', id: '1' }] })],
      [w({ title: 'Overlord', authors: ['Maruyama, Kugane'], pages: 300, refs: [{ provider: 'openlibrary', id: 'a' }] })],
    ], 'overlord')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ kind: 'novel', volumes: 16, pages: 300 })
    expect(r[0].refs).toHaveLength(2)
  })
  it('no mezcla un manga con su novela ni dos autores distintos', () => {
    expect(mergeResults([[w({ kind: 'manga', title: 'Overlord' }), w({ kind: 'novel', title: 'Overlord' })]], 'overlord')).toHaveLength(2)
    expect(mergeResults([[w({ title: 'Poemas', authors: ['Ana Ruiz'] })], [w({ title: 'Poemas', authors: ['Luis Gil'] })]], 'poemas')).toHaveLength(2)
  })
  it('junta AniList y Kitsu sin mezclar versiones distintas', () => {
    const al = w({ kind: 'manga', title: 'Lord of Mysteries', year: 2025, refs: [{ provider: 'anilist', id: '5' }] })
    const same = w({ kind: 'manga', title: 'Lord of Mysteries (2025)', refs: [{ provider: 'kitsu', id: '1' }, { provider: 'anilist', id: '5' }] })
    const old = w({ kind: 'manga', title: 'Lord of Mysteries', year: 2020, refs: [{ provider: 'kitsu', id: '2' }] })
    const novel = w({ kind: 'novel', title: 'Lord of the Mysteries', refs: [{ provider: 'kitsu', id: '3' }] })
    expect(mergeResults([[al], [same, old, novel]], 'lord of mysteries')).toHaveLength(3)
  })
  it('encuentra el título aunque falte un artículo', () => {
    const r = mergeResults([[w({ title: 'Lord of Mysteries 2: otra cosa' }), w({ title: 'Lord of the Mysteries' })]], 'lord of mysteries')
    expect(r[0].title).toBe('Lord of the Mysteries')
  })
  it('reconoce lo escrito en español y saca el título en inglés de Wikidata', () => {
    expect(['señor de los misterios', 'ataque a los titanes', 'lord of mysteries', 'dune', 'solo leveling'].map(looksSpanish)).toEqual([true, true, false, false, false])
    const claims = (id: string) => ({ P31: [{ mainsnak: { datavalue: { value: { id } } } }] })
    const label = (es: string, en: string) => ({ es: { value: es }, en: { value: en } })
    expect(fromWikidata('ataque a los titanes', { entities: {
      a: { labels: label('Ataque a los Titanes', 'Attack on Titan'), claims: claims('Q21198342') },
      pelicula: { labels: label('Ataque a los titanes', 'La película'), claims: claims('Q11424') },
      otra: { labels: label('Otra cosa', 'Something else'), claims: claims('Q8274') },
    } })).toEqual(['Attack on Titan'])
  })
  it('ordena por el título en inglés cuando se busca en español', () => {
    const r = mergeResults([[w({ title: 'Los misterios del señor X' }), w({ title: 'Lord of the Mysteries' })]], 'señor de los misterios', ['Lord of Mysteries'])
    expect(r[0].title).toBe('Lord of the Mysteries')
  })
  it('quita lo que no tiene que ver, salvo que no haya otra cosa', () => {
    const soft = w({ title: 'Soft Shell' })
    expect(mergeResults([[soft, w({ title: 'El nombre del viento' })]], 'el nombre del viento')).toHaveLength(1)
    expect(mergeResults([[soft]], 'el nombre del viento')).toHaveLength(1)
  })
  it('prefiere la edición en español y anota los idiomas', () => {
    expect(openLibraryWork({ key: '/works/1', title: 'The Name of the Wind', language: ['eng', 'spa', 'fre'], editions: { docs: [{ title: 'El nombre del viento', language: ['spa'] }] } }))
      .toMatchObject({ title: 'El nombre del viento', languages: ['es', 'en'] })
    expect(openLibraryWork({ key: '/works/2', title: '無職転生 1', language: ['eng'], editions: { docs: [{ title: 'Mushoku Tensei 1', language: ['eng'] }] } }))
      .toMatchObject({ title: 'Mushoku Tensei 1', languages: ['en'] })
  })
  it('entiende las fichas de Kitsu', () => {
    const [n, ...rest] = parseKitsu({
      data: [
        { type: 'manga', id: '56175', attributes: { subtype: 'novel', titles: { en_us: 'Lord of the Mysteries', zh_cn: '诡秘之主' }, abbreviatedTitles: ['LotM'], canonicalTitle: 'Lord of the Mysteries', status: 'finished', startDate: '2018-01-01', chapterCount: 1430, volumeCount: 8, slug: 'lotm' },
          relationships: { categories: { data: [{ type: 'categories', id: '1' }, { type: 'categories', id: '2' }] }, staff: { data: [{ type: 'mediaStaff', id: '9' }] } } },
        { type: 'manga', id: '2', attributes: { ageRating: 'R18' } },
      ],
      included: [
        { type: 'categories', id: '1', attributes: { title: 'Mystery' } }, { type: 'categories', id: '2', attributes: { title: 'Vampire' } },
        { type: 'mediaStaff', id: '9', attributes: { role: 'Story' }, relationships: { person: { data: { type: 'people', id: '7' } } } },
        { type: 'people', id: '7', attributes: { name: 'Cuttlefish' } },
      ],
    })
    expect(rest).toHaveLength(0)
    expect(n).toMatchObject({ kind: 'novel', title: 'Lord of the Mysteries', year: 2018, chapters: 1430, genres: ['Misterio'], authors: ['Cuttlefish'], status: 'Terminado' })
  })
  it('pone primero el título exacto', () => {
    expect(mergeResults([[w({ title: 'Guía de Dune', authors: ['A'] }), w({ title: 'Dune', authors: ['B'] })]], 'dune')[0].title).toBe('Dune')
  })
  it('limpia los datos de Gutenberg', () => {
    expect(flipName('Cervantes Saavedra, Miguel de')).toBe('Miguel de Cervantes Saavedra')
    expect(gutenbergWork({ id: 1, title: 'Don Quijote', authors: [], subjects: ['Adventure stories'], languages: ['es'], formats: {} }))
      .toMatchObject({ status: 'Español', genres: ['Aventura'], free: { sourceId: 'gutenberg', data: '1' } })
  })
})

describe('copias de seguridad', () => {
  const base = { format: 'shiori-backup', version: 1 }
  it('rechaza archivos ajenos, rotos o de una versión futura', () => {
    expect(() => parseBackup('hola')).toThrow(/válida/)
    expect(() => parseBackup('{"a":1}')).toThrow(/no es una copia/)
    expect(() => parseBackup(JSON.stringify({ ...base, version: 99 }))).toThrow(/más nueva/)
  })
  it('descarta lo que no entiende y las direcciones peligrosas', () => {
    const b = parseBackup(JSON.stringify({
      ...base,
      entries: [{ id: 'a', title: 'A', link: 'javascript:alert(1)', coverUrl: 'https://x/y.jpg', kind: 'raro' }, { title: 'sin id' }, null],
      files: [{ id: 'f', entryId: 'a' }, { id: 'g', entryId: 'no-existe' }],
      annotations: [{ id: 'n', entryId: 'a', fileId: 'f' }, { id: 'm', entryId: 'a', fileId: 'g' }],
      sessions: [session('2026-01-01'), { id: 'x', day: 'ayer' }],
      covers: { a: 'data:image/png;base64,AA==', b: 'data:image/png;base64,AA==' },
    }))
    expect(b.entries).toHaveLength(1)
    expect(b.entries[0]).toMatchObject({ kind: 'book', shelf: 'want', link: undefined, coverUrl: 'https://x/y.jpg', track: { chapter: 0 } })
    expect([b.files.length, b.annotations.length, b.sessions.length, Object.keys(b.covers).length]).toEqual([1, 1, 1, 1])
  })
  it('al juntar, gana lo más reciente y no se pierde nada', () => {
    const r = mergeById([{ id: 'a', t: 5 }, { id: 'b', t: 1 }], [{ id: 'a', t: 3 }, { id: 'b', t: 2 }, { id: 'c', t: 1 }], x => x.t)
    expect(r).toEqual([{ id: 'a', t: 5 }, { id: 'b', t: 2 }, { id: 'c', t: 1 }])
  })
})

describe('proxy', () => {
  it('solo deja pasar los libros de la lista blanca', () => {
    for (const ok of ['https://www.gutenberg.org/ebooks/2000.epub3.images', 'https://gutenberg.pglaf.org/cache/epub/2000/pg2000-images-3.epub',
      'https://standardebooks.org/feeds/atom/new-releases', 'https://standardebooks.org/ebooks/a/b/downloads/a_b.epub?source=feed']) expect(isAllowed(ok), ok).toBe(true)
    for (const bad of ['http://www.gutenberg.org/ebooks/1.epub', 'https://evil.com/ebooks/1.epub', 'https://www.gutenberg.org.evil.com/ebooks/1.epub',
      'https://www.gutenberg.org@evil.com/ebooks/1.epub', 'https://www.gutenberg.org:8443/ebooks/1.epub', 'https://www.gutenberg.org/', 'file:///etc/passwd', 'x']) expect(isAllowed(bad), bad).toBe(false)
  })
  it('rechaza otros métodos y orígenes', async () => {
    const call = (init: RequestInit, env = {}) => worker.fetch(new Request('https://p/?url=https%3A%2F%2Fwww.gutenberg.org%2Febooks%2F1.epub', init), env)
    expect((await call({ method: 'POST' })).status).toBe(405)
    expect((await call({ headers: { origin: 'https://otro.com' } }, { ALLOWED_ORIGINS: 'https://yo.github.io' })).status).toBe(403)
    expect((await worker.fetch(new Request('https://p/?url=https%3A%2F%2Fevil.com'), {})).status).toBe(403)
  })
})

describe('traducción', () => {
  it('separa la respuesta por marcas y deja en null lo que falte', () => {
    expect(parseNumbered('Claro:\n[[1]] Uno\nsigue\n\n[[3]] Tres [[9]] de más', 3)).toEqual(['Uno sigue', null, 'Tres'])
    expect(parseNumbered(undefined, 1)).toEqual([null])
  })
  it('reparte en envíos sin perder ni desordenar nada', () => {
    const list = Array.from({ length: 50 }, (_, i) => ({ text: 'x'.repeat(i % 7 === 0 ? 2000 : 100), i }))
    const packs = pack(list)
    expect(packs.flat().map(x => x.i)).toEqual(list.map(x => x.i))
    expect(packs.every(p => p.length === 1 || p.reduce((n, x) => n + x.text.length, 0) <= 1500)).toBe(true)
    expect(pack([])).toEqual([])
    expect(hash('a')).not.toBe(hash('b'))
  })
  const post = (body: unknown, env = {}) => worker.fetch(new Request('https://p/translate', { method: 'POST', body: JSON.stringify(body) }), env)
  it('traduce, completa con el modelo de reserva y avisa de la cuota', async () => {
    const asked: string[] = []
    const AI = { run: async (model: string, o: { messages: { content: string }[] }) => {
      asked.push(o.messages[1].content)
      return model.includes('gemma') ? { choices: [{ message: { content: '[[1]] Hola' } }] } : { response: '[[1]] Adiós' }
    } }
    const res = await post({ title: 'X', texts: ['Hello', 'Bye'] }, { AI })
    expect(await res.json()).toEqual({ texts: ['Hola', 'Adiós'] })
    expect(asked[1]).toBe('[[1]] Bye')
    const spent = await post({ texts: ['Hello'] }, { AI: { run: async () => { throw new Error('3036: You have used up your daily free allocation') } } })
    expect([spent.status, await spent.text()]).toEqual([429, 'cuota'])
  })
  it('rechaza peticiones raras, sin enlace de IA o de otra web', async () => {
    const AI = { run: async () => ({ response: '' }) }
    expect((await post({ texts: ['a'] })).status).toBe(501)
    for (const texts of [[], [''], [1], 'a', ['x'.repeat(9000)], Array(61).fill('a')]) expect((await post({ texts }, { AI })).status).toBe(400)
    expect((await post({ texts: ['a'] }, { AI, ALLOWED_ORIGINS: 'https://mia.com' })).status).toBe(403)
    expect((await worker.fetch(new Request('https://p/', { method: 'POST' }), { AI })).status).toBe(405)
  })
})
