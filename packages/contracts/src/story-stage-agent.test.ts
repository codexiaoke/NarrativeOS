import { describe, expect, it } from 'vitest';

import {
  createNarrativeStartStoryStageAgentRunRequest,
  kernelRequestSchema,
  storylineProposalSchema,
  worldBuildingProposalSchema,
} from './index';

const id = (suffix: number) => `123e4567-e89b-42d3-a456-${String(suffix).padStart(12, '0')}`;

describe('story stage agent contracts', () => {
  it('registers a stage-bound Agent request in the Kernel protocol', () => {
    const request = createNarrativeStartStoryStageAgentRunRequest(id(1), {
      idempotencyKey: id(2),
      instruction: '建立主要人物与地点。',
      projectId: id(3),
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-model',
        providerId: 'loopback_openai',
      },
      stageId: 'world_building',
    });
    expect(kernelRequestSchema.parse(request)).toEqual(request);
  });

  it('accepts ontology-aware proposed refs and rejects dangling keys', () => {
    const proposal = {
      assertions: [
        {
          discourseRange: null,
          object: { kind: 'proposed', proposedEntityKey: 'lighthouse' },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
          subject: { kind: 'proposed', proposedEntityKey: 'keeper' },
          worldRange: { endOrdinal: null, startOrdinal: 0 },
        },
      ],
      entities: [
        {
          aliases: [],
          description: '守护灯塔的人。',
          displayName: '守塔人',
          entityTypeId: 'nos.core.character',
          proposedEntityKey: 'keeper',
        },
        {
          aliases: [],
          description: '北岸最后的灯塔。',
          displayName: '北岸灯塔',
          entityTypeId: 'nos.core.location',
          proposedEntityKey: 'lighthouse',
        },
      ],
      rationale: '建立核心角色和冲突发生地。',
      stageId: 'world_building',
      summary: '建立守塔人和北岸灯塔。',
    } as const;
    expect(worldBuildingProposalSchema.parse(proposal)).toEqual(proposal);
    expect(
      worldBuildingProposalSchema.safeParse({
        ...proposal,
        assertions: [
          {
            ...proposal.assertions[0],
            object: { kind: 'proposed', proposedEntityKey: 'missing' },
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('validates storyline batches and participant uniqueness', () => {
    const proposal = {
      events: [
        {
          discourseRange: { endOrdinal: 2, startOrdinal: 1 },
          eventType: 'decision',
          evidenceNote: '用户采用 Agent 提出的高潮选择。',
          location: { storyEntityId: id(4) },
          participants: [{ role: 'actor', storyEntityId: id(5) }],
          title: '守塔人决定点亮信号灯',
          worldRange: { endOrdinal: 2, startOrdinal: 1 },
        },
      ],
      rationale: '建立第一条可追溯因果事件。',
      stageId: 'storyline',
      summary: '守塔人作出行动选择。',
    } as const;
    expect(storylineProposalSchema.parse(proposal)).toEqual(proposal);
    expect(
      storylineProposalSchema.safeParse({
        ...proposal,
        events: [
          {
            ...proposal.events[0],
            participants: [proposal.events[0].participants[0], proposal.events[0].participants[0]],
          },
        ],
      }).success,
    ).toBe(false);
  });
});
