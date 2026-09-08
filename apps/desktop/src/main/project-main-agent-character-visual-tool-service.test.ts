import { PROTOCOL_VERSION, type SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { describe, expect, it, vi } from 'vitest';

import { ProjectAgentToolError } from './project-agent-query-service';
import {
  characterVisualRestoreVersionArgumentsSchema,
  characterVisualRevisePromptArgumentsSchema,
  characterVisualSaveArgumentsSchema,
  ProjectMainAgentCharacterVisualToolService,
} from './project-main-agent-character-visual-tool-service';

const projectId = '10000000-0000-4000-8000-000000000001';

describe('ProjectMainAgentCharacterVisualToolService', () => {
  it('requires an actual context read and pins that reviewed snapshot for source confirmation', async () => {
    const request = vi.fn(async (input: { operation: string; requestId: string }) => ({
      ok: false,
      operation: input.operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId: input.requestId,
      error: {
        code: 'CONFLICT',
        message: '来源已经变化。',
        retryable: true,
        traceId: input.requestId,
      },
    }));
    const read = vi.fn(async () => context());
    const service = new ProjectMainAgentCharacterVisualToolService(
      { request } as unknown as KernelClient,
      projectId,
      { modelId: 'mimo-v2.5-pro', provider: 'xiaomi', reasoningEffort: 'xhigh' },
      read,
    );
    const input = {
      changeKey: 'source-review',
      reviewSummary: '人物外貌、世界和装造未变，仅修正动作事实。',
    };
    await expect(service.reviewSources(input)).rejects.toMatchObject({ code: 'CONTEXT_REQUIRED' });
    expect(request).not.toHaveBeenCalled();
    const reviewed = await service.readContext();
    await expect(service.reviewSources(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(read).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'creativeDocument.reviewCharacterVisualSources',
        payload: expect.objectContaining({
          expectedCurrentVersionId: reviewed.characterVisual!.current.versionId,
          expectedStoryVersionId: reviewed.story!.current.versionId,
          expectedCharacterVersionId: reviewed.characters!.current.versionId,
          changeSummary: input.reviewSummary,
        }),
      }),
    );
  });

  it('defaults a C-end request to the complete character reference set', () => {
    const parsed = characterVisualSaveArgumentsSchema.parse({
      changeKey: 'midnight-echo-visuals',
      instruction: '给全部人物做好视觉设定和图片提示词。',
      projectProfile: projectProfile(),
    });

    expect(parsed.assetKinds).toEqual([
      'turnaround',
      'face_closeup',
      'expression_sheet',
      'pose_sheet',
      'costume_reference',
    ]);
    expect(parsed.characterDirections).toEqual([]);
  });

  it('requires a real prompt change and preserves one-image scope by default', () => {
    expect(() =>
      characterVisualRevisePromptArgumentsSchema.parse({
        assetKind: 'turnaround',
        changeKey: 'lin-front',
        characterKey: 'lin',
        editNote: '只调整当前正面图。',
        instruction: '把林钟的正面图改得更克制。',
        promptSide: 'positive',
        view: 'front_full_body',
      }),
    ).toThrow();
    expect(
      characterVisualRevisePromptArgumentsSchema.parse({
        assetKind: 'turnaround',
        changeKey: 'lin-front',
        characterKey: 'lin',
        editNote: '只调整当前正面图。',
        instruction: '把林钟的正面图改得更克制。',
        positivePrompt: '林钟正面全身设定图，站姿克制。',
        promptSide: 'positive',
        view: 'front_full_body',
      }).editScope,
    ).toBe('one_image');

    expect(() =>
      characterVisualRevisePromptArgumentsSchema.parse({
        assetKind: 'turnaround',
        changeKey: 'lin-front-negative-leak',
        characterKey: 'lin',
        editNote: '只调整当前正面图。',
        instruction: '只修改正向提示词。',
        negativePrompt: '不要增加配饰。',
        positivePrompt: '林钟正面全身设定图，站姿克制。',
        promptSide: 'positive',
        view: 'front_full_body',
      }),
    ).toThrow();
  });

  it('binds the desktop-selected model and server-owned optimistic version', async () => {
    const request = vi.fn(
      async (input: { readonly operation: string; readonly requestId: string }) => ({
        error: {
          code: 'CONFLICT' as const,
          message: '测试停止在内核边界。',
          retryable: false,
          traceId: input.requestId,
        },
        ok: false as const,
        operation: input.operation as 'creativeDocument.writeCharacterVisuals',
        protocolVersion: PROTOCOL_VERSION,
        requestId: input.requestId,
      }),
    );
    const service = new ProjectMainAgentCharacterVisualToolService(
      { request } as unknown as KernelClient,
      projectId,
      { modelId: 'mimo-v2.5-pro', provider: 'xiaomi', reasoningEffort: 'xhigh' },
      async () => context(),
    );
    const input = characterVisualSaveArgumentsSchema.parse({
      changeKey: 'visuals-v1',
      instruction: '建立人物图片提示词。',
      projectProfile: projectProfile(),
    });

    await expect(service.saveDesign(input)).rejects.toBeInstanceOf(ProjectAgentToolError);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'creativeDocument.writeCharacterVisuals',
        payload: expect.objectContaining({
          expectedCurrentVersionId: '20000000-0000-4000-8000-000000000001',
          modelId: 'mimo-v2.5-pro',
          projectId,
          providerId: 'xiaomi',
          skillName: 'character-visual-development',
        }),
      }),
    );
  });

  it('rejects names, story relationships and object provenance in a rewritten image prompt', async () => {
    const request = vi.fn();
    const service = new ProjectMainAgentCharacterVisualToolService(
      { request } as unknown as KernelClient,
      projectId,
      { modelId: 'mimo-v2.5-pro', provider: 'xiaomi', reasoningEffort: 'xhigh' },
      async () => context(),
    );
    const input = characterVisualRevisePromptArgumentsSchema.parse({
      assetKind: 'turnaround',
      changeKey: 'lin-front-remove-story-metadata',
      characterKey: 'lin',
      editNote: '重写正面全身图英文提示词。',
      instruction: '删除姓名、人物关系和物件来历，只保留可见特征。',
      positivePrompt:
        '2D anime character design sheet. Character: Lin Wanqiu, oval face similar to her mother, old watch repaired by her mother, full body front view.',
      promptSide: 'positive',
      view: 'front_full_body',
    });

    await expect(service.revisePrompt(input)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('restores a user-visible character visual version without exposing internal ids', async () => {
    const request = vi.fn(
      async (input: { readonly operation: string; readonly requestId: string }) => ({
        error: {
          code: 'CONFLICT' as const,
          message: '测试停止在内核边界。',
          retryable: false,
          traceId: input.requestId,
        },
        ok: false as const,
        operation: input.operation as 'creativeDocument.restoreCharacterVisualVersion',
        protocolVersion: PROTOCOL_VERSION,
        requestId: input.requestId,
      }),
    );
    const service = new ProjectMainAgentCharacterVisualToolService(
      { request } as unknown as KernelClient,
      projectId,
      { modelId: 'mimo-v2.5-pro', provider: 'xiaomi', reasoningEffort: 'xhigh' },
      async () => context(),
    );
    const input = characterVisualRestoreVersionArgumentsSchema.parse({
      changeKey: 'restore-visual-v2',
      instruction: '恢复误操作前的第2版人物视觉内容。',
      sourceVersionNumber: 2,
    });

    await expect(service.restoreVersion(input)).rejects.toBeInstanceOf(ProjectAgentToolError);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'creativeDocument.restoreCharacterVisualVersion',
        payload: expect.objectContaining({
          expectedCurrentVersionId: '20000000-0000-4000-8000-000000000001',
          projectId,
          sourceVersionNumber: 2,
        }),
      }),
    );
  });
});

function projectProfile() {
  return {
    motionStyle: '有限动画，关键动作强调',
    paletteMood: '冷蓝灰夜景，局部暖黄灯光',
    realismLevel: '风格化写实',
    renderTechnique: '赛璐璐分层上色与电影感光影',
    storyWorld: {
      city: '架空沿海城市',
      climate: '潮湿多雨',
      country: '中国',
      culturalNotes: ['当代中国城市生活'],
      era: '当代',
      locality: '即将关闭的地铁站',
      mode: 'hybrid' as const,
      region: '东部沿海',
      seasons: ['秋季'],
    },
    styleFamily: '都市悬疑二维动漫',
    visualMedium: 'two_d_animation' as const,
  };
}

function context(): SeriesCreativeDocumentContext {
  return {
    characterRelationships: null,
    characterVisual: {
      current: { versionId: '20000000-0000-4000-8000-000000000001', content: { characters: [] } },
    },
    characters: {
      current: { versionId: '20000000-0000-4000-8000-000000000002', content: { characters: [] } },
    },
    project: {
      name: '午夜回响',
      projectId,
      structure: { kind: 'series', targetEpisodeCount: 80, targetEpisodeDurationSeconds: 180 },
    },
    story: {
      current: { versionId: '20000000-0000-4000-8000-000000000003', content: { world: null } },
    },
    storylines: [],
  } as unknown as SeriesCreativeDocumentContext;
}
