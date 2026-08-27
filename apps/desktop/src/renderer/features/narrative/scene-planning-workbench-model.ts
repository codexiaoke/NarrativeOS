import type {
  CreativeDecision,
  CreativeDecisionOption,
  PlotPlanDraft,
  PlotPlanVersion,
  StoryPlotStageProposal,
} from '@narrativeos/contracts';

type SceneProposal = Extract<StoryPlotStageProposal, { readonly stageId: 'scene_planning' }>;

export const DEFAULT_SCENE_PLANNING_INSTRUCTION =
  '基于已确认的剧情结构，规划紧接当前正式计划的下一场。把这一场写成普通人能直接阅读的完整剧情：明确环境氛围、至少两名在场人物各自的目标与策略、按顺序发生的动作和自然对白、潜台词、转折与离场钩子。只使用本地知识图谱中的人物、地点和事实，不要一次展开整部作品，并说明下一批范围。';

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
  const removedTreatmentIds = new Set(proposal?.changeSet.removedSceneTreatmentIds ?? []);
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
  const treatments = new Map<
    string,
    PlotPlanDraft['sceneTreatments'][number] | PlotPlanVersion['sceneTreatments'][number]
  >(
    (formal.sceneTreatments ?? [])
      .filter(
        (treatment) =>
          !removedTreatmentIds.has(treatment.sceneTreatmentId) &&
          !removedSceneIds.has(treatment.sceneContractId),
      )
      .map((treatment) => [treatment.sceneTreatmentId, treatment]),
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
  proposal?.changeSet.sceneTreatmentUpserts.forEach((treatment) => {
    treatments.set(treatment.sceneTreatmentId, treatment);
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
    changedTreatmentIds: new Set(
      proposal?.changeSet.sceneTreatmentUpserts.map((treatment) => treatment.sceneTreatmentId) ??
        [],
    ),
    removedBeatIds,
    removedSceneIds,
    scenes: [...scenes.values()].sort(
      (left, right) =>
        left.discourseRange.startOrdinal - right.discourseRange.startOrdinal ||
        left.sceneContractId.localeCompare(right.sceneContractId),
    ),
    treatments: [...treatments.values()],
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
