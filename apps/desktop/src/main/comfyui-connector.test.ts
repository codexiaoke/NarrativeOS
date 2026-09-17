import {
  comfyUiProxyEndpointSchema,
  comfyUiUpstreamEndpointSchema,
  type MediaGenerationConnection,
} from '@narrativeos/contracts';
import { describe, expect, it, vi } from 'vitest';

import { ComfyUiConnector, ComfyUiConnectorError } from './comfyui-connector';

describe('ComfyUiConnector', () => {
  it('accepts local or cloud ComfyUI upstreams while keeping the desktop proxy on loopback', () => {
    expect(comfyUiUpstreamEndpointSchema.parse('http://192.168.1.100:8288/')).toBe(
      'http://192.168.1.100:8288',
    );
    expect(comfyUiUpstreamEndpointSchema.parse('http://comfy.example.com')).toBe(
      'http://comfy.example.com',
    );
    expect(comfyUiProxyEndpointSchema.parse('http://127.0.0.1:8189/')).toBe(
      'http://127.0.0.1:8189',
    );
    expect(() => comfyUiProxyEndpointSchema.parse('http://192.168.1.100:8189')).toThrow();
  });

  it('checks the official v2 proxy and records a small native capability snapshot', async () => {
    const requests: Array<{ readonly authorization: string | null; readonly url: string }> = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      requests.push({
        authorization: new Headers(init?.headers).get('Authorization'),
        url,
      });
      if (url.endsWith('/api/v2/health')) return json({ status: 'ok' });
      if (url.includes('/api/v2/jobs')) return json({ items: [], truncated: false });
      if (url.endsWith('/system_stats')) {
        return json({
          devices: [{ name: 'Intel Arc B580' }],
          system: { comfyui_version: '0.33.1' },
        });
      }
      if (url.endsWith('/object_info')) return json({ LoadImage: {}, SaveImage: {} });
      return new Response(null, { status: 404 });
    });
    const connector = new ComfyUiConnector(
      fetchImpl as unknown as typeof fetch,
      () => '2026-09-04T10:00:00.000Z',
    );

    const snapshot = await connector.inspectConnection(connectionRecord(), 'private-token');
    expect(snapshot).toEqual({
      checkedAt: '2026-09-04T10:00:00.000Z',
      comfyUi: { deviceCount: 1, nodeCount: 2, reachable: true, version: '0.33.1' },
      proxy: { apiVersion: 'v2', authenticated: true, reachable: true, status: 'ok' },
      sdk: { name: '@comfyorg/sdk', version: '0.1.8' },
    });
    expect(requests.find((request) => request.url.includes('/api/v2/jobs'))?.authorization).toBe(
      'Bearer private-token',
    );
    expect(JSON.stringify(snapshot)).not.toContain('private-token');
  });

  it('maps proxy authentication failures without leaking response content', async () => {
    const connector = new ComfyUiConnector(
      vi.fn(async () => new Response('do-not-log', { status: 401 })) as unknown as typeof fetch,
    );
    await expect(connector.inspectConnection(connectionRecord(), 'bad-token')).rejects.toEqual(
      new ComfyUiConnectorError('AUTHENTICATION_REJECTED'),
    );
  });

  it('collects installed node and model names for workflow dependency checks', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/system_stats')) {
        return json({ system: { comfyui_version: '0.33.1' } });
      }
      if (url.endsWith('/object_info')) {
        return json({
          SaveImage: { input: { required: {} } },
          UNETLoader: {
            input: {
              required: {
                unet_name: [['z_image_turbo_int8_convrot.safetensors']],
                weight_dtype: [['default', 'fp8_e4m3fn']],
              },
            },
          },
        });
      }
      return json({ jobs: [], status: 'ok' });
    });
    const snapshot = await new ComfyUiConnector(
      fetchImpl as unknown as typeof fetch,
      () => '2026-09-04T10:00:00.000Z',
    ).inspectWorkflowRuntime(connectionRecord());

    expect(snapshot).toEqual({
      availableModels: ['z_image_turbo_int8_convrot.safetensors'],
      availableNodeTypes: ['SaveImage', 'UNETLoader'],
      checkedAt: '2026-09-04T10:00:00.000Z',
      dryRunError: null,
      dryRunPassed: false,
      runtimeVersion: '0.33.1',
    });
  });
});

function connectionRecord(): MediaGenerationConnection {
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
  };
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    headers: { 'Content-Type': 'application/json' },
    status: 200,
  });
}
