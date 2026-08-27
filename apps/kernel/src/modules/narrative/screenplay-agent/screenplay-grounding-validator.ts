import type {
  PlotPlanVersion,
  ScreenplayAgentProposal,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { NarrativeError } from '../domain/narrative';
import { validateStructuredScriptDraft } from '../domain/structured-script';

export function normalizeScreenplayProposalStructure(
  proposal: ScreenplayAgentProposal,
): ScreenplayAgentProposal {
  const scenes = proposal.script.scenes.map((scene, order) => ({ ...scene, order }));
  const scriptBeats = scenes.flatMap((scene) =>
    proposal.script.scriptBeats
      .filter((beat) => beat.scriptSceneId === scene.scriptSceneId)
      .sort(compareOrderedIds)
      .map((beat, order) => ({ ...beat, order })),
  );
  const actionBlocks = proposal.script.actionBlocks.map((action) => ({ ...action }));
  const dialogueLines = proposal.script.dialogueLines.map((line) => ({ ...line }));
  const performanceBeats = proposal.script.performanceBeats.map((beat) => ({ ...beat }));
  for (const scriptBeat of scriptBeats) {
    const elements = [
      ...actionBlocks
        .filter((item) => item.scriptBeatId === scriptBeat.scriptBeatId)
        .map((item) => ({ id: item.scriptActionBlockId, item, kind: 'action' as const })),
      ...dialogueLines
        .filter((item) => item.scriptBeatId === scriptBeat.scriptBeatId)
        .map((item) => ({ id: item.dialogueLineId, item, kind: 'dialogue' as const })),
      ...performanceBeats
        .filter((item) => item.scriptBeatId === scriptBeat.scriptBeatId)
        .map((item) => ({ id: item.scriptPerformanceBeatId, item, kind: 'performance' as const })),
    ].sort((left, right) => left.item.order - right.item.order || left.id.localeCompare(right.id));
    elements.forEach((element, order) => {
      element.item.order = order;
    });
  }
  return {
    ...proposal,
    script: {
      ...proposal.script,
      actionBlocks,
      dialogueLines,
      performanceBeats,
      scenes,
      scriptBeats,
    },
  };
}

export function validateGroundedScreenplayProposal(
  proposal: ScreenplayAgentProposal,
  plot: PlotPlanVersion,
  world: WorldStateSnapshot,
  episode?: PlotPlanVersion['episodeContracts'][number],
): void {
  validateStructuredScriptDraft(proposal.script, plot);
  if (proposal.script.scenes.length > 6) invalid('Screenplay batch exceeds the six-scene limit.');
  const selectedEpisode = episode ?? plot.episodeContracts[0];
  if (selectedEpisode === undefined) invalid('Screenplay requires a selected Episode Contract.');

  const orderedPlotScenes = [...plot.sceneContracts]
    .sort((left, right) => left.discourseRange.startOrdinal - right.discourseRange.startOrdinal)
    .filter((scene) => selectedEpisode.sceneContractIds.includes(scene.sceneContractId));
  const expectedSceneIds = orderedPlotScenes
    .slice(0, proposal.script.scenes.length)
    .map((scene) => scene.sceneContractId);
  if (proposal.coverage.sceneContractIds.some((id, index) => id !== expectedSceneIds[index])) {
    invalid('Screenplay batch must cover the first unimplemented Plot scenes in order.');
  }

  const entityIds = new Set(world.entities.map((entity) => entity.storyEntityId));
  const eventIds = new Set(world.events.map((event) => event.storyEventId));
  for (const line of proposal.script.dialogueLines) {
    if (!entityIds.has(line.speakerCharacterId)) {
      invalid('Dialogue speaker is not present in the locked Story Graph.');
    }
    if (line.communicatedPropositionIds.length > 0) {
      invalid('Dialogue propositions require a locked Proposition context.');
    }
    assertKnownEvents(line.referencedStoryEventIds, eventIds);
  }
  for (const action of proposal.script.actionBlocks) {
    assertKnownEvents(action.referencedStoryEventIds, eventIds);
  }
  validatePreservedSceneTreatmentDialogue(proposal, plot);
}

export function validatePreservedSceneTreatmentDialogue(
  proposal: ScreenplayAgentProposal,
  plot: Pick<PlotPlanVersion, 'sceneTreatments'>,
): void {
  const sceneContractByScriptScene = new Map(
    proposal.script.scenes.map((scene) => [scene.scriptSceneId, scene.sceneContractId]),
  );
  const sceneContractByScriptBeat = new Map(
    proposal.script.scriptBeats.map((beat) => [
      beat.scriptBeatId,
      sceneContractByScriptScene.get(beat.scriptSceneId),
    ]),
  );
  const dialogueByScene = new Map<
    string,
    ScreenplayAgentProposal['script']['dialogueLines'][number][]
  >();
  for (const line of proposal.script.dialogueLines) {
    const sceneContractId = sceneContractByScriptBeat.get(line.scriptBeatId);
    if (sceneContractId === undefined) continue;
    dialogueByScene.set(sceneContractId, [...(dialogueByScene.get(sceneContractId) ?? []), line]);
  }
  const coveredSceneIds = new Set(proposal.coverage.sceneContractIds);
  for (const treatment of plot.sceneTreatments) {
    if (!coveredSceneIds.has(treatment.sceneContractId)) continue;
    const sceneDialogue = dialogueByScene.get(treatment.sceneContractId) ?? [];
    for (const element of treatment.elements) {
      if (
        element.kind === 'dialogue' &&
        element.preservation === 'preserve_exact' &&
        !sceneDialogue.some(
          (line) =>
            line.speakerCharacterId === element.speakerCharacterId && line.text === element.text,
        )
      ) {
        invalid('Screenplay must preserve the exact locked Scene Treatment dialogue.');
      }
    }
  }
}

function assertKnownEvents(ids: readonly string[], known: ReadonlySet<string>): void {
  if (ids.some((id) => !known.has(id))) {
    invalid('Script references an event outside the locked Story Graph.');
  }
}

function invalid(message: string): never {
  throw new NarrativeError('VALIDATION_ERROR', message);
}

function compareOrderedIds(
  left: { readonly order: number; readonly scriptBeatId: string },
  right: { readonly order: number; readonly scriptBeatId: string },
): number {
  return left.order - right.order || left.scriptBeatId.localeCompare(right.scriptBeatId);
}
