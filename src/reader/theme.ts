import type { ReaderPrefs } from '../db/types.ts'
import literata from '@fontsource-variable/literata/files/literata-latin-wght-normal.woff2?url'
import literataItalic from '@fontsource-variable/literata/files/literata-latin-wght-italic.woff2?url'
import literataExt from '@fontsource-variable/literata/files/literata-latin-ext-wght-normal.woff2?url'
import atkinson from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2?url'
import atkinsonItalic from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-italic.woff2?url'
import atkinsonBold from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2?url'

export const THEMES: Record<ReaderPrefs['theme'], { label: string; bg: string; ink: string; link: string; dark: boolean }> = {
  light: { label: 'Claro', bg: '#ffffff', ink: '#1c1e22', link: '#1d5fae', dark: false },
  sepia: { label: 'Sepia', bg: '#f5ecd9', ink: '#46382a', link: '#8a4b16', dark: false },
  dark: { label: 'Oscuro', bg: '#171b21', ink: '#ccd2db', link: '#8fbcf0', dark: true },
  black: { label: 'Negro', bg: '#000000', ink: '#b9bfc8', link: '#8fbcf0', dark: true },
}

export const FONTS: Record<ReaderPrefs['font'], { label: string; css: string }> = {
  literata: { label: 'Literata', css: "'Literata Lector', Georgia, serif" },
  sans: { label: 'Sin serifa', css: "-apple-system, 'SF Pro Text', system-ui, 'Segoe UI', Roboto, sans-serif" },
  atkinson: { label: 'Atkinson', css: "'Atkinson Lector', Verdana, sans-serif" },
  original: { label: 'La del libro', css: '' },
}

export const HIGHLIGHTS: Record<string, string> = { amarillo: '#f2c230', verde: '#4fb86a', azul: '#4f9be8', rosa: '#ec6ea0' }

// Los capítulos se pintan en un iframe aparte: las fuentes necesitan la dirección completa.
const face = (family: string, file: string, extra: string) =>
  `@font-face{font-family:'${family}';src:url('${new URL(file, document.baseURI).href}') format('woff2');font-display:swap;${extra}}`

const faces = () => [
  face('Literata Lector', literataExt, 'font-weight:200 900;unicode-range:U+0100-02BA,U+1E00-1EFF,U+20A0-20AB,U+2C60-2C7F'),
  face('Literata Lector', literata, 'font-weight:200 900;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'),
  face('Literata Lector', literataItalic, 'font-weight:200 900;font-style:italic'),
  face('Atkinson Lector', atkinson, 'font-weight:400'),
  face('Atkinson Lector', atkinsonItalic, 'font-weight:400;font-style:italic'),
  face('Atkinson Lector', atkinsonBold, 'font-weight:700'),
].join('\n')

export function bookCss(p: ReaderPrefs): string {
  const t = THEMES[p.theme]
  const font = FONTS[p.font].css
  return `${faces()}
html {
  --theme-bg-color: ${t.bg};
  color-scheme: ${t.dark ? 'dark' : 'light'};
  background: ${t.bg} !important;
  color: ${t.ink} !important;
  font-size: ${p.fontSize}px !important;
  -webkit-text-size-adjust: none;
  text-size-adjust: none;
  -webkit-tap-highlight-color: transparent;
  touch-action: pan-x pan-y;
}
body {
  color: inherit !important;
  font-size: 1rem !important;
  -webkit-touch-callout: none;
  ${font ? `font-family: ${font} !important;` : ''}
}
/* iOS solo envía el toque a elementos que parecen pulsables. */
@media (hover: none) { body { cursor: pointer; } }
body *:not(img, svg, svg *, video, hr) { color: inherit !important; background-color: transparent !important; border-color: currentColor !important; }
${font ? `body *:not(pre, code, kbd, samp, pre *, code *, svg *) { font-family: inherit !important; }` : ''}
a:any-link { color: ${t.link} !important; text-decoration-thickness: 1px; text-underline-offset: 2px; }
p, li, blockquote, dd, div {
  line-height: ${p.lineHeight} !important;
}
p, li, blockquote, dd {
  ${p.justify ? 'text-align: justify;' : 'text-align: start;'}
  -webkit-hyphens: ${p.justify ? 'auto' : 'manual'};
  hyphens: ${p.justify ? 'auto' : 'manual'};
  -webkit-hyphenate-limit-before: 3;
  -webkit-hyphenate-limit-after: 2;
  hanging-punctuation: allow-end last;
  orphans: 2;
  widows: 2;
}
[align='center'], .center, .centered, center { text-align: center; }
h1, h2, h3, h4 { line-height: 1.25 !important; hyphens: none; -webkit-hyphens: none; }
pre { white-space: pre-wrap !important; }
img, svg { ${t.dark ? 'filter: brightness(0.88);' : ''} }
::selection { background: ${t.link}55; }`
}
