import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SeriesCreativeDocumentContext, TextModelSettings } from '@narrativeos/contracts';
import { ScreenplayReviewStore, locateScreenplayReviewIssue } from './screenplay-review-store';
import type { ScreenplayEditorialReview } from './screenplay-editorial-review';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
const projectId = crypto.randomUUID(),
  versionId = crypto.randomUUID();
const context = {
  project: { projectId },
  story: null,
  characters: null,
  characterRelationships: null,
  storylines: [],
  screenplays: [
    {
      current: {
        versionId,
        content: {
          episodeNumber: 1,
          scenes: [
            {
              sceneKey: 'dock',
              elements: [
                { kind: 'action', text: '她把船票揉成一团。' },
                { kind: 'action', text: '她把船票揉成一团。' },
              ],
            },
          ],
        },
      },
    },
  ],
} as unknown as SeriesCreativeDocumentContext;
const settings = {
  profiles: [{ id: 'bailian', baseUrl: 'https://example.test/v1', protocol: 'openai-completions' }],
  selection: { providerId: 'bailian', modelId: 'qwen3.7-plus', reasoningEffort: 'high' },
} as TextModelSettings;
const review: ScreenplayEditorialReview = {
  accepted: true,
  averageScore: 4,
  dramaticDrive: 4,
  characterVoice: 4,
  causality: 4,
  endingPayoff: 4,
  pacing: 4,
  specificity: 4,
  durationSupport: 'supported',
  durationSupportReason: '测试审读容量结论。',
  canonChecks: [],
  canonConflicts: [],
  characterizationNotes: [],
  uncertainties: [],
  criticalProblems: [],
  recommendedEdits: ['让“她把船票揉成一团。”这处动作的后果更明确。'],
  evidence: ['1', '2', '3', '4', '5', '6'],
  conflictVerifications: [],
  constraintResults: [],
};
async function root() {
  const result = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-review-cache-'));
  roots.push(result);
  return result;
}
const signal = () => new AbortController().signal;
describe('version-bound screenplay review storage', () => {
  it('reuses a successful review across store restarts and invalidates changed references, text, model, or requirements', async () => {
    const directory = await root(),
      run = vi.fn().mockResolvedValue(review);
    await new ScreenplayReviewStore(directory).getOrReview(
      context,
      1,
      '审读第一集',
      settings,
      run,
      signal(),
    );
    const store = new ScreenplayReviewStore(directory);
    expect(await store.getOrReview(context, 1, '审读第一集', settings, run, signal())).toEqual(
      review,
    );
    expect(run).toHaveBeenCalledOnce();
    const saved = await store.current(context);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.issues[0]!.locations).toHaveLength(2);
    const changed = structuredClone(context);
    changed.project.name = '新委托';
    expect(await store.current(changed)).toEqual([]);
    await store.getOrReview(changed, 1, '审读第一集', settings, run, signal());
    await store.getOrReview(context, 1, '重点审读对白', settings, run, signal());
    await store.getOrReview(
      context,
      1,
      '审读第一集',
      { ...settings, selection: { ...settings.selection, modelId: 'another-model' } },
      run,
      signal(),
    );
    const changedBody = structuredClone(context);
    changedBody.screenplays[0]!.current.content.scenes[0]!.elements[0] = {
      kind: 'action',
      text: '她将船票递给父亲。',
    };
    expect(await store.current(changedBody)).toEqual([]);
    await store.getOrReview(changedBody, 1, '审读第一集', settings, run, signal());
    expect(run).toHaveBeenCalledTimes(5);
  });
  it('does not store failures or aborted results, and ignores malformed cache files', async () => {
    const directory = await root(),
      store = new ScreenplayReviewStore(directory);
    await expect(
      store.getOrReview(
        context,
        1,
        '审读',
        settings,
        async () => {
          throw new Error('模型失败');
        },
        signal(),
      ),
    ).rejects.toThrow('模型失败');
    const controller = new AbortController();
    await expect(
      store.getOrReview(
        context,
        1,
        '审读',
        settings,
        async () => {
          controller.abort();
          return review;
        },
        controller.signal,
      ),
    ).rejects.toThrow();
    expect(await store.current(context)).toEqual([]);
    const run = vi.fn().mockResolvedValue(review);
    await store.getOrReview(context, 1, '审读', settings, run, signal());
    const files = await readdir(path.join(directory, projectId, '1'));
    await writeFile(path.join(directory, projectId, '1', files[0]!), '{broken');
    expect(await new ScreenplayReviewStore(directory).current(context)).toEqual([]);
    await new ScreenplayReviewStore(directory).getOrReview(
      context,
      1,
      '审读',
      settings,
      run,
      signal(),
    );
    expect(run).toHaveBeenCalledTimes(2);
  });
  it('keeps a completed review usable in memory when persistent storage is unavailable', async () => {
    const directory = await root(),
      blockedPath = path.join(directory, 'file');
    await writeFile(blockedPath, 'not a directory');
    const run = vi.fn().mockResolvedValue(review),
      warning = vi.fn();
    const store = new ScreenplayReviewStore(blockedPath, warning);
    expect(await store.getOrReview(context, 1, '审读', settings, run, signal())).toEqual(review);
    expect(await store.getOrReview(context, 1, '审读', settings, run, signal())).toEqual(review);
    expect(run).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalled();
  });
  it('does not invent a location from a paraphrase or a character name', () => {
    expect(locateScreenplayReviewIssue(context, 1, '女儿应该把票交给父亲。')).toEqual([]);
    expect(locateScreenplayReviewIssue(context, 2, '她把船票揉成一团。')).toEqual([]);
  });
});
