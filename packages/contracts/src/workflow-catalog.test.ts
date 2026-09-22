import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from './protocol';

import {
  createExecutionImportWorkflowCandidateRequest,
  createExecutionMatchWorkflowProfilesRequest,
  executionImportWorkflowCandidateRequestSchema,
  workflowManifestSchema,
  type WorkflowManifest,
} from './workflow-catalog';

const ids = Array.from(
  { length: 20 },
  (_, index) => `90000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
);
const id = (index: number): string => ids[index] ?? ids[0] ?? '';
const hash = (character: string): string => character.repeat(64);

describe('workflow catalog contracts', () => {
  it('accepts an Artifact-backed manifest without raw graphs or node scripts', () => {
    const request = createExecutionImportWorkflowCandidateRequest(id(0), {
      idempotencyKey: id(1),
      manifest: manifest(),
      projectId: id(2),
      reason: '登记经过审阅的本地图片工作流。',
    });

    expect(request).toMatchObject({
      operation: 'execution.importWorkflowCandidate',
      protocolVersion: PROTOCOL_VERSION,
      payload: {
        manifest: {
          apiWorkflowArtifact: { artifactId: id(4) },
          compatibility: { runtimeKind: 'comfyui' },
        },
      },
    });
    expect(JSON.stringify(request)).not.toContain('class_type');
  });

  it('rejects raw Workflow JSON, expression paths and unlocked custom nodes', () => {
    const value = manifest();
    expect(() => workflowManifestSchema.parse({ ...value, workflowJson: { 1: {} } })).toThrow();
    expect(() =>
      workflowManifestSchema.parse({
        ...value,
        inputSlots: [
          {
            ...value.inputSlots[0],
            expression: 'process.env.HOME',
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      workflowManifestSchema.parse({
        ...value,
        dependencies: [
          {
            ...value.dependencies[0],
            kind: 'custom_node',
            registryId: null,
          },
        ],
      }),
    ).toThrow(/registry ID/u);
  });

  it('keeps capability matching independent from ComfyUI node identity', () => {
    const request = createExecutionMatchWorkflowProfilesRequest(id(0), {
      projectId: id(2),
      requirement: {
        cancellation: 'required',
        controlCapabilities: ['character_reference', 'layout'],
        heightPixels: 1_080,
        maximumReferenceCount: 4,
        privacy: 'local_only',
        targetMedia: 'still_image',
        widthPixels: 1_920,
      },
      scope: 'single_shot',
    });
    expect(request.payload.requirement).not.toHaveProperty('nodeId');
    expect(() =>
      executionImportWorkflowCandidateRequestSchema.parse({
        ...createExecutionImportWorkflowCandidateRequest(id(0), {
          idempotencyKey: id(1),
          manifest: manifest(),
          projectId: id(2),
          reason: '验证严格边界。',
        }),
        payload: {
          idempotencyKey: id(1),
          manifest: manifest(),
          projectId: id(2),
          reason: '验证严格边界。',
          sourcePath: '/tmp/workflow.json',
        },
      }),
    ).toThrow();
  });

  it('accepts v2 dynamic bindings and rejects legacy or implicit manifests', () => {
    const value = manifest();
    const dynamic = {
      ...value,
      inputSlots: [
        {
          inputName: 'motion_bucket_id',
          nodeId: '8',
          required: true,
          runtimeSource: {
            defaultValue: 72,
            kind: 'parameter' as const,
            parameterKey: 'motionStrength',
          },
          slotId: 'custom.motion_strength' as const,
          valueType: 'integer' as const,
        },
      ],
      schemaVersion: 2 as const,
    };
    expect(workflowManifestSchema.parse(dynamic).inputSlots[0]).toMatchObject({
      nodeId: '8',
      runtimeSource: { parameterKey: 'motionStrength' },
    });
    expect(workflowManifestSchema.safeParse({ ...dynamic, schemaVersion: 1 }).success).toBe(false);
    expect(
      workflowManifestSchema.safeParse({
        ...dynamic,
        inputSlots: [{ ...dynamic.inputSlots[0], runtimeSource: undefined }],
      }).success,
    ).toBe(false);
  });

  it('preserves Unicode input names used by connected ComfyUI custom nodes', () => {
    const value = manifest();
    expect(
      workflowManifestSchema.parse({
        ...value,
        inputSlots: [{ ...value.inputSlots[0], inputName: '正向提示词' }],
      }).inputSlots[0]?.inputName,
    ).toBe('正向提示词');
    expect(
      workflowManifestSchema.safeParse({
        ...value,
        inputSlots: [{ ...value.inputSlots[0], inputName: '正向\n提示词' }],
      }).success,
    ).toBe(false);
  });
});

function manifest(): WorkflowManifest {
  return {
    apiWorkflowArtifact: { artifactId: id(4), expectedSha256: hash('b') },
    authorWorkflowArtifact: { artifactId: id(3), expectedSha256: hash('a') },
    capability: {
      cancellation: 'reliable',
      controlCapabilities: ['character_reference', 'layout'],
      maximumHeightPixels: 2_160,
      maximumReferenceCount: 8,
      maximumWidthPixels: 3_840,
      privacyModes: ['local_only'],
      scopes: ['single_panel', 'single_shot'],
      targetMedia: ['storyboard_image', 'still_image'],
    },
    compatibility: {
      adapterContractVersion: 1,
      maximumRuntimeVersion: null,
      minimumRuntimeVersion: '0.3.0',
      runtimeKind: 'comfyui',
    },
    dependencies: [
      {
        dependencyId: id(5),
        kind: 'core_node',
        license: 'GPL-3.0-or-later',
        nodeTypes: ['CLIPTextEncode', 'SaveImage'],
        packageName: 'comfy-core',
        registryId: null,
        sha256: hash('c'),
        version: '0.3.0',
      },
    ],
    displayName: '本地分镜图片生成',
    inputSlots: [
      {
        inputName: 'text',
        nodeId: '1',
        required: true,
        runtimeSource: { kind: 'positive_prompt' },
        slotId: 'positive_prompt',
        valueType: 'text',
      },
    ],
    knownLimitations: [],
    outputSlots: [
      {
        candidateEligible: true,
        mediaType: 'image/png',
        nodeId: '2',
        outputIndex: 0,
        quantityMaximum: 1,
        slotId: 'primary_image',
      },
    ],
    permissions: {
      customEndpoint: false,
      externalApi: false,
      networkAccess: false,
      projectFileRead: false,
      projectFileWrite: false,
    },
    reproducibility: 'seed_replayable',
    schemaVersion: 2,
  };
}
