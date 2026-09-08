import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { MediaGenerationConnection } from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

const START_TIMEOUT_MS = 20_000;

export type ComfyApiProxyManagerErrorCode =
  | 'INVALID_LOCAL_ENDPOINT'
  | 'PROXY_NOT_INSTALLED'
  | 'PROXY_START_FAILED'
  | 'PROXY_UPSTREAM_MISMATCH';

export class ComfyApiProxyManagerError extends Error {
  public constructor(public readonly code: ComfyApiProxyManagerErrorCode) {
    super(code);
    this.name = 'ComfyApiProxyManagerError';
  }
}

export class ComfyApiProxyManager {
  readonly #children = new Map<string, ChildProcess>();

  public constructor(
    private readonly stateRoot: string,
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly binary = process.env.NARRATIVEOS_COMFY_API_PROXY_PATH ?? 'comfy-api-proxy',
  ) {}

  public async ensureLocalProxy(connection: MediaGenerationConnection): Promise<void> {
    const address = new URL(connection.proxyUrl);
    const localProxy =
      address.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname);
    if (connection.deploymentMode !== 'local' && !localProxy) return;
    const proxy = assertLoopbackHttp(connection.proxyUrl);
    if (await this.#healthy(connection.proxyUrl, connection.baseUrl)) return;
    const existing = this.#children.get(connection.id);
    if (existing !== undefined && existing.exitCode === null) {
      await new Promise<void>((resolve) => {
        existing.once('exit', () => resolve());
        existing.kill('SIGTERM');
      });
    }
    if (await this.#healthy(connection.proxyUrl))
      throw new ComfyApiProxyManagerError('PROXY_UPSTREAM_MISMATCH');
    const stateDirectory = path.join(this.stateRoot, connection.id);
    await mkdir(stateDirectory, { mode: 0o700, recursive: true });
    const child = spawn(
      this.binary,
      [
        '--comfyui',
        connection.baseUrl,
        '--host',
        proxy.hostname,
        '--port',
        proxy.port,
        '--state-dir',
        stateDirectory,
      ],
      { stdio: 'ignore' },
    );
    this.#children.set(connection.id, child);
    child.once('exit', (code) => {
      this.#children.delete(connection.id);
      this.logger.info('desktop.comfyui-proxy-exited', {
        code: code ?? 'signal',
        connectionId: connection.id,
      });
    });
    await this.#waitUntilHealthy(connection.proxyUrl, child, connection.baseUrl);
  }

  public dispose(): void {
    for (const child of this.#children.values()) {
      if (child.exitCode === null) child.kill('SIGTERM');
    }
    this.#children.clear();
  }

  async #waitUntilHealthy(url: string, child: ChildProcess, upstream: string): Promise<void> {
    const startedAt = Date.now();
    let spawnError: NodeJS.ErrnoException | undefined;
    child.once('error', (error: NodeJS.ErrnoException) => {
      spawnError = error;
    });
    while (Date.now() - startedAt < START_TIMEOUT_MS) {
      if (spawnError?.code === 'ENOENT') {
        throw new ComfyApiProxyManagerError('PROXY_NOT_INSTALLED');
      }
      if (spawnError !== undefined || child.exitCode !== null) {
        throw new ComfyApiProxyManagerError('PROXY_START_FAILED');
      }
      if (await this.#healthy(url, upstream)) return;
      await pause(250);
    }
    child.kill('SIGTERM');
    throw new ComfyApiProxyManagerError('PROXY_START_FAILED');
  }

  async #healthy(baseUrl: string, upstream?: string): Promise<boolean> {
    try {
      const response = await this.fetchImpl(`${baseUrl}/api/v2/health`, {
        signal: AbortSignal.timeout(1_000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return false;
      }
      if (upstream === undefined) {
        await response.body?.cancel();
        return true;
      }
      const health = (await response.json()) as { upstream?: string };
      return health.upstream?.replace(/\/$/u, '') === upstream.replace(/\/$/u, '');
    } catch {
      return false;
    }
  }
}

function assertLoopbackHttp(value: string): { readonly hostname: string; readonly port: string } {
  const url = new URL(value);
  const loopback = ['127.0.0.1', '::1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'http:' || !loopback || url.port === '') {
    throw new ComfyApiProxyManagerError('INVALID_LOCAL_ENDPOINT');
  }
  return { hostname: url.hostname === '::1' ? '127.0.0.1' : url.hostname, port: url.port };
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
