import type { MediaGenerationConnection } from '@narrativeos/contracts';
import { expect, it } from 'vitest';

import { ComfyUiConnector } from './comfyui-connector';

const upstreamUrl = process.env.NARRATIVEOS_TEST_COMFYUI_URL;
const proxyUrl = process.env.NARRATIVEOS_TEST_COMFY_PROXY_URL;

it.skipIf(upstreamUrl === undefined || proxyUrl === undefined)(
  'checks a user-provided ComfyUI deployment through its supervised proxy',
  async () => {
    if (upstreamUrl === undefined || proxyUrl === undefined) throw new Error('Missing test URLs.');
    const now = new Date().toISOString();
    const connection: MediaGenerationConnection = {
      baseUrl: upstreamUrl,
      capabilitySnapshot: {},
      connectorType: 'comfyui',
      createdAt: now,
      credentialConfigured: false,
      deploymentMode: 'local',
      id: '9f7b914c-afc4-4fdc-8c6c-33c813a75ada',
      isDefault: true,
      lastCheckedAt: null,
      name: '真实 ComfyUI 验收连接',
      proxyUrl,
      status: 'unverified',
      updatedAt: now,
    };

    const connector = new ComfyUiConnector();
    await expect(connector.inspectConnection(connection)).resolves.toMatchObject({
      comfyUi: { reachable: true },
      proxy: { apiVersion: 'v2', reachable: true },
      sdk: { name: '@comfyorg/sdk' },
    });
    const runtime = await connector.inspectWorkflowRuntime(connection);
    expect(runtime.availableNodeTypes).toContain('SaveImage');
    expect(runtime.availableModels.length).toBeGreaterThan(0);
    expect(runtime.runtimeVersion).not.toBe('unknown');
  },
  15_000,
);
