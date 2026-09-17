import { comfyUiImageBindingsSchema } from './comfyui-workflow-inputs';
import { z } from 'zod';

import { artifactIdSchema, artifactSha256Schema } from './artifact';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';
import {
  shotCapabilityRequirementSchema,
  shotControlCapabilitySchema,
  shotTargetMediaSchema,
} from './shot-contracts';

export const EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION =
  'execution.importWorkflowCandidate' as const;
export const EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION =
  'execution.analyzeComfyUiWorkflow' as const;
export const EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION =
  'execution.validateWorkflowCandidate' as const;
export const EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION =
  'execution.reviewWorkflowDependency' as const;
export const EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION =
  'execution.publishWorkflowProfile' as const;
export const EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION =
  'execution.revokeWorkflowProfile' as const;
export const EXECUTION_GET_WORKFLOW_CATALOG_OPERATION = 'execution.getWorkflowCatalog' as const;
export const EXECUTION_MATCH_WORKFLOW_PROFILES_OPERATION =
  'execution.matchWorkflowProfiles' as const;

export const EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL =
  'narrativeos:execution:analyze-comfyui-workflow' as const;
export const EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL =
  'narrativeos:execution:import-workflow-candidate' as const;
export const EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL =
  'narrativeos:execution:validate-comfyui-workflow' as const;
export const EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL =
  'narrativeos:execution:review-workflow-dependency' as const;
export const EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL =
  'narrativeos:execution:publish-workflow-profile' as const;
export const EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL =
  'narrativeos:execution:get-workflow-catalog' as const;

const stableId = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const uniqueStrings = <T extends z.ZodTypeAny>(schema: T, maximum: number) =>
  z
    .array(schema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Values must be unique.');

export const workflowScopeSchema = z.enum([
  'continuity_group',
  'script_scene',
  'sequence_segment',
  'shot_selection',
  'single_panel',
  'single_shot',
]);
const builtInWorkflowInputSlotIdSchema = z.enum([
  'source_image',
  'mask',
  'denoise',
  'steps',
  'cfg',
  'audio',
  'camera_path',
  'character_reference',
  'depth',
  'duration_frames',
  'end_frame',
  'frame_rate',
  'height',
  'layout',
  'location_reference',
  'object_reference',
  'negative_prompt',
  'pose',
  'positive_prompt',
  'seed',
  'start_frame',
  'width',
]);
export const workflowInputSlotIdSchema = z.union([
  builtInWorkflowInputSlotIdSchema,
  z.string().regex(/^custom\.[a-z][a-z0-9._-]{0,111}$/u),
]);
export const workflowOutputSlotIdSchema = z.enum([
  'mask',
  'metadata',
  'preview',
  'primary_image',
  'primary_video',
  'shot_video',
  'storyboard_panel',
]);
export const workflowDependencyKindSchema = z.enum(['core_node', 'custom_node', 'model']);
export const workflowReproducibilitySchema = z.enum([
  'configuration_replayable',
  'deterministic',
  'non_reproducible',
  'seed_replayable',
]);
export const comfyUiWorkflowMediaKindSchema = z.enum(['image', 'video']);

export const workflowArtifactRefSchema = z
  .object({
    artifactId: artifactIdSchema,
    expectedSha256: artifactSha256Schema,
  })
  .strict();

export const workflowInputValueSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('artifact') }).strict(),
  z.object({ kind: z.literal('negative_prompt') }).strict(),
  z
    .object({
      defaultValue: z.json().optional(),
      kind: z.literal('parameter'),
      parameterKey: z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,119}$/u),
    })
    .strict(),
  z.object({ kind: z.literal('positive_prompt') }).strict(),
]);

export const workflowInputSlotDefinitionSchema = z
  .object({
    inputName: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,119}$/u),
    nodeId: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/u),
    required: z.boolean(),
    runtimeSource: workflowInputValueSourceSchema.optional(),
    slotId: workflowInputSlotIdSchema,
    valueType: z.enum([
      'artifact',
      'artifact_list',
      'boolean',
      'integer',
      'json',
      'number',
      'text',
    ]),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.runtimeSource?.kind === 'artifact' && value.valueType !== 'artifact') {
      context.addIssue({
        code: 'custom',
        message: 'Artifact runtime sources require an artifact value type.',
      });
    }
    if (
      (value.runtimeSource?.kind === 'positive_prompt' ||
        value.runtimeSource?.kind === 'negative_prompt') &&
      value.valueType !== 'text'
    ) {
      context.addIssue({ code: 'custom', message: 'Prompt runtime sources require text values.' });
    }
    if (
      value.runtimeSource?.kind === 'parameter' &&
      (value.valueType === 'artifact' || value.valueType === 'artifact_list')
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Parameter runtime sources cannot provide artifact values.',
      });
    }
    if (
      value.runtimeSource?.kind === 'parameter' &&
      value.runtimeSource.defaultValue !== undefined &&
      !inputValueMatchesType(value.runtimeSource.defaultValue, value.valueType)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'The saved parameter default does not match the declared value type.',
      });
    }
  });

function inputValueMatchesType(value: unknown, valueType: string): boolean {
  if (valueType === 'boolean') return typeof value === 'boolean';
  if (valueType === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (valueType === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (valueType === 'text') return typeof value === 'string';
  return valueType === 'json';
}

export const workflowOutputSlotDefinitionSchema = z
  .object({
    candidateEligible: z.boolean(),
    mediaType: z.enum(['application/json', 'image/jpeg', 'image/png', 'video/mp4']),
    nodeId: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/u),
    outputIndex: z.number().int().min(0).max(100),
    quantityMaximum: z.number().int().min(1).max(1_000),
    slotId: workflowOutputSlotIdSchema,
  })
  .strict();

export const workflowDependencyDeclarationSchema = z
  .object({
    dependencyId: stableId,
    kind: workflowDependencyKindSchema,
    license: boundedText(200),
    packageName: z.string().trim().min(1).max(200),
    nodeTypes: uniqueStrings(z.string().trim().min(1).max(200), 500).min(1),
    registryId: z.string().trim().min(1).max(240).nullable(),
    sha256: artifactSha256Schema,
    version: z.string().trim().min(1).max(120),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.kind === 'custom_node' && value.registryId === null) {
      context.addIssue({ code: 'custom', message: 'Custom nodes require a registry ID.' });
    }
  });

export const workflowPermissionManifestSchema = z
  .object({
    customEndpoint: z.boolean(),
    externalApi: z.boolean(),
    networkAccess: z.boolean(),
    projectFileRead: z.boolean(),
    projectFileWrite: z.boolean(),
  })
  .strict();

export const providerCapabilityDeclarationSchema = z
  .object({
    cancellation: z.enum(['none', 'cooperative', 'reliable']),
    controlCapabilities: uniqueStrings(shotControlCapabilitySchema, 8),
    maximumHeightPixels: z.number().int().min(64).max(16_384),
    maximumReferenceCount: z.number().int().min(0).max(100),
    maximumWidthPixels: z.number().int().min(64).max(16_384),
    privacyModes: uniqueStrings(z.enum(['cloud_allowed', 'local_only']), 2).min(1),
    scopes: uniqueStrings(workflowScopeSchema, 6).min(1),
    targetMedia: uniqueStrings(shotTargetMediaSchema, 3).min(1),
  })
  .strict();

export const workflowManifestSchema = z
  .object({
    apiWorkflowArtifact: workflowArtifactRefSchema,
    authorWorkflowArtifact: workflowArtifactRefSchema,
    capability: providerCapabilityDeclarationSchema,
    compatibility: z
      .object({
        adapterContractVersion: z.literal(1),
        maximumRuntimeVersion: z.string().trim().min(1).max(120).nullable(),
        minimumRuntimeVersion: z.string().trim().min(1).max(120),
        runtimeKind: z.literal('comfyui'),
      })
      .strict(),
    dependencies: z
      .array(workflowDependencyDeclarationSchema)
      .max(500)
      .refine(
        (items) => new Set(items.map((item) => item.dependencyId)).size === items.length,
        'Dependency IDs must be unique.',
      ),
    displayName: boundedText(120),
    inputSlots: z
      .array(workflowInputSlotDefinitionSchema)
      .min(1)
      .max(100)
      .refine(
        (items) =>
          new Set(items.map((item) => `${item.nodeId}:${item.inputName}`)).size === items.length,
        'Input node ports must be unique.',
      ),
    knownLimitations: z.array(boundedText(500)).max(50),
    outputSlots: z
      .array(workflowOutputSlotDefinitionSchema)
      .min(1)
      .max(50)
      .refine(
        (items) => new Set(items.map((item) => item.slotId)).size === items.length,
        'Output slot IDs must be unique.',
      ),
    permissions: workflowPermissionManifestSchema,
    reproducibility: workflowReproducibilitySchema,
    schemaVersion: z.union([z.literal(1), z.literal(2)]),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.schemaVersion === 2) {
      value.inputSlots.forEach((slot, index) => {
        if (slot.runtimeSource === undefined) {
          context.addIssue({
            code: 'custom',
            message: 'Workflow manifest v2 requires a runtime source for every input binding.',
            path: ['inputSlots', index, 'runtimeSource'],
          });
        }
      });
    }
  });

export const workflowValidationFindingSchema = z
  .object({
    code: z.enum([
      'API_GRAPH_INVALID',
      'ARTIFACT_INVALID',
      'CUSTOM_NODE_UNDECLARED',
      'DEPENDENCY_UNAVAILABLE',
      'DRY_RUN_FAILED',
      'INPUT_SLOT_INVALID',
      'OUTPUT_SLOT_INVALID',
      'PERMISSION_UNDECLARED',
      'RUNTIME_INCOMPATIBLE',
      'RUNTIME_UNAVAILABLE',
    ]),
    dependencyId: stableId.nullable(),
    message: boundedText(1_000),
    nodeId: z.string().trim().min(1).max(120).nullable(),
    severity: z.enum(['blocking', 'warning']),
  })
  .strict();

export const workflowGraphSummarySchema = z
  .object({
    apiGraphSha256: artifactSha256Schema,
    authorGraphSha256: artifactSha256Schema,
    maximumDepth: z.number().int().min(1).max(64),
    nodeCount: z.number().int().min(1).max(2_000),
    nodeTypes: uniqueStrings(z.string().trim().min(1).max(200), 2_000),
  })
  .strict();

export const workflowImportCandidateSchema = z
  .object({
    candidateId: stableId,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    graphSummary: workflowGraphSummarySchema,
    manifest: workflowManifestSchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    staticFindings: z.array(workflowValidationFindingSchema).max(2_000),
    status: z.enum(['blocked', 'imported', 'validated']),
  })
  .strict();

export const workflowRuntimeValidationSchema = z
  .object({
    adapterContractVersion: z.literal(1),
    dryRunPassed: z.boolean(),
    runtimeKind: z.literal('comfyui'),
    runtimeSnapshotId: stableId,
    runtimeVersion: z.string().trim().min(1).max(120),
    status: z.enum(['compatible', 'incompatible', 'unavailable']),
    validatedAt: z.iso.datetime(),
  })
  .strict();

export const workflowRuntimeSnapshotInputSchema = z
  .object({
    availableModels: uniqueStrings(boundedText(500), 10_000),
    availableNodeTypes: uniqueStrings(boundedText(200), 10_000),
    checkedAt: z.iso.datetime(),
    dryRunError: boundedText(1_000).nullable().optional(),
    dryRunPassed: z.boolean(),
    runtimeVersion: boundedText(120),
  })
  .strict();

export const comfyUiWorkflowAnalysisFindingSchema = z
  .object({
    code: z.enum(['API_GRAPH_INVALID', 'MAPPING_INCOMPLETE', 'OUTPUT_MISSING', 'UI_FORMAT']),
    message: boundedText(1_000),
    severity: z.enum(['blocking', 'warning']),
  })
  .strict();

export const comfyUiDiscoveredInputSchema = z
  .object({
    currentValue: z.union([z.boolean(), z.number(), boundedText(500)]).nullable(),
    inputName: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,119}$/u),
    nodeId: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/u),
    nodeType: boundedText(200),
    sensitive: z.boolean(),
    suggestedParameterKey: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9._-]{0,119}$/u)
      .nullable(),
    valueType: z.enum(['boolean', 'integer', 'number', 'text']),
  })
  .strict();

export const comfyUiWorkflowAnalysisSchema = z
  .object({
    discoveredInputs: z.array(comfyUiDiscoveredInputSchema).max(10_000),
    executable: z.boolean(),
    findings: z.array(comfyUiWorkflowAnalysisFindingSchema).max(100),
    format: z.enum(['api', 'ui', 'unknown']),
    modelFiles: uniqueStrings(boundedText(500), 2_000),
    nodeTypes: uniqueStrings(boundedText(200), 2_000),
    suggestedManifest: workflowManifestSchema.nullable(),
  })
  .strict();

export const workflowValidationReportSchema = z
  .object({
    candidateId: stableId,
    createdAt: z.iso.datetime(),
    findings: z.array(workflowValidationFindingSchema).max(2_000),
    projectId: projectIdSchema,
    runtime: workflowRuntimeValidationSchema,
    staticValidationPassed: z.boolean(),
    status: z.enum(['blocked', 'passed']),
    validatorVersion: z.literal('nos.workflow-registration:v1'),
    validationReportId: stableId,
  })
  .strict();

export const workflowDependencyReviewSchema = z
  .object({
    candidateId: stableId,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    decision: z.enum(['approved', 'rejected']),
    dependencyId: stableId,
    projectId: projectIdSchema,
    reason: boundedText(500),
    reviewId: stableId,
  })
  .strict();

export const workflowProfileVersionSchema = z
  .object({
    capability: providerCapabilityDeclarationSchema,
    candidateId: stableId,
    contentHash: artifactSha256Schema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    dependencyReviewIds: z.array(stableId).max(500),
    manifest: workflowManifestSchema,
    profileId: stableId,
    profileVersionId: stableId,
    projectId: projectIdSchema,
    publishedAt: z.iso.datetime(),
    revocation: z
      .object({ reason: boundedText(500), revokedAt: z.iso.datetime() })
      .strict()
      .nullable(),
    status: z.enum(['published', 'revoked']),
    validationReportId: stableId,
    version: z.number().int().min(1),
  })
  .strict();

export const workflowCatalogSchema = z
  .object({
    candidates: z.array(workflowImportCandidateSchema).max(1_000),
    dependencyReviews: z.array(workflowDependencyReviewSchema).max(20_000),
    isTruncated: z.boolean(),
    profiles: z.array(workflowProfileVersionSchema).max(2_000),
    projectId: projectIdSchema,
    validationReports: z.array(workflowValidationReportSchema).max(2_000),
  })
  .strict();

export const workflowMatchReasonCodeSchema = z.enum([
  'CANCELLATION_UNSUPPORTED',
  'CONTROL_CAPABILITY_MISSING',
  'MATCHED',
  'MEDIA_UNSUPPORTED',
  'PRIVACY_UNSUPPORTED',
  'PROFILE_REVOKED',
  'REFERENCE_LIMIT_EXCEEDED',
  'RESOLUTION_UNSUPPORTED',
  'SCOPE_UNSUPPORTED',
]);
export const workflowProfileMatchSchema = z
  .object({
    isEligible: z.boolean(),
    profileVersionId: stableId,
    reasonCodes: uniqueStrings(workflowMatchReasonCodeSchema, 20).min(1),
  })
  .strict();
export const workflowSelectionPlanSchema = z
  .object({
    createdAt: z.iso.datetime(),
    entries: z.array(workflowProfileMatchSchema).max(2_000),
    projectId: projectIdSchema,
    requirement: shotCapabilityRequirementSchema,
    scope: workflowScopeSchema,
    selectedProfileVersionId: stableId.nullable(),
    selectionPlanId: stableId,
    status: z.enum(['matched', 'unavailable']),
    unavailableCode: z.literal('WORKFLOW_CAPABILITY_UNAVAILABLE').nullable(),
  })
  .strict();

function requestSchema<T extends z.ZodRawShape, O extends string>(operation: O, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

function responseSchema<O extends string, R extends z.ZodType>(operation: O, result: R) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result,
      })
      .strict(),
    z
      .object({
        error: protocolErrorSchema,
        ok: z.literal(false),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
      })
      .strict(),
  ]);
}

export const executionImportWorkflowCandidateRequestSchema = requestSchema(
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    manifest: workflowManifestSchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const executionAnalyzeComfyUiWorkflowRequestSchema = requestSchema(
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION,
  {
    displayName: boundedText(120),
    mediaKind: comfyUiWorkflowMediaKindSchema,
    projectId: projectIdSchema,
    workflowArtifact: workflowArtifactRefSchema,
  },
);
export const executionValidateWorkflowCandidateRequestSchema = requestSchema(
  EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION,
  {
    candidateId: stableId,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    runtimeSnapshot: workflowRuntimeSnapshotInputSchema.optional(),
  },
);
export const executionValidateComfyUiWorkflowIpcPayloadSchema = z
  .object({
    referenceImages: comfyUiImageBindingsSchema.optional(),
    candidateId: stableId,
    connectionId: stableId,
    projectId: projectIdSchema,
  })
  .strict();
export const executionReviewWorkflowDependencyRequestSchema = requestSchema(
  EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION,
  {
    candidateId: stableId,
    decision: z.enum(['approved', 'rejected']),
    dependencyId: stableId,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const executionPublishWorkflowProfileRequestSchema = requestSchema(
  EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION,
  {
    candidateId: stableId,
    idempotencyKey: idempotencyKeySchema,
    profileId: stableId.nullable(),
    projectId: projectIdSchema,
  },
);
export const executionRevokeWorkflowProfileRequestSchema = requestSchema(
  EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    profileVersionId: stableId,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const executionGetWorkflowCatalogRequestSchema = requestSchema(
  EXECUTION_GET_WORKFLOW_CATALOG_OPERATION,
  { limit: z.number().int().min(1).max(200), projectId: projectIdSchema },
);
export const executionMatchWorkflowProfilesRequestSchema = requestSchema(
  EXECUTION_MATCH_WORKFLOW_PROFILES_OPERATION,
  {
    projectId: projectIdSchema,
    requirement: shotCapabilityRequirementSchema,
    scope: workflowScopeSchema,
  },
);

export const executionImportWorkflowCandidateResponseSchema = responseSchema(
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION,
  workflowImportCandidateSchema,
);
export const executionAnalyzeComfyUiWorkflowResponseSchema = responseSchema(
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION,
  comfyUiWorkflowAnalysisSchema,
);
export const executionValidateWorkflowCandidateResponseSchema = responseSchema(
  EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION,
  workflowValidationReportSchema,
);
export const executionReviewWorkflowDependencyResponseSchema = responseSchema(
  EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION,
  workflowDependencyReviewSchema,
);
export const executionPublishWorkflowProfileResponseSchema = responseSchema(
  EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION,
  workflowProfileVersionSchema,
);
export const executionRevokeWorkflowProfileResponseSchema = responseSchema(
  EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION,
  workflowProfileVersionSchema,
);
export const executionGetWorkflowCatalogResponseSchema = responseSchema(
  EXECUTION_GET_WORKFLOW_CATALOG_OPERATION,
  workflowCatalogSchema,
);
export const executionMatchWorkflowProfilesResponseSchema = responseSchema(
  EXECUTION_MATCH_WORKFLOW_PROFILES_OPERATION,
  workflowSelectionPlanSchema,
);

export type WorkflowManifest = z.infer<typeof workflowManifestSchema>;
export type ComfyUiWorkflowAnalysis = z.infer<typeof comfyUiWorkflowAnalysisSchema>;
export type ComfyUiDiscoveredInput = z.infer<typeof comfyUiDiscoveredInputSchema>;
export type ComfyUiWorkflowMediaKind = z.infer<typeof comfyUiWorkflowMediaKindSchema>;
export type WorkflowRuntimeSnapshotInput = z.infer<typeof workflowRuntimeSnapshotInputSchema>;
export type WorkflowImportCandidate = z.infer<typeof workflowImportCandidateSchema>;
export type WorkflowValidationFinding = z.infer<typeof workflowValidationFindingSchema>;
export type WorkflowValidationReport = z.infer<typeof workflowValidationReportSchema>;
export type WorkflowRuntimeValidation = z.infer<typeof workflowRuntimeValidationSchema>;
export type WorkflowDependencyReview = z.infer<typeof workflowDependencyReviewSchema>;
export type WorkflowProfileVersion = z.infer<typeof workflowProfileVersionSchema>;
export type WorkflowCatalog = z.infer<typeof workflowCatalogSchema>;
export type WorkflowScope = z.infer<typeof workflowScopeSchema>;
export type WorkflowMatchReasonCode = z.infer<typeof workflowMatchReasonCodeSchema>;
export type WorkflowSelectionPlan = z.infer<typeof workflowSelectionPlanSchema>;
export type ExecutionImportWorkflowCandidateRequest = z.infer<
  typeof executionImportWorkflowCandidateRequestSchema
>;
export type ExecutionAnalyzeComfyUiWorkflowRequest = z.infer<
  typeof executionAnalyzeComfyUiWorkflowRequestSchema
>;
export type ExecutionValidateComfyUiWorkflowIpcPayload = z.infer<
  typeof executionValidateComfyUiWorkflowIpcPayloadSchema
>;
export type ExecutionValidateWorkflowCandidateRequest = z.infer<
  typeof executionValidateWorkflowCandidateRequestSchema
>;
export type ExecutionReviewWorkflowDependencyRequest = z.infer<
  typeof executionReviewWorkflowDependencyRequestSchema
>;
export type ExecutionPublishWorkflowProfileRequest = z.infer<
  typeof executionPublishWorkflowProfileRequestSchema
>;
export type ExecutionRevokeWorkflowProfileRequest = z.infer<
  typeof executionRevokeWorkflowProfileRequestSchema
>;
export type ExecutionGetWorkflowCatalogRequest = z.infer<
  typeof executionGetWorkflowCatalogRequestSchema
>;
export type ExecutionMatchWorkflowProfilesRequest = z.infer<
  typeof executionMatchWorkflowProfilesRequestSchema
>;

export type WorkflowCatalogResponse =
  | z.infer<typeof executionAnalyzeComfyUiWorkflowResponseSchema>
  | z.infer<typeof executionImportWorkflowCandidateResponseSchema>
  | z.infer<typeof executionValidateWorkflowCandidateResponseSchema>
  | z.infer<typeof executionReviewWorkflowDependencyResponseSchema>
  | z.infer<typeof executionPublishWorkflowProfileResponseSchema>
  | z.infer<typeof executionRevokeWorkflowProfileResponseSchema>
  | z.infer<typeof executionGetWorkflowCatalogResponseSchema>
  | z.infer<typeof executionMatchWorkflowProfilesResponseSchema>;
export type WorkflowCatalogOperation = WorkflowCatalogResponse['operation'];

function createRequest<T extends { readonly operation: string }>(
  schema: { parse(value: unknown): T },
  operation: T['operation'],
  requestId: string,
  payload: unknown,
): T {
  return schema.parse({ operation, payload, protocolVersion: PROTOCOL_VERSION, requestId });
}

export function createExecutionImportWorkflowCandidateRequest(
  requestId: string,
  payload: ExecutionImportWorkflowCandidateRequest['payload'],
): ExecutionImportWorkflowCandidateRequest {
  return createRequest(
    executionImportWorkflowCandidateRequestSchema,
    EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION,
    requestId,
    payload,
  );
}

export function createExecutionAnalyzeComfyUiWorkflowRequest(
  requestId: string,
  payload: ExecutionAnalyzeComfyUiWorkflowRequest['payload'],
): ExecutionAnalyzeComfyUiWorkflowRequest {
  return createRequest(
    executionAnalyzeComfyUiWorkflowRequestSchema,
    EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION,
    requestId,
    payload,
  );
}

export function createExecutionValidateWorkflowCandidateRequest(
  requestId: string,
  payload: ExecutionValidateWorkflowCandidateRequest['payload'],
): ExecutionValidateWorkflowCandidateRequest {
  return createRequest(
    executionValidateWorkflowCandidateRequestSchema,
    EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION,
    requestId,
    payload,
  );
}

export function createExecutionReviewWorkflowDependencyRequest(
  requestId: string,
  payload: ExecutionReviewWorkflowDependencyRequest['payload'],
): ExecutionReviewWorkflowDependencyRequest {
  return createRequest(
    executionReviewWorkflowDependencyRequestSchema,
    EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION,
    requestId,
    payload,
  );
}

export function createExecutionPublishWorkflowProfileRequest(
  requestId: string,
  payload: ExecutionPublishWorkflowProfileRequest['payload'],
): ExecutionPublishWorkflowProfileRequest {
  return createRequest(
    executionPublishWorkflowProfileRequestSchema,
    EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION,
    requestId,
    payload,
  );
}

export function createExecutionRevokeWorkflowProfileRequest(
  requestId: string,
  payload: ExecutionRevokeWorkflowProfileRequest['payload'],
): ExecutionRevokeWorkflowProfileRequest {
  return createRequest(
    executionRevokeWorkflowProfileRequestSchema,
    EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION,
    requestId,
    payload,
  );
}

export function createExecutionGetWorkflowCatalogRequest(
  requestId: string,
  payload: ExecutionGetWorkflowCatalogRequest['payload'],
): ExecutionGetWorkflowCatalogRequest {
  return createRequest(
    executionGetWorkflowCatalogRequestSchema,
    EXECUTION_GET_WORKFLOW_CATALOG_OPERATION,
    requestId,
    payload,
  );
}

export function createExecutionMatchWorkflowProfilesRequest(
  requestId: string,
  payload: ExecutionMatchWorkflowProfilesRequest['payload'],
): ExecutionMatchWorkflowProfilesRequest {
  return createRequest(
    executionMatchWorkflowProfilesRequestSchema,
    EXECUTION_MATCH_WORKFLOW_PROFILES_OPERATION,
    requestId,
    payload,
  );
}

export function createWorkflowCatalogErrorResponse(
  operation: WorkflowCatalogOperation,
  requestId: string,
  error: ProtocolError,
): WorkflowCatalogResponse {
  const schema = {
    [EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION]: executionAnalyzeComfyUiWorkflowResponseSchema,
    [EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION]: executionImportWorkflowCandidateResponseSchema,
    [EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION]:
      executionValidateWorkflowCandidateResponseSchema,
    [EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION]:
      executionReviewWorkflowDependencyResponseSchema,
    [EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION]: executionPublishWorkflowProfileResponseSchema,
    [EXECUTION_REVOKE_WORKFLOW_PROFILE_OPERATION]: executionRevokeWorkflowProfileResponseSchema,
    [EXECUTION_GET_WORKFLOW_CATALOG_OPERATION]: executionGetWorkflowCatalogResponseSchema,
    [EXECUTION_MATCH_WORKFLOW_PROFILES_OPERATION]: executionMatchWorkflowProfilesResponseSchema,
  }[operation];
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as WorkflowCatalogResponse;
}
