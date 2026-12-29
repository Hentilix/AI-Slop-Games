import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5175,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
