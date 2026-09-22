import { randomUUID } from 'node:crypto';
import { analyzeComfyUiWorkflow, validateWorkflowManifest } from '../../../kernel/src/modules/execution/domain/workflow-catalog';
import { describe, expect, it } from 'vitest';

import {
  convertComfyUiUiWorkflowToApi,
  remoteCharacterReferenceManifest,
  selectCharacterReferenceWorkflowFile,
} from './remote-comfyui-workflows';

const objectInfo = {
  LoadImage: { input: { required: { image: [['reference.png']] } } },
  TextEncodeQwenImageEditPlus: {
    input: {
      required: { clip: ['CLIP'], prompt: ['STRING'] },
      optional: { image1: ['IMAGE'] },
    },
  },
  KSampler: {
    input: {
      required: {
        model: ['MODEL'],
        positive: ['CONDITIONING'],
        negative: ['CONDITIONING'],
        latent_image: ['LATENT'],
        seed: ['INT'],
        steps: ['INT'],
        cfg: ['FLOAT'],
        sampler_name: [['euler_ancestral']],
        scheduler: [['simple']],
        denoise: ['FLOAT'],
      },
    },
  },
  SaveImage: { input: { required: { images: ['IMAGE'], filename_prefix: ['STRING'] } } },
};

const uiWorkflow = {
  last_node_id: 4,
  links: [
    [1, 1, 0, 2, 1, 'IMAGE'],
    [2, 2, 0, 3, 1, 'CONDITIONING'],
    [3, 2, 0, 3, 2, 'CONDITIONING'],
    [4, 3, 0, 4, 0, 'IMAGE'],
  ],
  nodes: [
    {
      id: 1,
      type: 'LoadImage',
      inputs: [
        { name: 'image', widget: { name: 'image' }, link: null },
        { name: 'upload', widget: { name: 'upload' }, link: null },
      ],
      widgets_values: ['reference.png', 'image'],
      widgets_values_named: { image: 'reference.png', upload: 'image' },
    },
    {
      id: 2,
      type: 'TextEncodeQwenImageEditPlus',
      inputs: [
        { name: 'clip', link: null },
        { name: 'image1', link: 1 },
        { name: 'prompt', widget: { name: 'prompt' }, link: null },
      ],
      widgets_values_named: { prompt: 'Preserve the same person.' },
    },
    {
      id: 3,
      type: 'KSampler',
      inputs: [
        { name: 'model', link: null },
        { name: 'positive', link: 2 },
        { name: 'negative', link: 3 },
        { name: 'latent_image', link: null },
        { name: 'seed', widget: { name: 'seed' }, link: null },
        { name: 'steps', widget: { name: 'steps' }, link: null },
        { name: 'cfg', widget: { name: 'cfg' }, link: null },
        { name: 'sampler_name', widget: { name: 'sampler_name' }, link: null },
        { name: 'scheduler', widget: { name: 'scheduler' }, link: null },
        { name: 'denoise', widget: { name: 'denoise' }, link: null },
      ],
      widgets_values_named: {
        seed: 1,
        steps: 4,
        cfg: 1,
        sampler_name: 'euler_ancestral',
        scheduler: 'simple',
        denoise: 1,
      },
    },
    {
      id: 4,
      type: 'SaveImage',
      inputs: [
        { name: 'images', link: 4 },
        { name: 'filename_prefix', widget: { name: 'filename_prefix' }, link: null },
      ],
      widgets_values_named: { filename_prefix: 'cloud/character' },
    },
    { id: 5, type: 'MissingDisabledNode', mode: 4, inputs: [] },
  ],
};

describe('remote ComfyUI workflows', () => {
  it('selects the server-owned single-image Qwen editor', () => {
    expect(
      selectCharacterReferenceWorkflowFile([
        '视频_H3_多图参考_720p.json',
        '编辑_Qwen_三图组合.json',
        '编辑_Qwen_单图修改.json',
      ]),
    ).toBe('编辑_Qwen_单图修改.json');
  });

  it('converts a server UI graph to an executable API graph using named widget values', () => {
    const graph = convertComfyUiUiWorkflowToApi(uiWorkflow, objectInfo);
    expect(graph['1']).toEqual({ class_type: 'LoadImage', inputs: { image: 'reference.png' } });
    expect(graph['2']).toEqual({
      class_type: 'TextEncodeQwenImageEditPlus',
      inputs: { image1: ['1', 0], prompt: 'Preserve the same person.' },
    });
    expect((graph['3'] as { inputs: Record<string, unknown> }).inputs).toMatchObject({
      positive: ['2', 0],
      negative: ['2', 0],
      steps: 4,
      denoise: 1,
    });
    expect(graph['5']).toBeUndefined();
  });

  it('binds the remote image input as actual character reference control', () => {
    const graph = convertComfyUiUiWorkflowToApi(uiWorkflow, objectInfo);
    const artifactId = randomUUID();
    const sha = 'a'.repeat(64);
    const analysis = analyzeComfyUiWorkflow({
      artifactId,
      artifactSha256: sha,
      displayName: 'remote',
      generateId: randomUUID,
      mediaKind: 'image',
      text: JSON.stringify(graph),
    });
    const manifest = remoteCharacterReferenceManifest(
      analysis.suggestedManifest!,
      graph,
      { artifactId: randomUUID(), expectedSha256: 'b'.repeat(64) },
      '编辑_Qwen_单图修改.json',
    );
    expect(manifest.inputSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ nodeId: '2', slotId: 'positive_prompt' }),
        expect.objectContaining({ nodeId: '1', slotId: 'character_reference' }),
      ]),
    );
    expect(manifest.capability.controlCapabilities).toContain('character_reference');
    expect(
      validateWorkflowManifest(manifest, {
        apiGraph: graph,
        authorGraph: uiWorkflow,
        maximumDepth: 5,
        nodeTypes: ['KSampler', 'LoadImage', 'SaveImage', 'TextEncodeQwenImageEditPlus'],
      }),
    ).toEqual([]);
  });
});
