import { defineConfig, devices } from '@playwright/test'

const mobile = {
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES',
  userAgent: devices['iPhone 14'].userAgent,
}

/** Prueba la app ya compilada, en tamaño de iPhone: con Chrome y con WebKit (el motor de Safari). */
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/fixtures.ts',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 2,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', screenshot: 'only-on-failure', actionTimeout: 15_000, ...mobile },
  projects: [
    { name: 'chrome', use: { channel: 'chrome', userAgent: undefined } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: 'npm run build && npm run preview -- --port 4173 --strictPort',
    env: { VITE_PROXY_URL: '/__proxy' },
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 180_000,
  },
})
