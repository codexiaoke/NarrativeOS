import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { KernelClient } from '@narrativeos/kernel-client';
import { describe, expect, it, vi } from 'vitest';
import { registerProjectImageTools } from './project-image-tools';

vi.mock('./reference-image-crop', () => ({
  decodedImage: async () => ({ getSize: () => ({ width: 32, height: 24 }) }),
  persistImageCrop: vi.fn(),
}));

function fixture(projectId: string | null = randomUUID()) {
  const handlers = new Map<string, (input: Record<string, unknown>) => Promise<unknown>>();
  const schemas = new Map<string, Record<string, unknown>>();
  const server = {
    registerTool: (
      name: string,
      config: { inputSchema: Record<string, unknown> },
      handler: (input: Record<string, unknown>) => Promise<unknown>,
    ) => {
      handlers.set(name, handler);
      schemas.set(name, config.inputSchema);
    },
  } as unknown as McpServer;
  const request = vi.fn();
  const validate = vi.fn();
  registerProjectImageTools(server, { request } as unknown as KernelClient, projectId, validate);
  return { handlers, schemas, request, validate, projectId };
}

describe('project image tools', () => {
  it('returns verified pixels as MCP image content and overrides supplied project identity', async () => {
    const f = fixture();
    f.request.mockImplementation(async (request) => ({ ...request, payload: undefined, ok: true }));
    f.request.mockImplementationOnce(async (request) => ({
      operation: request.operation,
      protocolVersion: request.protocolVersion,
      requestId: request.requestId,
      ok: true,
      result: { bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/png', sha256: 'a'.repeat(64) },
    }));
    const artifactId = randomUUID();
    const result = await f.handlers.get('media_generation.inspect_image')!({
      artifactId,
      projectId: randomUUID(),
    });
    expect(f.request.mock.calls[0]?.[0].payload).toEqual({ artifactId, projectId: f.projectId });
    expect(result).toMatchObject({
      content: [{ type: 'text' }, { type: 'image', data: 'AQID', mimeType: 'image/png' }],
    });
    expect(f.schemas.get('media_generation.inspect_image')).not.toHaveProperty('projectId');
  });
  it('does not let a missing session project read an artifact', async () => {
    const f = fixture(null);
    expect(
      await f.handlers.get('media_generation.inspect_image')!({ artifactId: randomUUID() }),
    ).toMatchObject({ isError: true });
    expect(f.request).not.toHaveBeenCalled();
  });
  it('runs validation with the session project and bound reference ports', async () => {
    const f = fixture();
    const input = {
      candidateId: randomUUID(),
      connectionId: randomUUID(),
      referenceImages: [
        {
          nodeId: '4',
          inputName: 'image',
          artifactId: randomUUID(),
          expectedSha256: 'a'.repeat(64),
        },
      ],
    };
    f.validate.mockResolvedValue({ ok: true, result: { readyToPublish: false } });
    await f.handlers.get('media_generation.validate_workflow')!(input);
    expect(f.validate).toHaveBeenCalledWith({ ...input, projectId: f.projectId });
  });
});
