import lockfile from 'proper-lockfile';
import { createHash, randomUUID } from 'node:crypto';
import { BusinessError } from '@narrativeos/contracts/common';
import type { ConfigurationStore } from '@narrativeos/core/ports';
import { constants } from 'node:fs';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Value } from '@narrativeos/contracts/common';
import { ApplicationConfigSchema, defaultApplicationConfig, type ApplicationConfig } from '@narrativeos/contracts/configuration';

export function applicationConfigPath(): string {
  if (process.env.NARRATIVEOS_CONFIG) return resolve(process.env.NARRATIVEOS_CONFIG);
  const base = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : process.platform === 'win32' ? process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
    : process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config');
  return join(base, 'NarrativeOSService', 'config', 'config.json');
}

export class ConfigurationError extends BusinessError {
  constructor(message: string) { super({ code: 'INVALID_INPUT', message, retryable: false }); this.name = 'ConfigurationError'; }
}

export async function ensureApplicationConfig(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  let file;
  try { file = await open(path, 'wx', 0o600); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') return; throw error; }
  try { await file.writeFile(JSON.stringify(defaultApplicationConfig(), null, 2) + '\n'); await file.sync(); }
  finally { await file.close(); }
}

export async function readApplicationConfig(path: string): Promise<ApplicationConfig> {
  // Do not include raw JSON, schema values, or parser exceptions in diagnostics.
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => {
    throw new ConfigurationError('无法读取应用配置 config.json，请检查文件位置和访问权限。');
  });
  let text: string;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 64 * 1024) throw new ConfigurationError('应用配置必须是小于 64 KB 的普通 JSON 文件。');
    if (process.platform !== 'win32' && (stat.mode & 0o077) !== 0) throw new ConfigurationError('应用配置包含凭证，请将 config.json 权限设置为 600。');
    text = await file.readFile('utf8');
  } finally { await file.close(); }
  let parsed: unknown;
  try { parsed = JSON.parse(text); }
  catch { throw new ConfigurationError('应用配置不是有效 JSON，请检查逗号、引号和括号。'); }
  // Version 1 is accepted only to drop the retired service configuration.
  // Do not validate, expose, or use its former credential and provider settings.
  if (parsed && typeof parsed === 'object' && 'schemaVersion' in parsed && parsed.schemaVersion === 1) {
    const { jev: _retired, ...legacy } = parsed as Record<string, unknown>;
    parsed = { ...legacy, schemaVersion: 2 };
  }
  if (!Value.Check(ApplicationConfigSchema, parsed)) throw new ConfigurationError('应用配置字段、类型或版本不正确，请对照 config.example.json 检查。');
  for (const address of [parsed.comfyui?.apiUrl, ...(parsed.comfyui?.servers ?? []).map(row => row.apiUrl)].filter(Boolean)) {
    try {
      const url = new URL(address!);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
    } catch { throw new ConfigurationError('comfyui.apiUrl 必须是有效的 HTTP 或 HTTPS 服务地址，不能包含凭证或查询参数。'); }
  }
  return parsed;
}

export function createConfigurationStore(path: string): ConfigurationStore {
  const snapshot = async () => {
    const config = await readApplicationConfig(path);
    return { config, revision: fingerprint(config) };
  };
  return {
    read: snapshot,
    async replace(expectedRevision, config) {
      if (!Value.Check(ApplicationConfigSchema, config)) throw new ConfigurationError('应用配置字段不正确。');
      const release = await lockfile.lock(path, { stale: 30000, update: 5000, retries: { retries: 20, minTimeout: 50, maxTimeout: 250 } });
      const temporary = join(dirname(path), `.config-${randomUUID()}.tmp`);
      try {
        const current = await snapshot();
        if (current.revision !== expectedRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '配置已被其他窗口修改，请刷新后再保存。', currentRevision: current.revision, retryable: false });
        const file = await open(temporary, 'wx', 0o600);
        try { await file.writeFile(JSON.stringify(config, null, 2) + '\n'); await file.sync(); } finally { await file.close(); }
        // Apply exactly the same URL and file validation as startup before replacing the valid file.
        await readApplicationConfig(temporary);
        await rename(temporary, path);
        const directory = await open(dirname(path), constants.O_RDONLY);
        try { await directory.sync(); } finally { await directory.close(); }
        return snapshot();
      } finally { await unlink(temporary).catch(() => {}); await release(); }
    },
  };
}
function fingerprint(config: ApplicationConfig): string { return createHash('sha256').update(JSON.stringify(config)).digest('hex'); }
