import { createHash } from 'node:crypto';

import type {
  PlotPlanVersion,
  StructuredScriptAnalysis,
  StructuredScriptDraft,
  StructuredScriptVersion,
} from '@narrativeos/contracts';

import { NarrativeError } from './narrative';

export function validateStructuredScriptDraft(
  script: StructuredScriptDraft,
  plotPlan: PlotPlanVersion,
): void {
  const sceneIds = ids(script.scenes, (item) => item.scriptSceneId, 'Script Scene');
  const beatIds = ids(script.scriptBeats, (item) => item.scriptBeatId, 'Script Beat');
  ids(script.actionBlocks, (item) => item.scriptActionBlockId, 'Script Action Block');
  ids(script.dialogueLines, (item) => item.dialogueLineId, 'Dialogue Line');
  assertContiguous(script.scenes, (item) => item.order, 'Script Scene');

  const plotScenes = new Map(plotPlan.sceneContracts.map((item) => [item.sceneContractId, item]));
  const plotBeats = new Map(plotPlan.beatContracts.map((item) => [item.beatContractId, item]));
  uniqueList(
    script.scenes.map((item) => item.sceneContractId),
    'Script Scene Contract mapping',
  );
  for (const scene of script.scenes) {
    if (!plotScenes.has(scene.sceneContractId)) {
      invalid('Script Scene must map to a Scene Contract in the locked Plot Plan.');
    }
  }

  uniqueList(
    script.scriptBeats.map((item) => item.beatContractId),
    'Script Beat Contract mapping',
  );
  const beatsByScene = new Map<string, StructuredScriptDraft['scriptBeats'][number][]>();
  for (const beat of script.scriptBeats) {
    requireRef(beat.scriptSceneId, sceneIds, 'Script Beat parent Scene');
    const scene = script.scenes.find((item) => item.scriptSceneId === beat.scriptSceneId);
    const plotBeat = plotBeats.get(beat.beatContractId);
    if (scene === undefined || plotBeat === undefined) {
      invalid('Script Beat must map to a Beat Contract in the locked Plot Plan.');
    }
    if (plotBeat.sceneContractId !== scene.sceneContractId) {
      invalid('Script Beat Contract must belong to the mapped Scene Contract.');
    }
    beatsByScene.set(beat.scriptSceneId, [...(beatsByScene.get(beat.scriptSceneId) ?? []), beat]);
  }
  for (const beats of beatsByScene.values()) {
    assertContiguous(beats, (item) => item.order, 'Script Beat');
  }

  const elementsByBeat = new Map<
    string,
    readonly { readonly kind: 'action' | 'dialogue'; readonly order: number }[]
  >();
  for (const action of script.actionBlocks) {
    requireRef(action.scriptBeatId, beatIds, 'Script Action parent Beat');
    uniqueList(action.referencedStoryEventIds, 'Script Action Story Event');
    elementsByBeat.set(action.scriptBeatId, [
      ...(elementsByBeat.get(action.scriptBeatId) ?? []),
      { kind: 'action', order: action.order },
    ]);
  }
  for (const line of script.dialogueLines) {
    requireRef(line.scriptBeatId, beatIds, 'Dialogue Line parent Beat');
    uniqueList(line.communicatedPropositionIds, 'Dialogue communicated Proposition');
    uniqueList(line.referencedStoryEventIds, 'Dialogue Story Event');
    elementsByBeat.set(line.scriptBeatId, [
      ...(elementsByBeat.get(line.scriptBeatId) ?? []),
      { kind: 'dialogue', order: line.order },
    ]);
  }
  for (const elements of elementsByBeat.values()) {
    assertContiguous(elements, (item) => item.order, 'Script element');
  }
}

export function structuredScriptContentHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

export function analyzeStructuredScript(
  script: StructuredScriptVersion,
  plotPlan: PlotPlanVersion,
): StructuredScriptAnalysis {
  const diagnostics: StructuredScriptAnalysis['diagnostics'][number][] = [];
  const scenesByContract = new Map(script.scenes.map((item) => [item.sceneContractId, item]));
  const beatsByContract = new Map(script.scriptBeats.map((item) => [item.beatContractId, item]));
  const communicatedByScene = new Map<string, Set<string>>();

  for (const line of script.dialogueLines) {
    const beat = script.scriptBeats.find((item) => item.scriptBeatId === line.scriptBeatId);
    if (beat === undefined) continue;
    const scene = script.scenes.find((item) => item.scriptSceneId === beat.scriptSceneId);
    if (scene === undefined) continue;
    const communicated = communicatedByScene.get(scene.sceneContractId) ?? new Set<string>();
    line.communicatedPropositionIds.forEach((id) => communicated.add(id));
    communicatedByScene.set(scene.sceneContractId, communicated);
  }

  for (const scene of plotPlan.sceneContracts) {
    if (!scenesByContract.has(scene.sceneContractId)) {
      diagnostics.push({
        code: 'SCRIPT_SCENE_CONTRACT_UNIMPLEMENTED',
        message: 'Scene Contract has no Script Scene implementation.',
        ownerId: scene.sceneContractId,
        ownerKind: 'scene_contract',
        severity: 'warning',
      });
      continue;
    }
    const communicated = communicatedByScene.get(scene.sceneContractId) ?? new Set<string>();
    for (const reveal of scene.disclosureContract.allowedReveals) {
      if (!communicated.has(reveal.propositionId)) {
        diagnostics.push({
          code: 'SCRIPT_ALLOWED_REVEAL_UNIMPLEMENTED',
          message: 'Allowed reveal has no explicit Dialogue Line implementation.',
          ownerId: reveal.propositionId,
          ownerKind: 'proposition',
          severity: 'info',
        });
      }
    }
  }
  for (const beat of plotPlan.beatContracts) {
    if (!beatsByContract.has(beat.beatContractId)) {
      diagnostics.push({
        code: 'SCRIPT_BEAT_CONTRACT_UNIMPLEMENTED',
        message: 'Beat Contract has no Script Beat implementation.',
        ownerId: beat.beatContractId,
        ownerKind: 'beat_contract',
        severity: 'warning',
      });
    }
  }
  for (const beat of script.scriptBeats) {
    const hasAction = script.actionBlocks.some((item) => item.scriptBeatId === beat.scriptBeatId);
    const hasDialogue = script.dialogueLines.some(
      (item) => item.scriptBeatId === beat.scriptBeatId,
    );
    if (!hasAction && !hasDialogue) {
      diagnostics.push({
        code: 'SCRIPT_BEAT_WITHOUT_ELEMENTS',
        message: 'Script Beat has no Action Block or Dialogue Line.',
        ownerId: beat.scriptBeatId,
        ownerKind: 'script_beat',
        severity: 'warning',
      });
    }
  }

  diagnostics.sort((left, right) =>
    `${left.code}:${left.ownerId}`.localeCompare(`${right.code}:${right.ownerId}`),
  );
  return {
    diagnostics,
    plotPlanVersionId: plotPlan.plotPlanVersionId,
    projectId: script.projectId,
    structuredScriptVersionId: script.structuredScriptVersionId,
  };
}

function ids<T>(items: readonly T[], select: (item: T) => string, label: string): Set<string> {
  const values = items.map(select);
  uniqueList(values, label);
  return new Set(values);
}

function uniqueList(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) invalid(`${label} references must be unique.`);
}

function assertContiguous<T>(
  items: readonly T[],
  select: (item: T) => number,
  label: string,
): void {
  const orders = items.map(select).sort((left, right) => left - right);
  orders.forEach((order, index) => {
    if (order !== index) invalid(`${label} order must be contiguous and start at zero.`);
  });
}

function requireRef(value: string, allowed: ReadonlySet<string>, label: string): void {
  if (!allowed.has(value)) invalid(`${label} reference is invalid.`);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

function invalid(message: string): never {
  throw new NarrativeError('VALIDATION_ERROR', message);
}
