import os from 'node:os';
import path from 'node:path';

import type { MediaGenerationConnection } from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import { describe, expect, it, vi } from 'vitest';

import { ComfyApiProxyManager, ComfyApiProxyManagerError } from './comfy-api-proxy-manager';

describe('ComfyApiProxyManager', () => {
  it('reuses an already healthy loopback proxy', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ status: 'healthy', upstream: 'http://192.168.1.100:8288' }),
    );
    const manager = new ComfyApiProxyManager(
      path.join(os.tmpdir(), 'narrativeos-comfy-test'),
      logger(),
      fetchImpl as unknown as typeof fetch,
    );

    await expect(manager.ensureLocalProxy(connectionRecord())).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledWith('http://127.0.0.1:8189/api/v2/health', {
      signal: expect.any(AbortSignal),
    });
  });

  it('does not send jobs through an existing proxy connected to another upstream', async () => {
    const manager = new ComfyApiProxyManager(
      path.join(os.tmpdir(), 'narrativeos-comfy-test'),
      logger(),
      vi.fn(async () => Response.json({ status: 'healthy', upstream: 'http://192.168.1.100:8288' })),
    );
    await expect(
      manager.ensureLocalProxy(
        connectionRecord({
          deploymentMode: 'remote_self_hosted',
          baseUrl: 'http://203.0.113.42:8188',
        }),
      ),
    ).rejects.toEqual(new ComfyApiProxyManagerError('PROXY_UPSTREAM_MISMATCH'));
  });

  it('rejects a local deployment that would expose its proxy beyond loopback', async () => {
    const manager = new ComfyApiProxyManager(
      path.join(os.tmpdir(), 'narrativeos-comfy-test'),
      logger(),
    );
    await expect(
      manager.ensureLocalProxy(connectionRecord({ proxyUrl: 'https://comfy.example.test' })),
    ).rejects.toEqual(new ComfyApiProxyManagerError('INVALID_LOCAL_ENDPOINT'));
  });
});

function connectionRecord(
  overrides: Partial<MediaGenerationConnection> = {},
): MediaGenerationConnection {
  return {
    baseUrl: 'http://192.168.1.100:8288',
    capabilitySnapshot: {},
    connectorType: 'comfyui',
    createdAt: '2026-09-04T10:00:00.000Z',
    credentialConfigured: false,
    deploymentMode: 'local',
    id: '9f7b914c-afc4-4fdc-8c6c-33c813a75ada',
    isDefault: true,
    lastCheckedAt: null,
    name: '局域网 ComfyUI',
    proxyUrl: 'http://127.0.0.1:8189',
    status: 'unverified',
    updatedAt: '2026-09-04T10:00:00.000Z',
    ...overrides,
  };
}

function logger(): Logger {
  return {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    withContext: vi.fn(),
  } as unknown as Logger;
}
