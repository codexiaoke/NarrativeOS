import { describe, expect, it, vi } from 'vitest';
import {
  episodeScreenplayDocumentContentSchema,
  type SeriesCreativeDocumentContext,
  type TextModelSettings,
} from '@narrativeos/contracts';
import { agentRuntimeExecuteRequestSchema } from '@narrativeos/contracts/internal';
import { previewScreenplayRewrite } from './screenplay-rewrite';

const projectId = '8583fc94-b2cd-41a1-8670-c58e34574619';
const versionId = '28333956-06b8-49e3-ae7c-69467783a124';
const content = episodeScreenplayDocumentContentSchema.parse({
  title: '渡口',
  episodeNumber: 1,
  seasonNumber: 1,
  targetDurationSeconds: 600,
  audiencePromise: '最后一班船',
  entryState: '等待',
  exitState: '告别',
  nextQuestion: '走向哪里',
  episodeObjective: '作出选择',
  scenes: [
    {
      sceneKey: 'dock',
      heading: '外景 渡口 黄昏',
      interiorExterior: 'exterior',
      location: '渡口',
      timeOfDay: '黄昏',
      summary: '父女告别',
      objective: '告别',
      obstacle: '不舍',
      turn: '递出船票',
      outcome: '放手',
      entryText: '',
      exitText: '',
      productionNotes: '',
      storylineEventKeys: ['farewell'],
      elements: [{ kind: 'action', text: '她握住船票，望向父亲。' }],
    },
  ],
});
const context = {
  project: { projectId },
  story: null,
  characters: null,
  screenplays: [{ current: { versionId, content } }],
} as unknown as SeriesCreativeDocumentContext;
const input = {
  projectId,
  episodeNumber: 1,
  expectedCurrentVersionId: versionId,
  sceneKey: 'dock',
  elementIndex: 0,
  expectedText: '她握住船票，望向父亲。',
  startOffset: 6,
  endOffset: 10,
  requestId: crypto.randomUUID(),
  instruction: '克制一点',
};
const settings = {
  profiles: [
    {
      id: 'bailian',
      baseUrl: 'https://example.test/v1',
      authentication: { kind: 'api-key', credentialRef: 'test' },
    },
  ],
  selection: { providerId: 'bailian', modelId: 'qwen3.7-plus', reasoningEffort: 'high' },
} as TextModelSettings;
function runtime(output: Record<string, string> = { replacement: '低下头' }) {
  return {
    handleAgentRuntimeRequest: vi.fn(async (raw: unknown) => {
      const request = agentRuntimeExecuteRequestSchema.parse(raw);
      return {
        ok: true as const,
        operation: 'agent-runtime.execute' as const,
        requestId: request.requestId,
        result: { output, stopReason: 'completed' as const },
      };
    }),
  };
}
describe('scoped screenplay rewrite', () => {
  it('uses one output tool with the selected model and leaves the saved content untouched', async () => {
    const model = runtime();
    const before = structuredClone(context);
    expect(
      await previewScreenplayRewrite(model, settings, context, input, new AbortController().signal),
    ).toEqual({ replacement: '低下头' });
    expect(context).toEqual(before);
    expect(model.handleAgentRuntimeRequest).toHaveBeenCalledOnce();
    const request = agentRuntimeExecuteRequestSchema.parse(
      model.handleAgentRuntimeRequest.mock.calls[0]![0],
    );
    expect(request.payload.model).toMatchObject({ providerId: 'bailian', id: 'qwen3.7-plus' });
    expect(request.payload.outputTool.name).toBe('submit_screenplay_rewrite');
    expect(JSON.parse(request.payload.userPrompt)).toMatchObject({
      selectedText: '望向父亲',
      paragraph: { before: '她握住船票，', after: '。' },
    });
  });
  it('rejects stale versions and wrong project scope before a paid call', async () => {
    const model = runtime();
    for (const changed of [
      { expectedCurrentVersionId: crypto.randomUUID() },
      { projectId: crypto.randomUUID() },
      { expectedText: '捏造的原文' },
    ]) {
      await expect(
        previewScreenplayRewrite(
          model,
          settings,
          context,
          { ...input, ...changed },
          new AbortController().signal,
        ),
      ).rejects.toThrow();
    }
    expect(model.handleAgentRuntimeRequest).not.toHaveBeenCalled();
  });
  it('rejects arbitrary objects and empty whole-paragraph candidates', async () => {
    await expect(
      previewScreenplayRewrite(
        runtime({ replacement: '低下头', content: '整场数据' }),
        settings,
        context,
        input,
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    await expect(
      previewScreenplayRewrite(
        runtime({ replacement: '' }),
        settings,
        context,
        { ...input, startOffset: 0, endOffset: input.expectedText.length },
        new AbortController().signal,
      ),
    ).rejects.toThrow();
  });
});
