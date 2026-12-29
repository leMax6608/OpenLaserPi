import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Static UI files only. Do the work on the build host, never on a controller thread.
const precompress: Plugin = {
  name: 'precompress-web-assets',
  apply: 'build',
  writeBundle({ dir }, bundle) {
    if (!dir) return
    for (const name of Object.keys(bundle)) {
      if (!/^assets\/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8}\.(?:m?js|css)$/.test(name)) continue
      const path = join(dir, name)
      const source = readFileSync(path)
      if (source.length < 1024) continue
      const gzip = gzipSync(source, { level: 9 })
      // A host-specific OS flag would change archive checksums across builders.
      gzip[9] = 255
      if (gzip.length < source.length) writeFileSync(path + '.gz', gzip)
    }
  },
}

export default defineConfig({
  plugins: [react(), precompress],
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', ws: true },
      '/pdf-frame.html': { target: 'http://127.0.0.1:8787' },
    },
  },
  build: {
    target: 'es2022',
    manifest: 'bundle.json',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-runtime',
              test: /[/\\]node_modules[/\\](?:react|react-dom|scheduler)[/\\]/,
            },
          ],
        },
      },
    },
  },
})
