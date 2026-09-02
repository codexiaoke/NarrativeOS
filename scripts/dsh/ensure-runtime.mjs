import { access } from 'node:fs/promises';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '../..');
const platform = process.platform === 'darwin' ? 'macos' : process.platform;
const artifactPrefix = `deepseek-harness-sdk-runtime-${platform}-${process.arch}`;
const runtimeRoot = path.join(
  projectRoot,
  'resources',
  'dsh',
  'bin',
  `${process.platform}-${process.arch}`,
);

if (!['macos', 'linux'].includes(platform) || !['arm64', 'x64'].includes(process.arch)) {
  throw new Error(`Unsupported DSH runtime target: ${process.platform}-${process.arch}`);
}

for (const artifact of [artifactPrefix, `${artifactPrefix}-rg`, `${artifactPrefix}-spawn-helper`]) {
  await access(path.join(runtimeRoot, artifact)).catch(() => {
    throw new Error(
      `DSH runtime is missing for ${process.platform}-${process.arch}. Run \`pnpm dsh:build\` first.`,
    );
  });
}

console.log(`DSH runtime ready: ${runtimeRoot}`);
