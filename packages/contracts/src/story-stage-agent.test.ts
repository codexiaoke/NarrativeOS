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
          supersedesAssertionId: null,
          worldRange: { endOrdinal: null, startOrdinal: 0 },
        },
      ],
      assertionEnds: [],
      entities: [
        {
          aliases: [],
          description: '守护灯塔的人。',
          displayName: '守塔人',
          entityTypeId: 'nos.core.character',
          narrativeProfile: null,
          proposedEntityKey: 'keeper',
        },
        {
          aliases: [],
          description: '北岸最后的灯塔。',
          displayName: '北岸灯塔',
          entityTypeId: 'nos.core.location',
          narrativeProfile: null,
          proposedEntityKey: 'lighthouse',
        },
      ],
      entityRevisions: [],
      openQuestions: [],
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

  it('accepts AI-generated world decisions with mutually exclusive options', () => {
    const proposal = worldBuildingProposalSchema.parse({
      assertions: [],
      decisionProposals: [
        {
          allowCustom: true,
          context: '不同规则会改变人物隐瞒秘密的方式。',
          options: [
            {
              description: '雾灯只会回应血亲。',
              impact: '强化家族宿命与继承冲突。',
              label: '血脉规则',
              optionId: 'bloodline',
            },
            {
              description: '任何愿意牺牲记忆的人都能点灯。',
              impact: '把冲突转向选择和代价。',
              label: '记忆代价',
              optionId: 'memory_price',
            },
          ],
          question: '雾灯选择守望者的规则是什么？',
          recommendationReason: '记忆代价能直接驱动人物行动。',
          recommendedOptionId: 'memory_price',
        },
      ],
      entities: [
        {
          aliases: [],
          description: '会选择守望者的古老灯塔。',
          displayName: '雾灯',
          entityTypeId: 'nos.core.world_rule',
          proposedEntityKey: 'fog_lamp',
        },
      ],
      openQuestions: [],
      rationale: '建立可驱动冲突的世界规则。',
      stageId: 'world_building',
      summary: '雾灯拥有明确选择规则。',
    });

    expect(proposal.decisionProposals?.[0]?.recommendedOptionId).toBe('memory_price');
  });

  it('validates storyline batches and participant uniqueness', () => {
    const proposal = {
      events: [
        {
          action: '守塔人点亮信号灯。',
          causalPredecessors: [],
          discourseRange: { endOrdinal: 2, startOrdinal: 1 },
          eventType: 'decision',
          evidenceNote: '用户采用 Agent 提出的高潮选择。',
          location: { storyEntityId: id(4) },
          objective: '向海上的船只发出警告。',
          outcome: '信号灯亮起。',
          participants: [{ role: 'actor', storyEntityId: id(5) }],
          proposedEventKey: 'light_signal',
          stateDeltas: [],
          title: '守塔人决定点亮信号灯',
          trigger: '风暴逼近海岸。',
          turn: '守塔人违背禁令启动灯塔。',
          worldRange: { endOrdinal: 2, startOrdinal: 1 },
        },
      ],
      eventRevisions: [],
      openQuestions: [],
      rationale: '建立第一条可追溯因果事件。',
      stageId: 'storyline',
      summary: '守塔人作出行动选择。',
    } as const;
    expect(storylineProposalSchema.parse(proposal)).toEqual(proposal);
    const causalProposal = storylineProposalSchema.safeParse({
      ...proposal,
      events: [
        {
          ...proposal.events[0],
          stateDeltas: [
            {
              discourseRange: { endOrdinal: null, startOrdinal: 2 },
              kind: 'assert_fact',
              predicateDefinitionId: 'nos.field.character.role_function',
              predicateKind: 'field',
              subject: { storyEntityId: id(5) },
              supersedesAssertionId: null,
              value: { kind: 'string', value: '成为守望者。' },
              worldRange: { endOrdinal: null, startOrdinal: 2 },
            },
          ],
        },
        {
          ...proposal.events[0],
          causalPredecessors: [{ kind: 'proposed', proposedEventKey: 'light_signal' }],
          proposedEventKey: 'answering_light',
          stateDeltas: [],
          title: '海面回应灯光',
          worldRange: { endOrdinal: 3, startOrdinal: 2 },
        },
      ],
    });
    expect(causalProposal.success, causalProposal.error?.message).toBe(true);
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

    expect(
      storylineProposalSchema.safeParse({
        ...proposal,
        events: [
          {
            ...proposal.events[0],
            causalPredecessors: [{ kind: 'proposed', proposedEventKey: 'answering_light' }],
          },
          {
            ...proposal.events[0],
            causalPredecessors: [{ kind: 'proposed', proposedEventKey: 'light_signal' }],
            proposedEventKey: 'answering_light',
            title: '海面回应灯光',
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      storylineProposalSchema.safeParse({
        ...proposal,
        events: [
          {
            ...proposal.events[0],
            causalPredecessors: [
              { kind: 'proposed', proposedEventKey: proposal.events[0].proposedEventKey },
            ],
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      storylineProposalSchema.safeParse({
        ...proposal,
        events: [
          {
            ...proposal.events[0],
            stateDeltas: [
              {
                assertionId: id(8),
                endWorldOrdinal: 1,
                kind: 'end_fact',
              },
            ],
          },
        ],
      }).success,
    ).toBe(false);
  });
});
