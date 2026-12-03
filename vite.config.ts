import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import pkg from './package.json' with { type: 'json' }
import { APP_DESCRIPTION, APP_NAME } from './src/config.ts'
// @ts-expect-error: el Worker es JavaScript sin tipos
import worker from './proxy/worker.js'

/** En local, el mismo código del Cloudflare Worker responde en /__proxy. */
function localProxy(): Plugin {
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const body = req.method === 'POST' ? Readable.toWeb(req) as unknown as BodyInit : undefined
    const request = new Request('http://localhost' + (req.url ?? '/'), { method: req.method, body, duplex: 'half' } as RequestInit)
    const response: Response = await worker.fetch(request, {})
    res.statusCode = response.status
    response.headers.forEach((v, k) => res.setHeader(k, v))
    if (response.body) Readable.fromWeb(response.body as ReadableStream).on('error', () => res.destroy()).pipe(res)
    else res.end()
  }
  return {
    name: 'shiori-local-proxy',
    configureServer: s => void s.middlewares.use('/__proxy', handle),
    configurePreviewServer: s => void s.middlewares.use('/__proxy', handle),
  }
}

/**
 * La CSP impide que se ejecute cualquier script que venga dentro de un EPUB
 * (el lector los muestra en un iframe del mismo origen). Solo en producción:
 * en desarrollo Vite necesita scripts en línea.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' blob:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' blob: data: https:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ') + ';'

function html(): Plugin {
  let build = false
  return {
    name: 'shiori-html',
    configResolved: c => void (build = c.command === 'build'),
    transformIndexHtml: s => s
      .replaceAll('%APP_NAME%', APP_NAME)
      .replaceAll('%APP_DESCRIPTION%', APP_DESCRIPTION)
      .replace('<!--CSP-->', build ? `<meta http-equiv="Content-Security-Policy" content="${CSP}" />` : ''),
  }
}

export default defineConfig({
  // Rutas relativas: sirve igual en GitHub Pages (subcarpeta), Netlify o Vercel.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    html(),
    localProxy(),
    react(),
    tailwind(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: './',
        name: APP_NAME,
        short_name: APP_NAME,
        description: APP_DESCRIPTION,
        lang: 'es',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#11151c',
        theme_color: '#11151c',
        categories: ['books', 'entertainment'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2,wasm,bcmap,pfb,ttf,icc}'],
        maximumFileSizeToCacheInBytes: 5_000_000,
        navigateFallbackDenylist: [/__proxy/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [{
          // Portadas que no dejan descargarse con CORS: se guardan al verlas.
          urlPattern: ({ request, sameOrigin }) => request.destination === 'image' && !sameOrigin,
          handler: 'CacheFirst',
          options: {
            cacheName: 'portadas',
            expiration: { maxEntries: 300, maxAgeSeconds: 60 * 86400, purgeOnQuotaError: true },
            cacheableResponse: { statuses: [0, 200] },
          },
        }],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: ['es2022', 'safari17'], chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0])
