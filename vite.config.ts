import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    // 796 match files + grids are served as static assets from public/;
    // nothing here needs bundling beyond the app shell.
    chunkSizeWarningLimit: 900,
  },
})
