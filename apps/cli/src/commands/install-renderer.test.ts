import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, chmod, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installRenderer } from './install-renderer.js';

test('更新时同版本已安装渲染器可离线复用，版本变化仍要求安装固定新版', async t => {
  const root = await mkdtemp(join(tmpdir(), 'renderer-upgrade-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  async function fixture(name: string, version: string, hasBinary: boolean) {
    const directory = join(root, name), ffmpeg = join(directory, 'node_modules', 'ffmpeg-static'), probe = join(directory, 'node_modules', '@ffprobe-installer', 'ffprobe');
    await mkdir(ffmpeg, { recursive: true }); await mkdir(probe, { recursive: true });
    await writeFile(join(directory, 'package.json'), JSON.stringify({ dependencies: { 'ffmpeg-static': version } }));
    await writeFile(join(ffmpeg, 'package.json'), JSON.stringify({ name: 'ffmpeg-static', version, main: 'index.js' }));
    await writeFile(join(ffmpeg, 'index.js'), "module.exports = require('path').join(__dirname, 'ffmpeg');");
    await writeFile(join(ffmpeg, 'install.js'), "if (!require('fs').existsSync(require('path').join(__dirname, 'ffmpeg'))) process.exit(1);");
    await writeFile(join(probe, 'package.json'), JSON.stringify({ main: 'index.js' }));
    await writeFile(join(probe, 'index.js'), "module.exports = {path:require('path').join(__dirname, 'ffprobe')};");
    const executable = '#!/bin/sh\nexit 0\n';
    await writeFile(join(probe, 'ffprobe'), executable); await chmod(join(probe, 'ffprobe'), 0o755);
    if (hasBinary) { await writeFile(join(ffmpeg, 'ffmpeg'), executable); await chmod(join(ffmpeg, 'ffmpeg'), 0o755); }
    return directory;
  }
  const previous = await fixture('previous', '2.5.1', true), next = await fixture('next', '2.5.1', false);
  await installRenderer(next, previous);
  assert.deepEqual(await readFile(join(next, 'node_modules/ffmpeg-static/ffmpeg')), await readFile(join(previous, 'node_modules/ffmpeg-static/ffmpeg')));
  const changed = await fixture('changed', '2.6.0', false);
  await assert.rejects(installRenderer(changed, previous), /渲染工具准备失败/);
  await assert.rejects(readFile(join(changed, 'node_modules/ffmpeg-static/ffmpeg')), { code: 'ENOENT' });
});
