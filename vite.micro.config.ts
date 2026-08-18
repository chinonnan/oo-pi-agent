import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import qiankun from 'vite-plugin-qiankun-lite'

export default defineConfig(({ command }) => ({
  root: fileURLToPath(new URL('./micro-app', import.meta.url)),
  base: command === 'build' ? '/pi-agent/micro-app/' : '/',
  plugins: [react(), qiankun({ name: 'pi-agent-demo', sandbox: true })],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    copyPublicDir: false,
    emptyOutDir: true,
    outDir: fileURLToPath(new URL('./public/micro-app', import.meta.url)),
  },
  server: {
    cors: true,
    fs: {
      allow: [fileURLToPath(new URL('.', import.meta.url))],
    },
    port: 3001,
    proxy: {
      '/pi-agent': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
}))
