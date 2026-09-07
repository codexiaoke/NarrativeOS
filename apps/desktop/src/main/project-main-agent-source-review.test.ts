import { describe, expect, it } from 'vitest';
import { createSourceReviewSummary } from './project-main-agent-source-review';

describe('Agent source review index', () => {
  it('exposes stale intermediates even when the screenplay has current direct sources', () => {
    expect(
      createSourceReviewSummary([
        {
          documentId: 'story',
          documentType: 'story_design',
          documentKey: 'main',
          current: { versionId: 's2', dependencies: [] },
        },
        {
          documentId: 'cast',
          documentType: 'character_design',
          documentKey: 'main',
          current: {
            versionId: 'c2',
            dependencies: [{ targetDocumentId: 'story', targetVersionId: 's1' }],
          },
        },
        {
          documentId: 'script',
          documentType: 'episode_screenplay',
          documentKey: 'episode:0001',
          current: {
            versionId: 'p2',
            dependencies: [{ targetDocumentId: 'cast', targetVersionId: 'c2' }],
          },
        },
      ]),
    ).toMatchObject({
      status: 'review_required',
      affectedDocumentCount: 1,
      affectedDocuments: [
        {
          documentType: 'character_design',
          documentKey: 'main',
          changedSourceTypes: ['story_design'],
        },
      ],
    });
  });
  it('keeps long series metadata bounded and reports omitted and missing sources explicitly', () => {
    const summary = createSourceReviewSummary(
      Array.from({ length: 80 }, (_, i) => ({
        documentId: `line-${i}`,
        documentType: 'episode_storyline',
        documentKey: `episode:${i}`,
        current: {
          versionId: `v-${i}`,
          dependencies: [{ targetDocumentId: 'missing-story', targetVersionId: 'old' }],
        },
      })),
    );
    expect(summary).toMatchObject({ affectedDocumentCount: 80, omittedDocumentCount: 48 });
    expect(summary.affectedDocuments).toHaveLength(32);
    expect(summary.affectedDocuments[0]?.changedSourceTypes).toEqual(['missing']);
    expect(createSourceReviewSummary([])).toMatchObject({
      status: 'current',
      affectedDocumentCount: 0,
    });
  });
});
