import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sceneMediaGenerationUnitSchema } from '@narrativeos/contracts';
import {
  compileProductionInputPlan,
  type ProductionInputArtifactEvidence,
} from '@narrativeos/contracts';
import type { WorkflowManifest } from '@narrativeos/contracts';

const archive = JSON.parse(
  readFileSync(
    `${process.cwd()}/docs/evaluations/2026-09-07/tide-text-production/fifth-current-formal-production.json`,
    'utf8',
  ),
);
const id = (suffix: number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
function fixture() {
  const unit = sceneMediaGenerationUnitSchema.parse(
    archive.handoff.units.find((unit: { kind: string }) => unit.kind === 'shot_video'),
  );
  unit.capabilityRequirement.controlCapabilities = ['character_reference'];
  unit.textSpecification!.referenceSlots = [
    {
      role: 'character_look',
      sourceVersionId: id(1),
      label: '林海生当前装造',
      required: true,
      artifact: {
        artifactId: id(2),
        sha256: 'a'.repeat(64),
        mediaType: 'image/png',
        source: 'imported',
      },
      status: 'available',
    },
  ];
  unit.textSpecification!.referenceReadiness = 'ready';
  const artifactEvidence: ProductionInputArtifactEvidence[] = [
    {
      artifactId: id(2),
      sha256: 'a'.repeat(64),
      state: 'active',
      mediaType: 'image/png',
      widthPixels: 512,
      heightPixels: 768,
      frameRate: null,
      frameCount: null,
      sourceVersionIds: [id(1)],
      semanticKind: 'reference_image',
    },
  ];
  const workflow: Pick<WorkflowManifest, 'capability' | 'inputSlots'> = {
    capability: {
      cancellation: 'cooperative',
      controlCapabilities: ['character_reference'],
      maximumHeightPixels: 4096,
      maximumWidthPixels: 4096,
      maximumReferenceCount: 10,
      privacyModes: ['local_only', 'cloud_allowed'],
      scopes: ['single_shot'],
      targetMedia: ['video'],
    },
    inputSlots: [
      {
        nodeId: 'load-person',
        inputName: 'image',
        required: true,
        runtimeSource: { kind: 'artifact' },
        slotId: 'character_reference',
        valueType: 'artifact',
      },
      {
        nodeId: 'encode',
        inputName: 'text',
        required: true,
        runtimeSource: { kind: 'positive_prompt' },
        slotId: 'positive_prompt',
        valueType: 'text',
      },
      {
        nodeId: 'clock',
        inputName: 'frames',
        required: true,
        runtimeSource: { kind: 'parameter', parameterKey: 'durationFrames' },
        slotId: 'duration_frames',
        valueType: 'integer',
      },
      {
        nodeId: 'clock',
        inputName: 'fps',
        required: true,
        runtimeSource: { kind: 'parameter', parameterKey: 'frameRate' },
        slotId: 'frame_rate',
        valueType: 'number',
      },
    ],
  };
  return { unit, sourceCurrent: true, workflow, artifactEvidence };
}
const codes = (plan: ReturnType<typeof compileProductionInputPlan>) =>
  plan.issues.map((issue) => issue.code);

it('compiles text-only requirements without claiming images, controls or a workflow exist', () => {
  const unit = sceneMediaGenerationUnitSchema.parse(
    archive.handoff.units.find((unit: { kind: string }) => unit.kind === 'shot_video'),
  );
  const plan = compileProductionInputPlan({ unit, sourceCurrent: true });
  expect(plan.status).toBe('incomplete');
  expect(plan.mediaGenerated).toBe(false);
  expect(plan.spatialRepresentation).toBe('topological_text');
  expect(codes(plan)).toEqual(expect.arrayContaining(['WORKFLOW_UNSELECTED', 'REFERENCE_MISSING']));
  expect(plan.target).toMatchObject({
    frameRate: unit.frameRate,
    durationFrames: unit.durationFrames,
    durationEvidence: 'planned',
  });
  expect(plan.bindings.every((binding) => binding.port === null)).toBe(true);
});

it('binds exact hashes and sources to declared ports without stretching character references to the output canvas', () => {
  const input = fixture();
  const before = structuredClone(input);
  const plan = compileProductionInputPlan(input);
  expect(plan.issues).toEqual([]);
  expect(plan.status).toBe('ready_for_adapter_validation');
  expect(plan.bindings[0]).toMatchObject({
    port: { nodeId: 'load-person', inputName: 'image' },
    artifacts: [{ artifactId: id(2), sha256: 'a'.repeat(64) }],
  });
  expect(input).toEqual(before);
});

it.each([
  ['hash', 'ARTIFACT_HASH_MISMATCH'],
  ['source', 'ARTIFACT_SOURCE_STALE'],
  ['state', 'ARTIFACT_INACTIVE'],
  ['dimensions', 'DIMENSIONS_UNVERIFIED'],
  ['type', 'REFERENCE_TYPE_MISMATCH'],
  ['invalid', 'ARTIFACT_METADATA_INVALID'],
] as const)('refuses unverified %s evidence', (fault, expected) => {
  const input = fixture();
  const original = input.artifactEvidence[0]!;
  input.artifactEvidence[0] = {
    ...original,
    ...(fault === 'hash' ? { sha256: 'b'.repeat(64) } : {}),
    ...(fault === 'source' ? { sourceVersionIds: [id(3)] } : {}),
    ...(fault === 'state' ? { state: 'trashed' as const } : {}),
    ...(fault === 'dimensions' ? { widthPixels: null } : {}),
    ...(fault === 'type' ? { mediaType: 'audio/wav' } : {}),
    ...(fault === 'invalid' ? { widthPixels: -10 } : {}),
  };
  expect(codes(compileProductionInputPlan(input))).toContain(expected);
});

it('checks aligned frames and does not silently pick the first of several references', () => {
  const input = fixture();
  input.unit.textSpecification!.referenceSlots.push({
    ...input.unit.textSpecification!.referenceSlots[0]!,
    sourceVersionId: id(4),
  });
  expect(codes(compileProductionInputPlan(input))).toContain('INPUT_CARDINALITY_MISMATCH');
  input.unit.textSpecification!.referenceSlots = [
    { ...input.unit.textSpecification!.referenceSlots[0]!, role: 'start_frame' },
  ];
  input.workflow.inputSlots[0]!.slotId = 'start_frame';
  expect(codes(compileProductionInputPlan(input))).toContain('DIMENSIONS_MISMATCH');
});

it('requires real typed controls with sufficient temporal coverage and matching rational frame rates', () => {
  const input = fixture();
  input.unit.capabilityRequirement.controlCapabilities.push('depth');
  input.workflow.capability.controlCapabilities.push('depth');
  input.workflow.inputSlots.push({
    nodeId: 'load-depth',
    inputName: 'video',
    required: true,
    runtimeSource: { kind: 'artifact' },
    slotId: 'depth',
    valueType: 'artifact',
  });
  expect(codes(compileProductionInputPlan(input))).toContain('CONTROL_MISSING');
  const controlBindings = [
    {
      slotId: 'depth' as const,
      artifactId: id(5),
      sha256: 'b'.repeat(64),
      temporalMode: 'per_frame' as const,
    },
  ];
  input.artifactEvidence.push({
    artifactId: id(5),
    sha256: 'b'.repeat(64),
    state: 'active',
    mediaType: 'video/mp4',
    widthPixels: input.unit.capabilityRequirement.widthPixels,
    heightPixels: input.unit.capabilityRequirement.heightPixels,
    frameRate: { numerator: 30, denominator: 1 },
    frameCount: 1,
    sourceVersionIds: [input.unit.shotPlanVersionId],
    semanticKind: 'depth',
  });
  expect(codes(compileProductionInputPlan({ ...input, controlBindings }))).toEqual(
    expect.arrayContaining(['CONTROL_FRAME_RATE_MISMATCH', 'CONTROL_FRAMES_INSUFFICIENT']),
  );
  input.artifactEvidence[1] = {
    ...input.artifactEvidence[1]!,
    frameRate: input.unit.frameRate,
    frameCount: input.unit.durationFrames,
  };
  expect(compileProductionInputPlan({ ...input, controlBindings }).issues).toEqual([]);
});

it('rejects stale source and unbound optional graph inputs instead of retaining template images', () => {
  const input = fixture();
  input.sourceCurrent = false;
  input.workflow.inputSlots.push({
    nodeId: 'old-scene',
    inputName: 'image',
    required: false,
    runtimeSource: { kind: 'artifact' },
    slotId: 'location_reference',
    valueType: 'artifact',
  });
  expect(codes(compileProductionInputPlan(input))).toEqual(
    expect.arrayContaining(['SOURCE_STALE', 'OPTIONAL_INPUT_UNBOUND']),
  );
});

it('compiles prompt and scalar ports from the formal unit and checks their declared types', () => {
  const input = fixture();
  input.workflow.inputSlots.push({
    nodeId: 'size',
    inputName: 'width',
    required: true,
    runtimeSource: { kind: 'parameter', parameterKey: 'width' },
    slotId: 'width',
    valueType: 'integer',
  });
  const plan = compileProductionInputPlan(input);
  expect(plan.issues).toEqual([]);
  expect(plan.bindings.find((binding) => binding.slotId === 'positive_prompt')?.scalarValue).toBe(
    input.unit.textSpecification!.prompts.video,
  );
  input.workflow.inputSlots.at(-1)!.valueType = 'artifact';
  expect(codes(compileProductionInputPlan(input))).toContain('INPUT_PORT_TYPE_MISMATCH');
});
