import { randomUUID } from 'node:crypto';

import type { StoryWorkflowStageCompletion, StoryWorkflowStageId } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import type { StoryWorkflowStoredState } from './sqlite-story-workflow-repository';
import { composeStoryWorkflow, outputFor } from './story-workflow-gates';

const projectId = randomUUID();

function facts() {
  return {
    assertionIds: ['assertion-1'],
    beatCount: 4,
    characterEntityVersionIds: ['character-v1'],
    entityVersionIds: ['character-v1', 'location-v1'],
    eventVersionIds: ['event-v1'],
    locationEntityVersionIds: ['location-v1'],
    logline: '角色必须作出选择。',
    mode: 'original' as const,
    ontologyReleaseId: 'core:narrative:v1',
    plotPlanVersionId: 'plot-v1',
    plotSceneFingerprint: 'scene-fingerprint-v1',
    plotStructureFingerprint: 'structure-fingerprint-v1',
    sceneCount: 2,
    storyBaselineId: 'baseline-v1',
    storyDesignVersionId: 'design-v1',
    targetCanonScopeId: 'canon-target',
    themeDirection: '选择与代价',
    title: '选择',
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
});
