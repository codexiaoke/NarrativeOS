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
  characters: {
    current: {
      content: {
        characters: [{ characterKey: 'lin', name: '林钟', bottomLine: '不让无辜者继续承担代价。' }],
      },
    },
  },
  storylines: [1, 2].map((episodeNumber) => ({
    current: { content: { episodeNumber, events: [{ trigger: `第${episodeNumber}集正式触发` }] } },
  })),
  screenplays: [1, 2].map((episodeNumber) => ({
    current: {
      content: {
        episodeNumber,
        targetDurationSeconds: 600,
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
  durationSupport: 'supported',
  durationSupportReason: '测试审读容量结论，引用实际动作。',
  durationSupportEvidence: [3],
  dramaticDriveEvidence: [3],
  characterVoiceEvidence: [4],
  causalityEvidence: [3],
  endingPayoffEvidence: [5],
  pacingEvidence: [3, 4, 5],
  specificityEvidence: [3],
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
  it('sends a habit mismatch to literary review without turning it into a confirmed canon veto', async () => {
    const material = structuredClone(context);
    material.characters!.current.content.characters[0]!.limitations = ['习惯用做事代替说话。'];
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      const focused = request.payload.outputTool.name === 'submit_screenplay_constraint_batch';
      if (request.payload.outputTool.name === 'submit_editorial_review') {
        const audit = JSON.parse(request.payload.userPrompt).factualAudit;
        expect(audit.confirmedConflicts).toEqual([]);
        expect(audit.characterizationNotes[0]).toContain('习惯用做事代替说话');
      }
      expect(request.payload.outputTool.name).not.toBe('submit_fact_conflict_verification');
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          stopReason: 'completed' as const,
          output: focused
            ? {
                findings: [
                  {
                    ruleKey: 'rule_1',
                    status: 'contradicted',
                    constraintNature: 'character_tendency',
                    explanation: '这句对白是否适合其声线需要文学审读。',
                    evidenceLineNumbers: [4],
                  },
                ],
              }
            : outputFor(request),
        },
      };
    });
    const result = await reviewScreenplay(
      { handleAgentRuntimeRequest },
      settings,
      '审读',
      material,
    );
    expect(result.accepted).toBe(true);
    expect(result.canonConflicts).toEqual([]);
    expect(result.characterizationNotes).toHaveLength(1);
    expect(result.constraintResults[0]).toMatchObject({ constraintNature: 'character_tendency' });
  });
  it.each(['supported', 'insufficient', 'uncertain'] as const)(
    'requires an evidence-based capacity decision even with otherwise good scores: %s',
    async (durationSupport) => {
      const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
        const request = agentRuntimeExecuteRequestSchema.parse(input);
        if (request.payload.outputTool.name === 'submit_editorial_review') {
          const material = JSON.parse(request.payload.userPrompt);
          expect(request.payload.systemPrompt).toContain(
            '不能仅因少对白、动作日常或没有外部冲突而统称静态或重复',
          );
          expect(material.screenplays[0].durationAssessment).toMatchObject({
            totalDurationStatus: 'unverified',
            targetDurationSeconds: 600,
            untimedActionCount: 1,
          });
        }
        return {
          ok: true as const,
          operation: 'agent-runtime.execute' as const,
          requestId: request.requestId,
          result: {
            output: outputFor(request, {
              durationSupport,
              durationSupportReason: '按正文核对必要过程，不按作者声明秒数判断。',
            }),
            stopReason: 'completed' as const,
          },
        };
      });
      const result = await reviewScreenplay(
        { handleAgentRuntimeRequest },
        settings,
        '核对600秒目标',
        context,
      );
      expect(result.accepted).toBe(durationSupport === 'supported');
      expect(result.averageScore).toBe(4);
      expect(result.evidence).toContain('时长与剧情容量：[3] 已经保存的正文：林钟放下钥匙。');
      expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(2);
    },
  );

  it('resolves literary citations from the saved text across episodes and rejects invented line numbers', async () => {
    const material = structuredClone(context);
    material.screenplays[1]!.current.content.scenes[0]!.elements[0] = {
      kind: 'action',
      text: '第二集正文：林钟把钥匙交给女儿。',
    };
    let citedLine = 8;
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      if (request.payload.outputTool.name === 'submit_editorial_review') {
        const submitted = JSON.parse(request.payload.userPrompt);
        expect(submitted.screenplays[1].text).toContain('[8] 第二集正文：林钟把钥匙交给女儿。');
        const properties = request.payload.outputTool.parameters.properties as Record<
          string,
          unknown
        >;
        expect(properties).not.toHaveProperty('evidence');
        expect(Object.keys(properties).indexOf('pacingEvidence')).toBeLessThan(
          Object.keys(properties).indexOf('pacing'),
        );
      }
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request, { endingPayoffEvidence: [citedLine] }),
          stopReason: 'completed' as const,
        },
      };
    });
    const result = await reviewScreenplay(
      { handleAgentRuntimeRequest },
      settings,
      '审读',
      material,
    );
    expect(result.evidence).toContain('结局兑现：[8] 第二集正文：林钟把钥匙交给女儿。');
    citedLine = 99;
    await expect(
      reviewScreenplay({ handleAgentRuntimeRequest }, settings, '审读', material),
    ).rejects.toThrow('endingPayoffEvidence');
  });

  it('accepts extra valid MiniMax citations while keeping the review receipt compact', async () => {
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request, {
            dramaticDriveEvidence: [3, 4, 5, 8, 9, 10],
          }),
          stopReason: 'completed' as const,
        },
      };
    });

    const result = await reviewScreenplay(
      { handleAgentRuntimeRequest },
      settings,
      '审读',
      context,
    );

    expect(result.accepted).toBe(true);
    expect(result.evidence[0]).toContain('[3]');
    expect(result.evidence[0]).toContain('[8]');
    expect(result.evidence[0]).not.toContain('[9]');
    expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(2);
  });

  it('keeps citations bounded when a valid action paragraph is longer than the review receipt', async () => {
    const material = structuredClone(context);
    const original = '林钟走到门口，看着手里的钥匙。'.repeat(180);
    material.screenplays[0]!.current.content.scenes[0]!.elements[0] = {
      kind: 'action',
      text: original,
    };
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      expect(request.payload.userPrompt).toContain(original);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: { output: outputFor(request), stopReason: 'completed' as const },
      };
    });
    const result = await reviewScreenplay(
      { handleAgentRuntimeRequest },
      settings,
      '审读',
      material,
      {
        episodeNumber: 1,
      },
    );
    expect(result.accepted).toBe(true);
    expect(result.evidence[0]).toBe(`戏剧推进：[3] ${original.slice(0, 80)}…（节选）`);
    expect(result.evidence.every((evidence) => evidence.length <= 800)).toBe(true);
  });

  it('requires evidence for every formal rule and cannot accept an omitted conflict in a positive summary', async () => {
    const material = structuredClone(context);
    material.story!.current.content.world = {
      timeAndPlace: '当代渡口',
      worldPremise: '渡船最后一天营业',
      governingRules: [
        '18:00出发，18:20返回。',
        '票价一元。',
        '只有许宁一位乘客。',
        '人工售票。',
        '当天停航。',
        '船长负责驾驶。',
        '有一只救生圈。',
      ],
    };
    material.screenplays[0]!.current.content.scenes[0]!.elements.push({
      kind: 'action',
      text: '几个乘客下船。',
    });
    let omitEvidence = false;
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      const schema = request.payload.outputTool.parameters as {
        required: string[];
        properties: Record<string, { type: string }>;
      };
      if (request.payload.outputTool.name === 'submit_screenplay_constraint_batch') {
        const rules = JSON.parse(request.payload.userPrompt).rules as Record<
          string,
          { text: string }
        >;
        expect(Object.keys(rules)).toHaveLength(7);
        expect(schema.required).toEqual(['findings']);
        return {
          ok: true as const,
          operation: 'agent-runtime.execute' as const,
          requestId: request.requestId,
          result: {
            stopReason: 'completed' as const,
            output: {
              findings: Object.entries(rules).map(([key, rule]) => ({
                ruleKey: key,
                status: rule.text === '只有许宁一位乘客。' ? 'contradicted' : 'consistent',
                explanation: rule.text === '只有许宁一位乘客。' ? '出现了额外乘客。' : '已核对。',
                ...(omitEvidence ? {} : { evidenceLineNumbers: [6] }),
              })),
            },
          },
        };
      }
      if (
        ['submit_focused_fact_check', 'submit_fact_conflict_verification'].includes(
          request.payload.outputTool.name,
        )
      ) {
        expect(schema.required).toContain('status');
        expect(schema.required).toContain('evidenceLineNumbers');
        expect(schema.properties.status!.type).toBe('string');
        expect(schema.properties.evidenceLineNumbers!.type).toBe('array');
        expect(schema.properties).not.toHaveProperty('dramaticDrive');
        expect(request.payload.userPrompt).not.toContain('作者声称人物已经成长');
        expect(request.payload.userPrompt).toContain('18:00出发，18:20返回。');
        const conflict = request.payload.userPrompt.includes('正式规则（完整原文）：\n只有许宁');
        return {
          ok: true as const,
          operation: 'agent-runtime.execute' as const,
          requestId: request.requestId,
          result: {
            stopReason: 'completed' as const,
            output: {
              status: conflict ? 'contradicted' : 'consistent',
              explanation: conflict ? '出现了额外乘客。' : '已核对。',
              ...(omitEvidence ? {} : { evidenceLineNumbers: [6] }),
            },
          },
        };
      } else if (request.payload.outputTool.name === 'submit_editorial_review') {
        expect(schema.properties).toHaveProperty('dramaticDrive');
        expect(schema.properties).not.toHaveProperty('constraint_3_status');
        const audit = JSON.parse(request.payload.userPrompt).factualAudit;
        expect(audit.confirmedConflicts).toHaveLength(1);
        expect(audit.confirmedConflicts[0]).toContain('几个乘客下船。');
      }
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request),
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
    expect(result.constraintResults).toHaveLength(7);
    expect(result.canonChecks).toHaveLength(7);
    expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(4);
    const calls = handleAgentRuntimeRequest.mock.calls.map(([value]) =>
      agentRuntimeExecuteRequestSchema.parse(value),
    );
    expect(new Set(calls.map((call) => call.payload.runId)).size).toBe(4);

    omitEvidence = true;
    await expect(
      reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', material, {
        episodeNumber: 1,
      }),
    ).rejects.toThrow('evidenceLineNumbers');
  });
  it('keeps critical labels consistent with the literary scores', async () => {
    let needsRestructure = false;
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      const material = JSON.parse(request.payload.userPrompt);
      expect(material.screenplays).toHaveLength(1);
      expect(material.screenplays[0].episodeNumber).toBe(1);
      if (request.payload.outputTool.name === 'submit_screenplay_fact_review') {
        expect(material).not.toHaveProperty('storylines');
        expect(material).not.toHaveProperty('story');
        expect(material).not.toHaveProperty('governingRules');
        expect(material).not.toHaveProperty('requiredConstraints');
        expect(material).not.toHaveProperty('authorizedStateChanges');
        expect(material.characterIdentities).toEqual([{ characterKey: 'lin', name: '林钟' }]);
        expect(request.payload.userPrompt).not.toContain('第1集正式触发');
      } else {
        expect(material.characters.characters[0].bottomLine).toBe('不让无辜者继续承担代价。');
        expect(material.referencePolicy.characterPrinciples).toContain('检查动机和转变是否成立');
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
          output: outputFor(request, {
            criticalProblems: ['人物选择没有在正文中发生'],
            ...(needsRestructure ? { dramaticDrive: 2 } : {}),
          }),
          stopReason: 'completed' as const,
        },
      };
    });
    expect(
      await reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', context, {
        episodeNumber: 1,
      }),
    ).toMatchObject({
      accepted: true,
      averageScore: 4,
      criticalProblems: [],
      recommendedEdits: ['人物选择没有在正文中发生'],
    });

    needsRestructure = true;
    expect(
      await reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', context, {
        episodeNumber: 1,
      }),
    ).toMatchObject({
      accepted: false,
      criticalProblems: ['人物选择没有在正文中发生'],
    });
  });
  it.each(['contradicted', 'consistent', 'uncertain'])(
    'checks an additional factual veto independently: %s',
    async (verifiedStatus) => {
      const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
        const request = agentRuntimeExecuteRequestSchema.parse(input);
        if (request.payload.outputTool.name === 'submit_editorial_review') {
          const audit = JSON.parse(request.payload.userPrompt).factualAudit;
          expect(audit.confirmedConflicts).toHaveLength(verifiedStatus === 'contradicted' ? 1 : 0);
          expect(audit.uncertainties).toHaveLength(verifiedStatus === 'uncertain' ? 1 : 0);
          expect(JSON.stringify(audit)).not.toContain('第2场却持续至次日');
        }
        return {
          ok: true as const,
          operation: 'agent-runtime.execute' as const,
          requestId: request.requestId,
          result: {
            output: outputFor(request, {
              additionalCanonStatus: 'contradicted',
              additionalCanonEvidence: ['正式规则只允许短时生效，第2场却持续至次日且无设定依据。'],
              status: verifiedStatus,
              explanation: '核验正文中的持续时间。',
              evidenceLineNumbers: [3],
            }),
            stopReason: 'completed' as const,
          },
        };
      });
      expect(
        await reviewScreenplay({ handleAgentRuntimeRequest }, settings, '写完整剧本', context),
      ).toMatchObject({
        accepted: verifiedStatus !== 'contradicted',
        averageScore: 4,
        criticalProblems: [],
        conflictVerifications: [{ status: verifiedStatus }],
      });
    },
  );
  it('preserves uncertain interpretations without treating them as confirmed contradictions', async () => {
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: outputFor(request, {
            additionalCanonStatus: 'uncertain',
            additionalCanonEvidence: ['场间是否省略时间尚不明确，设定没有限定。'],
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
  it('cancels factual readers using their own run ids without starting the literary assessment', async () => {
    const material = structuredClone(context);
    material.story!.current.content.world = {
      timeAndPlace: '当代',
      worldPremise: '钟表铺',
      governingRules: ['停时一分钟。'],
    };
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
    const review = reviewScreenplay({ handleAgentRuntimeRequest }, settings, '审读', material, {
      signal: abort.signal,
    });
    expect(startedRunIds.size).toBe(2);
    abort.abort();
    await expect(review).rejects.toThrow('Review cancelled');
    expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(4);
    expect(cancelledRunIds).toEqual(startedRunIds);
  });
});
