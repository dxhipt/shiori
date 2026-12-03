import type { Entry, Session } from '../db/types.ts'

export function dayKey(date: Date | number = new Date()): string {
  const d = new Date(date)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)

export interface Day { day: string; seconds: number; pages: number; chapters: number }

export function byDay(sessions: Session[]): Map<string, Day> {
  const map = new Map<string, Day>()
  for (const s of sessions) {
    const d = map.get(s.day) ?? { day: s.day, seconds: 0, pages: 0, chapters: 0 }
    d.seconds += s.seconds
    d.pages += s.pages
    d.chapters += s.chapters
    map.set(s.day, d)
  }
  // Deshacer un «+1 capítulo» de otro día no puede dejar el día en negativo.
  for (const d of map.values()) d.chapters = Math.max(0, d.chapters)
  return map
}

const counts = (d?: Day) => !!d && (d.seconds >= 60 || d.pages > 0 || d.chapters > 0)

/** Días seguidos leyendo. Si hoy aún no he leído, la racha de ayer sigue viva. */
export function streak(sessions: Session[], now = new Date()): number {
  const days = byDay(sessions)
  let d = addDays(now, 0)
  if (!counts(days.get(dayKey(d)))) d = addDays(d, -1)
  let n = 0
  while (counts(days.get(dayKey(d)))) { n++; d = addDays(d, -1) }
  return n
}

export function bestStreak(sessions: Session[]): number {
  const keys = [...byDay(sessions).values()].filter(counts).map(d => d.day).sort()
  let best = 0, run = 0, prev = ''
  for (const k of keys) {
    const [y, m, d] = k.split('-').map(Number)
    run = prev && dayKey(new Date(y, m - 1, d - 1, 12)) === prev ? run + 1 : 1
    best = Math.max(best, run)
    prev = k
  }
  return best
}

/** Los últimos n días, del más antiguo a hoy, con ceros donde no se leyó. */
export function lastDays(sessions: Session[], n: number, now = new Date()): Day[] {
  const days = byDay(sessions)
  return Array.from({ length: n }, (_, i) => {
    const key = dayKey(addDays(now, i - n + 1))
    return days.get(key) ?? { day: key, seconds: 0, pages: 0, chapters: 0 }
  })
}

/** Segundos leídos hoy, esta semana (desde el lunes) y en total. */
export function totals(sessions: Session[], now = new Date()) {
  const today = dayKey(now)
  const monday = dayKey(addDays(now, -((now.getDay() + 6) % 7)))
  let t = 0, w = 0, all = 0
  for (const s of sessions) {
    all += s.seconds
    if (s.day === today) t += s.seconds
    if (s.day >= monday && s.day <= today) w += s.seconds
  }
  return { today: t, week: w, total: all }
}

export const finishedIn = (entries: Entry[], year: number) =>
  entries.filter(e => e.shelf === 'finished' && e.finishedAt && new Date(e.finishedAt).getFullYear() === year)

export function finishedByMonth(entries: Entry[], year: number): number[] {
  const out = Array<number>(12).fill(0)
  for (const e of finishedIn(entries, year)) out[new Date(e.finishedAt!).getMonth()]++
  return out
}

/** Géneros de lo que he leído o estoy leyendo. */
export function topGenres(entries: Entry[], n = 6): { genre: string; count: number }[] {
  const map = new Map<string, number>()
  for (const e of entries) {
    if (e.shelf !== 'finished' && e.shelf !== 'reading') continue
    for (const g of new Set(e.genres)) map.set(g, (map.get(g) ?? 0) + 1)
  }
  return [...map].map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre, 'es')).slice(0, n)
}

/** Cuántos libros llevo de ventaja (o retraso) sobre el ritmo del reto anual. */
export function goalPace(done: number, goal: number, now = new Date()): number {
  const start = new Date(now.getFullYear(), 0, 1).getTime()
  const end = new Date(now.getFullYear() + 1, 0, 1).getTime()
  return done - Math.floor(goal * ((now.getTime() - start) / (end - start)))
}
