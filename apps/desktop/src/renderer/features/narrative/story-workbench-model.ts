import type {
  CreativeDecision,
  CreativeBriefAgentWorkspace,
  PlotPlanSnapshot,
  StoryAgentWorkspace,
  StoryAssertion,
  StoryCandidateReviewReadiness,
  StoryDevelopmentWorkflow,
  StoryEntityVersion,
  StoryEventVersion,
  StoryPlotStageAgentWorkspace,
  StoryStageAgentWorkspace,
  StoryWorkflowStageId,
} from '@narrativeos/contracts';

import type { StoryWorkspaceSection } from '../../app-routes';

export interface StoryWorkbenchCounts {
  readonly characters: number;
  readonly diagnostics: number;
  readonly events: number;
  readonly pending: number;
  readonly placesAndOrganizations: number;
  readonly plotThreads: number;
  readonly relationsAndRules: number;
  readonly scenes: number;
}

interface StoryCandidateReviewWorkspace {
  readonly latestCandidate: { readonly status: 'adopted' | 'pending' | 'rejected' } | null;
  readonly reviewReadiness?: StoryCandidateReviewReadiness;
}

export interface StoryReviewWorkspace {
  readonly decisions: readonly CreativeDecision[];
  readonly latestCandidate: {
    readonly content: {
      readonly decisionProposals?: readonly { readonly question: string }[] | undefined;
      readonly openQuestions?: readonly string[] | undefined;
    };
    readonly status: 'adopted' | 'pending' | 'rejected';
  } | null;
  readonly reviewReadiness?: StoryCandidateReviewReadiness;
}

export function actionableStoryDecisionCount(workspace: StoryReviewWorkspace): number {
  return actionableStoryDecisions(workspace).length;
}

export function actionableStoryDecisions(
  workspace: StoryReviewWorkspace,
): readonly CreativeDecision[] {
  if (workspace.reviewReadiness !== undefined && workspace.reviewReadiness.state !== 'actionable')
    return [];
  const candidate = workspace.latestCandidate;
  if (candidate === null) return [];
  const currentQuestions = new Set([
    ...(candidate.content.decisionProposals ?? []).map(({ question }) => question),
    ...(candidate.content.openQuestions ?? []),
  ]);
  return workspace.decisions.filter(
    ({ question, status }) => status === 'pending' && currentQuestions.has(question),
  );
}

export function isActionableStoryDecision(
  workspace: StoryReviewWorkspace,
  decisionId: string,
): boolean {
  return actionableStoryDecisions(workspace).some((decision) => decision.decisionId === decisionId);
}

export function hasActionableStoryCandidate(workspace: StoryCandidateReviewWorkspace): boolean {
  return (
    (workspace.reviewReadiness?.state === 'actionable' ||
      workspace.reviewReadiness === undefined) &&
    workspace.latestCandidate?.status === 'pending'
  );
}

export function staleStoryCandidateMessage(
  readiness: StoryCandidateReviewReadiness | undefined,
): string | null {
  if (readiness?.state !== 'stale') return null;
  return {
    base_classification_changed: '目标故事分类已经变化，这份候选仅保留在历史中，请重新生成。',
    base_handoff_changed: '剧本交接已经变化，这份候选仅保留在历史中，请重新生成。',
    base_plot_changed: '正式剧情计划已经变化，这份候选仅保留在历史中，请重新生成。',
    base_script_changed: '正式剧本已经变化，这份候选仅保留在历史中，请重新生成。',
    base_story_changed: '正式故事基线已经变化，这份候选仅保留在历史中，请重新生成。',
    target_canon_changed: '目标正典已经变化，这份候选仅保留在历史中，请重新生成。',
  }[readiness.reason];
}

export function calculateStoryWorkbenchCounts({
  assertions,
  briefWorkspace,
  entities,
  events,
  plotPlan,
  plotWorkspace,
  sceneWorkspace,
  storyWorkspace,
  storylineWorkspace,
  workflow,
  worldWorkspace,
}: {
  readonly assertions: readonly StoryAssertion[];
  readonly briefWorkspace: CreativeBriefAgentWorkspace;
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly plotWorkspace: StoryPlotStageAgentWorkspace;
  readonly sceneWorkspace: StoryPlotStageAgentWorkspace;
  readonly storyWorkspace: StoryAgentWorkspace;
  readonly storylineWorkspace: StoryStageAgentWorkspace;
  readonly workflow: StoryDevelopmentWorkflow | null;
  readonly worldWorkspace: StoryStageAgentWorkspace;
}): StoryWorkbenchCounts {
  const pending = [
    { stageId: 'creative_brief', workspace: briefWorkspace },
    { stageId: 'story_core', workspace: storyWorkspace },
    { stageId: 'world_building', workspace: worldWorkspace },
    { stageId: 'storyline', workspace: storylineWorkspace },
    { stageId: 'plot_structure', workspace: plotWorkspace },
    { stageId: 'scene_planning', workspace: sceneWorkspace },
  ].reduce((total, item) => {
    if (workflow !== null && workflow.activeStageId !== item.stageId) return total;
    return (
      total +
      (hasActionableStoryCandidate(item.workspace) ? 1 : 0) +
      actionableStoryDecisionCount(item.workspace)
    );
  }, 0);
  const diagnostics =
    workflow?.stages.reduce(
      (total, stage) =>
        total +
        (stage.staleReason === null ? 0 : 1) +
        stage.requirements.filter(({ satisfied }) => !satisfied).length,
      0,
    ) ?? 0;

  return {
    characters: entities.filter(({ entityTypeId }) => entityTypeId === 'nos.core.character').length,
    diagnostics,
    events: events.length,
    pending,
    placesAndOrganizations: entities.filter(
      ({ entityTypeId }) =>
        entityTypeId === 'nos.core.location' || entityTypeId === 'nos.core.organization',
    ).length,
    plotThreads: plotPlan?.currentVersion?.plotThreads.length ?? 0,
    relationsAndRules:
      assertions.filter(({ predicateKind }) => predicateKind === 'relation').length +
      entities.filter(({ entityTypeId }) => entityTypeId === 'nos.core.world_rule').length,
    scenes: plotPlan?.currentVersion?.sceneContracts.length ?? 0,
  };
}

export function sectionForStage(stageId: StoryWorkflowStageId): StoryWorkspaceSection {
  const sections: Readonly<Record<StoryWorkflowStageId, StoryWorkspaceSection>> = {
    creative_brief: 'setting',
    plot_structure: 'plot',
    scene_planning: 'scenes',
    script_handoff: 'diagnostics',
    storyline: 'storyline',
    story_core: 'core',
    validation: 'diagnostics',
    world_building: 'characters',
  };
  return sections[stageId];
}

export function stageForSection(
  section: StoryWorkspaceSection,
  activeStageId: StoryWorkflowStageId,
): StoryWorkflowStageId {
  const stages: Partial<Record<StoryWorkspaceSection, StoryWorkflowStageId>> = {
    characters: 'world_building',
    core: 'story_core',
    plot: 'plot_structure',
    relations: 'world_building',
    scenes: 'scene_planning',
    setting: 'creative_brief',
    storyline: 'storyline',
    world: 'world_building',
  };
  return stages[section] ?? activeStageId;
}
