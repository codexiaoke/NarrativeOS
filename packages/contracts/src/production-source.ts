import { z } from 'zod';
import type { DirectingUpstreamSnapshot } from './directing-plans';

const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const documentRef = z
  .object({
    documentId: z.uuid(),
    documentType: z.string().min(1).max(128),
    versionId: z.uuid(),
  })
  .strict();

/** A read-model snapshot of actual formal documents, never a fabricated Script Release. */
export const productionCreativeSourceSchema = z
  .object({
    kind: z.literal('creative_documents'),
    documents: z.array(documentRef).min(1).max(10_000),
    deliveryClassificationVersionId: z.uuid(),
    designFingerprint: hash,
    fingerprint: hash,
    scenes: z
      .array(
        z
          .object({
            documentId: z.uuid(),
            versionId: z.uuid(),
            episodeNumber: z.number().int().min(1),
            episodeTitle: z.string().min(1),
            sceneNumber: z.number().int().min(1),
            sceneKey: z.string().min(1),
            scriptSceneId: z.uuid(),
            revision: z.number().int().min(1),
            contentHash: hash,
          })
          .strict(),
      )
      .min(1)
      .max(100_000),
  })
  .strict()
  .superRefine((source, context) => {
    const versions = new Map(source.documents.map((document) => [document.documentId, document]));
    if (
      versions.size !== source.documents.length ||
      new Set(source.scenes.map((scene) => scene.scriptSceneId)).size !== source.scenes.length
    ) {
      context.addIssue({ code: 'custom', message: 'Production source identities must be unique.' });
    }
    source.scenes.forEach((scene, index) => {
      const document = versions.get(scene.documentId);
      if (
        document?.documentType !== 'episode_screenplay' ||
        document.versionId !== scene.versionId
      ) {
        context.addIssue({
          code: 'custom',
          path: ['scenes', index],
          message: 'Scene must reference the actual screenplay version in this source snapshot.',
        });
      }
    });
  });

export type ProductionCreativeSource = z.infer<typeof productionCreativeSourceSchema>;

/** Global direction is unaffected by a change confined to another screenplay scene. */
export function sameCreativeDesign(
  left: ProductionCreativeSource | undefined,
  right: ProductionCreativeSource | undefined,
): boolean {
  return (
    left !== undefined && right !== undefined && left.designFingerprint === right.designFingerprint
  );
}

export function sameCreativeScene(
  left: ProductionCreativeSource | undefined,
  right: ProductionCreativeSource | undefined,
  scriptSceneId: string,
): boolean {
  if (!sameCreativeDesign(left, right)) return false;
  const before = left?.scenes.find((scene) => scene.scriptSceneId === scriptSceneId);
  const after = right?.scenes.find((scene) => scene.scriptSceneId === scriptSceneId);
  return before !== undefined && after !== undefined && before.contentHash === after.contentHash;
}

/** Compare values, not object insertion order or nested-object identity. A scene
 * comparison permits unrelated scene revisions while keeping all plan/version locks. */
export function sameProductionUpstream(
  left: DirectingUpstreamSnapshot,
  right: DirectingUpstreamSnapshot,
  scriptSceneId?: string,
): boolean {
  if (left.creativeSource !== undefined || right.creativeSource !== undefined) {
    if (scriptSceneId === undefined) {
      if (left.creativeSource?.fingerprint !== right.creativeSource?.fingerprint) return false;
    } else if (!sameCreativeScene(left.creativeSource, right.creativeSource, scriptSceneId))
      return false;
  }
  return Object.entries(left)
    .filter(([key]) => key !== 'creativeSource')
    .every(
      ([key, value]) =>
        (key === 'cinematicVocabularyReleaseId' &&
          compatibleCinematicVocabulary(value as string, right.cinematicVocabularyReleaseId)) ||
        (key === 'directingKnowledgeBindingVersionId' &&
          additiveVocabularyBindingUpgrade(left, right)) ||
        JSON.stringify(value) ===
          JSON.stringify((right as unknown as Record<string, unknown>)[key]),
    );
}

/** v2 only adds a medium-shot concept; existing v1 concepts retain their meaning.
 * A downgrade is not compatible: v2 plans may use the new concept. */
export function compatibleCinematicVocabulary(previous: string, current: string): boolean {
  return (
    previous === current ||
    (previous === 'nos.library.cinematic-vocabulary:v1' &&
      current === 'nos.library.cinematic-vocabulary:v2')
  );
}

/** Bindings carry only vocabulary/rule-pack choices. Preserve a new binding identity
 * only when both captured snapshots prove the same rules and this additive upgrade. */
export function additiveVocabularyBindingUpgrade(
  previous: DirectingUpstreamSnapshot,
  current: DirectingUpstreamSnapshot,
): boolean {
  return (
    previous.cinematicVocabularyReleaseId !== current.cinematicVocabularyReleaseId &&
    compatibleCinematicVocabulary(
      previous.cinematicVocabularyReleaseId,
      current.cinematicVocabularyReleaseId,
    ) &&
    previous.directingRulePackReleaseId === current.directingRulePackReleaseId
  );
}
