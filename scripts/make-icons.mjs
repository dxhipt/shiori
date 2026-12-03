// Dibuja los iconos PNG a partir del SVG usando el Chrome instalado. Uso: npm run iconos
import { chromium } from '@playwright/test'
import { writeFileSync } from 'node:fs'

// Un libro abierto visto de frente y un marcapáginas que cuelga del centro.
const art = `
  <path d="M256 168c-38-30-92-40-150-34a14 14 0 0 0-12 14v214a14 14 0 0 0 16 14c54-6 104 4 146 34z" fill="#f4f0e6"/>
  <path d="M256 168c38-30 92-40 150-34a14 14 0 0 1 12 14v214a14 14 0 0 1-16 14c-54-6-104 4-146 34z" fill="#dcd6c8"/>
  <path d="M128 196c34-2 66 4 94 17M128 244c34-2 66 4 94 17M128 292c34-2 66 4 94 17" stroke="#b9b2a1" stroke-width="11" stroke-linecap="round" fill="none"/>
  <path d="M290 108h72v226l-36-31-36 31z" fill="#f2644b"/>
  <path d="M290 108h72v20h-72z" fill="#c9462f"/>`
const svg = (r, scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${r}" fill="#1d2a42"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${art}</g></svg>`

writeFileSync('public/icon.svg', svg(112))
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
for (const [file, size, r, scale] of [
  ['icon-192', 192, 112, 1], ['icon-512', 512, 112, 1], ['icon-maskable-512', 512, 0, 0.8], ['apple-touch-icon', 180, 0, 1],
]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(r, scale)}`)
  await page.screenshot({ path: `public/${file}.png`, omitBackground: true })
}
await browser.close()
