import { describe, expect, it, vi } from 'vitest';
import type { SeriesCreativeDocumentContext, TextModelSettings } from '@narrativeos/contracts';
import { agentRuntimeExecuteRequestSchema } from '@narrativeos/contracts/internal';
import { reviewScreenplay } from './screenplay-editorial-review';

const settings = {
  profiles: [
    {
      id: 'xiaomi',
      baseUrl: 'https://api.xiaomimimo.com/v1',
      authentication: { kind: 'api-key', credentialRef: 'test-ref' },
    },
  ],
  selection: { providerId: 'xiaomi', modelId: 'mimo-v2.5-pro', reasoningEffort: 'high' },
} as TextModelSettings;
const context = {
  project: { structure: { kind: 'single', targetDurationSeconds: 600 } },
  story: { current: { content: { ending: '放手' } } },
  characters: { current: { content: { characters: [{ characterKey: 'lin', name: '林钟' }] } } },
  storylines: [1, 2].map((episodeNumber) => ({
    current: { content: { episodeNumber, events: [{ trigger: `第${episodeNumber}集正式触发` }] } },
  })),
  screenplays: [1, 2].map((episodeNumber) => ({
    current: {
      content: {
        episodeNumber,
        title: '失时',
        scenes: [
          {
            heading: '内景 钟表铺 夜',
            summary: '作者声称人物已经成长',
            exitText: '元数据宣布结局',
            elements: [
              { kind: 'action', text: '已经保存的正文：林钟放下钥匙。' },
              {
                kind: 'dialogue',
                characterKey: 'lin',
                presentation: 'off_screen',
                text: '钟还在走。',
              },
              { kind: 'performance', note: '林钟停顿，松开手。' },
            ],
          },
        ],
      },
    },
  })),
} as unknown as SeriesCreativeDocumentContext;
const good = {
  canonChecks: ['规则与正文对应证据', '人物与道具对应证据', '结局选择与代价对应证据'],
  additionalCanonStatus: 'consistent',
  additionalCanonEvidence: [],
  uncertainties: [],
  dramaticDrive: 4,
  characterVoice: 4,
  causality: 4,
  endingPayoff: 4,
  pacing: 4,
  specificity: 4,
  evidence: Array.from({ length: 6 }, (_, i) => `场${i + 1}的实际行动证据`),
  criticalProblems: [],
  recommendedEdits: [],
};

function outputFor(
  request: ReturnType<typeof agentRuntimeExecuteRequestSchema.parse>,
  changes: Record<string, unknown> = {},
) {
  const properties = request.payload.outputTool.parameters.properties as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries({ ...good, ...changes }).filter(([key]) => key in properties),
  );
}

describe('independent screenplay review', () => {
  it('requires evidence for every formal rule and cannot accept an omitted conflict in a positive summary', async () => {
    const material = structuredClone(context);
    material.story!.current.content.world = {
      timeAndPlace: '当代渡口',
      worldPremise: '渡船最后一天营业',
      governingRules: ['18:00出发，18:20返回。', '票价一元。', '只有许宁一位乘客。'],
    };
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      const schema = request.payload.outputTool.parameters as {
        required: string[];
        properties: Record<string, { type: string }>;
      };
      if (request.payload.outputTool.name === 'submit_screenplay_fact_review') {
        expect(schema.required).toContain('constraint_3_status');
        expect(schema.required).toContain('constraint_3_evidence');
        expect(schema.properties.constraint_3_status!.type).toBe('string');
        expect(schema.properties.constraint_3_evidence!.type).toBe('string');
        expect(schema.properties).not.toHaveProperty('dramaticDrive');
        expect(JSON.parse(request.payload.userPrompt).requiredConstraints[2]).toMatchObject({
          source: 'story.world.governingRules[2]',
          text: '只有许宁一位乘客。',
        });
      } else {
        expect(schema.properties).toHaveProperty('dramaticDrive');
        expect(schema.properties).not.toHaveProperty('constraint_3_status');
      }
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request, {
            constraint_1_status: 'consistent',
            constraint_1_evidence: '第1场18:00出发。',
            constraint_2_status: 'consistent',
            constraint_2_evidence: '第1场递出一元硬币。',
            constraint_3_status: 'contradicted',
            constraint_3_evidence: '第3场「几个乘客下船」，与唯一乘客的限制冲突。',
          }),
          stopReason: 'completed' as const,
        },
      };
    });
    const result = await reviewScreenplay(
      { handleAgentRuntimeRequest },
      settings,
      '写完整剧本',
      material,
      { episodeNumber: 1 },
    );
    expect(result.accepted).toBe(false);
    expect(result.averageScore).toBe(4);
    expect(result.canonConflicts).toHaveLength(1);
    expect(result.canonConflicts[0]).toContain('几个乘客下船');
    expect(result.constraintResults).toHaveLength(3);
    expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(2);
    const calls = handleAgentRuntimeRequest.mock.calls.map(([value]) =>
      agentRuntimeExecuteRequestSchema.parse(value),
    );
    expect(calls[0]!.payload.runId).not.toBe(calls[1]!.payload.runId);

    handleAgentRuntimeRequest.mockImplementationOnce(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: { output: outputFor(request), stopReason: 'completed' as const },
      } as Awaited<ReturnType<typeof handleAgentRuntimeRequest>>;
    });
    await expect(
      reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', material, {
        episodeNumber: 1,
      }),
    ).rejects.toThrow('constraint_3_status');
  });
  it('reviews only the requested saved episode and refuses high scores with unresolved critical problems', async () => {
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      const material = JSON.parse(request.payload.userPrompt);
      expect(material.screenplays).toHaveLength(1);
      expect(material.screenplays[0].episodeNumber).toBe(1);
      if (request.payload.outputTool.name === 'submit_screenplay_fact_review') {
        expect(material).not.toHaveProperty('storylines');
        expect(material).not.toHaveProperty('story');
        expect(material.characterIdentities).toEqual([{ characterKey: 'lin', name: '林钟' }]);
        expect(request.payload.userPrompt).not.toContain('第1集正式触发');
      } else {
        expect(material.storylines).toEqual([
          { episodeNumber: 1, events: [{ trigger: '第1集正式触发' }] },
        ]);
      }
      expect(material.screenplays[0].text).toContain('第1场 内景 钟表铺 夜');
      expect(material.screenplays[0].text).toContain('已经保存的正文：林钟放下钥匙。');
      expect(material.screenplays[0].text).toContain('对白 林钟（画外音）：钟还在走。');
      expect(material.screenplays[0].text).toContain('表演：林钟停顿，松开手。');
      expect(request.payload.userPrompt).not.toContain('作者声称人物已经成长');
      expect(request.payload.userPrompt).not.toContain('元数据宣布结局');
      expect(material).not.toHaveProperty('authorCompletionClaim');
      expect(request.payload.model.reasoningEffort).toBe('high');
      expect(request.payload.model.authentication).toEqual({
        kind: 'credential_ref',
        credentialRef: 'test-ref',
      });
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request, { criticalProblems: ['人物选择没有在正文中发生'] }),
          stopReason: 'completed' as const,
        },
      };
    });
    expect(
      await reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', context, {
        episodeNumber: 1,
      }),
    ).toMatchObject({ accepted: false, averageScore: 4 });
  });
  it('does not let high literary scores compensate for a changed governing rule', async () => {
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request, {
            additionalCanonStatus: 'contradicted',
            additionalCanonEvidence: ['正式规则只允许短时生效，第2场却持续至次日且无设定依据。'],
          }),
          stopReason: 'completed' as const,
        },
      };
    });
    expect(
      await reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', context),
    ).toMatchObject({ accepted: false, averageScore: 4, criticalProblems: [] });
  });
  it('preserves uncertain interpretations without treating them as confirmed contradictions', async () => {
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request, {
            uncertainties: ['场间是否省略时间尚不明确，设定没有限定。'],
          }),
          stopReason: 'completed' as const,
        },
      };
    });
    expect(
      await reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', context),
    ).toMatchObject({
      accepted: true,
      uncertainties: ['场间是否省略时间尚不明确，设定没有限定。'],
    });
  });
  it('does not start a review after cancellation', async () => {
    const abort = new AbortController();
    abort.abort();
    const handleAgentRuntimeRequest = vi.fn();
    await expect(
      reviewScreenplay({ handleAgentRuntimeRequest }, settings, '审读', context, {
        signal: abort.signal,
      }),
    ).rejects.toThrow();
    expect(handleAgentRuntimeRequest).not.toHaveBeenCalled();
  });
  it('cancels both isolated readers using their own run ids', async () => {
    const abort = new AbortController();
    let rejectReview!: (error: Error) => void;
    const pending = new Promise<never>((_resolve, reject) => {
      rejectReview = reject;
    });
    const startedRunIds = new Set<string>();
    const cancelledRunIds = new Set<string>();
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = input as { operation: string; payload: { runId: string } };
      if (request.operation === 'agent-runtime.execute') {
        startedRunIds.add(request.payload.runId);
        return pending;
      }
      expect(startedRunIds.has(request.payload.runId)).toBe(true);
      cancelledRunIds.add(request.payload.runId);
      rejectReview(new Error('Review cancelled'));
      return {
        ok: true as const,
        operation: 'agent-runtime.cancel' as const,
        requestId: 'test-cancel',
        result: { cancelled: true },
      };
    });
    const review = reviewScreenplay({ handleAgentRuntimeRequest }, settings, '审读', context, {
      signal: abort.signal,
    });
    expect(startedRunIds.size).toBe(2);
    abort.abort();
    await expect(review).rejects.toThrow('Review cancelled');
    expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(4);
    expect(cancelledRunIds).toEqual(startedRunIds);
  });
});
