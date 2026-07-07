import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/extract-airdna':    'http://localhost:5050',
      '/generate-description': 'http://localhost:5050',
      '/geocode':           'http://localhost:5050',
      '/market-research':   'http://localhost:5050',
      '/recommendations':   'http://localhost:5050',
      '/calculate':         'http://localhost:5050',
    },
  },
  build: { outDir: 'dist', emptyOutDir: false },
})
