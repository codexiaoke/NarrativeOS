import { exportClient } from './clients/export-client.js';
import { runStdioBridge } from './mcp/stdio-bridge.js';
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createAccountStore, defaultProductRoot, runtimePaths } from '@narrativeos/adapters/files';
import { setup } from './commands/setup.js';
import { upgrade } from './commands/upgrade.js';
import { startInstance, stopInstance, runningState, readActive, adminRequest } from './runtime/instance.js';
import { ensureLoginAgent, loginAgentStatus, unloadLoginAgent } from './runtime/login-agent.js';
async function webUrl(root: string): Promise<string> {
  const state = await startInstance(root);
  if (await createAccountStore(runtimePaths(root).account).configured()) return state.address + '/';
  const result = await adminRequest(root, '/api/session/bootstrap', {}) as { code: string };
  return `${state.address}/#setup=${result.code}`;
}
async function openWeb(root: string, printOnly: boolean): Promise<void> {
  const url = await webUrl(root);
  if (printOnly) { console.log(url); return; }
  await new Promise<void>((resolve, reject) => {
    const child = spawn('open', [url], { stdio: 'ignore' });
    child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('浏览器未能打开，请使用 open --print-url。')));
  });
}
if (Number(process.versions.node.split('.')[0]) !== 24) { console.error('NarrativeOS 当前需要 Node.js 24。'); process.exit(1); }
try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { root: { type: 'string' }, package: { type: 'string' }, 'print-url': { type: 'boolean' }, stdio: { type: 'boolean' }, client: { type: 'string' }, output: { type: 'string' }, recover: { type: 'boolean' } } });
  const root = resolve(values.root ?? defaultProductRoot());
  const command = positionals[0] ?? 'help';
  switch (command) {
    case 'setup': {
      console.log(JSON.stringify(await setup(root, values.package), null, 2));
      if (process.stdout.isTTY) await openWeb(root, false);
      break;
    }
    case 'upgrade': console.log(JSON.stringify(await upgrade(root, values.package, values.recover), null, 2)); break;
    case 'start': {
      const state = await startInstance(root);
      await ensureLoginAgent(root);
      console.log(JSON.stringify(state, null, 2)); break;
    }
    case 'stop': {
      await unloadLoginAgent(root);
      console.log(JSON.stringify(await stopInstance(root), null, 2)); break;
    }
    case 'status': console.log(JSON.stringify({ running: (await runningState(root)) ?? null, autoStart: await loginAgentStatus(root), root }, null, 2)); break;
    case 'doctor': {
      const active = await readActive(root); const state = await runningState(root);
      console.log(JSON.stringify({ node: process.version, currentNode: process.execPath, installedNode: active.nodePath, version: active.version, service: state ? 'running' : 'not_running', config: runtimePaths(root).config, root }, null, 2)); break;
    }
    case 'connect': {
      if (!['codex', 'workbuddy'].includes(values.client ?? '')) throw new Error('使用 connect --client codex 或 workbuddy。');
      console.log(JSON.stringify(await exportClient(root, values.client as 'codex' | 'workbuddy', values.output), null, 2)); break;
    }
    case 'mcp': {
      if (!values.stdio || !['codex', 'workbuddy'].includes(values.client ?? '')) throw new Error('使用 mcp --stdio --client codex 或 workbuddy。');
      await runStdioBridge(root, values.client as 'codex' | 'workbuddy'); break;
    }
    case 'open': await openWeb(root, !!values['print-url']); break;
    default: console.log('NarrativeOS：setup | upgrade [--recover] | start | stop | status | doctor | open | connect --client codex|workbuddy | mcp --stdio --client codex\n可用 --root 指定独立实例目录；本地安装使用 setup --package <tgz>，从新版发行包执行 upgrade --package <tgz>。'); if (command !== 'help') process.exitCode = 1;
  }
} catch (error) { console.error(error instanceof Error ? error.message : '操作失败，请运行 doctor。'); process.exitCode = 1; }
