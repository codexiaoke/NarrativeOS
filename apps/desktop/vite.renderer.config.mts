import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const webuiRoot = new URL('../../packages/dsh-webui/', import.meta.url);
const webuiPackage = JSON.parse(readFileSync(new URL('package.json', webuiRoot), 'utf8')) as {
  exports: Record<string, string>;
};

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
    // Serve workspace contracts and UI as source so edits refresh without stale browser caches.
    alias: [
      ...Object.entries(webuiPackage.exports).map(([subpath, source]) => ({
        find: new RegExp(`^@narrativeos/dsh-webui${subpath.slice(1)}$`),
        replacement: fileURLToPath(new URL(source, webuiRoot)),
      })),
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
