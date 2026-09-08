import type { Comfy } from '@comfyorg/sdk';
import { PROTOCOL_VERSION } from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { describe, expect, it, vi } from 'vitest';
import { bindComfyUiImages } from './comfyui-image-inputs';

const projectId = '91000000-0000-4000-8000-000000000001';
const artifactId = '91000000-0000-4000-8000-000000000002';
const sha256 = 'a'.repeat(64);
function fixture(actualSha = sha256) {
  const request = vi.fn(async (request) => ({
    ok: true,
    operation: request.operation,
    requestId: request.requestId,
    protocolVersion: PROTOCOL_VERSION,
    result: { bytes: new Uint8Array([137, 80, 78, 71]), mediaType: 'image/png', sha256: actualSha },
  }));
  const fromBytes = vi.fn(() => ({
    commit: async () => 'uploaded-image',
    asReference: async () => ({ class_type: 'core/ASSET', inputs: { id: 'uploaded-image' } }),
  }));
  return {
    request,
    fromBytes,
    kernelClient: { request } as unknown as KernelClient,
    client: { assets: { fromBytes } } as unknown as Comfy,
  };
}
const values = {
  effectivePositivePrompt: 'same room',
  effectiveNegativePrompt: '',
  parametersSnapshot: {},
  contextSnapshot: {
    workflowInputArtifacts: ['1', '2'].map((nodeId) => ({
      nodeId,
      inputName: 'image',
      artifactId,
      expectedSha256: sha256,
    })),
  },
};

describe('ComfyUI immutable image input binding', () => {
  it('resolves project bytes once and replaces every matching port with an uploaded reference', async () => {
    const f = fixture();
    const graph = {
      '1': { inputs: { image: 'old.png' } },
      '2': { inputs: { image: 'wrong.png' } },
    };
    const evidence = await bindComfyUiImages({ ...f, graph, projectId, values });
    expect(f.request).toHaveBeenCalledTimes(1);
    expect(f.request.mock.calls[0]?.[0].payload).toEqual({ projectId, artifactId });
    expect(f.fromBytes).toHaveBeenCalledTimes(1);
    expect(graph['1'].inputs.image).toEqual(graph['2'].inputs.image);
    expect(graph['1'].inputs.image).not.toBe('old.png');
    expect(evidence.map((item) => item.nodeId)).toEqual(['1', '2']);
    expect(
      evidence.every((item) => item.sha256 === sha256 && item.uploadedAssetId === 'uploaded-image'),
    ).toBe(true);
  });
  it('rejects changed bytes before uploading or replacing the template', async () => {
    const f = fixture('b'.repeat(64));
    const graph = { '1': { inputs: { image: 'old.png' } } };
    await expect(bindComfyUiImages({ ...f, graph, projectId, values })).rejects.toThrow(
      'REFERENCE_IMAGE_HASH_MISMATCH',
    );
    expect(f.fromBytes).not.toHaveBeenCalled();
    expect(graph['1'].inputs.image).toBe('old.png');
  });
});
