import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db.ts'
import type { Prefs, ReaderPrefs } from './types.ts'
import { DEFAULT_SPEED } from '../lib/progress.ts'

export const DEFAULT_READER: ReaderPrefs = {
  fontSize: 19, font: 'literata', lineHeight: 1.6, margin: 7, justify: false, theme: 'dark', flow: 'paginated',
}

export const DEFAULT_PREFS: Prefs = {
  appTheme: 'dark',
  reader: DEFAULT_READER,
  mangaMode: 'rtl',
  wakeLock: true,
  readingSpeed: DEFAULT_SPEED,
  yearGoal: 12,
  libraryView: 'grid',
  librarySort: 'recent',
  proxyUrl: '',
  googleBooksKey: '',
  translateOk: false,
}

export const withDefaults = (v?: Partial<Prefs>): Prefs =>
  ({ ...DEFAULT_PREFS, ...v, reader: { ...DEFAULT_READER, ...v?.reader } })

export const getPrefs = async () => withDefaults((await db.prefs.get('main'))?.value)

export const setPrefs = (patch: Partial<Prefs>) => db.transaction('rw', db.prefs, async () => {
  const row = await db.prefs.get('main')
  await db.prefs.put({ id: 'main', value: { ...row?.value, ...patch } })
})

/** undefined mientras carga. */
export const usePrefs = () => useLiveQuery(getPrefs, [])
