import { randomUUID } from 'node:crypto';

import { comfyUiWorkflowInputIssue, type WorkflowManifest } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  analyzeComfyUiWorkflow,
  matchWorkflowProfiles,
  parseWorkflowGraphs,
  parseWorkflowGraphsForImport,
  validateWorkflowManifest,
} from './workflow-catalog';

describe('Workflow Catalog domain', () => {
  it('rejects a control declaration with no compatible input binding', () => {
    const manifest = createManifest();
    manifest.capability.controlCapabilities = ['layout'];
    const graphs = parseWorkflowGraphs({
      apiText: JSON.stringify({ 1: { class_type: 'SafeNode', inputs: { value: '' } } }),
      authorText: '{}',
    });
    expect(validateWorkflowManifest(manifest, graphs)).toEqual([
      expect.objectContaining({
        code: 'INPUT_SLOT_INVALID',
        message: expect.stringContaining('layout'),
      }),
    ]);
  });
  it('识别 API 工作流并自动生成中文业务输入映射', () => {
    const graph = {
      1: { class_type: 'CLIPTextEncode', inputs: { text: '正向词' } },
      2: { class_type: 'CLIPTextEncode', inputs: { text: '负向词' } },
      3: {
        class_type: 'KSampler',
        inputs: { negative: ['2', 0], positive: ['1', 0], seed: 12 },
      },
      4: { class_type: 'SaveImage', inputs: { images: ['3', 0] } },
      5: { class_type: 'UNETLoader', inputs: { unet_name: 'z_image_turbo.safetensors' } },
    };
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: '人物标准照',
      generateId: randomUUID,
      mediaKind: 'image',
      text: JSON.stringify(graph),
    });

    expect(analysis).toMatchObject({
      executable: true,
      format: 'api',
      modelFiles: ['z_image_turbo.safetensors'],
      suggestedManifest: {
        capability: { targetMedia: ['still_image'] },
        displayName: '人物标准照',
        outputSlots: [{ nodeId: '4', slotId: 'primary_image' }],
        schemaVersion: 2,
      },
    });
    expect(analysis.suggestedManifest?.inputSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ nodeId: '1', slotId: 'positive_prompt' }),
        expect.objectContaining({ nodeId: '2', slotId: 'negative_prompt' }),
        expect.objectContaining({ nodeId: '3', slotId: 'seed' }),
      ]),
    );
    expect(analysis.discoveredInputs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          inputName: 'seed',
          nodeId: '3',
          suggestedParameterKey: 'seed',
          valueType: 'integer',
        }),
        expect.objectContaining({
          inputName: 'unet_name',
          nodeId: '5',
          suggestedParameterKey: null,
        }),
      ]),
    );
    expect(
      analysis.suggestedManifest?.inputSlots.find((slot) => slot.slotId === 'seed')?.runtimeSource,
    ).toEqual({ defaultValue: 12, kind: 'parameter', parameterKey: 'seed' });
  });

  it('follows a custom conditioning node to its upstream string prompt', () => {
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: '人物定妆',
      generateId: randomUUID,
      mediaKind: 'image',
      text: JSON.stringify({
        1: { class_type: 'PrimitiveStringMultiline', inputs: { value: 'Character design' } },
        2: {
          class_type: 'WujiEditor',
          inputs: { CLIP: ['9', 0], 正向提示词: ['1', 0], 负向预设: '关闭' },
        },
        3: {
          class_type: 'ClownsharKSampler_Beta',
          inputs: { model: ['8', 0], positive: ['2', 0], negative: ['2', 1] },
        },
        4: { class_type: 'SaveImage', inputs: { images: ['3', 0] } },
      }),
    });
    expect(analysis.suggestedManifest?.inputSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          inputName: 'value',
          nodeId: '1',
          slotId: 'positive_prompt',
        }),
      ]),
    );
    expect(analysis.discoveredInputs).toEqual(
      expect.arrayContaining([expect.objectContaining({ inputName: '负向预设', nodeId: '2' })]),
    );
  });

  it('redacts secret-looking workflow inputs from Agent-visible analysis', () => {
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: 'Partner node',
      generateId: randomUUID,
      mediaKind: 'image',
      text: JSON.stringify({
        1: { class_type: 'CLIPTextEncode', inputs: { text: 'portrait' } },
        2: { class_type: 'KSampler', inputs: { positive: ['1', 0] } },
        3: { class_type: 'PartnerNode', inputs: { api_token: 'must-not-leak' } },
        4: { class_type: 'SaveImage', inputs: { images: ['2', 0] } },
      }),
    });
    expect(analysis.discoveredInputs).toContainEqual(
      expect.objectContaining({ currentValue: null, inputName: 'api_token', sensitive: true }),
    );
    expect(JSON.stringify(analysis)).not.toContain('must-not-leak');
  });

  it('maps multiple positive prompt encoders and loader name model inputs', () => {
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: 'Multi-reference',
      generateId: randomUUID,
      mediaKind: 'image',
      text: JSON.stringify({
        1: { class_type: 'TextEncodeZImageOmni', inputs: { prompt: 'First' } },
        2: { class_type: 'TextEncodeZImageOmni', inputs: { prompt: 'Second' } },
        3: { class_type: 'KSampler', inputs: { positive: ['1', 0] } },
        4: { class_type: 'KSampler', inputs: { positive: ['2', 0] } },
        5: { class_type: 'SaveImage', inputs: { images: ['4', 0] } },
        6: { class_type: 'ModelPatchLoader', inputs: { name: 'union.safetensors' } },
      }),
    });
    expect(analysis.suggestedManifest?.inputSlots).toEqual([
      expect.objectContaining({ nodeId: '1', inputName: 'prompt', slotId: 'positive_prompt' }),
      expect.objectContaining({ nodeId: '2', inputName: 'prompt', slotId: 'positive_prompt' }),
    ]);
    expect(analysis.modelFiles).toContain('union.safetensors');
  });

  it('maps MiniMax H3 direct controls and selects the persisted video output', () => {
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: 'H3 多图参考 720p',
      generateId: randomUUID,
      mediaKind: 'video',
      text: JSON.stringify({
        136: {
          class_type: 'MiniMaxH3ReferenceToVideo',
          inputs: {
            height: 736,
            length: 124,
            prompt: 'One continuous five-second shot.',
            'ref_images.ref_image_0': ['5000', 0],
            'ref_images.ref_image_1': ['5001', 0],
            width: 1280,
          },
        },
        4000: {
          class_type: 'CreateVideo',
          inputs: { audio: ['136', 1], fps: 24, images: ['136', 0] },
        },
        4001: {
          class_type: 'SaveVideo',
          inputs: {
            'format.codec': 'h264',
            'format.codec.encoding': 're-encode',
            'format.codec.encoding.crf': 16,
            video: ['4000', 0],
          },
        },
        5000: { class_type: 'LoadImage', inputs: { image: 'character.png' } },
        5001: { class_type: 'LoadImage', inputs: { image: 'location.png' } },
        5002: { class_type: 'LoadImage', inputs: { image: 'unused-prop.png' } },
      }),
    });

    expect(analysis).toMatchObject({
      executable: true,
      suggestedManifest: {
        outputSlots: [{ nodeId: '4001', slotId: 'primary_video' }],
      },
    });
    expect(analysis.suggestedManifest?.inputSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          inputName: 'prompt',
          nodeId: '136',
          slotId: 'positive_prompt',
        }),
        expect.objectContaining({
          inputName: 'length',
          nodeId: '136',
          runtimeSource: expect.objectContaining({ parameterKey: 'durationFrames' }),
          slotId: 'duration_frames',
        }),
        expect.objectContaining({
          inputName: 'fps',
          nodeId: '4000',
          runtimeSource: expect.objectContaining({ parameterKey: 'frameRate' }),
          slotId: 'frame_rate',
        }),
        expect.objectContaining({ nodeId: '5000', slotId: 'source_image' }),
        expect.objectContaining({ nodeId: '5001', slotId: 'source_image' }),
      ]),
    );
    expect(analysis.suggestedManifest?.inputSlots).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ nodeId: '5002', slotId: 'source_image' })]),
    );
    expect(analysis.discoveredInputs).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ nodeId: '5002', inputName: 'image' })]),
    );
    expect(analysis.discoveredInputs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          inputName: 'format.codec.encoding.crf',
          nodeId: '4001',
          valueType: 'integer',
        }),
      ]),
    );
  });

  it('blocks connected video and audio references until they have real artifact bindings', () => {
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: 'H3 续镜测试',
      generateId: randomUUID,
      mediaKind: 'video',
      text: JSON.stringify({
        136: {
          class_type: 'MiniMaxH3ReferenceToVideo',
          inputs: {
            prompt: 'Continue the action.',
            'ref_video_audios.ref_video_audio_0': ['4003', 0],
          },
        },
        4000: { class_type: 'LoadVideo', inputs: { file: 'stale-previous.mp4' } },
        4001: { class_type: 'GetVideoComponents', inputs: { video: ['4000', 0] } },
        4002: { class_type: 'LoadAudio', inputs: { audio: 'stale-voice.wav' } },
        4003: { class_type: 'MakeVideoAudioReference', inputs: { video: ['4001', 0], audio: ['4002', 0] } },
        4004: { class_type: 'CreateVideo', inputs: { images: ['136', 0], fps: 24 } },
        4005: { class_type: 'SaveVideo', inputs: { video: ['4004', 0] } },
        5000: { class_type: 'LoadVideo', inputs: { file: 'disconnected.mp4' } },
        5001: { class_type: 'LoadAudio', inputs: { audio: 'disconnected.wav' } },
      }),
    });
    expect(analysis.suggestedManifest?.inputSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ nodeId: '4000', slotId: 'video_reference' }),
        expect.objectContaining({ nodeId: '4002', slotId: 'audio' }),
      ]),
    );
    expect(analysis.suggestedManifest?.capability.maximumReferenceCount).toBe(0);
    expect(analysis.discoveredInputs).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ nodeId: '5000' })]),
    );
    expect(analysis.discoveredInputs).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ nodeId: '5001' })]),
    );
    expect(comfyUiWorkflowInputIssue(analysis.suggestedManifest!)).toContain('参考视频、音频');
  });

  it('analyzes the request envelope recorded by the native ComfyUI prompt API', () => {
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: 'H3 API 请求记录',
      generateId: randomUUID,
      mediaKind: 'video',
      text: JSON.stringify({
        client_id: 'recorded-client',
        prompt: {
          136: {
            class_type: 'MiniMaxH3ReferenceToVideo',
            inputs: { height: 736, length: 124, prompt: 'A five-second shot.', width: 1280 },
          },
          4000: { class_type: 'CreateVideo', inputs: { fps: 24 } },
          4001: { class_type: 'SaveVideo', inputs: { video: ['4000', 0] } },
        },
      }),
    });

    expect(analysis).toMatchObject({
      executable: true,
      format: 'api',
      nodeTypes: ['CreateVideo', 'MiniMaxH3ReferenceToVideo', 'SaveVideo'],
      suggestedManifest: {
        inputSlots: expect.arrayContaining([
          expect.objectContaining({ nodeId: '136', slotId: 'positive_prompt' }),
        ]),
        outputSlots: [{ nodeId: '4001', slotId: 'primary_video' }],
      },
    });
  });

  it('maps H3 duration through the exported seconds-to-frames expression without changing it', () => {
    const graph = {
      131: {
        class_type: 'ComfyMathExpression',
        inputs: {
          expression: 'max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17',
          'values.a': ['132', 0],
        },
      },
      132: { class_type: 'PrimitiveFloat', inputs: { value: 15 } },
      136: {
        class_type: 'MiniMaxH3ReferenceToVideo',
        inputs: { length: ['131', 1], prompt: 'Four shots in fifteen seconds.' },
      },
      732: { class_type: 'VHS_VideoCombine', inputs: { frame_rate: 24, images: ['136', 0] } },
    };
    const before = JSON.stringify(graph);
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: 'H3 exported API graph',
      generateId: randomUUID,
      mediaKind: 'video',
      text: before,
    });
    expect(analysis.suggestedManifest?.inputSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          nodeId: '132',
          inputName: 'value',
          slotId: 'duration_seconds',
          runtimeSource: expect.objectContaining({ parameterKey: 'durationSeconds' }),
        }),
        expect.objectContaining({ nodeId: '732', slotId: 'frame_rate' }),
      ]),
    );
    expect(JSON.stringify(graph)).toBe(before);
  });

  it('leaves multi-segment direct prompts for explicit AI mapping', () => {
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: 'H3 连续分镜',
      generateId: randomUUID,
      mediaKind: 'video',
      text: JSON.stringify({
        210: { class_type: 'MiniMaxH3DirectorGroupImageToVideo', inputs: { prompt: 'Shot 1' } },
        211: { class_type: 'MiniMaxH3DirectorGroupImageToVideo', inputs: { prompt: 'Shot 2' } },
        230: { class_type: 'MiniMaxH3Director', inputs: { height: 720, seed: 9, width: 1280 } },
        240: { class_type: 'CreateVideo', inputs: { audio: ['230', 1], fps: 24 } },
        250: { class_type: 'SaveVideo', inputs: { video: ['240', 0] } },
      }),
    });

    expect(analysis.suggestedManifest?.inputSlots).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ slotId: 'positive_prompt' })]),
    );
    expect(analysis.findings).toContainEqual(
      expect.objectContaining({ code: 'MAPPING_INCOMPLETE', severity: 'warning' }),
    );
    expect(analysis.discoveredInputs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ inputName: 'prompt', nodeId: '210' }),
        expect.objectContaining({ inputName: 'prompt', nodeId: '211' }),
      ]),
    );
  });

  it('分析普通界面工作流但保持阻断，等待对应 API 图后再执行', () => {
    const uiGraph = {
      last_node_id: 4,
      links: [
        [1, 1, 0, 2, 0, 'CONDITIONING'],
        [2, 2, 0, 3, 0, 'IMAGE'],
      ],
      nodes: [
        {
          id: 1,
          inputs: [{ name: 'text', type: 'STRING', widget: { name: 'text' } }],
          outputs: [{ links: [1], name: 'CONDITIONING', type: 'CONDITIONING' }],
          type: 'CLIPTextEncode',
          widgets_values: ['portrait'],
        },
        {
          id: 2,
          inputs: [
            { link: 1, name: 'positive', type: 'CONDITIONING' },
            { name: 'seed', type: 'INT', widget: { name: 'seed' } },
          ],
          outputs: [{ links: [2], name: 'IMAGE', type: 'IMAGE' }],
          type: 'KSampler',
          widgets_values: [42],
        },
        {
          id: 3,
          inputs: [{ link: 2, name: 'images', type: 'IMAGE' }],
          outputs: [],
          type: 'SaveImage',
        },
        {
          id: 4,
          inputs: [],
          outputs: [{ links: null, name: 'IMAGE', type: 'IMAGE' }],
          type: 'LoadImage',
          widgets_values: ['reference.png', 'image'],
          widgets_values_named: { image: 'reference.png', upload: 'image' },
        },
      ],
    };
    const analysis = analyzeComfyUiWorkflow({
      artifactId: randomUUID(),
      artifactSha256: 'a'.repeat(64),
      displayName: '界面工作流',
      generateId: randomUUID,
      mediaKind: 'image',
      text: JSON.stringify(uiGraph),
    });
    expect(analysis).toMatchObject({
      executable: false,
      findings: [{ code: 'UI_FORMAT', severity: 'blocking' }],
      format: 'ui',
      suggestedManifest: {
        inputSlots: [
          expect.objectContaining({ nodeId: '1', slotId: 'positive_prompt' }),
          expect.objectContaining({ nodeId: '2', slotId: 'seed' }),
        ],
        outputSlots: [expect.objectContaining({ nodeId: '3', slotId: 'primary_image' })],
      },
    });
    expect(
      parseWorkflowGraphsForImport({
        apiText: JSON.stringify(uiGraph),
        authorText: JSON.stringify(uiGraph),
      }),
    ).toMatchObject({
      format: 'ui',
      nodeTypes: ['CLIPTextEncode', 'KSampler', 'LoadImage', 'SaveImage'],
    });
  });

  it('rejects invalid roots and graphs deeper than the registration limit', () => {
    expect(() => parseWorkflowGraphs({ apiText: '[]', authorText: '{}' })).toThrow(
      /root must be an object/u,
    );
    let nested: Record<string, unknown> = {};
    for (let index = 0; index < 40; index += 1) nested = { child: nested };
    expect(() =>
      parseWorkflowGraphs({
        apiText: JSON.stringify({ 1: { class_type: 'SafeNode', inputs: { value: 1 } } }),
        authorText: JSON.stringify(nested),
      }),
    ).toThrow(/too complex/u);
  });

  it('reports undeclared nodes and unresolved logical slots without interpreting expressions', () => {
    const graphs = parseWorkflowGraphs({
      apiText: JSON.stringify({ 1: { class_type: 'SafeNode', inputs: { value: 1 } } }),
      authorText: JSON.stringify({ nodes: [{ id: 1, type: 'SafeNode' }] }),
    });
    const manifest = createManifest();
    const inputSlot = manifest.inputSlots[0];
    const outputSlot = manifest.outputSlots[0];
    if (inputSlot === undefined || outputSlot === undefined) throw new Error('Fixture is invalid.');
    const findings = validateWorkflowManifest(
      {
        ...manifest,
        dependencies: [],
        inputSlots: [{ ...inputSlot, inputName: 'missing' }],
        outputSlots: [{ ...outputSlot, nodeId: 'missing' }],
      },
      graphs,
    );
    expect(findings.map((finding) => finding.code)).toEqual([
      'CUSTOM_NODE_UNDECLARED',
      'INPUT_SLOT_INVALID',
      'OUTPUT_SLOT_INVALID',
    ]);
  });

  it('returns every hard-filter reason and never silently relaxes privacy or controls', () => {
    const manifest = createManifest();
    const profileId = randomUUID();
    const plan = matchWorkflowProfiles({
      createdAt: new Date().toISOString(),
      profiles: [
        {
          capability: manifest.capability,
          candidateId: randomUUID(),
          contentHash: 'd'.repeat(64),
          createdAt: new Date().toISOString(),
          createdBy: 'user',
          dependencyReviewIds: [randomUUID()],
          manifest,
          profileId,
          profileVersionId: randomUUID(),
          projectId: randomUUID(),
          publishedAt: new Date().toISOString(),
          revocation: null,
          status: 'published',
          validationReportId: randomUUID(),
          version: 1,
        },
      ],
      projectId: randomUUID(),
      requirement: {
        cancellation: 'required',
        controlCapabilities: ['camera_path'],
        heightPixels: 4_096,
        maximumReferenceCount: 20,
        privacy: 'cloud_allowed',
        targetMedia: 'video',
        widthPixels: 4_096,
      },
      scope: 'sequence_segment',
      selectionPlanId: randomUUID(),
    });
    expect(plan.status).toBe('unavailable');
    expect(plan.entries[0]?.reasonCodes).toEqual(
      expect.arrayContaining([
        'CANCELLATION_UNSUPPORTED',
        'CONTROL_CAPABILITY_MISSING',
        'MEDIA_UNSUPPORTED',
        'PRIVACY_UNSUPPORTED',
        'REFERENCE_LIMIT_EXCEEDED',
        'RESOLUTION_UNSUPPORTED',
        'SCOPE_UNSUPPORTED',
      ]),
    );
  });
});

function createManifest(): WorkflowManifest {
  return {
    apiWorkflowArtifact: { artifactId: randomUUID(), expectedSha256: 'b'.repeat(64) },
    authorWorkflowArtifact: { artifactId: randomUUID(), expectedSha256: 'a'.repeat(64) },
    capability: {
      cancellation: 'none',
      controlCapabilities: [],
      maximumHeightPixels: 1_024,
      maximumReferenceCount: 2,
      maximumWidthPixels: 1_024,
      privacyModes: ['local_only'],
      scopes: ['single_shot'],
      targetMedia: ['still_image'],
    },
    compatibility: {
      adapterContractVersion: 1,
      maximumRuntimeVersion: null,
      minimumRuntimeVersion: '0.3.0',
      runtimeKind: 'comfyui',
    },
    dependencies: [
      {
        dependencyId: randomUUID(),
        kind: 'core_node',
        license: 'GPL-3.0-or-later',
        nodeTypes: ['SafeNode'],
        packageName: 'comfy-core',
        registryId: null,
        sha256: 'c'.repeat(64),
        version: '0.3.0',
      },
    ],
    displayName: '安全测试工作流',
    inputSlots: [
      {
        inputName: 'value',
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
        nodeId: '1',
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
    reproducibility: 'configuration_replayable',
    schemaVersion: 2,
  };
}
