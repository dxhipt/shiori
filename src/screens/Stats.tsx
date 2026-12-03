import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BarChart3, Flame, Minus, Plus } from 'lucide-react'
import { db } from '../db/db.ts'
import { setPrefs, usePrefs } from '../db/prefs.ts'
import { goTab } from '../lib/router.ts'
import { bestStreak, finishedByMonth, finishedIn, goalPace, lastDays, streak, topGenres, totals, type Day } from '../lib/stats.ts'
import { formatDuration, plural } from '../lib/text.ts'
import { Button, Empty, Segmented } from '../ui/controls.tsx'

interface Column { key: string; short: string; long: string; value: number }

/** Barras de una sola serie. Al tocar una, se lee su valor arriba. */
function Columns({ data, format, label }: { data: Column[]; format: (n: number) => string; label: string }) {
  const [picked, setPicked] = useState<string | null>(null)
  const max = Math.max(1, ...data.map(d => d.value))
  const shown = data.find(d => d.key === picked) ?? data.at(-1)!
  return <div>
    <p aria-live="polite" className="mb-3 text-[15px]"><span className="text-muted">{shown.long}: </span><span className="font-semibold">{format(shown.value)}</span></p>
    <div role="group" aria-label={label} className="flex h-32 items-stretch border-b border-line">
      {data.map(d => <button key={d.key} aria-label={`${d.long}: ${format(d.value)}`} aria-pressed={d === shown} onClick={() => setPicked(d.key)} onPointerEnter={() => setPicked(d.key)}
        className="flex min-w-0 flex-1 items-end justify-center">
        <span className={`w-full max-w-6 rounded-t-[4px] bg-accent transition-opacity ${d === shown ? '' : 'opacity-55'}`}
          style={{ height: d.value ? `max(3px, ${(d.value / max) * 100}%)` : 0, marginInline: 1 }} /></button>)}
    </div>
    <div className="mt-1.5 flex" aria-hidden>{data.map(d => <span key={d.key} className={`flex-1 text-center text-[12px] ${d === shown ? 'font-semibold' : 'text-muted'}`}>{d.short}</span>)}</div>
  </div>
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const date = (day: string) => new Date(`${day}T12:00`)
const weekday = (d: Day) => ({
  short: date(d.day).toLocaleDateString('es', { weekday: 'narrow' }),
  long: cap(date(d.day).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' })),
})

const Card = ({ title, children }: { title: string; children: React.ReactNode }) =>
  <section className="mt-8"><h2 className="mb-3 font-title text-xl font-semibold">{title}</h2>{children}</section>

export function Stats() {
  const prefs = usePrefs()
  const data = useLiveQuery(async () => ({ entries: await db.entries.toArray(), sessions: await db.sessions.toArray() }), [])
  const [metric, setMetric] = useState<'time' | 'pages' | 'chapters'>('time')
  const [editGoal, setEditGoal] = useState(false)
  if (!data || !prefs) return null
  const { entries, sessions } = data
  const now = new Date(), year = now.getFullYear()
  const header = <header className="pt-5 pb-4"><h1 className="font-title text-[30px] leading-none font-bold">Estadísticas</h1></header>
  if (!sessions.length && !entries.some(e => e.finishedAt)) return <>{header}
    <Empty icon={<BarChart3 size={50} strokeWidth={1.3} />} title="Aún no hay nada que contar" text="Cuando leas un rato, aquí verás tu tiempo, tu racha y lo que vas terminando.">
      <Button variant="primary" onClick={() => goTab('biblioteca')}>Ir a la biblioteca</Button></Empty></>

  const t = totals(sessions), days = lastDays(sessions, 14)
  const run = streak(sessions), best = bestStreak(sessions)
  const done = finishedIn(entries, year).length, goal = prefs.yearGoal
  const pace = goalPace(done, goal)
  const months = finishedByMonth(entries, year).slice(0, now.getMonth() + 1)
  const genres = topGenres(entries)
  const value = (d: Day) => metric === 'time' ? Math.round(d.seconds / 60) : d[metric]
  const format = (n: number) => metric === 'time' ? formatDuration(n * 60) : metric === 'pages' ? plural(n, 'página', 'páginas') : plural(n, 'capítulo', 'capítulos')

  return <>{header}
    <section aria-label="Tiempo de lectura">
      <p className="text-muted">Hoy has leído</p>
      <p className="font-title text-[46px] leading-tight font-bold">{formatDuration(t.today)}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 border-y border-line py-3">
        <div><dt className="text-[14px] text-muted">Esta semana</dt><dd className="text-lg font-semibold">{formatDuration(t.week)}</dd></div>
        <div><dt className="text-[14px] text-muted">En total</dt><dd className="text-lg font-semibold">{formatDuration(t.total)}</dd></div>
      </dl>
      <p className="mt-4 flex items-center gap-2"><Flame size={22} className={run ? 'fill-accent text-accent' : 'text-muted'} />
        <span>{run ? <><span className="font-semibold">{plural(run, 'día', 'días')}</span> {run === 1 ? 'leyendo' : 'seguidos leyendo'}</> : 'Lee hoy para empezar una racha'}{best > run && <span className="text-muted">, tu récord es {best}</span>}</span></p>
    </section>

    <Card title="Reto anual">
      <div className="rounded-2xl bg-surface p-4">
        <div className="flex items-center justify-between gap-3">
          <p>{goal ? <>Quiero leer <span className="font-semibold">{goal}</span> {goal === 1 ? 'título' : 'títulos'} en {year}</> : `Sin reto para ${year}`}</p>
          <button className="press -my-2 min-h-11 px-1 font-medium text-accent" onClick={() => setEditGoal(!editGoal)}>{editGoal ? 'Listo' : 'Cambiar'}</button>
        </div>
        {editGoal && <div className="anim-rise mt-2 flex items-center justify-center gap-4">
          <Button aria-label="Un título menos" onClick={() => void setPrefs({ yearGoal: Math.max(0, goal - 1) })}><Minus size={20} /></Button>
          <span aria-live="polite" className="w-14 text-center font-title text-3xl font-bold tabular-nums">{goal}</span>
          <Button aria-label="Un título más" onClick={() => void setPrefs({ yearGoal: Math.min(999, goal + 1) })}><Plus size={20} /></Button></div>}
        {goal > 0 && <>
          <div role="progressbar" aria-label="Reto anual" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(done, goal)} className="mt-3 h-2.5 overflow-hidden rounded-full bg-raised">
            <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.min(1, done / goal) * 100}%` }} /></div>
          <p className="mt-2 text-[15px] text-muted">{done >= goal ? `¡Conseguido! Llevas ${done}.`
            : `Llevas ${done}. ${pace > 0 ? `Vas ${plural(pace, 'título', 'títulos')} por delante.` : pace < 0 ? `Vas ${plural(-pace, 'título', 'títulos')} por detrás.` : 'Vas al día.'}`}</p></>}
      </div>
    </Card>

    <Card title="Últimas dos semanas">
      <div className="mb-4"><Segmented label="Medida" value={metric} onChange={setMetric} options={[['time', 'Tiempo'], ['pages', 'Páginas'], ['chapters', 'Capítulos']]} /></div>
      <Columns label="Lectura por día" format={format} data={days.map(d => ({ key: d.day, ...weekday(d), value: value(d) }))} />
    </Card>

    <Card title={`Terminados en ${year}`}>
      <Columns label="Títulos terminados por mes" format={n => plural(n, 'título', 'títulos')} data={months.map((v, i) => {
        const name = new Date(year, i, 1).toLocaleDateString('es', { month: 'long' })
        return { key: String(i), short: name.slice(0, 3), long: cap(name), value: v }
      })} />
    </Card>

    {genres.length > 0 && <Card title="Lo que más lees">
      <ul className="space-y-3">{genres.map(g => <li key={g.genre}>
        <div className="mb-1 flex justify-between text-[15px]"><span>{g.genre}</span><span className="text-muted tabular-nums">{g.count}</span></div>
        <div className="h-2"><div className="h-full rounded-r-[4px] bg-accent" style={{ width: `${(g.count / genres[0].count) * 100}%` }} /></div></li>)}</ul>
    </Card>}
  </>
}
