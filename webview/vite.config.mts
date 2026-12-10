import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

// Production: a single ES module + CSS file loaded by the extension's webview HTML.
// Dev (`npm run dev:webview`): webview/index.html with a mocked VS Code API for browser testing.
export default defineConfig(({ command }) => ({
  root,
  plugins: [react()],
  define: command === 'build' ? { 'process.env.NODE_ENV': '"production"' } : {},
  build: {
    outDir: resolve(root, '../dist/webview'),
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 4000,
    lib: {
      entry: resolve(root, 'src/main.tsx'),
      formats: ['es'],
      fileName: () => 'main.js',
      cssFileName: 'main',
    },
    rollupOptions: {
      output: { assetFileNames: 'main[extname]' },
    },
  },
  server: { fs: { allow: [resolve(root, '..')] } },
}));
