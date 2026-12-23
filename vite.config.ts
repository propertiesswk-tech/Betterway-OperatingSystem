import { defineConfig, type Plugin } from 'vite'
import fs from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

/** The picture-to-text reader, served from our own address: nothing is loaded from another company's server. */
const OCR_FILES: Record<string, string> = {
  'ocr/worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'ocr/core.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'ocr/eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
}
const ocrFiles = (): Plugin => ({
  name: 'betterway-ocr-files',
  generateBundle() {
    for (const [fileName, from] of Object.entries(OCR_FILES)) this.emitFile({ type: 'asset', fileName, source: fs.readFileSync(from) })
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const from = OCR_FILES[(req.url ?? '').split('?')[0].slice(1)]
      if (!from) return next()
      res.setHeader('content-type', from.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
      fs.createReadStream(from).pipe(res)
    })
  },
})

/** Libraries name their code pages in messages; people using Betterway OS do not need them. Licences are listed in /legal. */
const noCodeLinks = (): Plugin => ({
  name: 'betterway-no-code-links',
  apply: 'build',
  renderChunk: (code) =>
    /github\.(?:com|io)/.test(code)
      ? { code: code.replace(/https?:\/\/(?:(?:www\.)?github\.com|[\w-]+\.github\.io)\/[\w./#?=&%-]*/g, 'betterwaymortgages.ae'), map: null }
      : null,
})

/** Every outside part inside the pages needs its notice in /legal/notices.txt. See scripts/third-party-notices.mjs. */
const noticesListed = (): Plugin => ({
  name: 'betterway-notices-listed',
  apply: 'build',
  generateBundle(_options, bundle) {
    const listed = new Set<string>(JSON.parse(fs.readFileSync('scripts/third-party-packages.json', 'utf8')).web)
    for (const chunk of Object.values(bundle)) {
      if (chunk.type !== 'chunk') continue
      for (const [id, m] of Object.entries(chunk.modules)) {
        const name = m.renderedLength ? id.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1] : undefined
        if (name && !listed.has(name)) {
          listed.add(name)
          this.warn(`${name} has no third-party notice: add it to scripts/third-party-packages.json and run the notices script`)
        }
      }
    }
  },
})

export default defineConfig({
  plugins: [react(), tailwindcss(), ocrFiles(), noCodeLinks(), noticesListed()],
  root: '.',
  publicDir: 'public',
  resolve: {
    alias: { '@shared': path.resolve('src/shared'), '@': path.resolve('src/web') },
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return
          if (/recharts|d3-|victory/.test(id)) return 'charts'
          if (/motion|framer-motion/.test(id)) return 'motion'
          if (/lucide-react/.test(id)) return 'icons'
          if (/sip\.js/.test(id)) return 'sip'
          if (/leaflet/.test(id)) return 'leaflet'
          if (/pdf-lib|pdfjs-dist|mammoth|docx|read-excel-file|tesseract/.test(id)) return 'doc-engines'
          if (/react-dom|react-router|@tanstack|scheduler|\/react\//.test(id)) return 'vendor'
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.PORT ?? 8080}`,
        changeOrigin: false,
      },
    },
  },
})
