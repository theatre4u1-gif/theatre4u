import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'
import { holidayPage } from './vite-holiday-page.js'

export default defineConfig({
  plugins: [react(), holidayPage()],
  root: 'src',
  publicDir: 'public',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'src/index.html'),
        artstracker: resolve(__dirname, 'src/home-artstracker.html'),
        bintrove: resolve(__dirname, 'src/home-bintrove.html'),
        share: resolve(__dirname, 'src/share.html'),
      },
    },
  },
})
