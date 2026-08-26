import type {
  CreativeBriefAgentWorkspace,
  PlotPlanSnapshot,
  StoryAgentWorkspace,
  StoryAssertion,
  StoryDevelopmentWorkflow,
  StoryEntityVersion,
  StoryEventVersion,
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

export function calculateStoryWorkbenchCounts({
  assertions,
  briefWorkspace,
  entities,
  events,
  plotPlan,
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
  readonly storyWorkspace: StoryAgentWorkspace;
  readonly storylineWorkspace: StoryStageAgentWorkspace;
  readonly workflow: StoryDevelopmentWorkflow | null;
  readonly worldWorkspace: StoryStageAgentWorkspace;
}): StoryWorkbenchCounts {
  const pending = [briefWorkspace, storyWorkspace, worldWorkspace, storylineWorkspace].reduce(
    (total, workspace) =>
      total +
      (workspace.latestCandidate?.status === 'pending' ? 1 : 0) +
      (workspace.decisions ?? []).filter(({ status }) => status === 'pending').length,
    0,
  );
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
