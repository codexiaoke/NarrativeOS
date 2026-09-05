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
  characters: { current: { content: { characters: [] } } },
  screenplays: [1, 2].map((episodeNumber) => ({
    current: { content: { episodeNumber, scenes: [{ text: '已经保存的正文' }] } },
  })),
} as unknown as SeriesCreativeDocumentContext;
const good = {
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

describe('independent screenplay review', () => {
  it('reviews only the requested saved episode and refuses high scores with unresolved critical problems', async () => {
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(input);
      const material = JSON.parse(request.payload.userPrompt);
      expect(material.screenplays).toHaveLength(1);
      expect(material.screenplays[0].episodeNumber).toBe(1);
      expect(material).not.toHaveProperty('authorCompletionClaim');
      expect(request.payload.model.authentication).toEqual({
        kind: 'credential_ref',
        credentialRef: 'test-ref',
      });
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: {
          output: { ...good, criticalProblems: ['人物选择没有在正文中发生'] },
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
  it('cancels the same isolated review that is currently running', async () => {
    const abort = new AbortController();
    let rejectReview!: (error: Error) => void;
    const pending = new Promise<never>((_resolve, reject) => {
      rejectReview = reject;
    });
    let startedRunId: string | undefined;
    const handleAgentRuntimeRequest = vi.fn(async (input: unknown) => {
      const request = input as { operation: string; payload: { runId: string } };
      if (request.operation === 'agent-runtime.execute') {
        startedRunId = request.payload.runId;
        return pending;
      }
      expect(request.payload.runId).toBe(startedRunId);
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
    expect(startedRunId).toBeTruthy();
    abort.abort();
    await expect(review).rejects.toThrow('Review cancelled');
    expect(handleAgentRuntimeRequest).toHaveBeenCalledTimes(2);
  });
});
