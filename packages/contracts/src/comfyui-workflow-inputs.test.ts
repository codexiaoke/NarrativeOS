import { describe, expect, it } from 'vitest';
import { comfyUiWorkflowInputIssue, workflowControlHasInput } from './comfyui-workflow-inputs';
import type { WorkflowManifest } from './workflow-catalog';

describe('ComfyUI execution input compatibility', () => {
  it('requires compatible physical inputs for control declarations', () => {
    const inputSlots: WorkflowManifest['inputSlots'] = [
      { slotId: 'layout', nodeId: '1', inputName: 'layout', required: true, valueType: 'text' },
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
  ] as const)('does not treat optional %s as safe to reuse from the template', (slotId) => {
    const inputSlots: WorkflowManifest['inputSlots'] = [
      { slotId, nodeId: '1', inputName: 'image', required: false, valueType: 'artifact' },
    ];
    expect(comfyUiWorkflowInputIssue({ inputSlots })).toContain('不能沿用模板中的旧素材');
  });

  it('requires exact immutable bindings for every image port, including multiple references of one role', () => {
    const inputSlots: WorkflowManifest['inputSlots'] = ['1', '2'].map((nodeId) => ({
      nodeId,
      inputName: 'image',
      slotId: 'source_image',
      required: true,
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
      valueType: 'integer',
    });
    expect(comfyUiWorkflowInputIssue({ inputSlots }, input)).toContain('时长帧数');
  });
});
