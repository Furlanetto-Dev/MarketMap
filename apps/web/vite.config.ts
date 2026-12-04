import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { z } from 'zod'

const devEnv = z.object({
  PORT: z.coerce.number().int().positive().default(8811),
})

const BUILD_TIMESTAMP_LENGTH = 16
const REPO_ROOT = resolve(import.meta.dirname, '../..')

export default defineConfig(({ mode }) => {
  const { PORT } = devEnv.parse(loadEnv(mode, REPO_ROOT, ''))
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': resolve(import.meta.dirname, 'src'),
      },
    },
    define: { __APP_BUILD__: JSON.stringify(new Date().toISOString().slice(0, BUILD_TIMESTAMP_LENGTH)) },
    build: {
      outDir: resolve(REPO_ROOT, 'dist'),
      emptyOutDir: true,
    },
    server: {
      port: 5200,
      strictPort: true,
      proxy: { '/api': `http://localhost:${PORT}` },
    },
  }
})
