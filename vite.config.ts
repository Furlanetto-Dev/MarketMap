import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { z } from 'zod'

const devEnv = z.object({
  PORT: z.coerce.number().int().positive().default(8811),
})

export default defineConfig(({ mode }) => {
  const { PORT } = devEnv.parse(loadEnv(mode, process.cwd(), ''))
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5200,
      strictPort: true,
      proxy: { '/api': `http://localhost:${PORT}` },
    },
  }
})
