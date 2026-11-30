import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // VITE_* değişkenleri kökteki .env'den okunur.
  envDir: '../../',
  // Ağır bağımlılıklar sunucu açılırken önceden işlenir; çalışma anında keşfedilip sayfayı
  // yeniden yüklemesinler (soğuk CI'da e2e'yi bozuyordu)
  optimizeDeps: {
    include: [
      '@cde/viewer3d > three',
      '@cde/viewer3d > @thatopen/components',
      '@cde/viewer3d > @thatopen/components-front',
      '@thatopen/fragments',
      '@cde/viewer3d > camera-controls',
      '@cde/viewer3d > web-ifc',
      '@cde/viewer2d > pdfjs-dist',
    ],
  },
  server: {
    // Docker'daki Caddy'nin erişebilmesi için tüm arayüzlerde dinle.
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY ?? 'http://localhost:3000',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
