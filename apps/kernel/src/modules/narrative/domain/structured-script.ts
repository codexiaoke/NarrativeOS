import { createHash } from 'node:crypto';

import type {
  DialogueFlowSnapshot,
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
  ids(script.performanceBeats, (item) => item.scriptPerformanceBeatId, 'Performance Beat');
  ids(script.dialogueInteractions, (item) => item.dialogueInteractionId, 'Dialogue Interaction');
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
    readonly {
      readonly kind: 'action' | 'dialogue' | 'performance_beat';
      readonly order: number;
    }[]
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
  for (const beat of script.performanceBeats) {
    requireRef(beat.scriptBeatId, beatIds, 'Performance Beat parent Beat');
    elementsByBeat.set(beat.scriptBeatId, [
      ...(elementsByBeat.get(beat.scriptBeatId) ?? []),
      { kind: 'performance_beat', order: beat.order },
    ]);
  }
  for (const elements of elementsByBeat.values()) {
    assertContiguous(elements, (item) => item.order, 'Script element');
  }
  validateContinuousDialogueDraft(script);
}

export function validateContinuousDialogueDraft(script: StructuredScriptDraft): void {
  const beats = new Map(script.scriptBeats.map((beat) => [beat.scriptBeatId, beat]));
  const scenes = new Set(script.scenes.map((scene) => scene.scriptSceneId));
  const actions = new Map(
    script.actionBlocks.map((action) => [action.scriptActionBlockId, action]),
  );
  const lines = new Map(script.dialogueLines.map((line) => [line.dialogueLineId, line]));
  const linePositions = new Map<string, DialoguePosition>();

  for (const line of script.dialogueLines) {
    const beat = beats.get(line.scriptBeatId);
    if (beat === undefined || !scenes.has(beat.scriptSceneId)) {
      invalid('Dialogue Line parent hierarchy is invalid.');
    }
    linePositions.set(line.dialogueLineId, {
      beatOrder: beat.order,
      elementOrder: line.order,
      sceneId: beat.scriptSceneId,
    });
  }

  for (const beat of script.performanceBeats) {
    const parent = beats.get(beat.scriptBeatId);
    if (parent === undefined || !scenes.has(parent.scriptSceneId)) {
      invalid('Performance Beat parent hierarchy is invalid.');
    }
    if (beat.actionBlockId !== null) {
      const action = actions.get(beat.actionBlockId);
      if (action === undefined || action.scriptBeatId !== beat.scriptBeatId) {
        invalid('Performance Beat Action reference must belong to the same Script Beat.');
      }
    }
  }

  const continuationChildren = new Set<string>();
  for (const line of script.dialogueLines) {
    if (line.continuationOfDialogueLineId === null) continue;
    const anchor = lines.get(line.continuationOfDialogueLineId);
    if (anchor === undefined) invalid('Dialogue continuation reference is invalid.');
    const anchorPosition = requiredPosition(linePositions, anchor.dialogueLineId);
    const linePosition = requiredPosition(linePositions, line.dialogueLineId);
    if (
      anchorPosition.sceneId !== linePosition.sceneId ||
      comparePosition(anchorPosition, linePosition) >= 0
    ) {
      invalid('Dialogue continuation must reference an earlier line in the same Script Scene.');
    }
    if (
      anchor.speakerCharacterId !== line.speakerCharacterId ||
      anchor.language !== line.language
    ) {
      invalid('Dialogue continuation must preserve speaker and language.');
    }
    if (continuationChildren.has(anchor.dialogueLineId)) {
      invalid('A Dialogue Line cannot branch into multiple continuations.');
    }
    continuationChildren.add(anchor.dialogueLineId);
  }
  for (const line of script.dialogueLines) {
    const visited = new Set<string>();
    let cursor: typeof line | undefined = line;
    while (cursor !== undefined && cursor.continuationOfDialogueLineId !== null) {
      if (visited.has(cursor.dialogueLineId)) invalid('Dialogue continuation must be acyclic.');
      visited.add(cursor.dialogueLineId);
      cursor = lines.get(cursor.continuationOfDialogueLineId);
      if (cursor === undefined) invalid('Dialogue continuation reference is invalid.');
    }
  }

  const interactionKeys = new Set<string>();
  for (const interaction of script.dialogueInteractions) {
    const anchor = lines.get(interaction.anchorDialogueLineId);
    const entrant = lines.get(interaction.entrantDialogueLineId);
    if (anchor === undefined || entrant === undefined) {
      invalid('Dialogue Interaction endpoint is invalid.');
    }
    const anchorPosition = requiredPosition(linePositions, anchor.dialogueLineId);
    const entrantPosition = requiredPosition(linePositions, entrant.dialogueLineId);
    if (
      anchorPosition.sceneId !== entrantPosition.sceneId ||
      comparePosition(anchorPosition, entrantPosition) > 0
    ) {
      invalid('Dialogue Interaction entrant must not precede its same-Scene anchor.');
    }
    const key = `${anchor.dialogueLineId}:${entrant.dialogueLineId}:${interaction.timingRelation}`;
    if (interactionKeys.has(key)) invalid('Dialogue Interaction endpoints must be unique.');
    interactionKeys.add(key);
  }
}

export function structuredScriptContentHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

export function buildDialogueFlowSnapshot(input: {
  readonly script: StructuredScriptVersion;
  readonly scriptReleaseId: string;
  readonly scriptSceneId: string | null;
}): DialogueFlowSnapshot {
  const selectedScenes = input.script.scenes.filter(
    (scene) => input.scriptSceneId === null || scene.scriptSceneId === input.scriptSceneId,
  );
  if (selectedScenes.length === 0) {
    throw new NarrativeError('NOT_FOUND', 'Released Script Scene was not found.');
  }
  const scenes = selectedScenes.map((scene) => {
    const beats = input.script.scriptBeats
      .filter((beat) => beat.scriptSceneId === scene.scriptSceneId)
      .sort((left, right) => left.order - right.order);
    const beatIds = new Set(beats.map((beat) => beat.scriptBeatId));
    const beatOrder = new Map(beats.map((beat) => [beat.scriptBeatId, beat.order]));
    const dialogueLines = input.script.dialogueLines
      .filter((line) => beatIds.has(line.scriptBeatId))
      .sort((left, right) => compareScriptElements(left, right, beatOrder));
    const lineIds = new Set(dialogueLines.map((line) => line.dialogueLineId));
    const performanceBeats = input.script.performanceBeats
      .filter((beat) => beatIds.has(beat.scriptBeatId))
      .sort((left, right) => compareScriptElements(left, right, beatOrder));
    const dialogueInteractions = input.script.dialogueInteractions
      .filter(
        (interaction) =>
          lineIds.has(interaction.anchorDialogueLineId) &&
          lineIds.has(interaction.entrantDialogueLineId),
      )
      .sort((left, right) => left.dialogueInteractionId.localeCompare(right.dialogueInteractionId));
    const orderedElements = [
      ...input.script.actionBlocks
        .filter((action) => beatIds.has(action.scriptBeatId))
        .map((action) => ({
          beatOrder: beatOrder.get(action.scriptBeatId) ?? 0,
          elementId: action.scriptActionBlockId,
          elementKind: 'action' as const,
          elementOrder: action.order,
          scriptBeatId: action.scriptBeatId,
        })),
      ...dialogueLines.map((line) => ({
        beatOrder: beatOrder.get(line.scriptBeatId) ?? 0,
        elementId: line.dialogueLineId,
        elementKind: 'dialogue' as const,
        elementOrder: line.order,
        scriptBeatId: line.scriptBeatId,
      })),
      ...performanceBeats.map((beat) => ({
        beatOrder: beatOrder.get(beat.scriptBeatId) ?? 0,
        elementId: beat.scriptPerformanceBeatId,
        elementKind: 'performance_beat' as const,
        elementOrder: beat.order,
        scriptBeatId: beat.scriptBeatId,
      })),
    ].sort(
      (left, right) =>
        left.beatOrder - right.beatOrder ||
        left.elementOrder - right.elementOrder ||
        left.elementId.localeCompare(right.elementId),
    );
    return {
      continuationChains: continuationChains(dialogueLines),
      dialogueInteractions,
      dialogueLines,
      orderedElements,
      performanceBeats,
      scriptSceneId: scene.scriptSceneId,
    };
  });
  const content = {
    ruleVersion: 'nos.dialogue-flow:v1' as const,
    scenes,
    structuredScriptVersionId: input.script.structuredScriptVersionId,
  };
  return {
    contentHash: structuredScriptContentHash(content),
    projectId: input.script.projectId,
    ruleVersion: content.ruleVersion,
    scenes,
    scriptReleaseId: input.scriptReleaseId,
    structuredScriptVersionId: input.script.structuredScriptVersionId,
  };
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
    const hasPerformanceBeat = script.performanceBeats.some(
      (item) => item.scriptBeatId === beat.scriptBeatId,
    );
    if (!hasAction && !hasDialogue && !hasPerformanceBeat) {
      diagnostics.push({
        code: 'SCRIPT_BEAT_WITHOUT_ELEMENTS',
        message: 'Script Beat has no Action Block or Dialogue Line.',
        ownerId: beat.scriptBeatId,
        ownerKind: 'script_beat',
        severity: 'warning',
      });
    }
  }
  const interruptionAnchors = new Set(
    script.dialogueInteractions
      .filter((interaction) => interaction.interactionIntent === 'interruption')
      .map((interaction) => interaction.anchorDialogueLineId),
  );
  for (const line of script.dialogueLines) {
    if (/[—–-]|…$/u.test(line.text.slice(-1)) && !interruptionAnchors.has(line.dialogueLineId)) {
      diagnostics.push({
        code: 'SCRIPT_INTERRUPTION_MARK_WITHOUT_RELATION',
        message: 'Dialogue punctuation suggests interruption but no explicit relation is present.',
        ownerId: line.dialogueLineId,
        ownerKind: 'dialogue_line',
        severity: 'warning',
      });
    }
    if (
      line.continuationOfDialogueLineId !== null &&
      !interruptionAnchors.has(line.continuationOfDialogueLineId)
    ) {
      diagnostics.push({
        code: 'SCRIPT_CONTINUATION_WITHOUT_INTERRUPTION',
        message: 'Dialogue continuation has no explicit interruption on its anchor line.',
        ownerId: line.dialogueLineId,
        ownerKind: 'dialogue_line',
        severity: 'info',
      });
    }
  }
  for (const beat of script.performanceBeats) {
    if (beat.kind === 'reaction' && beat.actionBlockId === null) {
      diagnostics.push({
        code: 'SCRIPT_REACTION_WITHOUT_ACTION',
        message: 'Reaction beat has no same-Beat Action reference.',
        ownerId: beat.scriptPerformanceBeatId,
        ownerKind: 'performance_beat',
        severity: 'info',
      });
    }
    if (
      beat.kind === 'silence' &&
      beat.actionBlockId === null &&
      (beat.durationIntent.kind === 'qualitative'
        ? beat.durationIntent.value === 'long'
        : beat.durationIntent.kind === 'milliseconds' && beat.durationIntent.preferred >= 1_500)
    ) {
      diagnostics.push({
        code: 'SCRIPT_SILENCE_WITHOUT_ACTION',
        message: 'Long silence has no same-Beat Action reference for downstream coverage.',
        ownerId: beat.scriptPerformanceBeatId,
        ownerKind: 'performance_beat',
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

/**
 * Informational diagnostics describe useful downstream enrichment, but they do not make an
 * otherwise valid script unsafe to release. Warnings remain release blockers.
 */
export function blockingStructuredScriptReleaseDiagnostics(
  analysis: StructuredScriptAnalysis,
): StructuredScriptAnalysis['diagnostics'] {
  return analysis.diagnostics.filter((diagnostic) => diagnostic.severity === 'warning');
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

interface DialoguePosition {
  readonly beatOrder: number;
  readonly elementOrder: number;
  readonly sceneId: string;
}

function requiredPosition(
  positions: ReadonlyMap<string, DialoguePosition>,
  dialogueLineId: string,
): DialoguePosition {
  const position = positions.get(dialogueLineId);
  if (position === undefined) invalid('Dialogue position is unavailable.');
  return position;
}

function comparePosition(left: DialoguePosition, right: DialoguePosition): number {
  return left.beatOrder - right.beatOrder || left.elementOrder - right.elementOrder;
}

function compareScriptElements(
  left: { readonly order: number; readonly scriptBeatId: string },
  right: { readonly order: number; readonly scriptBeatId: string },
  beatOrder: ReadonlyMap<string, number>,
): number {
  return (
    (beatOrder.get(left.scriptBeatId) ?? 0) - (beatOrder.get(right.scriptBeatId) ?? 0) ||
    left.order - right.order
  );
}

function continuationChains(
  lines: readonly StructuredScriptVersion['dialogueLines'][number][],
): string[][] {
  const children = new Map<string, string>();
  const childIds = new Set<string>();
  for (const line of lines) {
    if (line.continuationOfDialogueLineId !== null) {
      children.set(line.continuationOfDialogueLineId, line.dialogueLineId);
      childIds.add(line.dialogueLineId);
    }
  }
  return lines
    .filter((line) => children.has(line.dialogueLineId) && !childIds.has(line.dialogueLineId))
    .map((line) => {
      const chain = [line.dialogueLineId];
      let child = children.get(line.dialogueLineId);
      while (child !== undefined) {
        chain.push(child);
        child = children.get(child);
      }
      return chain;
    });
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
