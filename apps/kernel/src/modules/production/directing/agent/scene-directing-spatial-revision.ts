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
  // Entry/exit duplicate the route boundary. Propagate only an explicitly changed
  // boundary, never repair an unrelated pre-existing inconsistency or override a
  // conflicting explicit participant change (the continuity validator rejects it).
  participants.forEach((participant, participantIndex) => {
    const route = movements
      .filter((item) => item.storyEntityId === participant.storyEntityId)
      .sort((a, b) => a.order - b.order);
    if (!route.length) return;
    const first = route[0]!;
    const last = route.at(-1)!;
    const explicit = output.participantChanges.find(
      (item) => item.participantIndex === participantIndex,
    );
    const beforeFirst = current.staging.movements.find(
      (item) => item.movementId === first.movementId,
    )!;
    const beforeLast = current.staging.movements.find(
      (item) => item.movementId === last.movementId,
    )!;
    if (explicit?.entryAnchorKey === undefined && first.fromAnchorId !== beforeFirst.fromAnchorId)
      participant.entryAnchorId = first.fromAnchorId;
    if (explicit?.exitAnchorKey === undefined && last.toAnchorId !== beforeLast.toAnchorId)
      participant.exitAnchorId = last.toAnchorId;
  });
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
  const subjectName = (id: string) =>
    references.spatialReviewSource?.subjects.find((item) => item.id === id)?.name;
  const anchorLabel = (id: string) => anchors.find((item) => item.spatialAnchorId === id)!.label;
  const facts: string[] = [];
  for (const change of output.movementChanges) {
    const movement = movements[change.movementIndex]!;
    facts.push(
      `${subjectName(movement.storyEntityId) ?? '人物'}：${anchorLabel(movement.fromAnchorId)} → ${anchorLabel(movement.toAnchorId)}。`,
    );
  }
  for (const item of [
    ...output.anchorChanges.map((change) => anchors[change.anchorIndex]!),
    ...anchors.slice(current.staging.spatialAnchors.length),
  ]) {
    const owner = item.storyEntityId === null ? undefined : subjectName(item.storyEntityId);
    facts.push(owner ? `${item.label}位于${owner}。` : `${item.label}。`);
  }
  for (const change of output.participantChanges) {
    const item = participants[change.participantIndex]!;
    facts.push(
      `${subjectName(item.storyEntityId) ?? '人物'}：${anchorLabel(item.entryAnchorId)} → ${anchorLabel(item.exitAnchorId)}。`,
    );
  }
  const presentation = [...new Set(facts)];
  return sceneDirectingAgentProposalSchema.parse({
    analysis: current.analysis,
    coverage: current.coverage,
    profile: null,
    staging,
    approach: presentation.join('\n').slice(0, 1_000),
    summary: presentation[0]!.slice(0, 500),
    openQuestions: [],
  });
}

function existing<T>(items: readonly T[], index: number, label: string): T {
  const value = items[index];
  if (value === undefined)
    throw new ProductionDirectingError('VALIDATION_ERROR', `Unknown existing ${label} index.`);
  return value;
}
