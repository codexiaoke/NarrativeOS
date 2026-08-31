import { createHash } from 'node:crypto';

import type { PlotPlanAnalysis, PlotPlanDraft, PlotPlanVersion } from '@narrativeos/contracts';

import { NarrativeError } from './narrative';

type ObligationState = PlotPlanDraft['dramaticObligations'][number]['lifecycleState'];
type StateDelta = PlotPlanDraft['sceneContracts'][number]['stateDeltaRequirements'][number];

const TERMINAL_OBLIGATION_STATES: readonly ObligationState[] = [
  'fulfilled',
  'intentionally_abandoned',
  'invalidated',
];

export function validatePlotPlanDraft(plan: PlotPlanDraft, previous: PlotPlanVersion | null): void {
  const threadIds = ids(plan.plotThreads, (item) => item.plotThreadId, 'Plot Thread');
  const obligationIds = ids(
    plan.dramaticObligations,
    (item) => item.dramaticObligationId,
    'Dramatic Obligation',
  );
  const arcIds = ids(plan.arcContracts, (item) => item.arcContractId, 'Arc Contract');
  const sceneIds = ids(plan.sceneContracts, (item) => item.sceneContractId, 'Scene Contract');
  const beatIds = ids(plan.beatContracts, (item) => item.beatContractId, 'Beat Contract');
  ids(plan.episodeContracts, (item) => item.episodeContractId, 'Episode Contract');
  ids(plan.sceneTreatments, (item) => item.sceneTreatmentId, 'Scene Treatment');
  const primaryThreads = plan.plotThreads.filter((thread) => thread.kind === 'primary');
  if (primaryThreads.length !== 1) {
    invalid('Plot Plan must contain exactly one primary Plot Thread.');
  }

  const episodeKeys = new Set<string>();
  const assignedSceneIds = new Set<string>();
  const episodesBySeason = new Map<number, number[]>();
  for (const episode of plan.episodeContracts) {
    const key = `${episode.seasonNumber}:${episode.episodeNumber}`;
    if (episodeKeys.has(key)) invalid('Episode season and number must be unique.');
    episodeKeys.add(key);
    episodesBySeason.set(episode.seasonNumber, [
      ...(episodesBySeason.get(episode.seasonNumber) ?? []),
      episode.episodeNumber,
    ]);
    uniqueList(episode.sceneContractIds, 'Episode Scene Contract');
    requireRefs(episode.sceneContractIds, sceneIds, 'Episode Scene Contract');
    for (const sceneId of episode.sceneContractIds) {
      if (assignedSceneIds.has(sceneId)) {
        invalid('A Scene Contract can belong to only one Episode Contract.');
      }
      assignedSceneIds.add(sceneId);
    }
  }
  for (const numbers of episodesBySeason.values()) {
    const ordered = [...numbers].sort((left, right) => left - right);
    ordered.forEach((number, index) => {
      if (number !== index + 1) invalid('Episode numbers must be contiguous within a season.');
    });
  }
  for (const sceneId of sceneIds) {
    if (!assignedSceneIds.has(sceneId)) {
      invalid('Every Scene Contract must belong to one Episode Contract.');
    }
  }

  for (const thread of plan.plotThreads) {
    uniqueList(thread.participantCharacterIds, 'Plot Thread participant');
    uniqueList(thread.arcContractIds, 'Plot Thread Arc Contract');
    requireRefs(thread.arcContractIds, arcIds, 'Plot Thread Arc Contract');
    requireOptionalRef(thread.startSceneContractId, sceneIds, 'Plot Thread start Scene Contract');
    requireOptionalRef(thread.endSceneContractId, sceneIds, 'Plot Thread end Scene Contract');
  }

  const previousObligations = new Map(
    (previous?.dramaticObligations ?? []).map((item) => [item.dramaticObligationId, item]),
  );
  for (const obligation of plan.dramaticObligations) {
    requireRef(obligation.plotThreadId, threadIds, 'Dramatic Obligation Plot Thread');
    requireRef(
      obligation.setupSceneContractId,
      sceneIds,
      'Dramatic Obligation setup Scene Contract',
    );
    requireOptionalRef(
      obligation.actualPayoffSceneContractId,
      sceneIds,
      'Dramatic Obligation payoff Scene Contract',
    );
    if (
      obligation.lifecycleState === 'fulfilled' &&
      obligation.actualPayoffSceneContractId === null
    ) {
      invalid('Fulfilled Dramatic Obligation requires an actual payoff Scene Contract.');
    }
    if (
      obligation.lifecycleState === 'intentionally_abandoned' &&
      obligation.authorReason === null
    ) {
      invalid('Intentionally abandoned Dramatic Obligation requires an author reason.');
    }
    const old = previousObligations.get(obligation.dramaticObligationId);
    if (old !== undefined) {
      assertObligationTransition(old.lifecycleState, obligation.lifecycleState);
    }
  }

  for (const arc of plan.arcContracts) {
    if (arc.subject.kind === 'plot_thread') {
      requireRef(arc.subject.plotThreadId, threadIds, 'Arc subject Plot Thread');
    }
    uniqueList(arc.requiredStoryEventIds, 'Arc required Story Event');
    uniqueList(arc.forbiddenStoryEventIds, 'Arc forbidden Story Event');
    disjoint(
      arc.requiredStoryEventIds,
      arc.forbiddenStoryEventIds,
      'Arc required and forbidden Story Events',
    );
    uniqueList(arc.obligationIds, 'Arc Dramatic Obligation');
    requireRefs(arc.obligationIds, obligationIds, 'Arc Dramatic Obligation');
  }

  for (const scene of plan.sceneContracts) {
    uniqueList(scene.plotThreadIds, 'Scene Plot Thread');
    requireRefs(scene.plotThreadIds, threadIds, 'Scene Plot Thread');
    uniqueList(scene.presentCharacterIds, 'Scene present Character');
    if (!scene.presentCharacterIds.includes(scene.povCharacterId)) {
      invalid('Scene POV Character must be present in the Scene Contract.');
    }
    uniqueList(scene.requiredStoryEventIds, 'Scene required Story Event');
    uniqueList(scene.forbiddenStoryEventIds, 'Scene forbidden Story Event');
    disjoint(
      scene.requiredStoryEventIds,
      scene.forbiddenStoryEventIds,
      'Scene required and forbidden Story Events',
    );
    uniqueList(scene.advancesObligationIds, 'Scene advanced Dramatic Obligation');
    uniqueList(scene.closesObligationIds, 'Scene closed Dramatic Obligation');
    requireRefs(scene.advancesObligationIds, obligationIds, 'Scene advanced Dramatic Obligation');
    requireRefs(scene.closesObligationIds, obligationIds, 'Scene closed Dramatic Obligation');
    disjoint(
      scene.advancesObligationIds,
      scene.closesObligationIds,
      'Scene advanced and closed Dramatic Obligations',
    );
    uniqueList(
      scene.disclosureContract.mustNotRevealPropositionIds,
      'Scene must-not-reveal Proposition',
    );
    disjoint(
      scene.disclosureContract.allowedReveals.map((item) => item.propositionId),
      scene.disclosureContract.mustNotRevealPropositionIds,
      'Scene allowed and forbidden disclosure Propositions',
    );
    scene.stateDeltaRequirements.forEach((delta) =>
      validateDelta(delta, obligationIds, 'Scene State Delta'),
    );
  }

  const beatsByScene = new Map<string, PlotPlanDraft['beatContracts'][number][]>();
  for (const beat of plan.beatContracts) {
    requireRef(beat.sceneContractId, sceneIds, 'Beat parent Scene Contract');
    requireOptionalRef(beat.previousBeatContractId, beatIds, 'Beat previous anchor');
    requireOptionalRef(beat.nextBeatContractId, beatIds, 'Beat next anchor');
    uniqueList(beat.referencedStoryEventIds, 'Beat Story Event');
    beat.stateDeltaRequirements.forEach((delta) =>
      validateDelta(delta, obligationIds, 'Beat State Delta'),
    );
    beatsByScene.set(beat.sceneContractId, [
      ...(beatsByScene.get(beat.sceneContractId) ?? []),
      beat,
    ]);
  }
  for (const sceneId of sceneIds) {
    const beats = [...(beatsByScene.get(sceneId) ?? [])].sort(
      (left, right) => left.order - right.order,
    );
    if (beats.length === 0) invalid('Every Scene Contract requires at least one Beat Contract.');
    beats.forEach((beat, index) => {
      if (beat.order !== index) invalid('Beat order must be contiguous and start at zero.');
      const previousId = beats[index - 1]?.beatContractId ?? null;
      const nextId = beats[index + 1]?.beatContractId ?? null;
      if (beat.previousBeatContractId !== previousId || beat.nextBeatContractId !== nextId) {
        invalid('Beat anchors must match the ordered Beat sequence within the Scene Contract.');
      }
    });
  }

  const treatmentsByScene = new Set<string>();
  const treatmentElementIds = new Set<string>();
  for (const treatment of plan.sceneTreatments) {
    requireRef(treatment.sceneContractId, sceneIds, 'Scene Treatment parent Scene Contract');
    if (treatmentsByScene.has(treatment.sceneContractId)) {
      invalid('A Scene Contract can have at most one Scene Treatment.');
    }
    treatmentsByScene.add(treatment.sceneContractId);
    const scene = plan.sceneContracts.find(
      (candidate) => candidate.sceneContractId === treatment.sceneContractId,
    );
    if (scene === undefined) invalid('Scene Treatment parent Scene Contract is missing.');
    const participantIds = ids(
      treatment.participants,
      (item) => item.characterId,
      'Scene Treatment participant',
    );
    for (const participantId of participantIds) {
      if (!scene.presentCharacterIds.includes(participantId)) {
        invalid('Scene Treatment participant must be present in the Scene Contract.');
      }
    }
    for (const element of treatment.elements) {
      if (treatmentElementIds.has(element.sceneTreatmentElementId)) {
        invalid('Scene Treatment Element identifiers must be unique across a Plot Plan.');
      }
      treatmentElementIds.add(element.sceneTreatmentElementId);
      uniqueList(element.referencedStoryEventIds, 'Scene Treatment Element Story Event');
      if (element.kind === 'dialogue') {
        requireRef(element.speakerCharacterId, participantIds, 'Scene Treatment speaker');
        uniqueList(element.addresseeCharacterIds, 'Scene Treatment addressee');
        requireRefs(element.addresseeCharacterIds, participantIds, 'Scene Treatment addressee');
        if (element.addresseeCharacterIds.includes(element.speakerCharacterId)) {
          invalid('Scene Treatment speaker cannot address themself.');
        }
      }
    }
  }

  const climax = plan.climaxContract;
  requireRef(climax.primaryPlotThreadId, threadIds, 'Climax primary Plot Thread');
  if (primaryThreads[0]?.plotThreadId !== climax.primaryPlotThreadId) {
    invalid('Climax Contract must reference the primary Plot Thread.');
  }
  if (!primaryThreads[0]?.participantCharacterIds.includes(climax.protagonistCharacterId)) {
    invalid('Climax protagonist must participate in the primary Plot Thread.');
  }
  for (const [values, label] of [
    [climax.requiredSetupObligationIds, 'Climax setup Dramatic Obligation'],
    [climax.mustResolveObligationIds, 'Climax required Dramatic Obligation'],
    [climax.allowedUnresolvedObligationIds, 'Climax unresolved Dramatic Obligation'],
  ] as const) {
    uniqueList(values, label);
    requireRefs(values, obligationIds, label);
  }
  disjoint(
    climax.mustResolveObligationIds,
    climax.allowedUnresolvedObligationIds,
    'Climax resolved and unresolved Dramatic Obligations',
  );
  uniqueList(climax.predecessorStoryEventIds, 'Climax predecessor Story Event');
  climax.irreversibleStateDeltaRequirements.forEach((delta) =>
    validateDelta(delta, obligationIds, 'Climax State Delta'),
  );
}

export function plotPlanContentHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

export function currentPlotPlanDiscourseOrdinal(
  version: Pick<PlotPlanVersion, 'sceneContracts'>,
): number {
  return version.sceneContracts.reduce(
    (latest, scene) =>
      Math.max(latest, scene.discourseRange.endOrdinal ?? scene.discourseRange.startOrdinal),
    0,
  );
}

export function analyzePlotPlan(
  version: PlotPlanVersion,
  discourseOrdinal: number,
): PlotPlanAnalysis {
  const obligations = version.dramaticObligations.map((obligation) => ({
    dramaticObligationId: obligation.dramaticObligationId,
    dueStatus: dueStatus(obligation, discourseOrdinal),
    lifecycleState: obligation.lifecycleState,
  }));
  const diagnostics: PlotPlanAnalysis['diagnostics'][number][] = [];
  obligations.forEach((obligation) => {
    if (obligation.dueStatus === 'overdue') {
      diagnostics.push({
        code: 'PLOT_OBLIGATION_OVERDUE',
        message: 'Dramatic Obligation has passed its allowed payoff window.',
        ownerId: obligation.dramaticObligationId,
        ownerKind: 'dramatic_obligation',
        severity: 'warning',
      });
    }
  });
  version.plotThreads.forEach((thread) => {
    if (thread.kind === 'secondary' && thread.arcContractIds.length === 0) {
      diagnostics.push({
        code: 'PLOT_SECONDARY_THREAD_WITHOUT_ARC',
        message: 'Secondary Plot Thread has no Arc Contract.',
        ownerId: thread.plotThreadId,
        ownerKind: 'plot_thread',
        severity: 'warning',
      });
    }
  });
  version.sceneContracts.forEach((scene) => {
    if (
      scene.advancesObligationIds.length === 0 &&
      scene.closesObligationIds.length === 0 &&
      scene.stateDeltaRequirements.length === 0 &&
      scene.disclosureContract.allowedReveals.length === 0
    ) {
      diagnostics.push({
        code: 'PLOT_SCENE_WITHOUT_PROGRESSION',
        message: 'Scene Contract has no explicit state, disclosure, or obligation progression.',
        ownerId: scene.sceneContractId,
        ownerKind: 'scene_contract',
        severity: 'info',
      });
    }
  });
  diagnostics.sort((left, right) =>
    `${left.code}:${left.ownerId}`.localeCompare(`${right.code}:${right.ownerId}`),
  );
  return {
    diagnostics,
    discourseOrdinal,
    obligations,
    plotPlanVersionId: version.plotPlanVersionId,
    projectId: version.projectId,
  };
}

function validateDelta(delta: StateDelta, obligationIds: Set<string>, label: string): void {
  if (delta.kind === 'obligation_transition_required') {
    requireRef(delta.obligationId, obligationIds, `${label} Dramatic Obligation`);
    assertObligationTransition(delta.fromState, delta.toState);
    return;
  }
  if (delta.kind === 'epistemic_transition_required' && delta.fromStance === delta.toStance) {
    invalid(`${label} Epistemic transition must change stance.`);
  }
  if (delta.kind === 'disclosure_transition_required' && delta.fromState === delta.toState) {
    invalid(`${label} Disclosure transition must change state.`);
  }
}

function assertObligationTransition(from: ObligationState, to: ObligationState): void {
  if (from === to) return;
  if (TERMINAL_OBLIGATION_STATES.includes(from)) {
    invalid('Terminal Dramatic Obligation cannot transition or reopen.');
  }
  if (from === 'opened' && to !== 'advanced') {
    invalid('Opened Dramatic Obligation must advance before reaching a terminal state.');
  }
  if (from === 'advanced' && !TERMINAL_OBLIGATION_STATES.includes(to)) {
    invalid('Advanced Dramatic Obligation can only transition to a terminal state.');
  }
}

function dueStatus(
  obligation: PlotPlanVersion['dramaticObligations'][number],
  ordinal: number,
): PlotPlanAnalysis['obligations'][number]['dueStatus'] {
  if (TERMINAL_OBLIGATION_STATES.includes(obligation.lifecycleState)) return 'resolved';
  if (ordinal < obligation.payoffDiscourseRange.startOrdinal) return 'pending';
  const end = obligation.payoffDiscourseRange.endOrdinal;
  if (end !== null && ordinal >= end) return 'overdue';
  return 'due';
}

function ids<T>(items: readonly T[], select: (item: T) => string, label: string): Set<string> {
  const values = items.map(select);
  uniqueList(values, label);
  return new Set(values);
}

function uniqueList(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) invalid(`${label} references must be unique.`);
}

function requireRef(value: string, allowed: ReadonlySet<string>, label: string): void {
  if (!allowed.has(value)) invalid(`${label} reference is invalid.`);
}

function requireRefs(values: readonly string[], allowed: ReadonlySet<string>, label: string): void {
  values.forEach((value) => requireRef(value, allowed, label));
}

function requireOptionalRef(
  value: string | null,
  allowed: ReadonlySet<string>,
  label: string,
): void {
  if (value !== null) requireRef(value, allowed, label);
}

function disjoint(left: readonly string[], right: readonly string[], label: string): void {
  const rightSet = new Set(right);
  if (left.some((value) => rightSet.has(value))) invalid(`${label} must be disjoint.`);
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
