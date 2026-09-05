import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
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
    // node_modules URLs carry immutable browser caching even when prebundling is excluded.
    // Serve evolving workspace contracts as source so newly added exports refresh correctly.
    alias: [
      {
        find: /^@narrativeos\/contracts$/,
        replacement: fileURLToPath(
          new URL('../../packages/contracts/src/index.ts', import.meta.url),
        ),
      },
      {
        find: /^@narrativeos\/runtime-contracts$/,
        replacement: fileURLToPath(
          new URL('../../packages/runtime-contracts/src/index.ts', import.meta.url),
        ),
      },
    ],
    dedupe: ['react', 'react-dom'],
  },
  server: {
    host: 'localhost',
    port: 43123,
    strictPort: true,
  },
});
