import type { Kind, Lang, ReadLink, Ref } from '../db/types.ts'

/** Una obra encontrada en una o varias APIs. */
export interface Work {
  kind: Kind
  title: string
  altTitles: string[]
  authors: string[]
  year?: number
  synopsis?: string
  genres: string[]
  pages?: number
  chapters?: number
  volumes?: number
  status?: string
  coverUrl?: string
  link?: string
  languages?: Lang[]
  read?: ReadLink[]
  refs: Ref[]
  /** Si se puede leer gratis y legalmente: qué fuente la sirve y su dato interno. */
  free?: { sourceId: string; data: string }
}

export type SearchFilter = 'all' | 'book' | 'manga' | 'novel' | 'free'

/** Un buscador de fichas. */
export interface Provider {
  id: string
  name: string
  filters: SearchFilter[]
  search(query: string, filter: SearchFilter, signal: AbortSignal): Promise<Work[]>
  /** Completa datos que la búsqueda no trae (por ejemplo, la sinopsis). */
  details?(id: string, signal: AbortSignal): Promise<Partial<Work>>
}

/**
 * Una fuente de lectura: además de buscar, sabe de dónde se descarga el libro.
 * Solo fuentes oficiales y legales. Para añadir una, crea un archivo en esta carpeta
 * que cumpla esta interfaz y apúntala en `index.ts`.
 */
export interface Source extends Provider {
  /** Página para el usuario cuando no se puede descargar desde la app. */
  browseUrl(query: string): string
  /** Direcciones del EPUB, de la preferida a la de reserva. */
  downloadUrls(data: string): string[]
}
