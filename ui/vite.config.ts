import { framePage } from '@itmo-widgets/frame/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * MAP_BASE is the address of the UI: `/` on a domain of its own, `/map/` behind a proxy that strips
 * the prefix. Assets, API calls and links follow it (see `src/base.ts`).
 */
const base = ('/' + (process.env.MAP_BASE ?? '') + '/').replace(/\/+/g, '/')
const service = { target: process.env.MAP_SERVICE ?? 'http://127.0.0.1:8743', changeOrigin: true }

export default defineConfig({
  base,
  plugins: [framePage(), react()],
  // The service's CSP has no `font-src data:`: a small font must stay a file.
  build: { assetsInlineLimit: 0 },
  server: {
    host: '127.0.0.1',
    proxy: Object.fromEntries(
      ['api', 'app/v2'].map((path) => [
        base + path,
        { ...service, rewrite: (url: string) => '/' + url.slice(base.length) },
      ])
    ),
  },
})
