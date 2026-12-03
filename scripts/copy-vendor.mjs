// Copia a public/vendor los binarios que pdf.js y libarchive.js cargan en tiempo de ejecución.
import { cpSync, mkdirSync, rmSync } from 'node:fs'
rmSync('public/vendor', { recursive: true, force: true })
mkdirSync('public/vendor/libarchive', { recursive: true })
for (const dir of ['cmaps', 'wasm', 'standard_fonts', 'iccs'])
  cpSync(`node_modules/pdfjs-dist/${dir}`, `public/vendor/pdfjs/${dir}`, {
    recursive: true,
    filter: f => !/quickjs|LICENSE/.test(f),
  })
for (const f of ['worker-bundle.js', 'libarchive.wasm'])
  cpSync(`node_modules/libarchive.js/dist/${f}`, `public/vendor/libarchive/${f}`)
