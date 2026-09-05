import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: {
    // Workspace source changes must not reuse an optimized dependency with stale exports.
    exclude: [
      '@narrativeos/contracts',
      '@narrativeos/dsh-webui',
      '@narrativeos/runtime-contracts',
      '@narrativeos/ui',
    ],
    include: ['anser', 'debug'],
  },
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  server: {
    host: 'localhost',
    port: 43123,
    strictPort: true,
  },
});
