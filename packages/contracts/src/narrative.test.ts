import { describe, expect, it } from 'vitest';

import {
  createNarrativeInitializeRequest,
  narrativeArtifactRefSchema,
  narrativeInitializeRequestSchema,
} from './narrative';
import { PROTOCOL_VERSION } from './protocol';

describe('Narrative contracts', () => {
  it('creates a strict versioned initialization command', () => {
    const request = createNarrativeInitializeRequest('870dc547-1cd8-42ae-87d2-08a6ed3c4257', {
      idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
      logline: '  一个失忆者寻找真相。  ',
      mode: 'original',
      projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
      title: '  雾中人  ',
    });

    expect(request).toMatchObject({
      operation: 'narrative.initialize',
      payload: { logline: '一个失忆者寻找真相。', title: '雾中人' },
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(
      narrativeInitializeRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, projectPath: '/private/project' },
      }).success,
    ).toBe(false);
  });

  it('allows only pathless Artifact technical snapshots', () => {
    const artifact = {
      artifactId: '184893c1-81b6-4c46-8357-f4a1b70cfdca',
      byteSize: 42,
      displayName: 'story.md',
      mediaType: 'text/markdown' as const,
      sha256: 'a'.repeat(64),
      storeId: 'project:9b3cb9a1-bac2-4508-950a-e17868aa5543',
    };

    expect(narrativeArtifactRefSchema.parse(artifact)).toEqual(artifact);
    expect(
      narrativeArtifactRefSchema.safeParse({ ...artifact, relativePath: 'objects/private' })
        .success,
    ).toBe(false);
    expect(narrativeArtifactRefSchema.safeParse({ ...artifact, body: '正文' }).success).toBe(false);
  });
});
