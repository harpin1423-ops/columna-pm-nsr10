import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? './' : '/',
  plugins: [react()],
  server: {
    cors: true,
  },
  preview: {
    cors: true,
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    include: ['canvaskit-wasm'],
  },
  build: {
    target: 'es2022',
  },
}));
