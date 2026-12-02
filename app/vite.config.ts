import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const localA = path.resolve(__dirname, 'src/generated/deploy.local.json')
const localB = path.resolve(__dirname, 'src/generated/deploy.json')
const demo = path.resolve(__dirname, 'src/demo/deploy.json')
const local = fs.existsSync(localA) ? localA : fs.existsSync(localB) ? localB : ''
// Public / Vercel builds are always the labelled demo. A local fork build sets VITE_DEMO=0.
const useDemo = process.env.VITE_DEMO === '1' || process.env.VITE_DEMO !== '0' || !local

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify(useDemo ? '1' : '0') },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@/demo/deploy.json': useDemo || !local ? demo : local,
    },
  },
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
})
