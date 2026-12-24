import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

// ffmpeg-static reads lowercase proxy variables; npm and macOS use other sources.
export function rendererProxyEnvironment(input: NodeJS.ProcessEnv, systemProxy?: string): NodeJS.ProcessEnv {
  const env = { ...input }, explicit = input.https_proxy || input.HTTPS_PROXY || input.http_proxy || input.HTTP_PROXY;
  if (explicit) { env.https_proxy = explicit; return env; }
  if (!systemProxy) return env;
  const field = (name: string) => new RegExp(`^\\s*${name}\\s*:\\s*(.*?)\\s*$`, 'm').exec(systemProxy)?.[1];
  const kind = field('HTTPSEnable') === '1' ? 'HTTPS' : field('HTTPEnable') === '1' ? 'HTTP' : undefined;
  if (!kind) return env;
  const server = field(`${kind}Proxy`), port = Number(field(`${kind}Port`));
  if (!server || /[\s/@]/.test(server) || !Number.isInteger(port) || port < 1 || port > 65535) return env;
  try {
    const host = server.includes(':') && !server.startsWith('[') ? `[${server}]` : server;
    env.https_proxy = new URL(`http://${host}:${port}`).origin;
  } catch { /* An unsupported system proxy is not rewritten or executed. */ }
  return env;
}
export async function readSystemProxy(): Promise<string | undefined> {
  if (process.platform !== 'darwin') return undefined;
  try { return (await promisify(execFile)('/usr/sbin/scutil', ['--proxy'], { timeout: 3000 })).stdout; } catch { return undefined; }
}
