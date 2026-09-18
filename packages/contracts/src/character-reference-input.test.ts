import { describe, expect, it } from 'vitest';
import {
  characterReferenceInputIssue,
  characterReferenceFramingIssue,
} from './character-reference-input';
import { comfyUiWorkflowInputIssue } from './comfyui-workflow-inputs';
import type { WorkflowManifest } from './workflow-catalog';

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const source = {
  candidateId: id(1),
  sourceJobId: id(2),
  artifactId: id(3),
  sha256: 'a'.repeat(64),
  targetId: 'xiaolin',
  visualVersionId: id(4),
  lookId: 'workwear',
};
const manifest: Pick<WorkflowManifest, 'capability' | 'inputSlots'> = {
  capability: {
    cancellation: 'reliable',
    controlCapabilities: ['character_reference'],
    maximumHeightPixels: 2048,
    maximumWidthPixels: 2048,
    maximumReferenceCount: 1,
    privacyModes: ['local_only'],
    scopes: ['single_shot'],
    targetMedia: ['still_image'],
  },
  inputSlots: [
    {
      slotId: 'character_reference',
      nodeId: '5',
      inputName: 'image',
      required: true,
      runtimeSource: { kind: 'artifact' },
      valueType: 'artifact',
    },
  ],
};
const img2imgManifest: typeof manifest = {
  ...manifest,
  capability: { ...manifest.capability, controlCapabilities: [] },
  inputSlots: [
    { ...manifest.inputSlots[0]!, slotId: 'source_image' },
    {
      slotId: 'denoise',
      nodeId: '10',
      inputName: 'denoise',
      valueType: 'number',
      required: false,
      runtimeSource: { kind: 'parameter', parameterKey: 'denoise' },
    },
  ],
};
function input() {
  return {
    targetType: 'character',
    targetId: 'xiaolin',
    effectivePositivePrompt: 'A close-up of the person in image 1.',
    effectiveNegativePrompt: '',
    parametersSnapshot: { denoise: 0.3 },
    contextSnapshot: {
      characterGenerationMode: 'reference',
      visualVersionId: id(4),
      lookId: 'workwear',
      characterReference: { ...source },
      workflowInputArtifacts: [
        { nodeId: '5', inputName: 'image', artifactId: id(3), expectedSha256: 'a'.repeat(64) },
      ],
    },
  };
}
describe('character reference input contract', () => {
  it('requires the selected immutable image on the declared character port', () => {
    expect(characterReferenceInputIssue(manifest, input())).toBeNull();
    expect(comfyUiWorkflowInputIssue(manifest, input())).toBeNull();
  });
  it('allows an original image and explicit denoise without claiming identity conditioning', () => {
    expect(characterReferenceInputIssue(img2imgManifest, input())).toBeNull();
    expect(comfyUiWorkflowInputIssue(img2imgManifest, input())).toBeNull();
  });
  it.each([undefined, NaN, Infinity, -0.1, 1, 2])(
    'rejects img2img without effective reference preservation: %s',
    (denoise) => {
      expect(
        characterReferenceInputIssue(img2imgManifest, {
          ...input(),
          parametersSnapshot: { denoise },
        }),
      ).toContain('重绘强度');
    },
  );
  it('rejects an ambiguous source or a graph with no exposed denoise control', () => {
    expect(
      characterReferenceInputIssue(
        { ...img2imgManifest, inputSlots: [img2imgManifest.inputSlots[0]!] },
        input(),
      ),
    ).not.toBeNull();
    expect(
      characterReferenceInputIssue(
        {
          ...img2imgManifest,
          inputSlots: [
            ...img2imgManifest.inputSlots,
            { ...img2imgManifest.inputSlots[0]!, nodeId: '99' },
          ],
        },
        input(),
      ),
    ).not.toBeNull();
  });
  it.each(['pose', 'depth'] as const)('does not treat %s as identity reference', (slotId) => {
    expect(
      characterReferenceInputIssue(
        { ...manifest, inputSlots: [{ ...manifest.inputSlots[0]!, slotId }] },
        input(),
      ),
    ).toContain('真实人物参考');
  });
  it.each([
    [
      'missing binding',
      (v: ReturnType<typeof input>) => {
        v.contextSnapshot.workflowInputArtifacts = [];
      },
    ],
    [
      'wrong port',
      (v: ReturnType<typeof input>) => {
        v.contextSnapshot.workflowInputArtifacts[0]!.nodeId = '6';
      },
    ],
    [
      'wrong image',
      (v: ReturnType<typeof input>) => {
        v.contextSnapshot.workflowInputArtifacts[0]!.artifactId = id(9);
      },
    ],
    [
      'wrong hash',
      (v: ReturnType<typeof input>) => {
        v.contextSnapshot.workflowInputArtifacts[0]!.expectedSha256 = 'b'.repeat(64);
      },
    ],
    [
      'other character',
      (v: ReturnType<typeof input>) => {
        v.contextSnapshot.characterReference.targetId = 'meiyi';
      },
    ],
    [
      'target visual version changed without current host validation',
      (v: ReturnType<typeof input>) => {
        v.contextSnapshot.visualVersionId = id(9);
      },
    ],
    [
      'other wardrobe',
      (v: ReturnType<typeof input>) => {
        v.contextSnapshot.lookId = 'evening';
      },
    ],
  ])('rejects %s', (name, change) => {
    const v = input();
    change(v);
    if (name === 'target visual version changed without current host validation') {
      expect(characterReferenceInputIssue(manifest, v)).toBeNull();
      expect(characterReferenceInputIssue(img2imgManifest, v)).toBeNull();
      return;
    }
    expect(characterReferenceInputIssue(manifest, v)).not.toBeNull();
    expect(characterReferenceInputIssue(img2imgManifest, v)).not.toBeNull();
  });
  it('only allows text-only character input for explicit initial design', () => {
    expect(characterReferenceInputIssue({ inputSlots: [] }, input())).not.toBeNull();
    const v = input();
    v.contextSnapshot.characterGenerationMode = 'initial_design';
    expect(characterReferenceInputIssue({ inputSlots: [] }, v)).toBeNull();
    v.targetType = 'location';
    expect(characterReferenceInputIssue({ inputSlots: [] }, v)).toBeNull();
  });
});

const crop = {
  x: 2,
  y: 3,
  width: 20,
  height: 30,
  sourceWidth: 100,
  sourceHeight: 100,
  purpose: 'face',
  artifactId: id(20),
  sha256: 'b'.repeat(64),
};
it('rejects a crop swapped or omitted from the actual reference input', () => {
  const base = input();
  const withCrop = {
    ...base,
    contextSnapshot: {
      ...base.contextSnapshot,
      characterReference: { ...source, crop },
      workflowInputArtifacts: [{ ...base.contextSnapshot.workflowInputArtifacts[0]!, crop }],
    },
  };
  expect(characterReferenceInputIssue(img2imgManifest, withCrop)).toBeNull();
  for (const changed of [undefined, { ...crop, x: 5 }, { ...crop, width: 200 }]) {
    expect(
      characterReferenceInputIssue(img2imgManifest, {
        ...withCrop,
        contextSnapshot: {
          ...withCrop.contextSnapshot,
          workflowInputArtifacts: [
            { ...base.contextSnapshot.workflowInputArtifacts[0]!, crop: changed },
          ],
        },
      }),
    ).not.toBeNull();
  }
});

it('requires an explicit crop when img2img turns a turnaround into a face-based asset', () => {
  expect(
    characterReferenceFramingIssue(img2imgManifest, '人物三视图合图', '正面脸部近景', false),
  ).toContain('characterReferenceCrop');
  expect(
    characterReferenceFramingIssue(img2imgManifest, '人物三视图合图', '正面脸部近景', true),
  ).toBeNull();
  expect(
    characterReferenceFramingIssue(img2imgManifest, '人物三视图合图', '六宫格表情表', false),
  ).toContain('characterReferenceCrop');
  expect(
    characterReferenceFramingIssue(img2imgManifest, '人物三视图合图', '六宫格表情表', true),
  ).toBeNull();
  expect(
    characterReferenceFramingIssue(manifest, '人物三视图合图', '正面脸部近景', false),
  ).toBeNull();
  expect(
    characterReferenceFramingIssue(img2imgManifest, '正面脸部近景', '正面脸部近景', false),
  ).toBeNull();
});
