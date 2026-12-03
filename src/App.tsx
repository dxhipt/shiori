import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { BarChart3, Library as LibraryIcon, Search as SearchIcon, Settings as SettingsIcon, type LucideIcon } from 'lucide-react'
import { goTab, useRoute, type Tab } from './lib/router.ts'
import { usePrefs } from './db/prefs.ts'
import { Overlays } from './ui/overlays.tsx'
import { Library } from './screens/Library.tsx'
import { Search } from './screens/Search.tsx'
import { Stats } from './screens/Stats.tsx'
import { Settings } from './screens/Settings.tsx'
import { EntryDetail, WorkDetail } from './screens/Detail.tsx'

const Reader = lazy(() => import('./reader/Reader.tsx'))

const TABS: [Tab, string, LucideIcon, ComponentType][] = [
  ['biblioteca', 'Biblioteca', LibraryIcon, Library],
  ['buscar', 'Buscar', SearchIcon, Search],
  ['estadisticas', 'Estadísticas', BarChart3, Stats],
  ['ajustes', 'Ajustes', SettingsIcon, Settings],
]

function useAppTheme() {
  const choice = usePrefs()?.appTheme
  useEffect(() => {
    if (!choice) return
    const media = matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      const theme = choice === 'system' ? (media.matches ? 'light' : 'dark') : choice
      document.documentElement.dataset.theme = theme
      localStorage.setItem('tema', theme)
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'light' ? '#f3f5f8' : '#11151c')
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [choice])
}

export function App() {
  useAppTheme()
  const { tab, overlay } = useRoute()
  // Las pestañas visitadas siguen montadas para no perder la posición ni la búsqueda.
  const [seen, setSeen] = useState<Set<Tab>>(new Set([tab]))
  if (!seen.has(tab)) setSeen(new Set([...seen, tab]))
  const scrollers = useRef<Partial<Record<Tab, HTMLElement | null>>>({})

  return <>
    <div className="absolute inset-0" inert={!!overlay}>
      {TABS.map(([id, label, , Screen]) => seen.has(id) &&
        <main key={id} aria-label={label} ref={el => { scrollers.current[id] = el }}
          className={`scroller absolute inset-0 pt-[var(--safe-t)] pb-[calc(var(--tabbar)+20px)] transition-opacity duration-200 ${id === tab ? '' : 'invisible opacity-0'}`}>
          <div className="mx-auto max-w-3xl px-5"><Screen /></div>
        </main>)}
      <nav className="absolute inset-x-0 bottom-0 z-20 border-t border-line bg-bg/97 pb-[var(--safe-b)] backdrop-blur-lg">
        <div className="mx-auto grid h-[54px] max-w-xl grid-cols-4">
          {TABS.map(([id, label, Icon]) =>
            <button key={id} aria-current={id === tab ? 'page' : undefined}
              onClick={() => id === tab ? scrollers.current[id]?.scrollTo({ top: 0, behavior: 'smooth' }) : goTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors ${id === tab ? 'font-semibold text-accent' : 'text-muted'}`}>
              <Icon size={23} strokeWidth={id === tab ? 2.2 : 1.8} />{label}
            </button>)}
        </div>
      </nav>
    </div>
    {overlay?.type === 'ficha' && <EntryDetail key={overlay.id} id={overlay.id} />}
    {overlay?.type === 'obra' && <WorkDetail key={overlay.id} id={overlay.id} />}
    {overlay?.type === 'leer' &&
      <Suspense fallback={<div className="fixed inset-0 z-30 bg-bg" />}><Reader key={overlay.id} fileId={overlay.id} /></Suspense>}
    <Overlays />
  </>
}
