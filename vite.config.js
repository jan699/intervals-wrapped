import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      '/api/intervals': {
        target: 'https://intervals.icu',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/intervals/, '/api/v1'),
      },
    },
  },
});
