import {
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION,
  CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION,
  PROTOCOL_VERSION,
  type MainAgentStorylineDesignContent,
} from '@narrativeos/contracts';
import type {
  InternalKernelRequest,
  InternalKernelResponse,
} from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';
import { describe, expect, it, vi } from 'vitest';

import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import { ProjectAgentToolError } from './project-agent-query-service';
import {
  createStorylineContextView,
  normalizeStorylineEpisodeEndHooks,
  normalizeStorylineSelfPredecessors,
  ProjectMainAgentStorylineToolService,
  mergeStorylineDesignContent,
  storylineReviseDesignArgumentsSchema,
  storylineSaveDesignArgumentsSchema,
} from './project-main-agent-storyline-tool-service';

const PROJECT_ID = 'b899d28e-e9e5-4cb8-b45e-458944fa12f2';
const NOW = '2026-09-03T00:00:00.000Z';

describe('mergeStorylineDesignContent', () => {
  it('normalizes model null sentinels and removes premature episode-end hooks', () => {
    const [first, second] = storyline().events;
    expect(
      normalizeStorylineEpisodeEndHooks([
        { ...first!, episodeEndHook: 'null' },
        { ...second!, episodeEndHook: 'premature duplicate' },
        { ...second!, eventKey: 'e1c', episodeEndHook: 'real ending' },
      ]).map((event) => event.episodeEndHook),
    ).toEqual([null, null, 'real ending']);
  });

  it('removes only impossible self-predecessor references', () => {
    const [first, second] = storyline().events;
    expect(
      normalizeStorylineSelfPredecessors([
        { ...first!, predecessorEventKeys: [first!.eventKey] },
        { ...second!, predecessorEventKeys: [first!.eventKey, second!.eventKey] },
      ]).map((event) => event.predecessorEventKeys),
    ).toEqual([[], [first!.eventKey]]);
  });

  it('writes the formal storyline through the versioned episode document operation', async () => {
    const request = vi.fn(async (input: InternalKernelRequest): Promise<InternalKernelResponse> => {
      if (input.operation === CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION) {
        return {
          ok: true,
          operation: input.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: input.requestId,
          result: {
            characterRelationships: null,
            characters: null,
            project: {
              aspectRatio: '9:16',
              contentFormTermId: 'nos.delivery.form.dynamic_comic',
              language: 'zh-CN',
              name: '雾灯',
              projectId: PROJECT_ID,
              quality: 'premium',
              structure: {
                kind: 'series',
                targetEpisodeCount: 80,
                targetEpisodeDurationSeconds: 90,
              },
            },
            screenplayQuality: {
              coverage: { completedEpisodes: 0, targetEpisodes: 80 },
              episodeReports: [],
              findingCounts: { P0: 0, P1: 0, P2: 0 },
              findings: [],
              ledgers: [],
              status: 'empty',
            },
            screenplayVersions: [],
            screenplays: [],
            story: null,
            storylines: [],
          },
        };
      }
      if (input.operation === CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION) {
        const payload = (
          input as Extract<
            InternalKernelRequest,
            { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION }
          >
        ).payload;
        const documentId = 'cfec0f4d-116b-49f1-bcb7-b3398f24dcdd';
        const versionId = '204cf926-d7cb-479a-a123-ff0655b66661';
        const eventId = '635d5d31-6076-45f5-af4f-7f18cbcd7ab9';
        const content = {
          episodeNumber: 1,
          events: payload.content.events,
          summary: payload.content.summary,
        };
        return {
          ok: true,
          operation: input.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: input.requestId,
          result: {
            affectedEpisodeNumbers: [],
            episodes: [
              {
                document: {
                  createdAt: NOW,
                  current: {
                    authorType: 'agent',
                    changeSet: { episodeNumber: 1, kind: 'replace' },
                    changeSummary: payload.changeSummary,
                    content,
                    createdAt: NOW,
                    dependencies: [],
                    documentId,
                    modelId: payload.modelId,
                    parentVersionId: null,
                    providerId: payload.providerId,
                    skillName: payload.skillName,
                    skillVersion: payload.skillVersion,
                    versionId,
                    versionNumber: 1,
                  },
                  documentId,
                  documentKey: 'episode:0001',
                  documentType: 'episode_storyline',
                  projectId: PROJECT_ID,
                  updatedAt: NOW,
                },
                event: {
                  documentId,
                  documentKey: 'episode:0001',
                  documentType: 'episode_storyline',
                  eventId,
                  eventType: 'creative-document.committed',
                  occurredAt: NOW,
                  projectId: PROJECT_ID,
                  versionId,
                  versionNumber: 1,
                },
                replayed: false,
              },
            ],
          },
        };
      }
      throw new Error(`Unexpected operation: ${input.operation}`);
    });
    const kernel = { request } as unknown as KernelClient;
    const modelSelection = {
      modelId: 'mimo-v2.5-pro',
      provider: 'xiaomi',
      reasoningEffort: 'high',
    } as const;
    const creativeDocuments = new ProjectCreativeDocumentToolService(
      kernel,
      PROJECT_ID,
      modelSelection,
    );
    const service = new ProjectMainAgentStorylineToolService(
      kernel,
      PROJECT_ID,
      modelSelection,
      creativeDocuments,
    );
    const current = storyline();
    const input = storylineSaveDesignArgumentsSchema.parse({
      changeKey: 'create-storyline',
      episodes: [
        { episodeNumber: 1, events: current.events.map((event) => omitGeneratedFields(event)) },
      ],
      instruction: '创建正式故事线。',
      summary: current.summary,
    });
    const result = await service.saveDesign(input);

    expect(result).toMatchObject({
      completionLevel: 'formal_storyline',
      coverage: {
        completedEpisodeCount: 1,
        nextEpisodeNumber: 2,
        targetEpisodeCount: 80,
      },
      episodeCount: 80,
      eventCount: 2,
      skillName: 'episode-storyline',
      versions: [{ episodeNumber: 1, version: 1 }],
    });
    expect(request.mock.calls.map(([input]) => input.operation)).toEqual([
      CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION,
      CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION,
    ]);
    const write = request.mock.calls[1]?.[0];
    if (write?.operation !== CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION) {
      throw new Error('Expected a versioned storyline write.');
    }
    const writePayload = (
      write as Extract<
        InternalKernelRequest,
        { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION }
      >
    ).payload;
    expect(writePayload).toMatchObject({
      episodeNumbers: [1],
      expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
      mode: 'append',
      skillName: 'episode-storyline',
    });
    const firstWriteContent = writePayload.content;

    await expect(service.saveDesign(input)).resolves.toMatchObject(result);
    const replay = request.mock.calls[2]?.[0];
    if (replay?.operation !== CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION) {
      throw new Error('Expected an idempotent storyline replay.');
    }
    const replayPayload = (
      replay as Extract<
        InternalKernelRequest,
        { readonly operation: typeof CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION }
      >
    ).payload;
    expect(replayPayload).toMatchObject({
      episodeNumbers: [1],
      expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
      mode: 'append',
    });
    expect(replayPayload.content).toEqual(firstWriteContent);
  });

  it('为 AI 省略的非集尾钩子补 null', () => {
    const [first, second] = storyline().events;
    if (first === undefined || second === undefined)
      throw new Error('Test storyline is incomplete.');
    const input = storylineSaveDesignArgumentsSchema.parse({
      changeKey: 'create-storyline',
      episodes: [
        {
          episodeNumber: 1,
          events: [omitGeneratedFields(first, true), omitGeneratedFields(second)],
        },
      ],
      instruction: '创建正式故事线。',
      summary: '两项查证事件形成第一集因果链。',
    });

    expect(input.episodes[0]?.events[0]?.episodeEndHook).toBeNull();
    expect(input.episodes[0]?.events[1]?.episodeEndHook).toBe('编号背面出现父亲签名。');
  });

  it('归一化 AI 误序列化的 episodes JSON 文本', () => {
    const [first, second] = storyline().events;
    if (first === undefined || second === undefined)
      throw new Error('Test storyline is incomplete.');
    const input = storylineSaveDesignArgumentsSchema.parse({
      changeKey: 'create-serialized-storyline',
      episodes: JSON.stringify([
        {
          episodeNumber: 1,
          events: [omitGeneratedFields(first, true), omitGeneratedFields(second)],
        },
      ]),
      instruction: '创建正式故事线。',
      summary: '两项查证事件形成第一集因果链。',
    });

    expect(Array.isArray(input.episodes)).toBe(true);
    expect(input.episodes[0]?.events[0]?.episodeEndHook).toBeNull();
    expect(input.episodes[0]?.events[1]?.eventKey).toBe('e1b');
  });

  it('拒绝无法解析的 episodes 文本', () => {
    expect(() =>
      storylineSaveDesignArgumentsSchema.parse({
        changeKey: 'reject-invalid-json',
        episodes: '[not-json]',
        instruction: '创建正式故事线。',
        summary: '故事线。',
      }),
    ).toThrow();
  });

  it('只合并 AI 指定的故事事件字段', () => {
    const current = storyline();
    const input = storylineReviseDesignArgumentsSchema.parse({
      changeKey: 'tighten-second-turn',
      events: [
        {
          eventKey: 'e1b',
          updates: {
            outcome: '林遥决定当晚核对原始编号，不再接受口头解释。',
            turn: '父亲说出的日期与底片袋标注冲突。',
          },
        },
      ],
      instruction: '把第二个事件改成更明确的不可逆选择。',
    });

    const merged = mergeStorylineDesignContent(current, input);

    expect(merged.events[0]).toEqual(current.events[0]);
    expect(merged.events[1]).toMatchObject({
      eventKey: 'e1b',
      outcome: '林遥决定当晚核对原始编号，不再接受口头解释。',
      turn: '父亲说出的日期与底片袋标注冲突。',
    });
    expect(merged.events[1]?.participants).toEqual(current.events[1]?.participants);
  });

  it('按 kind 合并状态变化并保留未提交的决定变化', () => {
    const current = storyline();
    current.events[1]!.stateChanges = [
      {
        after: '不再信任父亲。',
        before: '仍愿意听父亲解释。',
        kind: 'relationship',
      },
      ...current.events[1]!.stateChanges,
    ];
    const input = storylineReviseDesignArgumentsSchema.parse({
      changeKey: 'revise-relationship-only',
      events: [
        {
          eventKey: 'e1b',
          updates: {
            stateChanges: [
              {
                after: '明确不再信任父亲，但保持克制。',
                before: '仍愿意听父亲解释。',
                kind: 'relationship',
              },
            ],
          },
        },
      ],
      instruction: '只修改关系状态，保留人物决定。',
    });

    const merged = mergeStorylineDesignContent(current, input);

    expect(merged.events[1]?.stateChanges).toEqual([
      {
        after: '明确不再信任父亲，但保持克制。',
        before: '仍愿意听父亲解释。',
        kind: 'relationship',
      },
      {
        after: '决定继续核对。',
        before: '仍在等待解释。',
        kind: 'decision',
      },
    ]);
  });

  it('局部合并信息变化并保留未提交的信息边界', () => {
    const current = storyline();
    const input = storylineReviseDesignArgumentsSchema.parse({
      changeKey: 'revise-audience-knowledge-only',
      events: [
        {
          eventKey: 'e1b',
          updates: { knowledgeChange: { audienceLearns: ['父亲的解释自相矛盾。'] } },
        },
      ],
      instruction: '只更新观众获知的信息。',
    });

    const merged = mergeStorylineDesignContent(current, input);

    expect(merged.events[1]?.knowledgeChange).toEqual({
      ...current.events[1]?.knowledgeChange,
      audienceLearns: ['父亲的解释自相矛盾。'],
    });
  });

  it('拒绝重复修改同一种状态或用局部工具重排事件', () => {
    expect(() =>
      storylineReviseDesignArgumentsSchema.parse({
        changeKey: 'duplicate-state-kind',
        events: [
          {
            eventKey: 'e1b',
            updates: {
              stateChanges: [
                { after: '第一版。', before: null, kind: 'relationship' },
                { after: '第二版。', before: null, kind: 'relationship' },
              ],
            },
          },
        ],
        instruction: '重复修改关系状态。',
      }),
    ).toThrow();

    expect(() =>
      storylineReviseDesignArgumentsSchema.parse({
        changeKey: 'reorder-with-revision',
        events: [{ eventKey: 'e1b', updates: { sequenceInEpisode: 1 } }],
        instruction: '错误地重排事件。',
      }),
    ).toThrow();
  });

  it('拒绝修改不存在或重复的事件键', () => {
    const missing = storylineReviseDesignArgumentsSchema.parse({
      changeKey: 'missing-event',
      events: [{ eventKey: 'missing', updates: { stakes: '不存在。' } }],
      instruction: '修改不存在的事件。',
    });
    expect(() => mergeStorylineDesignContent(storyline(), missing)).toThrowError(
      ProjectAgentToolError,
    );

    expect(() =>
      storylineReviseDesignArgumentsSchema.parse({
        changeKey: 'duplicate-event',
        events: [
          { eventKey: 'e1a', updates: { stakes: '第一版。' } },
          { eventKey: 'e1a', updates: { stakes: '第二版。' } },
        ],
        instruction: '重复修改。',
      }),
    ).toThrow();
  });

  it('为局部修订聚焦目标集并置顶真实事件键', () => {
    const firstEpisode = storyline();
    const secondEpisode = {
      ...firstEpisode,
      events: firstEpisode.events.map((event) => ({
        ...event,
        episodeNumber: 2,
        eventKey: event.eventKey === 'e1a' ? 'ep002-discovery' : 'ep002-choice',
        predecessorEventKeys: event.eventKey === 'e1a' ? ['e1b'] : ['ep002-discovery'],
      })),
    };
    const snapshot = {
      committedAt: NOW,
      content: {
        events: [...firstEpisode.events, ...secondEpisode.events],
        summary: firstEpisode.summary,
      },
      eventBindings: [],
      version: 2,
    };

    const view = createStorylineContextView(snapshot, [2]);

    expect(view.revisionTargets).toEqual([
      {
        episodeNumber: 2,
        events: [
          {
            current: secondEpisode.events[0],
            eventKey: 'ep002-discovery',
            sequenceInEpisode: 1,
            title: '第1个事件',
          },
          {
            current: secondEpisode.events[1],
            eventKey: 'ep002-choice',
            sequenceInEpisode: 2,
            title: '第2个事件',
          },
        ],
      },
    ]);
    expect(view.storylineDesign?.content.events).toHaveLength(4);
    expect(view.storylineCoverage).toEqual({
      completedEpisodeCount: 2,
      lastCompletedEpisodeNumber: 2,
    });
  });

  it('事件键写错时返回该集可原样复制的真实键', () => {
    const current = storyline();
    current.events.forEach((event, index) => {
      event.eventKey = index === 0 ? 'ep007-discovery' : 'ep007-choice';
      event.episodeNumber = 7;
      event.predecessorEventKeys = index === 0 ? [] : ['ep007-discovery'];
    });
    const input = storylineReviseDesignArgumentsSchema.parse({
      changeKey: 'wrong-key',
      events: [{ eventKey: 'ep07-search-428', updates: { stakes: '修正风险。' } }],
      instruction: '测试错误提示。',
    });

    expect(() => mergeStorylineDesignContent(current, input)).toThrowError(
      /第7集可修订的真实 eventKey 只有：ep007-discovery、ep007-choice/u,
    );
  });
});

function omitGeneratedFields(
  event: MainAgentStorylineDesignContent['events'][number],
  omitEpisodeEndHook = false,
) {
  const {
    episodeEndHook,
    episodeNumber: _episodeNumber,
    sequenceInEpisode: _sequenceInEpisode,
    ...toolEvent
  } = event;
  void _episodeNumber;
  void _sequenceInEpisode;
  return omitEpisodeEndHook ? toolEvent : { ...toolEvent, episodeEndHook };
}

function storyline(): MainAgentStorylineDesignContent {
  return {
    events: [1, 2].map((sequenceInEpisode) => ({
      action: `执行第${String(sequenceInEpisode)}次查证。`,
      episodeEndHook: sequenceInEpisode === 2 ? '编号背面出现父亲签名。' : null,
      episodeNumber: 1,
      eventKey: sequenceInEpisode === 1 ? 'e1a' : 'e1b',
      eventType: sequenceInEpisode === 1 ? 'discovery' : 'decision',
      knowledgeChange: {
        audienceLearns: ['底片编号被改写。'],
        characterUpdates: [
          { characterKey: 'daughter', discardsBeliefs: [], learns: ['编号被改写。'] },
        ],
        withheld: [],
      },
      objective: '确认编号来源。',
      outcome: `第${String(sequenceInEpisode)}层事实得到确认。`,
      participants: [
        { characterKey: 'daughter', role: 'actor' },
        { characterKey: 'father', role: 'affected' },
      ],
      predecessorEventKeys: sequenceInEpisode === 1 ? [] : ['e1a'],
      sequenceInEpisode,
      stakes: '判断错误会让证据失效。',
      stateChanges: [
        {
          after: '决定继续核对。',
          before: sequenceInEpisode === 1 ? null : '仍在等待解释。',
          kind: 'decision',
        },
      ],
      title: `第${String(sequenceInEpisode)}个事件`,
      trigger: '新证据出现。',
      turn: '原解释被证据推翻。',
    })),
    summary: '两项查证事件形成第一集因果链。',
  };
}
