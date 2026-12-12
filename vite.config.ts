import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { imageModule, manifestPath } from './build/catalog-images.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'verified-variant-images',
    resolveId(id) {
      if (id === 'virtual:gfh-variant-images') return '\0' + id
    },
    load(id) {
      if (id !== '\0virtual:gfh-variant-images') return
      const manifest = resolve(manifestPath)
      this.addWatchFile(manifest)
      return imageModule(JSON.parse(readFileSync(manifest, 'utf8')), process.cwd())
    },
  }],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
            },
            {
              name: 'vendor-supabase',
              test: /node_modules[\\/]@supabase[\\/]/,
            },
            {
              name: 'vendor-excel',
              test: /node_modules[\\/](write-excel-file|fflate)[\\/]/,
            },
          ],
        },
      },
    },
  },
})
