import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-smoke-'));

try {
  const desktopRoot = path.resolve(import.meta.dirname, '..');
  const projectRoot = path.resolve(desktopRoot, '../..');
  let exitCode = await run(
    process.execPath,
    [path.join(projectRoot, 'scripts', 'dsh', 'ensure-runtime.mjs')],
    projectRoot,
  );
  if (exitCode === 0) {
    exitCode = await run(
      process.execPath,
      [path.join(projectRoot, 'scripts/search/ensure-runtime.mjs')],
      projectRoot,
    );
  }
  const forgeCli = createRequire(import.meta.url).resolve(
    '@electron-forge/cli/dist/electron-forge.js',
  );
  if (exitCode === 0) {
    exitCode = await run(process.execPath, [forgeCli, 'package'], desktopRoot);
  }

  if (exitCode === 0) {
    exitCode = await verifyMacOsSignature(desktopRoot);
  }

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

function resolvePackagedApplication(desktopRoot) {
  const buildArchitecture = process.env.npm_config_arch ?? process.arch;
  return path.join(
    desktopRoot,
    'out',
    `NarrativeOS-${process.platform}-${buildArchitecture}`,
    'NarrativeOS.app',
  );
}

async function verifyMacOsSignature(desktopRoot) {
  if (process.platform !== 'darwin') return 0;
  return run(
    '/usr/bin/codesign',
    ['--verify', '--deep', '--strict', resolvePackagedApplication(desktopRoot)],
    desktopRoot,
  );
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
