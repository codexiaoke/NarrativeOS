import { createHash } from 'node:crypto';

import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  creativeClassificationSnapshotSchema,
  type CreativeClassificationSnapshot,
} from '@narrativeos/contracts';

import type { NarrativeClassificationSnapshotData } from '../modules/narrative';
import { projectContentTypeToTermId, type ProjectDetails } from '../modules/workspace-project';

export function composeCreativeClassificationSnapshot(input: {
  readonly composedAt: string;
  readonly narrative: NarrativeClassificationSnapshotData;
  readonly project: ProjectDetails;
}): CreativeClassificationSnapshot {
  const snapshotContent = {
    delivery: {
      contentFormTermId: projectContentTypeToTermId(input.project.baseline.contentType),
      contentType: input.project.baseline.contentType,
      inferredDimensionIds: [],
      source: 'project-content-type-compatibility' as const,
      vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
    },
    narrative:
      input.narrative.scopes.length === 0
        ? ({ scopes: [], state: 'not_initialized' } as const)
        : ({ scopes: input.narrative.scopes, state: 'ready' } as const),
    projectId: input.project.projectId,
    schemaVersion: 1 as const,
    visual: { state: 'not_configured' as const },
    vocabularyRelease: input.narrative.vocabularyRelease,
  };
  const snapshotHash = createHash('sha256')
    .update(JSON.stringify(sortJson(snapshotContent)))
    .digest('hex');
  return creativeClassificationSnapshotSchema.parse({
    ...snapshotContent,
    composedAt: input.composedAt,
    snapshotHash,
  });
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortJson(entry)]),
  );
}
