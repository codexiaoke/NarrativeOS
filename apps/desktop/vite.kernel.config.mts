import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { defineConfig } from 'vite';

const buildArchitecture = process.env.npm_config_arch ?? process.arch;
const bindingNames =
  process.platform === 'linux'
    ? [`linux-${buildArchitecture}.node`, `linuxmusl-${buildArchitecture}.node`]
    : [`${process.platform}-${buildArchitecture}.node`];

export default defineConfig({
  plugins: [
    {
      apply: 'build',
      closeBundle: async () => {
        const sourceDirectory = path.resolve(
          import.meta.dirname,
          '../../node_modules/better-sqlite3/prebuilds',
        );
        const targetDirectory = path.resolve(import.meta.dirname, '.vite/prebuilds');
        await rm(targetDirectory, { force: true, recursive: true });
        await mkdir(targetDirectory, { recursive: true });

        await Promise.all(
          bindingNames.map((bindingName) =>
            copyFile(
              path.join(sourceDirectory, bindingName),
              path.join(targetDirectory, bindingName),
            ),
          ),
        );
      },
      name: 'narrativeos-copy-sqlite-binding',
    },
  ],
});
