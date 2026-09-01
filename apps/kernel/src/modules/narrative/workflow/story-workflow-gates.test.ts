import { randomUUID } from 'node:crypto';

import type { StoryWorkflowStageCompletion, StoryWorkflowStageId } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import type { StoryWorkflowStoredState } from './sqlite-story-workflow-repository';
import {
  assertStageCanActivate,
  assertStageCanComplete,
  composeStoryWorkflow,
  outputFor,
} from './story-workflow-gates';

const projectId = randomUUID();

function facts() {
  return {
    assertionIds: ['assertion-1'],
    beatCount: 4,
    characterEntityVersionIds: ['character-v1'],
    entityVersionIds: ['character-v1', 'location-v1'],
    episodeCount: 2,
    episodesWithScenesCount: 2,
    eventVersionIds: ['event-v1'],
    locationEntityVersionIds: ['location-v1'],
    profiledCharacterEntityVersionIds: ['character-v1'],
    relationAssertionIds: ['assertion-1'],
    logline: '角色必须作出选择。',
    mode: 'original' as const,
    ontologyReleaseId: 'core:narrative:v1',
    plotPlanVersionId: 'plot-v1',
    plotSceneFingerprint: 'scene-fingerprint-v1',
    plotStructureFingerprint: 'structure-fingerprint-v1',
    sceneCount: 2,
    scenesWithBeatsCount: 2,
    scenesWithTreatmentsCount: 2,
    storyBaselineId: 'baseline-v1',
    storyCoreContentHash: 'story-core-hash-v1',
    storyDesignVersionId: 'design-v1',
    targetCanonScopeId: 'canon-target',
    targetClassificationVersionId: 'classification-v1',
    themeDirection: '选择与代价',
    title: '选择',
    worldRuleEntityVersionIds: ['world-rule-v1'],
    validationReportVersionId: 'validation-v1',
    validationReportContentHash: 'validation-hash-v1',
    validationReportPassingAndCurrent: true,
    worldBuildingAssertionIds: ['assertion-1'],
    scriptHandoffVersionId: 'handoff-v1',
    scriptHandoffContentHash: 'handoff-hash-v1',
    scriptHandoffIsCurrent: true,
  };
}

function completeState(): StoryWorkflowStoredState {
  const currentFacts = facts();
  const stageIds: readonly StoryWorkflowStageId[] = [
    'creative_brief',
    'story_core',
    'world_building',
    'storyline',
    'plot_structure',
    'scene_planning',
    'validation',
    'script_handoff',
  ];
  return {
    completions: new Map(
      stageIds.map((stageId, index) => [
        stageId,
        {
          completedAt: '2026-08-25T00:00:00.000Z',
          completedBy: 'user',
          completionId: randomUUID(),
          output: outputFor(stageId, currentFacts),
          reason: '确认',
          stageId,
          workflowVersion: index + 1,
        } satisfies StoryWorkflowStageCompletion,
      ]),
    ),
    facts: currentFacts,
    run: {
      activeStageId: 'script_handoff',
      createdAt: '2026-08-25T00:00:00.000Z',
      updatedAt: '2026-08-25T00:00:00.000Z',
      version: 8,
      workflowRunId: randomUUID(),
    },
  };
}

describe('story workflow gates', () => {
  it('marks all eight stages complete when their immutable output fingerprints are current', () => {
    const workflow = composeStoryWorkflow(projectId, completeState());
    expect(workflow.status).toBe('complete');
    expect(workflow.progress).toEqual({ completed: 8, stale: 0, total: 8 });
  });

  it('propagates an upstream Story Core change through every downstream completion', () => {
    const state = completeState();
    const changed: StoryWorkflowStoredState = {
      ...state,
      facts: { ...state.facts, storyDesignVersionId: 'design-v2' },
    };
    const workflow = composeStoryWorkflow(projectId, changed);
    expect(workflow.stages[0]?.readiness).toBe('complete');
    expect(workflow.stages[1]?.readiness).toBe('stale');
    expect(workflow.stages.slice(2).every(({ readiness }) => readiness === 'stale')).toBe(true);
    expect(workflow.progress).toEqual({ completed: 1, stale: 7, total: 8 });
  });

  it('does not invalidate World Building when Storyline adds its own assertions', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      facts: {
        ...state.facts,
        assertionIds: [...state.facts.assertionIds, 'event-effect', 'event-cause'],
        eventVersionIds: [...state.facts.eventVersionIds, 'event-v2'],
      },
      completions: new Map([...state.completions].filter(([stageId]) => stageId !== 'storyline')),
      run: state.run === null ? null : { ...state.run, activeStageId: 'storyline' },
    });

    expect(workflow.stages[2]?.readiness).toBe('complete');
    expect(workflow.stages[3]?.readiness).toBe('ready');
    expect(() => assertStageCanComplete(workflow, 'storyline')).not.toThrow();
  });

  it('still invalidates World Building when a world-owned assertion changes', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      facts: {
        ...state.facts,
        assertionIds: [...state.facts.assertionIds, 'world-relation-2'],
        worldBuildingAssertionIds: [...state.facts.worldBuildingAssertionIds, 'world-relation-2'],
      },
    });

    expect(workflow.stages[2]?.readiness).toBe('stale');
    expect(workflow.stages.slice(3).every(({ readiness }) => readiness === 'stale')).toBe(true);
  });

  it('requires a target classification and makes the workflow stale when it changes', () => {
    const state = completeState();
    const missing = composeStoryWorkflow(projectId, {
      ...state,
      completions: new Map(),
      facts: { ...state.facts, targetClassificationVersionId: null },
      run: state.run === null ? null : { ...state.run, activeStageId: 'creative_brief' },
    });
    expect(missing.stages[0]?.readiness).toBe('blocked');

    const changed = composeStoryWorkflow(projectId, {
      ...state,
      facts: { ...state.facts, targetClassificationVersionId: 'classification-v2' },
    });
    expect(changed.stages.every(({ readiness }) => readiness === 'stale')).toBe(true);
  });

  it('blocks a historical completion when a newly required hard gate is missing', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      facts: { ...state.facts, targetClassificationVersionId: null },
      run: state.run === null ? null : { ...state.run, activeStageId: 'creative_brief' },
    });

    expect(workflow.stages[0]?.readiness).toBe('blocked');
    expect(workflow.stages.slice(1).every(({ readiness }) => readiness === 'stale')).toBe(true);
    expect(() => assertStageCanComplete(workflow, 'creative_brief')).toThrow('确认目标故事分类');
  });

  it('blocks Story Core until a complete typed document is adopted', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      completions: new Map(
        [...state.completions].filter(([stageId]) => stageId === 'creative_brief'),
      ),
      facts: { ...state.facts, storyCoreContentHash: null },
      run: state.run === null ? null : { ...state.run, activeStageId: 'story_core' },
    });

    expect(workflow.stages[1]?.readiness).toBe('blocked');
    expect(() => assertStageCanComplete(workflow, 'story_core')).toThrow('形成完整故事核心');
  });

  it('allows activating a stage whose own output is missing after its previous stage is current', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      completions: new Map(
        [...state.completions].filter(([stageId]) =>
          ['creative_brief', 'story_core'].includes(stageId),
        ),
      ),
      facts: {
        ...state.facts,
        characterEntityVersionIds: [],
        profiledCharacterEntityVersionIds: [],
      },
      run: state.run === null ? null : { ...state.run, activeStageId: 'story_core' },
    });

    expect(workflow.stages[2]?.readiness).toBe('blocked');
    expect(() => assertStageCanActivate(workflow, 'world_building')).not.toThrow();
    expect(() => assertStageCanActivate(workflow, 'storyline')).toThrow('完成“人物与世界”');
  });

  it('blocks World Building and every downstream stage when no formal location exists', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      facts: {
        ...state.facts,
        entityVersionIds: state.facts.characterEntityVersionIds,
        locationEntityVersionIds: [],
      },
      run: state.run === null ? null : { ...state.run, activeStageId: 'world_building' },
    });
    const worldBuilding = workflow.stages.find(({ stageId }) => stageId === 'world_building');

    expect(worldBuilding?.readiness).toBe('blocked');
    expect(worldBuilding?.requirements).toContainEqual(
      expect.objectContaining({
        kind: 'hard',
        requirementId: 'nos.workflow.story.world_building.location',
        satisfied: false,
      }),
    );
    expect(workflow.stages.slice(3).every(({ readiness }) => readiness === 'stale')).toBe(true);
    expect(() => assertStageCanComplete(workflow, 'world_building')).toThrow('建立主要地点');
    expect(() => assertStageCanActivate(workflow, 'storyline')).toThrow('完成“人物与世界”');
  });

  it('blocks Scene Planning until every episode and scene is ready for screenplay', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      completions: new Map(
        [...state.completions].filter(([stageId]) => stageId !== 'scene_planning'),
      ),
      facts: {
        ...state.facts,
        episodesWithScenesCount: 1,
        scenesWithBeatsCount: 1,
        scenesWithTreatmentsCount: 0,
      },
      run: state.run === null ? null : { ...state.run, activeStageId: 'scene_planning' },
    });
    const stage = workflow.stages.find(({ stageId }) => stageId === 'scene_planning');

    expect(stage?.readiness).toBe('blocked');
    expect(stage?.description).toBe(
      '把剧情结构拆成完整场景和场内节拍，为后续剧本写作提供清晰依据。',
    );
    expect(stage?.requirements.map(({ message }) => message).join('\n')).not.toMatch(
      /场景契约|节拍契约|Plot Plan/u,
    );
    expect(
      stage?.requirements.map(({ requirementId, satisfied }) => [requirementId, satisfied]),
    ).toEqual(
      expect.arrayContaining([
        ['nos.workflow.story.scene_planning.scenes', false],
        ['nos.workflow.story.scene_planning.beats', false],
        ['nos.workflow.story.scene_planning.treatments', false],
      ]),
    );
    expect(() => assertStageCanComplete(workflow, 'scene_planning')).toThrow('为每一集建立场景');
  });

  it('blocks validation and handoff until their immutable artifacts match current inputs', () => {
    const state = completeState();
    const withoutFinalization: StoryWorkflowStoredState = {
      ...state,
      completions: new Map(
        [...state.completions].filter(
          ([stageId]) => !['validation', 'script_handoff'].includes(stageId),
        ),
      ),
      facts: {
        ...state.facts,
        validationReportPassingAndCurrent: false,
        scriptHandoffIsCurrent: false,
      },
      run: state.run === null ? null : { ...state.run, activeStageId: 'validation' },
    };
    const validation = composeStoryWorkflow(projectId, withoutFinalization);
    expect(validation.stages[6]?.readiness).toBe('blocked');
    expect(
      validation.stages[6]?.requirements.find(({ requirementId }) =>
        requirementId.endsWith('validation.report'),
      )?.satisfied,
    ).toBe(false);
  });

  it('marks validation and handoff stale when a new report supersedes the locked report', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      facts: {
        ...state.facts,
        validationReportContentHash: 'validation-hash-v2',
        validationReportVersionId: 'validation-v2',
      },
    });
    expect(workflow.stages[6]?.readiness).toBe('stale');
    expect(workflow.stages[7]?.readiness).toBe('stale');
  });

  it('keeps structure current but refreshes exact scene lineage after a version-only rotation', () => {
    const state = completeState();
    const workflow = composeStoryWorkflow(projectId, {
      ...state,
      facts: { ...state.facts, plotPlanVersionId: 'plot-v2' },
      run: state.run === null ? null : { ...state.run, activeStageId: 'scene_planning' },
    });

    expect(workflow.stages[4]?.readiness).toBe('complete');
    expect(workflow.stages[5]?.readiness).toBe('stale');
    expect(workflow.stages[5]?.staleReason).toContain('正式资产已经变化');
    expect(workflow.stages.slice(6).every(({ readiness }) => readiness === 'stale')).toBe(true);
    expect(
      workflow.stages[5]?.requirements.find(({ requirementId }) =>
        requirementId.endsWith('.previous'),
      )?.satisfied,
    ).toBe(true);
    expect(() => assertStageCanComplete(workflow, 'scene_planning')).not.toThrow();
  });
});
