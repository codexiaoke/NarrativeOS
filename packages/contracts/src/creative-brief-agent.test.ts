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
        briefAnalysis: {
          audienceDescription: '偏好心理悬疑与克制表达的成年观众',
          avoid: ['用超自然能力解释科技设定'],
          creativePriorities: ['人物选择', '悬疑可信度'],
          desiredExperience: '让观众持续怀疑记忆是否可靠，并在结尾面对伦理选择。',
          mustKeep: ['城市档案员主角', '记忆被系统性改写'],
          productionConstraints: ['主要场景控制在城市室内空间'],
          researchQuestions: [
            {
              purpose: '建立可信的工作流程与权限边界。',
              question: '现实中的城市档案管理如何记录和追踪修改？',
            },
          ],
        },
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
      }).briefAnalysis?.researchQuestions[0]?.question,
    ).toBe('现实中的城市档案管理如何记录和追踪修改？');
  });

  it('accepts persisted candidates created before structured brief analysis', () => {
    expect(
      creativeBriefCandidateContentSchema.parse({
        openQuestions: [],
        rationale: '历史候选只包含分类说明。',
        selection: {
          primaryGenreTermId: null,
          secondaryGenreTermIds: [],
          settingTermIds: [],
          storyEraTermId: 'nos.narrative.era.unspecified',
          toneTermIds: [],
          worldModeTermId: 'nos.narrative.world.unspecified',
        },
        summary: '历史创作设定候选。',
      }).briefAnalysis,
    ).toBeUndefined();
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
    expect(request.protocolVersion).toBe(25);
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
