import { describe, expect, it } from 'vitest';

import {
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL,
  createCreativeDocumentCheckStoryContinuityRequest,
  createCreativeDocumentGetSeriesContextRequest,
  createCreativeDocumentPatchStoryRequest,
  creativeDocumentPatchStoryRequestSchema,
  storyDocumentPatchSchema,
} from './creative-documents';
import { kernelRequestSchema } from './kernel-protocol';
import { PROTOCOL_VERSION } from './protocol';

describe('creative document protocol', () => {
  it('adds versioned series context and continuity queries to the Kernel union', () => {
    const projectId = uuid(1);
    const context = createCreativeDocumentGetSeriesContextRequest(uuid(2), { projectId });
    const continuity = createCreativeDocumentCheckStoryContinuityRequest(uuid(3), {
      projectId,
    });

    expect(kernelRequestSchema.parse(context)).toMatchObject({
      operation: 'creativeDocument.getSeriesContext',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(kernelRequestSchema.parse(continuity)).toMatchObject({
      operation: 'creativeDocument.checkStoryContinuity',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL).toBe(
      'narrativeos:creative-document:get-series-context',
    );
  });

  it('requires optimistic-lock identity and a domain-shaped story patch', () => {
    const request = createCreativeDocumentPatchStoryRequest(uuid(4), {
      changeSummary: '只修改第二集的结尾钩子。',
      changes: {
        completeStory: {
          episodeChanges: [
            {
              episodeNumber: 2,
              updates: { closingHook: '门外传来本该失踪的人的脚步声。' },
            },
          ],
        },
        storyCore: { centralConflict: { dilemma: '放下过去，还是让全城继续付出代价。' } },
      },
      documentId: uuid(5),
      expectedCurrentVersionId: uuid(6),
      idempotencyKey: uuid(7),
      modelId: 'mimo-v2.5-pro',
      projectId: uuid(8),
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    expect(creativeDocumentPatchStoryRequestSchema.parse(request)).toEqual(request);
    expect(
      storyDocumentPatchSchema.safeParse({
        completeStory: {
          episodeChanges: [{ episodeNumber: 2, unknownField: true, updates: {} }],
        },
      }).success,
    ).toBe(false);
  });
});

function uuid(value: number): string {
  return `00000000-0000-4000-8000-${value.toString().padStart(12, '0')}`;
}
