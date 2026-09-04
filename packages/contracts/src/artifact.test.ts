import { describe, expect, it } from 'vitest';

import {
  PROTOCOL_VERSION,
  artifactImportIpcPayloadSchema,
  artifactReadImagePreviewResponseSchema,
  artifactReadMediaPreviewResponseSchema,
  artifactRecordSchema,
  createArtifactListRequest,
  createArtifactReadImagePreviewRequest,
  createArtifactReadMediaPreviewRequest,
} from './index';
import { createInternalArtifactImportRequest } from './internal';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const requestId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
const idempotencyKey = 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef';
const grantId = '184893c1-81b6-4c46-8357-f4a1b70cfdca';

describe('Artifact contracts', () => {
  it('keeps public Renderer payloads and Artifact DTOs free of paths', () => {
    expect(
      artifactImportIpcPayloadSchema.parse({ fileGrantId: grantId, idempotencyKey, projectId }),
    ).toEqual({ fileGrantId: grantId, idempotencyKey, projectId });
    expect(
      artifactImportIpcPayloadSchema.safeParse({
        fileGrantId: grantId,
        idempotencyKey,
        projectId,
        sourcePath: '/private/story.md',
      }).success,
    ).toBe(false);
    expect(
      artifactRecordSchema.safeParse({
        artifactId: grantId,
        byteSize: 12,
        displayName: '故事.md',
        importedAt: '2026-08-23T10:00:00.000Z',
        mediaType: 'text/markdown',
        relativePath: 'artifacts/objects/private',
        sha256: 'a'.repeat(64),
        state: 'active',
        storeId: `project:${projectId}`,
        trashedAt: null,
      }).success,
    ).toBe(false);
  });

  it('creates bounded list requests and rejects invalid states', () => {
    expect(createArtifactListRequest(requestId, projectId)).toEqual({
      operation: 'artifact.list',
      payload: { limit: 100, projectId, state: 'all' },
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
    expect(() => createArtifactListRequest(requestId, projectId, 'all', 101)).toThrow();
  });

  it('keeps image preview requests pathless and bounds binary responses', () => {
    const artifactId = grantId;
    expect(createArtifactReadImagePreviewRequest(requestId, { artifactId, projectId })).toEqual({
      operation: 'artifact.readImagePreview',
      payload: { artifactId, projectId },
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
    expect(() =>
      createArtifactReadImagePreviewRequest(requestId, {
        artifactId,
        projectId,
        relativePath: 'artifacts/private.png',
      } as never),
    ).toThrow();
    const response = artifactReadImagePreviewResponseSchema.parse({
      ok: true,
      operation: 'artifact.readImagePreview',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      result: {
        bytes: new Uint8Array([1, 2, 3]),
        mediaType: 'image/png',
        sha256: 'a'.repeat(64),
      },
    });
    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error('Image preview response was unexpectedly rejected.');
    expect(response.result).not.toHaveProperty('relativePath');
    expect(
      artifactReadImagePreviewResponseSchema.safeParse({
        ok: true,
        operation: 'artifact.readImagePreview',
        protocolVersion: PROTOCOL_VERSION,
        requestId,
        result: {
          bytes: [],
          mediaType: 'text/plain',
          sha256: 'a'.repeat(64),
        },
      }).success,
    ).toBe(false);
  });

  it('keeps playable media preview requests pathless and validates their binary responses', () => {
    expect(
      createArtifactReadMediaPreviewRequest(requestId, { artifactId: grantId, projectId }),
    ).toEqual({
      operation: 'artifact.readMediaPreview',
      payload: { artifactId: grantId, projectId },
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
    const response = artifactReadMediaPreviewResponseSchema.parse({
      ok: true,
      operation: 'artifact.readMediaPreview',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      result: {
        bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
        mediaType: 'video/mp4',
        sha256: 'b'.repeat(64),
      },
    });
    expect(response.ok).toBe(true);
    expect(
      artifactReadMediaPreviewResponseSchema.safeParse({
        ok: true,
        operation: 'artifact.readMediaPreview',
        protocolVersion: PROTOCOL_VERSION,
        requestId,
        result: {
          bytes: new Uint8Array([1]),
          mediaType: 'image/png',
          sha256: 'b'.repeat(64),
        },
      }).success,
    ).toBe(false);
  });

  it('isolates the trusted absolute path in the internal Kernel request', () => {
    const request = createInternalArtifactImportRequest(requestId, {
      fileGrantId: grantId,
      grant: {
        byteSize: 12,
        displayName: '故事.md',
        expiresAt: '2026-08-23T10:05:00.000Z',
        grantId,
        modifiedAtMilliseconds: 1,
        sourcePath: '/private/story.md',
      },
      idempotencyKey,
      projectId,
    });
    expect(request.operation).toBe('artifact.import');
    expect(request.payload.grant.sourcePath).toBe('/private/story.md');
  });
});
