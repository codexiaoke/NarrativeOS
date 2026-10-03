import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFile, chmod } from 'node:fs/promises';
import { dirname, join } from 'node:path';
export async function installRenderer(packageDirectory: string) {
  const manifestPath = join(packageDirectory, 'package.json'), require = createRequire(manifestPath);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { dependencies: Record<string, string> };
  const staticManifest = require.resolve('ffmpeg-static/package.json');
  const installed = JSON.parse(await readFile(staticManifest, 'utf8')) as { version: string };
  if (installed.version !== manifest.dependencies['ffmpeg-static']) throw new Error('渲染工具与发行包固定版本不符，未激活。');
  // Other dependency scripts remain disabled. Only the exact registry-pinned FFmpeg downloader runs.
  const env = { ...process.env };
  for (const key of ['FFMPEG_BIN', 'FFMPEG_BINARY_RELEASE', 'FFMPEG_BINARIES_URL']) delete env[key];
  console.log('正在准备固定版本的成片渲染工具；使用系统代理时沿用现有代理设置。');
  await run(process.execPath, [join(dirname(staticManifest), 'install.js')], env, 180_000);
  const binary = join(dirname(staticManifest), 'ffmpeg'), probe = require('@ffprobe-installer/ffprobe') as { path: string };
  await chmod(binary, 0o755); await chmod(probe.path, 0o755);
  await run(binary, ['-version'], env, 10_000, false); await run(probe.path, ['-version'], env, 10_000, false);
}
async function run(binary: string, args: string[], env: NodeJS.ProcessEnv, timeout: number, visible = true) {
  return new Promise<void>((done, reject) => {
    const child = spawn(binary, args, { env, stdio: visible ? ['ignore', 'inherit', 'inherit'] : 'ignore' });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout); timer.unref();
    child.once('error', () => { clearTimeout(timer); reject(new Error('渲染工具无法安装或执行；原版本和数据保持可用。')); });
    child.once('close', code => { clearTimeout(timer); if (code === 0) done(); else reject(new Error('渲染工具准备失败；请检查网络代理和下载权限后重试。新版本尚未激活，原数据保留。')); });
  });
}
