import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { characterReferenceInputIssue, comfyUiWorkflowInputIssue } from '@narrativeos/contracts';
import {
  analyzeComfyUiWorkflow,
  parseWorkflowGraphs,
  validateWorkflowManifest,
} from '../../../kernel/src/modules/execution/domain/workflow-catalog';
import { bundledImageWorkflows, bundledImageWorkflowManifest } from './bundled-image-workflows';

describe('bundled Qwen character reference workflows', () => {
  it.each(['character-reference-quality', 'character-reference-preview'] as const)(
    '%s binds an image to both Qwen conditioning paths and exposes usable runtime inputs',
    (workflow) => {
      const item = bundledImageWorkflows[workflow];
      const text = JSON.stringify(item.graph);
      const analysis = analyzeComfyUiWorkflow({
        artifactId: randomUUID(),
        artifactSha256: 'a'.repeat(64),
        displayName: item.name,
        generateId: randomUUID,
        mediaKind: 'image',
        text,
      });
      expect(analysis.executable).toBe(true);
      const manifest = bundledImageWorkflowManifest(workflow, analysis.suggestedManifest!);
      expect(
        validateWorkflowManifest(
          manifest,
          parseWorkflowGraphs({ apiText: text, authorText: text }),
        ),
      ).toEqual([]);
      expect(manifest.inputSlots).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            slotId: 'character_reference',
            nodeId: '4',
            inputName: 'image',
            required: true,
          }),
          expect.objectContaining({ slotId: 'positive_prompt', nodeId: '6', inputName: 'prompt' }),
          expect.objectContaining({ slotId: 'negative_prompt', nodeId: '7', inputName: 'prompt' }),
        ]),
      );
      for (const node of ['6', '7'] as const) {
        expect(item.graph[node].class_type).toBe('TextEncodeQwenImageEditPlus');
        expect(item.graph[node].inputs).toMatchObject({
          image1: ['5', 0],
          vae: ['3', 0],
          clip: ['2', 0],
        });
      }
      expect(item.graph['5'].inputs.image).toEqual(['4', 0]);
      expect(item.graph['11'].inputs).toMatchObject({
        positive: ['6', 0],
        negative: ['7', 0],
        steps: 40,
        cfg: 4,
      });
      expect(Object.values(item.graph).some((node) => /Lora/iu.test(node.class_type))).toBe(false);
      const artifactId = randomUUID();
      const visualVersionId = randomUUID();
      const values = {
        targetType: 'character',
        targetId: 'xiaolin',
        effectivePositivePrompt: 'Close-up of the person in image 1.',
        effectiveNegativePrompt: '',
        parametersSnapshot: {},
        contextSnapshot: {
          visualVersionId,
          lookId: 'base',
          characterReference: {
            candidateId: randomUUID(),
            sourceJobId: randomUUID(),
            artifactId,
            sha256: 'b'.repeat(64),
            targetId: 'xiaolin',
            visualVersionId,
            lookId: 'base',
          },
          workflowInputArtifacts: [
            { nodeId: '4', inputName: 'image', artifactId, expectedSha256: 'b'.repeat(64) },
          ],
        },
      };
      expect(comfyUiWorkflowInputIssue(manifest, values)).toBeNull();
      expect(characterReferenceInputIssue(manifest, values)).toBeNull();
      expect(comfyUiWorkflowInputIssue(manifest, { ...values, contextSnapshot: {} })).toContain(
        '绑定全部图片',
      );
      expect(manifest.knownLimitations.join(' ')).toContain('尚未实测');
    },
  );
  it('does not relabel ordinary source-image redraw as character conditioning', () => {
    const item = bundledImageWorkflows.reference;
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: item.name,
      generateId: randomUUID,
      mediaKind: 'image',
      text: JSON.stringify(item.graph),
    });
    const manifest = bundledImageWorkflowManifest('reference', analysis.suggestedManifest!);
    expect(manifest.inputSlots.some((slot) => slot.slotId === 'character_reference')).toBe(false);
    expect(() =>
      bundledImageWorkflowManifest('character-reference-quality', { ...manifest, inputSlots: [] }),
    ).toThrow('真实图片输入');
  });

  it('offers the existing-model img2img workflow with preserved source path and low denoise', () => {
    const item = bundledImageWorkflows['character-img2img'];
    const text = JSON.stringify(item.graph);
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: item.name,
      generateId: randomUUID,
      mediaKind: 'image',
      text,
    });
    const manifest = bundledImageWorkflowManifest('character-img2img', analysis.suggestedManifest!);
    expect(
      validateWorkflowManifest(manifest, parseWorkflowGraphs({ apiText: text, authorText: text })),
    ).toEqual([]);
    expect(item.graph['1'].inputs.unet_name).toBe('z_image_turbo_int8_convrot.safetensors');
    expect(item.graph['5'].inputs.image).toEqual(['4', 0]);
    expect(item.graph['8'].inputs.pixels).toEqual(['5', 0]);
    expect(item.graph['10'].inputs).toMatchObject({ denoise: 0.3, latent_image: ['8', 0] });
    expect(manifest.inputSlots.some((slot) => slot.slotId === 'character_reference')).toBe(false);
    const artifactId = randomUUID();
    const visualVersionId = randomUUID();
    const values = {
      targetType: 'character',
      targetId: 'xiaolin',
      effectivePositivePrompt: 'Preserve the portrait with a slight smile.',
      effectiveNegativePrompt: '',
      parametersSnapshot: { denoise: 0.3 },
      contextSnapshot: {
        visualVersionId,
        lookId: 'base',
        characterReference: {
          candidateId: randomUUID(),
          sourceJobId: randomUUID(),
          artifactId,
          sha256: 'b'.repeat(64),
          targetId: 'xiaolin',
          visualVersionId,
          lookId: 'base',
        },
        workflowInputArtifacts: [
          { nodeId: '4', inputName: 'image', artifactId, expectedSha256: 'b'.repeat(64) },
        ],
      },
    };
    expect(characterReferenceInputIssue(manifest, values)).toBeNull();
    expect(comfyUiWorkflowInputIssue(manifest, values)).toBeNull();
    expect(
      characterReferenceInputIssue(manifest, { ...values, contextSnapshot: {} }),
    ).not.toBeNull();
  });

  it('builds a dedicated 3 by 2 expression sheet from six independent reference branches', () => {
    const item = bundledImageWorkflows['character-expression-sheet'];
    const text = JSON.stringify(item.graph);
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: item.name,
      generateId: randomUUID,
      mediaKind: 'image',
      text,
    });
    expect(analysis.executable).toBe(true);
    const manifest = bundledImageWorkflowManifest(
      'character-expression-sheet',
      analysis.suggestedManifest!,
    );
    expect(
      validateWorkflowManifest(manifest, parseWorkflowGraphs({ apiText: text, authorText: text })),
    ).toEqual([]);
    expect(manifest.inputSlots.filter((slot) => slot.slotId === 'positive_prompt')).toEqual([
      expect.objectContaining({ nodeId: '6', inputName: 'text' }),
    ]);
    expect(manifest.outputSlots).toEqual([
      expect.objectContaining({ nodeId: '80', slotId: 'primary_image' }),
    ]);
    const samplers = Object.values(item.graph).filter(
      (node) => node.class_type === 'KSampler',
    ) as unknown as Array<{
      inputs: { seed: number; latent_image: [string, number]; positive: [string, number] };
    }>;
    expect(samplers).toHaveLength(6);
    expect(new Set(samplers.map((node) => node.inputs.seed)).size).toBe(6);
    expect(samplers.every((node) => node.inputs.latent_image[0] === '8')).toBe(true);
    expect(new Set(samplers.map((node) => node.inputs.positive[0])).size).toBe(6);
    expect(item.graph['74']).toMatchObject({
      class_type: 'ImageStitch',
      inputs: { direction: 'down', image1: ['71', 0], image2: ['73', 0] },
    });
    expect(item.graph['80'].inputs.images).toEqual(['74', 0]);
  });
});
