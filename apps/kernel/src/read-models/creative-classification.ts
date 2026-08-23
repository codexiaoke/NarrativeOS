import { createHash } from 'node:crypto';

import {
  creativeClassificationSnapshotSchema,
  type CreativeClassificationSnapshot,
  type VisualClassificationCollection,
} from '@narrativeos/contracts';

import type { NarrativeClassificationSnapshotData } from '../modules/narrative';
import type { ProjectDetails } from '../modules/workspace-project';

export function composeCreativeClassificationSnapshot(input: {
  readonly composedAt: string;
  readonly narrative: NarrativeClassificationSnapshotData;
  readonly project: ProjectDetails;
  readonly visual: VisualClassificationCollection;
}): CreativeClassificationSnapshot {
  const currentVisual =
    input.visual.currentVersionId === null
      ? null
      : input.visual.items.find(
          (item) => item.visualClassificationVersionId === input.visual.currentVersionId,
        );
  if (currentVisual === undefined) {
    throw new Error('Visual Classification current version is missing from the collection.');
  }
  const snapshotContent = {
    delivery: input.project.deliveryClassification,
    narrative:
      input.narrative.scopes.length === 0
        ? ({ scopes: [], state: 'not_initialized' } as const)
        : ({ scopes: input.narrative.scopes, state: 'ready' } as const),
    projectId: input.project.projectId,
    schemaVersion: 1 as const,
    visual:
      currentVisual === null
        ? ({ state: 'not_configured' } as const)
        : ({
            currentClassification: currentVisual,
            state: 'ready' as const,
            vocabularyRelease: input.visual.vocabularyRelease,
          } as const),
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
