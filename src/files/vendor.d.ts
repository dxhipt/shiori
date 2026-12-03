declare module 'foliate-js/view.js' {
  export interface TocItem { id?: number; label: string; href: string; subitems?: TocItem[] | null }
  export interface Section { id: string; size: number; linear?: string; load(): Promise<string>; createDocument?(): Promise<Document> }
  export interface Book {
    metadata?: Record<string, unknown>
    sections: Section[]
    toc?: TocItem[] | null
    dir?: string
    rendition?: { layout?: string }
    getCover?(): Promise<Blob | null>
    destroy?(): void
  }
  export interface Location {
    fraction: number
    section: { current: number; total: number }
    location: { current: number; next: number; total: number }
    time: { section: number; total: number }
    tocItem?: TocItem | null
    cfi: string
    range?: Range
  }
  export interface Renderer extends HTMLElement {
    setStyles?(css: string | [string, string]): void
    render?(): void
    scrollToAnchor(anchor: Range | Element | number): Promise<void>
    getContents(): { index: number; doc: Document; overlayer?: unknown }[]
    containerPosition: number
    readonly start: number
    readonly end: number
    readonly viewSize: number
    readonly size: number
    readonly atEnd: boolean
    readonly scrolled: boolean
  }
  export interface FoliateView extends HTMLElement {
    book: Book
    renderer: Renderer
    isFixedLayout: boolean
    lastLocation: Location | null
    open(book: Book | Blob): Promise<void>
    close(): void
    init(o: { lastLocation?: string; showTextStart?: boolean }): Promise<void>
    goTo(target: string | number): Promise<unknown>
    resolveNavigation(target: string): { index: number; anchor(doc: Document): Range | Element | number }
    goToFraction(f: number): Promise<void>
    goLeft(): Promise<void>
    goRight(): Promise<void>
    next(distance?: number): Promise<void>
    prev(distance?: number): Promise<void>
    getCFI(index: number, range?: Range): string
    addAnnotation(a: { value: string; color?: string }): Promise<unknown>
    deleteAnnotation(a: { value: string }): Promise<unknown>
    deselect(): void
  }
  export function makeBook(file: File): Promise<Book>
}

declare module 'foliate-js/overlayer.js' {
  export class Overlayer {
    static highlight(rects: DOMRect[], options?: { color?: string }): SVGElement
  }
}

declare module 'foliate-js/epubcfi.js' {
  export function collapse(cfi: string, toEnd?: boolean): string
  export function compare(a: string, b: string): number
}

declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export * from 'pdfjs-dist'
}
