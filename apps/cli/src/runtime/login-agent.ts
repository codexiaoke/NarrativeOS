import { spawn } from 'node:child_process';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const label = 'ai.narrativeos.service';
const serviceTarget = () => `gui/${process.getuid?.() ?? 0}/${label}`;
const domainTarget = () => `gui/${process.getuid?.() ?? 0}`;
const plistPath = () => join(homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
export function usesLoginAgent(root: string): boolean {
  return process.platform === 'darwin' && !process.env.NARRATIVEOS_HOME && resolve(root) === join(homedir(), 'Library', 'Application Support', 'NarrativeOSService');
}
const xml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
export function loginAgentPlist(nodePath: string, launcher: string, logPath: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>${label}</string>\n<key>ProgramArguments</key><array><string>${xml(nodePath)}</string><string>${xml(launcher)}</string><string>start</string></array>\n<key>RunAtLoad</key><true/>\n<key>StartInterval</key><integer>60</integer>\n<key>StandardOutPath</key><string>${xml(logPath)}</string>\n<key>StandardErrorPath</key><string>${xml(logPath)}</string>\n</dict></plist>\n`;
}
async function launchctl(args: string[]): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/launchctl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', data => { output += String(data); });
    child.stderr.on('data', data => { output += String(data); });
    child.once('error', reject);
    child.once('exit', code => resolve({ ok: code === 0, output }));
  });
}
async function loaded(): Promise<boolean> { return (await launchctl(['print', serviceTarget()])).ok; }
export async function installLoginAgent(root: string, nodePath: string, launcher: string, logPath: string): Promise<boolean> {
  if (!usesLoginAgent(root)) return false;
  const path = plistPath();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, loginAgentPlist(nodePath, launcher, logPath), { mode: 0o600 });
  await chmod(path, 0o600);
  if (await loaded()) {
    const stopped = await launchctl(['bootout', serviceTarget()]);
    if (!stopped.ok) throw new Error('无法更新开机启动服务，请检查 launchctl 状态。');
  }
  const started = await launchctl(['bootstrap', domainTarget(), path]);
  if (!started.ok) throw new Error(`无法启用开机启动服务：${started.output.trim() || 'launchctl bootstrap 失败'}`);
  return true;
}
export async function ensureLoginAgent(root: string): Promise<void> {
  if (!usesLoginAgent(root) || await loaded()) return;
  const started = await launchctl(['bootstrap', domainTarget(), plistPath()]);
  if (!started.ok) throw new Error('无法重新启用开机启动服务，请运行 doctor 检查。');
}
export async function unloadLoginAgent(root: string): Promise<void> {
  if (!usesLoginAgent(root) || !await loaded()) return;
  const stopped = await launchctl(['bootout', serviceTarget()]);
  if (!stopped.ok) throw new Error('无法停止开机启动服务，请运行 doctor 检查。');
}
export async function loginAgentStatus(root: string): Promise<'not_applicable' | 'enabled' | 'not_loaded'> {
  if (!usesLoginAgent(root)) return 'not_applicable';
  return await loaded() ? 'enabled' : 'not_loaded';
}
