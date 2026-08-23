import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-smoke-'));

try {
  const desktopRoot = path.resolve(import.meta.dirname, '..');
  const forgeCli = path.join(
    desktopRoot,
    'node_modules',
    '@electron-forge',
    'cli',
    'dist',
    'electron-forge.js',
  );
  let exitCode = await run(process.execPath, [forgeCli, 'package'], desktopRoot);

  if (exitCode === 0) {
    exitCode = await run(resolvePackagedExecutable(desktopRoot), [], desktopRoot, {
      NARRATIVEOS_SMOKE_TEST: '1',
      NARRATIVEOS_SMOKE_WORKSPACE_ROOT: workspaceRoot,
    });
  }

  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
} finally {
  await rm(workspaceRoot, { force: true, recursive: true });
}

function resolvePackagedExecutable(desktopRoot) {
  const buildArchitecture = process.env.npm_config_arch ?? process.arch;
  const platformDirectory = `NarrativeOS-${process.platform}-${buildArchitecture}`;

  if (process.platform === 'darwin') {
    return path.join(
      desktopRoot,
      'out',
      platformDirectory,
      'NarrativeOS.app',
      'Contents',
      'MacOS',
      'NarrativeOS',
    );
  }

  return path.join(
    desktopRoot,
    'out',
    platformDirectory,
    process.platform === 'win32' ? 'NarrativeOS.exe' : 'NarrativeOS',
  );
}

function run(executable, arguments_, cwd, extraEnvironment = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, arguments_, {
      cwd,
      env: { ...process.env, ...extraEnvironment },
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}
