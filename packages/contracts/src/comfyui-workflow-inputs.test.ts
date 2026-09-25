import { describe, expect, it } from 'vitest';
import {
  applyComfyUiWorkflowInputs,
  comfyUiImageBindingSchema,
  comfyUiWorkflowInputIssue,
  comfyUiWorkflowInputValue,
  workflowControlHasInput,
} from './comfyui-workflow-inputs';
import type { WorkflowManifest } from './workflow-catalog';

describe('ComfyUI execution input compatibility', () => {
  it('accepts ComfyUI autogrow image input names', () => {
    expect(
      comfyUiImageBindingSchema.parse({
        nodeId: '136',
        inputName: 'ref_images.ref_image_0',
        artifactId: '91000000-0000-4000-8000-000000000001',
        expectedSha256: 'a'.repeat(64),
      }).inputName,
    ).toBe('ref_images.ref_image_0');
  });
  it('requires compatible physical inputs for control declarations', () => {
    const inputSlots: WorkflowManifest['inputSlots'] = [
      {
        slotId: 'layout',
        nodeId: '1',
        inputName: 'layout',
        required: true,
        runtimeSource: { kind: 'artifact' },
        valueType: 'text',
      },
    ];
    expect(workflowControlHasInput({ inputSlots }, 'layout')).toBe(false);
    inputSlots[0]!.valueType = 'artifact';
    expect(workflowControlHasInput({ inputSlots }, 'layout')).toBe(true);
    expect(workflowControlHasInput({ inputSlots }, 'pose')).toBe(false);
  });
  it.each([
    'character_reference',
    'location_reference',
    'pose',
    'depth',
    'layout',
    'start_frame',
    'end_frame',
    'camera_path',
    'audio',
    'video_reference',
  ] as const)('does not treat optional %s as safe to reuse from the template', (slotId) => {
    const inputSlots: WorkflowManifest['inputSlots'] = [
      {
        slotId,
        nodeId: '1',
        inputName: 'image',
        required: false,
        runtimeSource: { kind: 'artifact' },
        valueType: 'artifact',
      },
    ];
    expect(comfyUiWorkflowInputIssue({ inputSlots })).toContain('不能沿用模板中的旧素材');
  });

  it('requires exact immutable bindings for every image port, including multiple references of one role', () => {
    const inputSlots: WorkflowManifest['inputSlots'] = ['1', '2'].map((nodeId) => ({
      nodeId,
      inputName: 'image',
      slotId: 'source_image',
      required: true,
      runtimeSource: { kind: 'artifact' as const },
      valueType: 'artifact',
    }));
    const bindings = inputSlots.map((slot) => ({
      nodeId: slot.nodeId,
      inputName: slot.inputName,
      artifactId: '91000000-0000-4000-8000-000000000001',
      expectedSha256: 'a'.repeat(64),
    }));
    const input = {
      effectivePositivePrompt: 'same identity',
      effectiveNegativePrompt: '',
      parametersSnapshot: {},
      contextSnapshot: { workflowInputArtifacts: bindings },
    };
    expect(comfyUiWorkflowInputIssue({ inputSlots }, input)).toBeNull();
    bindings.pop();
    expect(comfyUiWorkflowInputIssue({ inputSlots }, input)).toContain('全部图片');
    bindings.push({ ...bindings[0]!, nodeId: '3' });
    expect(comfyUiWorkflowInputIssue({ inputSlots }, input)).toContain('未声明');
  });

  it('allows a text-only workflow and reports a missing declared scalar', () => {
    const inputSlots: WorkflowManifest['inputSlots'] = [
      {
        slotId: 'positive_prompt',
        nodeId: '1',
        inputName: 'text',
        required: true,
        runtimeSource: { kind: 'positive_prompt' },
        valueType: 'text',
      },
    ];
    const input = {
      effectivePositivePrompt: '雨棚下交还钥匙',
      effectiveNegativePrompt: '',
      parametersSnapshot: {},
    };
    expect(comfyUiWorkflowInputIssue({ inputSlots }, input)).toBeNull();
    inputSlots.push({
      slotId: 'duration_frames',
      nodeId: '2',
      inputName: 'length',
      required: true,
      runtimeSource: { kind: 'parameter', parameterKey: 'durationFrames' },
      valueType: 'integer',
    });
    expect(comfyUiWorkflowInputIssue({ inputSlots }, input)).toContain('时长帧数');
  });

  it('resolves arbitrary v2 parameters from the saved runtime binding', () => {
    const slot: WorkflowManifest['inputSlots'][number] = {
      inputName: 'motion_bucket_id',
      nodeId: '41',
      required: true,
      runtimeSource: {
        defaultValue: 72,
        kind: 'parameter',
        parameterKey: 'motionStrength',
      },
      slotId: 'custom.motion_strength',
      valueType: 'integer',
    };
    const input = {
      effectivePositivePrompt: '',
      effectiveNegativePrompt: '',
      parametersSnapshot: { motionStrength: 108 },
    };
    expect(comfyUiWorkflowInputValue(slot, input)).toBe(108);
    expect(comfyUiWorkflowInputIssue({ inputSlots: [slot] }, input)).toBeNull();
    expect(comfyUiWorkflowInputValue(slot, { ...input, parametersSnapshot: {} })).toBe(72);
    const graph = { '41': { class_type: 'VideoConditioning', inputs: { motion_bucket_id: 1 } } };
    applyComfyUiWorkflowInputs(graph, { inputSlots: [slot] }, input);
    expect(graph['41'].inputs.motion_bucket_id).toBe(108);
    expect(
      comfyUiWorkflowInputIssue(
        { inputSlots: [slot] },
        { ...input, parametersSnapshot: { motionStrength: 'fast' } },
      ),
    ).toContain('参数类型不正确');
  });

  it('blocks a required dynamic parameter when neither the job nor binding has a default', () => {
    const slot: WorkflowManifest['inputSlots'][number] = {
      inputName: 'augmentation_level',
      nodeId: '9',
      required: true,
      runtimeSource: { kind: 'parameter', parameterKey: 'augmentationLevel' },
      slotId: 'custom.augmentation_level',
      valueType: 'number',
    };
    expect(
      comfyUiWorkflowInputIssue(
        { inputSlots: [slot] },
        {
          effectivePositivePrompt: '',
          effectiveNegativePrompt: '',
          parametersSnapshot: {},
        },
      ),
    ).toContain('custom.augmentation_level');
  });
});
