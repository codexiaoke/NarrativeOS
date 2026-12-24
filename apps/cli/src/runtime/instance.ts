import { open, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';
import { runtimePaths, readPrivateJson, acquireRuntimeLock } from '@narrativeos/adapters/files';
import { ActiveReleaseSchema, IdentitySchema, ServiceStateSchema, type ActiveRelease, type ServiceState } from '@narrativeos/contracts/runtime';
export async function readActive(root: string) { return readPrivateJson(runtimePaths(root).active, ActiveReleaseSchema); }
export async function runningState(root: string): Promise<ServiceState | undefined> {
  const paths = runtimePaths(root);
  let state: ServiceState;
  try { state = await readPrivateJson(paths.state, ServiceStateSchema); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  const identity = await readPrivateJson(paths.identity, IdentitySchema);
  if (state.instanceId !== identity.instanceId) throw new Error('运行记录不属于此实例。');
  const url = new URL(state.address);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.pathname !== '/') throw new Error('运行地址不是受支持的本机地址。');
  try {
    const response = await fetch(new URL('/health', url), { headers: { authorization: `Bearer ${identity.adminToken}` }, signal: AbortSignal.timeout(1500), redirect: 'error' });
    if (!response.ok) return absentOrUnhealthy(state);
    const health = await response.json() as { instanceId?: string; pid?: number; version?: string };
    return health.instanceId === identity.instanceId && health.pid === state.pid && health.version === state.version ? state : absentOrUnhealthy(state);
  } catch { return absentOrUnhealthy(state); }
}
export async function startInstance(root: string, release?: ActiveRelease): Promise<ServiceState> {
  const paths = runtimePaths(root);
  const unlock = await acquireRuntimeLock(join(paths.run, 'start'));
  try {
    try { await access(paths.upgrade); throw new Error('上次更新尚未完成，请使用发行包运行 upgrade --recover。'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    return await startInstanceLocked(root, release);
  } finally { await unlock(); }
}
// Internal lifecycle entry: caller already owns the start lock (upgrade/recovery).
export async function startInstanceLocked(root: string, release?: ActiveRelease): Promise<ServiceState> {
  const paths = runtimePaths(root);
  try { await access(paths.restore); throw new Error('上次恢复尚未完成，请运行 restore --recover。'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const running = await runningState(root);
  if (running) return running;
  const active = release ?? await readActive(root);
  await access(active.nodePath); await access(join(active.packageDirectory, 'dist', 'server.mjs'));
  const log = await open(join(paths.logs, 'server.log'), 'a', 0o600);
  try {
    const child = spawn(active.nodePath, [join(active.packageDirectory, 'dist', 'server.mjs'), '--root', root], { detached: true, stdio: ['ignore', log.fd, log.fd], cwd: root, env: { ...process.env, NARRATIVEOS_CONFIG: paths.config } });
    let launchError = false; child.once('error', () => { launchError = true; }); child.unref();
    for (let i = 0; i < 225; i++) {
      if (launchError || child.exitCode !== null) throw new Error('服务启动失败，请查看本机 logs/server.log。');
      await sleep(200);
      const state = await runningState(root);
      if (state) {
        if (state.version !== active.version) throw new Error('已有另一程序版本占用实例，请先停止再操作。');
        return state;
      }
    }
    throw new Error('服务未能及时启动。请查看本机日志；不要重复创建实例。');
  } finally { await log.close(); }
}
export async function adminRequest(root: string, path: string, body: unknown): Promise<unknown> {
  const state = await runningState(root);
  if (!state) throw new Error('服务尚未运行，请先执行 start。');
  const identity = await readPrivateJson(runtimePaths(root).identity, IdentitySchema);
  const response = await fetch(state.address + path, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), headers: { authorization: `Bearer ${identity.adminToken}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`服务未能完成管理请求（${response.status}）。`);
  return response.json();
}
export async function stopInstance(root: string) {
  const state = await runningState(root);
  if (!state) return { stopped: true, alreadyStopped: true };
  await adminRequest(root, '/api/admin/stop', {});
  for (let i = 0; i < 75; i++) { await sleep(200); try { if (!await runningState(root)) return { stopped: true, alreadyStopped: false }; } catch { /* Health may close before the process releases its state file. */ } }
  throw new Error('服务仍在停止中，请稍后运行 status；未强制终止进程。');
}

function absentOrUnhealthy(state: ServiceState): undefined {
  try { process.kill(state.pid, 0); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') return undefined; }
  throw new Error('运行记录中的进程仍存在，但身份健康检查失败；未重复启动或终止该进程，请检查日志。');
}
