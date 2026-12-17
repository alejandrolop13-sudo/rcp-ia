import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import mp from './node_modules/@mediapipe/tasks-vision/package.json' with { type: 'json' };
import pkg from './package.json' with { type: 'json' };

// HTTPS=1 activa un certificado local para abrir la app desde el móvil en la misma red Wi‑Fi
// (la cámara del navegador solo funciona en HTTPS o en localhost).
export default defineConfig({
  // VITE_BASE=/rcp-ia/ para publicarla en GitHub Pages
  base: process.env.VITE_BASE ?? '/',
  // VITE_STANDALONE=1 genera un único index.html que se abre con doble clic (sin servidor)
  plugins: [react(), ...(process.env.HTTPS ? [basicSsl()] : []), ...(process.env.VITE_STANDALONE ? [viteSingleFile()] : [])],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __MEDIAPIPE_VERSION__: JSON.stringify(mp.version) },
  ...(process.env.VITE_STANDALONE ? { publicDir: false, build: { outDir: 'dist-standalone' } } : {}),
  server: {
    host: true,
    proxy: { '/api': 'http://localhost:8787' },
  },
});
