import { createHash } from 'node:crypto';

import {
  type StoryDevelopmentWorkflow,
  type StoryWorkflowOutputSnapshot,
  type StoryWorkflowStageId,
} from '@narrativeos/contracts';

import type {
  StoryWorkflowStoredState,
  StoryWorkflowFacts,
} from './sqlite-story-workflow-repository';
import { STORY_WORKFLOW_STAGE_DEFINITIONS, stageIndex } from './story-workflow-definition';

type Requirement = StoryDevelopmentWorkflow['stages'][number]['requirements'][number];

export function composeStoryWorkflow(
  projectId: string,
  state: StoryWorkflowStoredState,
): StoryDevelopmentWorkflow {
  let upstreamIsStale = false;
  const stages = STORY_WORKFLOW_STAGE_DEFINITIONS.map((definition, index) => {
    const requirements = requirementsFor(definition.stageId, state, index);
    const completion = state.completions.get(definition.stageId) ?? null;
    const output = outputFor(definition.stageId, state.facts);
    const ownOutputChanged =
      completion !== null && completion.output.fingerprint !== output.fingerprint;
    const isStale = completion !== null && (ownOutputChanged || upstreamIsStale);
    const readiness = isStale
      ? 'stale'
      : completion !== null
        ? 'complete'
        : requirements.some((requirement) => requirement.kind === 'hard' && !requirement.satisfied)
          ? 'blocked'
          : 'ready';
    const stage = {
      completion,
      description: definition.description,
      isActive: (state.run?.activeStageId ?? 'creative_brief') === definition.stageId,
      label: definition.label,
      readiness,
      requirements,
      stageId: definition.stageId,
      staleReason: isStale
        ? ownOutputChanged
          ? '该阶段确认后，上游正式资产已经变化，需要重新检查并确认。'
          : '前置阶段已过期，该阶段需要沿依赖链重新确认。'
        : null,
    } as const;
    if (isStale) upstreamIsStale = true;
    return stage;
  });
  const completed = stages.filter(({ readiness }) => readiness === 'complete').length;
  const stale = stages.filter(({ readiness }) => readiness === 'stale').length;
  return {
    activeStageId: state.run?.activeStageId ?? 'creative_brief',
    definitionReleaseId: 'nos.workflow.story-development:v1',
    progress: { completed, stale, total: 8 },
    projectId,
    stages,
    status: completed === 8 ? 'complete' : 'active',
    updatedAt: state.run?.updatedAt ?? null,
    version: state.run?.version ?? 0,
    workflowRunId: state.run?.workflowRunId ?? null,
  };
}

export function outputFor(
  stageId: StoryWorkflowStageId,
  facts: StoryWorkflowFacts,
): StoryWorkflowOutputSnapshot {
  const values: readonly (string | number | null)[] =
    stageId === 'creative_brief'
      ? [facts.mode, facts.targetCanonScopeId, facts.ontologyReleaseId]
      : stageId === 'story_core'
        ? [facts.storyDesignVersionId]
        : stageId === 'world_building'
          ? [...facts.entityVersionIds, ...facts.assertionIds]
          : stageId === 'storyline'
            ? [...facts.eventVersionIds]
            : stageId === 'plot_structure' || stageId === 'scene_planning'
              ? stageId === 'plot_structure'
                ? [facts.plotStructureFingerprint ?? facts.plotPlanVersionId]
                : [facts.plotSceneFingerprint ?? facts.plotPlanVersionId]
              : [facts.storyBaselineId, facts.plotPlanVersionId, facts.sceneCount, facts.beatCount];
  const refs: StoryWorkflowOutputSnapshot['refs'] = [];
  if (stageId === 'creative_brief') {
    if (facts.targetCanonScopeId !== null)
      refs.push({ kind: 'target_canon', refId: facts.targetCanonScopeId });
    if (facts.ontologyReleaseId !== null)
      refs.push({ kind: 'ontology_release', refId: facts.ontologyReleaseId });
  } else if (stageId === 'story_core' && facts.storyDesignVersionId !== null) {
    refs.push({ kind: 'story_design_version', refId: facts.storyDesignVersionId });
  } else if (stageId === 'plot_structure' || stageId === 'scene_planning') {
    if (facts.plotPlanVersionId !== null)
      refs.push({ kind: 'plot_plan_version', refId: facts.plotPlanVersionId });
  } else if (facts.storyBaselineId !== null) {
    refs.push({ kind: 'story_baseline', refId: facts.storyBaselineId });
    if (
      (stageId === 'validation' || stageId === 'script_handoff') &&
      facts.plotPlanVersionId !== null
    ) {
      refs.push({ kind: 'plot_plan_version', refId: facts.plotPlanVersionId });
    }
  }
  return {
    fingerprint: createHash('sha256')
      .update(JSON.stringify([stageId, values]))
      .digest('hex'),
    metrics: {
      assertions: facts.assertionIds.length,
      beats: facts.beatCount,
      characters: facts.characterEntityVersionIds.length,
      entities: facts.entityVersionIds.length,
      events: facts.eventVersionIds.length,
      locations: facts.locationEntityVersionIds.length,
      scenes: facts.sceneCount,
    },
    refs,
  };
}

function requirementsFor(
  stageId: StoryWorkflowStageId,
  state: StoryWorkflowStoredState,
  index: number,
): Requirement[] {
  const facts = state.facts;
  const requirements: Requirement[] = [];
  if (index > 0) {
    const previous = STORY_WORKFLOW_STAGE_DEFINITIONS[index - 1];
    if (previous !== undefined) {
      const current = completionsAreCurrentThrough(state, index - 1);
      requirements.push(
        requirement(
          `${stageId}.previous`,
          'hard',
          `完成“${previous.label}”`,
          current ? `“${previous.label}”已确认。` : `请先完成并确认“${previous.label}”。`,
          current,
        ),
      );
    }
  }
  if (stageId === 'creative_brief') {
    requirements.push(
      requirement(
        'creative_brief.narrative',
        'hard',
        '初始化故事项目',
        '故事项目、目标正典和本体已建立。',
        facts.mode !== null,
      ),
    );
  } else if (stageId === 'story_core') {
    requirements.push(
      requirement(
        'story_core.title',
        'hard',
        '确定标题',
        '故事标题不能为空。',
        Boolean(facts.title?.trim()),
      ),
    );
    requirements.push(
      requirement(
        'story_core.logline',
        'hard',
        '确定一句话故事',
        '一句话故事不能为空。',
        Boolean(facts.logline?.trim()),
      ),
    );
    requirements.push(
      requirement(
        'story_core.theme',
        'soft',
        '补充主题方向',
        '建议在进入人物与世界前明确主题方向。',
        Boolean(facts.themeDirection?.trim()),
      ),
    );
  } else if (stageId === 'world_building') {
    requirements.push(
      requirement(
        'world_building.character',
        'hard',
        '建立主要角色',
        '至少需要一个正式角色实体。',
        facts.characterEntityVersionIds.length > 0,
      ),
    );
    requirements.push(
      requirement(
        'world_building.location',
        'soft',
        '建立主要地点',
        '建议至少建立一个正式地点实体。',
        facts.locationEntityVersionIds.length > 0,
      ),
    );
  } else if (stageId === 'storyline') {
    requirements.push(
      requirement(
        'storyline.events',
        'hard',
        '建立故事事件',
        '至少需要一个正式故事事件。',
        facts.eventVersionIds.length > 0,
      ),
    );
  } else if (stageId === 'plot_structure') {
    requirements.push(
      requirement(
        'plot_structure.plan',
        'hard',
        '发布剧情结构',
        '需要一版正式 Plot Plan。',
        facts.plotPlanVersionId !== null,
      ),
    );
  } else if (stageId === 'scene_planning') {
    requirements.push(
      requirement(
        'scene_planning.scenes',
        'hard',
        '建立场景契约',
        'Plot Plan 至少需要一个场景契约。',
        facts.sceneCount > 0,
      ),
    );
    requirements.push(
      requirement(
        'scene_planning.beats',
        'hard',
        '建立节拍契约',
        'Plot Plan 至少需要一个节拍契约。',
        facts.beatCount > 0,
      ),
    );
  } else if (stageId === 'validation') {
    requirements.push(
      requirement(
        'validation.baseline',
        'hard',
        '锁定当前故事基线',
        '当前故事基线必须存在。',
        facts.storyBaselineId !== null,
      ),
    );
    requirements.push(
      requirement(
        'validation.review',
        'soft',
        '人工复核软诊断',
        '确认人物弧、戏剧承诺、因果链和场景覆盖。',
        false,
      ),
    );
  } else {
    requirements.push(
      requirement(
        'script_handoff.plot',
        'hard',
        '保留剧情与场景输入',
        '剧本交接需要正式 Plot Plan。',
        facts.plotPlanVersionId !== null,
      ),
    );
  }
  return requirements;
}

function requirement(
  suffix: string,
  kind: 'hard' | 'soft',
  label: string,
  message: string,
  satisfied: boolean,
): Requirement {
  return { kind, label, message, requirementId: `nos.workflow.story.${suffix}`, satisfied };
}

function completionsAreCurrentThrough(
  state: StoryWorkflowStoredState,
  finalIndex: number,
): boolean {
  return STORY_WORKFLOW_STAGE_DEFINITIONS.slice(0, finalIndex + 1).every(({ stageId }) => {
    const completion = state.completions.get(stageId);
    return completion?.output.fingerprint === outputFor(stageId, state.facts).fingerprint;
  });
}

export function assertStageCanComplete(
  workflow: StoryDevelopmentWorkflow,
  stageId: StoryWorkflowStageId,
): void {
  const stage = workflow.stages[stageIndex(stageId)];
  if (stage === undefined) throw new Error('Story workflow stage definition is missing.');
  if (!stage.isActive) throw new Error('Only the active story workflow stage can be completed.');
  const blocking = stage.requirements.filter(
    ({ kind, satisfied }) => kind === 'hard' && !satisfied,
  );
  if (blocking.length > 0) throw new Error(blocking.map(({ label }) => label).join('、'));
}
