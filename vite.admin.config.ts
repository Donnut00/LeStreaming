import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  root: resolve(__dirname, 'src/admin'),
  plugins: [react()],
  build: { outDir: resolve(__dirname, 'out/admin'), emptyOutDir: true }
})
