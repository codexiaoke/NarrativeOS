import { randomUUID } from 'node:crypto';
import {
  sceneDirectingAgentProposalSchema,
  stagingPlanContentSchema,
} from '@narrativeos/contracts';
import {
  sceneDirectingSpatialRevisionOutputSchema,
  sceneDirectingStagingContinuityIssues,
} from '@narrativeos/contracts/internal';
import type { z } from 'zod';
import { ProductionDirectingError } from '../domain/directing-plans';
import type { SceneDirectingReferenceContext } from './scene-directing-model-output';

/** Merge a bounded patch into fresh plans; all unlisted fields and identities survive. */
export function compileSpatialRevision(
  input: z.infer<typeof sceneDirectingSpatialRevisionOutputSchema>,
  references: SceneDirectingReferenceContext,
) {
  const output = sceneDirectingSpatialRevisionOutputSchema.parse(input);
  const current = references.currentPlans;
  if (!current)
    throw new ProductionDirectingError(
      'DEPENDENCY_ERROR',
      'A spatial revision requires fresh current directing plans.',
    );
  if (references.directingScope === 'staging_descriptions')
    throw new ProductionDirectingError(
      'VALIDATION_ERROR',
      'Spatial changes exceed a description-only task.',
    );
  const anchors = current.staging.spatialAnchors.map((anchor) => ({ ...anchor }));
  const participants = current.staging.participants.map((participant) => ({ ...participant }));
  const movements = current.staging.movements.map((movement) => ({ ...movement }));
  const keys = new Map(anchors.map((anchor, index) => [`a${index}`, anchor.spatialAnchorId]));
  const entity = (index: number | null) =>
    index === null ? null : existing(references.storyEntityIds, index, 'story entity');
  for (const change of output.anchorChanges) {
    const anchor = existing(anchors, change.anchorIndex, 'anchor');
    if (change.label !== undefined) anchor.label = change.label;
    if (change.storyEntityIndex !== undefined)
      anchor.storyEntityId = entity(change.storyEntityIndex);
  }
  for (const addition of output.addedAnchors) {
    if (keys.has(addition.anchorKey))
      throw new ProductionDirectingError(
        'VALIDATION_ERROR',
        'A new anchor key collides with an existing anchor.',
      );
    const spatialAnchorId = randomUUID();
    keys.set(addition.anchorKey, spatialAnchorId);
    anchors.push({
      anchorKind: addition.anchorKind,
      label: addition.label,
      storyEntityId: entity(addition.storyEntityIndex),
      spatialAnchorId,
    });
  }
  const anchorId = (key: string) => {
    const id = keys.get(key);
    if (!id) throw new ProductionDirectingError('VALIDATION_ERROR', 'Unknown spatial anchor key.');
    return id;
  };
  for (const change of output.participantChanges) {
    const participant = existing(participants, change.participantIndex, 'participant');
    if (change.entryAnchorKey !== undefined)
      participant.entryAnchorId = anchorId(change.entryAnchorKey);
    if (change.exitAnchorKey !== undefined)
      participant.exitAnchorId = anchorId(change.exitAnchorKey);
  }
  for (const change of output.movementChanges) {
    const movement = existing(movements, change.movementIndex, 'movement');
    if (change.fromAnchorKey !== undefined) movement.fromAnchorId = anchorId(change.fromAnchorKey);
    if (change.toAnchorKey !== undefined) movement.toAnchorId = anchorId(change.toAnchorKey);
    if (change.description !== undefined) movement.description = change.description;
  }
  // Full route validation catches discontinuities across both changed and retained actions.
  const staging = stagingPlanContentSchema.parse({
    ...current.staging,
    spatialAnchors: anchors,
    participants,
    movements,
  });
  const subjects = [
    ...new Set([
      ...participants.map((item) => item.storyEntityId),
      ...movements.map((item) => item.storyEntityId),
    ]),
  ];
  const issues = sceneDirectingStagingContinuityIssues({
    spatialAnchors: anchors.map((item) => ({ anchorKey: item.spatialAnchorId })),
    participants: participants.map((item) => ({
      storyEntityIndex: subjects.indexOf(item.storyEntityId),
      entryAnchorKey: item.entryAnchorId,
      exitAnchorKey: item.exitAnchorId,
    })),
    movements: movements.map((item) => ({
      storyEntityIndex: subjects.indexOf(item.storyEntityId),
      fromAnchorKey: item.fromAnchorId,
      toAnchorKey: item.toAnchorId,
      order: item.order,
    })),
  });
  if (issues.length)
    throw new ProductionDirectingError(
      'VALIDATION_ERROR',
      issues
        .slice(0, 12)
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('\n'),
    );
  if (JSON.stringify(staging) === JSON.stringify(current.staging))
    throw new ProductionDirectingError(
      'VALIDATION_ERROR',
      'Spatial revision has no actual change.',
    );
  const used = new Set([
    ...participants.flatMap((item) => [item.entryAnchorId, item.exitAnchorId]),
    ...movements.flatMap((item) => [item.fromAnchorId, item.toAnchorId]),
  ]);
  for (const added of anchors.slice(current.staging.spatialAnchors.length))
    if (!used.has(added.spatialAnchorId))
      throw new ProductionDirectingError(
        'VALIDATION_ERROR',
        'Every added spatial anchor must be used by the revised staging.',
      );
  return sceneDirectingAgentProposalSchema.parse({
    analysis: current.analysis,
    coverage: current.coverage,
    profile: null,
    staging,
    approach: output.approach,
    summary: output.summary,
    openQuestions: output.openQuestions,
  });
}

function existing<T>(items: readonly T[], index: number, label: string): T {
  const value = items[index];
  if (value === undefined)
    throw new ProductionDirectingError('VALIDATION_ERROR', `Unknown existing ${label} index.`);
  return value;
}
