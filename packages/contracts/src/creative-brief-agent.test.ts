import { describe, expect, it } from 'vitest';

import {
  createNarrativeStartCreativeBriefAgentRunRequest,
  creativeBriefCandidateContentSchema,
  creativeBriefMessageSchema,
} from './creative-brief-agent';

describe('Creative Brief Agent contracts', () => {
  it('accepts a structured target classification proposal', () => {
    expect(
      creativeBriefCandidateContentSchema.parse({
        openQuestions: ['故事是否需要明确限定为近未来？'],
        rationale: '用户描述强调城市技术生活，但没有要求超自然规则。',
        selection: {
          primaryGenreTermId: 'nos.narrative.genre.drama',
          secondaryGenreTermIds: [],
          settingTermIds: ['nos.narrative.setting.urban'],
          storyEraTermId: 'nos.narrative.era.near_future',
          toneTermIds: ['nos.narrative.tone.suspenseful'],
          worldModeTermId: 'nos.narrative.world.realistic',
        },
        summary: '近未来都市现实主义悬疑剧情。',
      }).summary,
    ).toBe('近未来都市现实主义悬疑剧情。');
  });

  it('rejects a proposal that mixes primary and secondary genres', () => {
    expect(() =>
      creativeBriefCandidateContentSchema.parse({
        openQuestions: [],
        rationale: '重复值应在跨进程边界被拒绝。',
        selection: {
          primaryGenreTermId: 'nos.narrative.genre.drama',
          secondaryGenreTermIds: ['nos.narrative.genre.drama'],
          settingTermIds: [],
          storyEraTermId: 'nos.narrative.era.unspecified',
          toneTermIds: [],
          worldModeTermId: 'nos.narrative.world.unspecified',
        },
        summary: '无效候选。',
      }),
    ).toThrow();
  });

  it('creates a versioned start request', () => {
    const request = createNarrativeStartCreativeBriefAgentRunRequest(
      '11111111-1111-4111-8111-111111111111',
      {
        idempotencyKey: '22222222-2222-4222-8222-222222222222',
        instruction: '根据我的描述提出故事分类候选。',
        projectId: '33333333-3333-4333-8333-333333333333',
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'test-model',
          providerId: 'loopback_openai',
        },
      },
    );

    expect(request.operation).toBe('narrative.startCreativeBriefAgentRun');
    expect(request.protocolVersion).toBe(23);
  });

  it('accepts persisted user and assistant conversation messages', () => {
    expect(
      creativeBriefMessageSchema.parse({
        candidateId: null,
        content: '我想写一个海边悬疑故事。',
        createdAt: '2026-08-25T00:00:00.000Z',
        messageId: '11111111-1111-4111-8111-111111111111',
        role: 'user',
        runId: '22222222-2222-4222-8222-222222222222',
      }).role,
    ).toBe('user');
  });
});
