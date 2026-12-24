import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { defaultProductRoot } from '@narrativeos/adapters/files';
import { serveLocalDevelopment } from './local-development.js';

const { values } = parseArgs({ options: { root: { type: 'string' } } });
let watcher: ChildProcess | undefined;
let closing = false;
const { app, address, backupPath, root } = await serveLocalDevelopment(values.root ?? defaultProductRoot(), async () => {
  closing = true;
  if (watcher?.pid && watcher.exitCode === null) {
    const child = watcher;
    const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
    if (process.platform === 'win32') child.kill('SIGTERM');
    else { try { process.kill(-watcher.pid, 'SIGTERM'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; } }
    await exited;
  }
});
console.log(`NarrativeOS 开发服务：${address}/`);
console.log(`沿用本机数据：${root}`);
console.log(`启动前数据库备份：${backupPath}`);
console.log('网页修改将自动重新构建，完成后刷新浏览器；后端修改请重启此命令。');

// Keep the existing same-origin authentication and CSP; watch the static build instead
// of introducing a second origin or exposing a Vite server to authenticated API traffic.
watcher = spawn('pnpm', ['--filter', '@narrativeos/web', 'exec', 'vite', 'build', '--watch', '--emptyOutDir', 'false'], {
  cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'inherit',
  detached: process.platform !== 'win32',
});
watcher.once('error', error => { console.error('网页构建监听启动失败：', error.message); process.exitCode = 1; void app.close(); });
watcher.once('exit', () => { if (!closing) { console.error('网页构建监听已退出，开发服务停止。'); process.exitCode = 1; void app.close(); } });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
