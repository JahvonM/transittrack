import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { HOME_SCREEN_PAGES, withHomeScreenApp } from './src/lib/homeScreenPages.js'
import { readMinAppBuild, writeScreensList } from './tools/passenger-app/screens-list.mjs'

// The app runs on Supabase (src/api/backend.supabase.js). The browser tests
// (`--mode e2e`) build it the same way but point it at /api on the page's own
// address, where every test answers for the server, so a request a test didn't
// plan for never leaves the machine.
const E2E_SUPABASE_URL = '/api'

// Build stamp shown in Admin → Fleet health, so you can see which tablets
// are still running an older version. Also written into offline-manifest.json
// so a tablet can tell a newer version has been published.
const APP_BUILD = new Date().toISOString().slice(0, 16).replace('T', ' ');

// Lists every file in the build so the service worker (public/sw.js) can
// save them all and the app opens with no WiFi. Written once the build is on
// disk, from the files actually there: listed any earlier, a chunk renamed
// late in the build (mapbox-gl) was listed under a name that never existed,
// and the service worker can only switch to a version once every listed file
// has been saved.
export function offlineFiles(bundle, dir, exists = existsSync) {
  return Object.keys(bundle)
    .filter((f) => !f.endsWith('.map') && f !== 'index.html' && f !== 'offline-manifest.json')
    .filter((f) => exists(join(dir, f)))
}
function offlineManifest() {
  return {
    name: 'tt-offline-manifest',
    apply: 'build',
    writeBundle: {
      order: 'post',
      handler(options, bundle) {
        const files = offlineFiles(bundle, options.dir)
        writeFileSync(join(options.dir, 'offline-manifest.json'), JSON.stringify({ built: new Date().toISOString(), build: APP_BUILD, files }))
      },
    },
  };
}

// A copy of the page for each Home Screen tablet page (src/lib/homeScreenPages.js),
// naming its own manifest from the start: kiosk/signup.html is served at
// /kiosk/signup, so iPad Safari saves the icon to open there.
function homeScreenPages() {
  return {
    name: 'tt-home-screen-pages',
    apply: 'build',
    writeBundle: {
      order: 'post',
      handler(options) {
        const html = readFileSync(join(options.dir, 'index.html'), 'utf8')
        for (const app of HOME_SCREEN_PAGES) {
          const file = join(options.dir, `${app.path.slice(1)}.html`)
          mkdirSync(dirname(file), { recursive: true })
          writeFileSync(file, withHomeScreenApp(html, app))
        }
      },
    },
  };
}

// The phone app's list of screens (tools/passenger-app/screens-list.mjs):
// written last, once every other file (the public folder, the Home Screen
// pages) is on disk, so its fingerprints are those of the files published.
function phoneScreensList() {
  let outDir = 'dist'
  return {
    name: 'tt-phone-screens-list',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir },
    closeBundle: {
      order: 'post',
      handler() {
        const dir = fileURLToPath(new URL(outDir, new URL('./', import.meta.url)))
        const list = writeScreensList(dir, { minAppBuild: readMinAppBuild(fileURLToPath(new URL('./passenger-app/screens.json', import.meta.url))) })
        if (!list) this.warn('No app-update/latest.json: the main script was not found in index.html.')
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  define: {
    __APP_BUILD__: JSON.stringify(APP_BUILD),
    ...(mode === 'e2e' ? { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(E2E_SUPABASE_URL) } : {}),
  },
  resolve: {
    alias: {
      'tt-backend': fileURLToPath(new URL('./src/api/backend.supabase.js', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  plugins: [
    react(),
    offlineManifest(),
    homeScreenPages(),
    phoneScreensList(),
  ],
}));
