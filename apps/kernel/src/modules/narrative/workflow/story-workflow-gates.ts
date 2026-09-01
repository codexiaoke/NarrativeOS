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
    const missingHardRequirements = requirements.filter(
      (requirement) => requirement.kind === 'hard' && !requirement.satisfied,
    );
    const hasBlockingRequirement =
      completion === null
        ? missingHardRequirements.length > 0
        : missingHardRequirements.some(
            (requirement) => !requirement.requirementId.endsWith('.previous'),
          );
    const ownOutputChanged =
      completion !== null &&
      !storyWorkflowOutputsEqual(definition.stageId, completion.output, output);
    const isStale = completion !== null && (ownOutputChanged || upstreamIsStale);
    const readiness = hasBlockingRequirement
      ? 'blocked'
      : isStale
        ? 'stale'
        : completion !== null
          ? 'complete'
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
    if (isStale || hasBlockingRequirement) upstreamIsStale = true;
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
      ? [
          facts.mode,
          facts.targetCanonScopeId,
          facts.ontologyReleaseId,
          facts.targetClassificationVersionId,
        ]
      : stageId === 'story_core'
        ? [facts.storyDesignVersionId, facts.storyCoreContentHash]
        : stageId === 'world_building'
          ? [...facts.entityVersionIds, ...facts.worldBuildingAssertionIds]
          : stageId === 'storyline'
            ? [...facts.eventVersionIds]
            : stageId === 'plot_structure' || stageId === 'scene_planning'
              ? stageId === 'plot_structure'
                ? [facts.plotStructureFingerprint ?? facts.plotPlanVersionId]
                : [facts.plotSceneFingerprint ?? facts.plotPlanVersionId]
              : stageId === 'validation'
                ? [facts.validationReportVersionId, facts.validationReportContentHash]
                : [facts.scriptHandoffVersionId, facts.scriptHandoffContentHash];
  const refs: StoryWorkflowOutputSnapshot['refs'] = [];
  if (stageId === 'creative_brief') {
    if (facts.targetCanonScopeId !== null)
      refs.push({ kind: 'target_canon', refId: facts.targetCanonScopeId });
    if (facts.ontologyReleaseId !== null)
      refs.push({ kind: 'ontology_release', refId: facts.ontologyReleaseId });
    if (facts.targetClassificationVersionId !== null)
      refs.push({
        kind: 'narrative_classification_version',
        refId: facts.targetClassificationVersionId,
      });
  } else if (stageId === 'story_core' && facts.storyDesignVersionId !== null) {
    refs.push({ kind: 'story_design_version', refId: facts.storyDesignVersionId });
  } else if (stageId === 'plot_structure' || stageId === 'scene_planning') {
    if (facts.plotPlanVersionId !== null)
      refs.push({ kind: 'plot_plan_version', refId: facts.plotPlanVersionId });
  } else if (stageId === 'validation' && facts.validationReportVersionId !== null) {
    refs.push({ kind: 'validation_report_version', refId: facts.validationReportVersionId });
    if (facts.storyBaselineId !== null)
      refs.push({ kind: 'story_baseline', refId: facts.storyBaselineId });
    if (facts.plotPlanVersionId !== null)
      refs.push({ kind: 'plot_plan_version', refId: facts.plotPlanVersionId });
  } else if (stageId === 'script_handoff' && facts.scriptHandoffVersionId !== null) {
    refs.push({ kind: 'script_handoff_version', refId: facts.scriptHandoffVersionId });
    if (facts.storyBaselineId !== null)
      refs.push({ kind: 'story_baseline', refId: facts.storyBaselineId });
    if (facts.plotPlanVersionId !== null)
      refs.push({ kind: 'plot_plan_version', refId: facts.plotPlanVersionId });
  } else if (facts.storyBaselineId !== null) {
    refs.push({ kind: 'story_baseline', refId: facts.storyBaselineId });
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

export function storyWorkflowOutputRefsEqual(
  left: StoryWorkflowOutputSnapshot['refs'],
  right: StoryWorkflowOutputSnapshot['refs'],
): boolean {
  return (
    left.length === right.length &&
    left.every((ref, index) => ref.kind === right[index]?.kind && ref.refId === right[index]?.refId)
  );
}

export function storyWorkflowOutputsEqual(
  stageId: StoryWorkflowStageId,
  left: StoryWorkflowOutputSnapshot,
  right: StoryWorkflowOutputSnapshot,
): boolean {
  return (
    left.fingerprint === right.fingerprint &&
    (!stageTracksExactImmutableRefs(stageId) || storyWorkflowOutputRefsEqual(left.refs, right.refs))
  );
}

function stageTracksExactImmutableRefs(stageId: StoryWorkflowStageId): boolean {
  // These stages own a slice inside a larger immutable aggregate. A downstream write can rotate
  // the aggregate id without changing the slice; their semantic fingerprint remains authoritative.
  return !['world_building', 'storyline', 'plot_structure'].includes(stageId);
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
    requirements.push(
      requirement(
        'creative_brief.target_classification',
        'hard',
        '确认目标故事分类',
        '需要为目标正典确认时代、世界类型、题材、场域与基调。',
        facts.targetClassificationVersionId !== null,
      ),
    );
  } else if (stageId === 'story_core') {
    requirements.push(
      requirement(
        'story_core.document',
        'hard',
        '形成完整故事核心',
        '需要采用一份包含前提、主角驱动力、核心冲突、赌注、主题论证、故事引擎与情感承诺的完整故事核心稿。',
        facts.storyCoreContentHash !== null,
      ),
    );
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
        'world_building.character_dossier',
        'hard',
        '补全人物文字档案',
        '每个正式角色都需要故事功能、驱动力、矛盾、弧光和文字形象妆造档案。',
        facts.characterEntityVersionIds.length > 0 &&
          facts.profiledCharacterEntityVersionIds.length === facts.characterEntityVersionIds.length,
      ),
    );
    requirements.push(
      requirement(
        'world_building.location',
        'hard',
        '建立主要地点',
        '至少需要一个正式地点实体，故事事件不能用现实框架或其他实体冒充发生地点。',
        facts.locationEntityVersionIds.length > 0,
      ),
    );
    requirements.push(
      requirement(
        'world_building.relation',
        'soft',
        '建立关键关系',
        '建议至少建立一条人物、地点或组织之间的正式关系。',
        facts.relationAssertionIds.length > 0,
      ),
    );
    requirements.push(
      requirement(
        'world_building.rule',
        'soft',
        '明确世界规则',
        '若故事依赖特殊运行机制，建议建立正式世界规则档案。',
        facts.worldRuleEntityVersionIds.length > 0,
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
        '需要一版正式剧情规划。',
        facts.plotPlanVersionId !== null,
      ),
    );
  } else if (stageId === 'scene_planning') {
    requirements.push(
      requirement(
        'scene_planning.scenes',
        'hard',
        '为每一集建立场景',
        '每一集至少需要一个完整场景，不能把空分集交给剧本阶段。',
        facts.episodeCount > 0 && facts.episodesWithScenesCount === facts.episodeCount,
      ),
    );
    requirements.push(
      requirement(
        'scene_planning.beats',
        'hard',
        '为每个场景设计场内节拍',
        '每个场景至少需要一个场内节拍。',
        facts.sceneCount > 0 && facts.scenesWithBeatsCount === facts.sceneCount,
      ),
    );
    requirements.push(
      requirement(
        'scene_planning.treatments',
        'hard',
        '为每个场景完成可写作细化',
        '每个场景都需要动作、对白意图与离场钩子等完整场景细化。',
        facts.sceneCount > 0 && facts.scenesWithTreatmentsCount === facts.sceneCount,
      ),
    );
  } else if (stageId === 'validation') {
    requirements.push(
      requirement(
        'validation.report',
        'hard',
        '通过故事验证',
        '需要一份锁定当前 Story Baseline 与 Plot Plan 且无硬 Finding 的验证报告。',
        facts.validationReportPassingAndCurrent,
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
        'script_handoff.snapshot',
        'hard',
        '创建剧本交接快照',
        '需要锁定当前 Target Canon、Ontology、Story Baseline、Plot Plan 与通过的验证报告。',
        facts.scriptHandoffIsCurrent,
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
    return (
      completion !== undefined &&
      storyWorkflowOutputsEqual(stageId, completion.output, outputFor(stageId, state.facts))
    );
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

export function assertStageCanActivate(
  workflow: StoryDevelopmentWorkflow,
  stageId: StoryWorkflowStageId,
): void {
  const stage = workflow.stages[stageIndex(stageId)];
  if (stage === undefined) throw new Error('Story workflow stage definition is missing.');
  const blockingPrevious = stage.requirements.filter(
    ({ kind, requirementId, satisfied }) =>
      kind === 'hard' && requirementId.endsWith('.previous') && !satisfied,
  );
  if (blockingPrevious.length > 0) {
    throw new Error(blockingPrevious.map(({ label }) => label).join('、'));
  }
}
