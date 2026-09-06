import { expect, it } from 'vitest';
import { directingUpstreamSnapshotSchema } from './directing-plans';
import { productionCreativeSourceSchema, sameProductionUpstream } from './production-source';

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function upstream() {
  return directingUpstreamSnapshotSchema.parse({
    cinematicVocabularyReleaseId: 'cinema-v1',
    directingRulePackReleaseId: 'rules-v1',
    deliveryBriefReleaseId: null,
    directingKnowledgeBindingVersionId: null,
    scriptReleaseId: null,
    visualBibleReleaseId: null,
    creativeSource: {
      kind: 'creative_documents',
      documents: [{ documentId: id(1), versionId: id(2), documentType: 'episode_screenplay' }],
      deliveryClassificationVersionId: id(3),
      designFingerprint: 'a'.repeat(64),
      fingerprint: 'b'.repeat(64),
      scenes: [
        {
          documentId: id(1),
          versionId: id(2),
          episodeNumber: 1,
          episodeTitle: '渡口',
          sceneNumber: 1,
          sceneKey: 'pier',
          scriptSceneId: id(4),
          revision: 1,
          contentHash: 'c'.repeat(64),
        },
      ],
    },
  });
}

it('compares serialized provenance by value and limits scene freshness to relevant changes', () => {
  const original = upstream();
  const reordered = directingUpstreamSnapshotSchema.parse(
    Object.fromEntries(Object.entries(original).reverse()),
  );
  expect(sameProductionUpstream(original, reordered)).toBe(true);
  reordered.creativeSource!.fingerprint = 'd'.repeat(64);
  expect(sameProductionUpstream(original, reordered)).toBe(false);
  expect(sameProductionUpstream(original, reordered, id(4))).toBe(true);
  reordered.creativeSource!.scenes[0]!.contentHash = 'e'.repeat(64);
  expect(sameProductionUpstream(original, reordered, id(4))).toBe(false);
  expect(sameProductionUpstream(original, original, id(999))).toBe(false);
});

it('rejects missing or fabricated release/document provenance', () => {
  const original = upstream();
  expect(() =>
    directingUpstreamSnapshotSchema.parse({ ...original, creativeSource: undefined }),
  ).toThrow();
  expect(() =>
    directingUpstreamSnapshotSchema.parse({ ...original, scriptReleaseId: id(88) }),
  ).toThrow();
  const source = original.creativeSource!;
  expect(() =>
    productionCreativeSourceSchema.parse({
      ...source,
      scenes: [{ ...source.scenes[0], versionId: id(99) }],
    }),
  ).toThrow();
  expect(() =>
    productionCreativeSourceSchema.parse({
      ...source,
      scenes: [source.scenes[0], source.scenes[0]],
    }),
  ).toThrow();
});
