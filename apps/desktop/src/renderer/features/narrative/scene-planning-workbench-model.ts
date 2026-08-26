import type {
  CreativeDecision,
  CreativeDecisionOption,
  PlotPlanDraft,
  PlotPlanVersion,
  StoryPlotStageProposal,
} from '@narrativeos/contracts';

type SceneProposal = Extract<StoryPlotStageProposal, { readonly stageId: 'scene_planning' }>;

export const DEFAULT_SCENE_PLANNING_INSTRUCTION =
  '基于已确认的剧情结构，只规划紧接当前正式计划的下一场，最多两个节拍。保留结构锚点，明确这一场的目标、阻力、转折、出口、人物、地点和义务推进；不要尝试一次展开整部作品，并说明下一批范围。';

export function createSceneDecisionSelectionInstruction(
  decision: CreativeDecision,
  option: CreativeDecisionOption,
): string {
  return `我选择场景规划决策“${decision.question}”中的方案“${option.label}”（${option.optionId}）。请把这个方向落实为新的 Scene/Beat ChangeSet，只重发受影响的新增、修改或撤回项。具体方向：${option.description}。需要考虑的影响：${option.impact}`;
}

export function composeScenePlanningPreview(
  formal: PlotPlanVersion,
  proposal: SceneProposal | null,
) {
  const removedSceneIds = new Set(proposal?.changeSet.removedSceneContractIds ?? []);
  const removedBeatIds = new Set(proposal?.changeSet.removedBeatContractIds ?? []);
  const scenes = new Map<
    string,
    PlotPlanDraft['sceneContracts'][number] | PlotPlanVersion['sceneContracts'][number]
  >(
    formal.sceneContracts
      .filter((scene) => !removedSceneIds.has(scene.sceneContractId))
      .map((scene) => [scene.sceneContractId, scene]),
  );
  const beats = new Map<
    string,
    PlotPlanDraft['beatContracts'][number] | PlotPlanVersion['beatContracts'][number]
  >(
    formal.beatContracts
      .filter(
        (beat) =>
          !removedBeatIds.has(beat.beatContractId) && !removedSceneIds.has(beat.sceneContractId),
      )
      .map((beat) => [beat.beatContractId, beat]),
  );
  proposal?.changeSet.sceneContractUpserts.forEach((scene) => {
    const previous = scenes.get(scene.sceneContractId);
    scenes.set(scene.sceneContractId, {
      advancesObligationIds: scene.advancesObligationIds,
      closesObligationIds: scene.closesObligationIds,
      disclosureContract: previous?.disclosureContract ?? {
        allowedReveals: [],
        mustNotRevealPropositionIds: [],
      },
      discourseRange: unitRange(scene.discourseStartOrdinal),
      exitState: scene.exitState,
      forbiddenStoryEventIds: previous?.forbiddenStoryEventIds ?? [],
      goal: scene.goal,
      hook: scene.hook,
      locationStoryEntityId: scene.locationStoryEntityId,
      nextPreconditions: previous?.nextPreconditions ?? [],
      obstacle: scene.obstacle,
      plotThreadIds: scene.plotThreadIds,
      povCharacterId: scene.povCharacterId,
      preconditions: previous?.preconditions ?? [],
      presentCharacterIds: scene.presentCharacterIds,
      productionNotes: previous?.productionNotes ?? '',
      realizationConstraints: previous?.realizationConstraints ?? [],
      requiredActions: scene.requiredActions,
      requiredChoices: previous?.requiredChoices ?? [],
      requiredStoryEventIds: previous?.requiredStoryEventIds ?? [],
      sceneContractId: scene.sceneContractId,
      stateDeltaRequirements: previous?.stateDeltaRequirements ?? [],
      title: scene.title,
      turn: scene.turn,
      worldRange: unitRange(scene.worldStartOrdinal),
    });
  });
  proposal?.changeSet.beatContractUpserts.forEach((beat) => {
    const previous = beats.get(beat.beatContractId);
    beats.set(beat.beatContractId, {
      ...beat,
      nextBeatContractId: previous?.nextBeatContractId ?? null,
      previousBeatContractId: previous?.previousBeatContractId ?? null,
      referencedStoryEventIds: previous?.referencedStoryEventIds ?? [],
      stateDeltaRequirements: previous?.stateDeltaRequirements ?? [],
    });
  });
  return {
    beats: [...beats.values()].sort(
      (left, right) =>
        left.sceneContractId.localeCompare(right.sceneContractId) || left.order - right.order,
    ),
    changedBeatIds: new Set(
      proposal?.changeSet.beatContractUpserts.map((beat) => beat.beatContractId) ?? [],
    ),
    changedSceneIds: new Set(
      proposal?.changeSet.sceneContractUpserts.map((scene) => scene.sceneContractId) ?? [],
    ),
    removedBeatIds,
    removedSceneIds,
    scenes: [...scenes.values()].sort(
      (left, right) =>
        left.discourseRange.startOrdinal - right.discourseRange.startOrdinal ||
        left.sceneContractId.localeCompare(right.sceneContractId),
    ),
  };
}

function unitRange(startOrdinal: number): {
  readonly endOrdinal: number | null;
  readonly startOrdinal: number;
} {
  return {
    endOrdinal: startOrdinal === 2_147_483_647 ? null : startOrdinal + 1,
    startOrdinal,
  };
}
