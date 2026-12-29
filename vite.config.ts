import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = fileURLToPath(new URL('.', import.meta.url));

// Served by GitHub Pages at https://uinmgmapp.github.io/uinmgm-backend/. App Backend keeps its own sign-in
// (a separate session store), apart from Workplace and the platforms.
export default defineConfig({
  root: resolve(__dirname, 'src'),
  base: '/uinmgm-backend/',
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    assetsDir: 'static',
  },
});
