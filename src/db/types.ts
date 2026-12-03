export type Kind = 'book' | 'manga' | 'novel' | 'comic'
export type Shelf = 'reading' | 'want' | 'finished' | 'paused' | 'dropped'
export type FileFormat = 'epub' | 'pdf' | 'cbz'
export type ComicMode = 'rtl' | 'ltr' | 'vertical'
export type ComicFit = 'screen' | 'width' | 'height'

/** Identificador de una ficha en una API externa, p. ej. { provider: 'anilist', id: '30002' }. */
export interface Ref { provider: string; id: string }

export type Lang = 'es' | 'en'
/** Web oficial donde se publica en un idioma que entiendo. */
export interface ReadLink { site: string; url: string; lang: Lang }

export interface ReaderPrefs {
  fontSize: number
  font: 'literata' | 'sans' | 'atkinson' | 'original'
  lineHeight: number
  margin: number
  justify: boolean
  theme: 'light' | 'sepia' | 'dark' | 'black'
  flow: 'paginated' | 'scrolled'
}

export interface Track { chapter: number; volume: number; page: number }

export interface Entry {
  id: string
  kind: Kind
  title: string
  authors: string[]
  year?: number
  synopsis?: string
  genres: string[]
  pages?: number
  chapters?: number
  volumes?: number
  status?: string
  coverUrl?: string
  /** Cambia cada vez que se guarda una portada nueva. */
  coverVersion?: number
  refs: Ref[]
  /** Idiomas en los que consta que está publicado (solo español e inglés). */
  languages?: Lang[]
  read?: ReadLink[]
  link?: string
  shelf: Shelf
  track: Track
  rating?: number
  review?: string
  readerPrefs?: Partial<ReaderPrefs>
  /** Leer este libro traducido al español. */
  translate?: boolean
  comicMode?: ComicMode
  comicFit?: ComicFit
  addedAt: number
  updatedAt: number
  lastReadAt?: number
  finishedAt?: number
}

export interface BookFile {
  id: string
  entryId: string
  name: string
  label: string
  format: FileFormat
  size: number
  /** Tamaño del archivo original (un CBR se guarda convertido a CBZ). */
  originalSize: number
  order: number
  origin: 'import' | 'download'
  downloadUrl?: string
  pageCount?: number
  /** Posición exacta: CFI en EPUB, número de página (desde 0) en manga y PDF. */
  cfi?: string
  /** La posición se guardó leyendo la traducción: dentro del párrafo no coincide con el original. */
  translated?: boolean
  page?: number
  fraction: number
  done?: boolean
  addedAt: number
  lastReadAt?: number
}

export interface Annotation {
  id: string
  entryId: string
  fileId: string
  type: 'bookmark' | 'highlight'
  cfi?: string
  page?: number
  fraction: number
  text?: string
  color?: string
  /** Hecha sobre la traducción: solo se dibuja sobre ella. */
  translated?: boolean
  note?: string
  chapter?: string
  createdAt: number
}

export interface Session {
  id: string
  entryId: string
  /** Día local AAAA-MM-DD. */
  day: string
  startedAt: number
  seconds: number
  pages: number
  chapters: number
}

export interface Prefs {
  appTheme: 'dark' | 'light' | 'system'
  reader: ReaderPrefs
  mangaMode: ComicMode
  wakeLock: boolean
  /** Bytes de capítulo por minuto; se va ajustando a mi ritmo. */
  readingSpeed: number
  yearGoal: number
  libraryView: 'grid' | 'list'
  librarySort: 'recent' | 'title' | 'author' | 'progress' | 'added'
  proxyUrl: string
  googleBooksKey: string
  /** Ya he aceptado que el texto de los capítulos se envíe a mi proxy para traducirlo. */
  translateOk: boolean
}

/** Un párrafo traducido. La clave lleva el archivo y la huella del texto original. */
export interface TranslationRow { key: string; fileId: string; text: string }

export interface Blobs { fileId: string; blob: Blob | ArrayBuffer }
export interface CoverRow { entryId: string; blob: Blob | ArrayBuffer }
export interface CacheRow { key: string; at: number; data: unknown }
