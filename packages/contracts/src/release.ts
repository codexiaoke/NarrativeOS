import { z } from 'zod';

import { deliveryClassificationVersionSchema, projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION =
  'project.publishDeliveryBriefRelease' as const;
export const PROJECT_GET_DELIVERY_BRIEFS_OPERATION = 'project.getDeliveryBriefReleases' as const;
export const PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION =
  'project.revokeDeliveryBriefRelease' as const;
export const NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION = 'narrative.publishScriptRelease' as const;
export const NARRATIVE_GET_SCRIPT_RELEASES_OPERATION = 'narrative.getScriptReleases' as const;
export const NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION = 'narrative.revokeScriptRelease' as const;
export const NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION =
  'narrative.assessScriptReleaseImpact' as const;

export const PROJECT_PUBLISH_DELIVERY_BRIEF_CHANNEL =
  'narrativeos:project:publish-delivery-brief' as const;
export const PROJECT_GET_DELIVERY_BRIEFS_CHANNEL =
  'narrativeos:project:get-delivery-briefs' as const;
export const PROJECT_REVOKE_DELIVERY_BRIEF_CHANNEL =
  'narrativeos:project:revoke-delivery-brief' as const;
export const NARRATIVE_PUBLISH_SCRIPT_RELEASE_CHANNEL =
  'narrativeos:narrative:publish-script-release' as const;
export const NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL =
  'narrativeos:narrative:get-script-releases' as const;
export const NARRATIVE_REVOKE_SCRIPT_RELEASE_CHANNEL =
  'narrativeos:narrative:revoke-script-release' as const;
export const NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_CHANNEL =
  'narrativeos:narrative:assess-script-release-impact' as const;

const stableId = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const contentHash = z.string().regex(/^[a-f0-9]{64}$/u);
const releaseLifecycle = z.enum(['released', 'revoked', 'superseded']);
const actor = z.literal('user');
const releaseEnvelopeShape = {
  approvedAt: z.iso.datetime(),
  approvedBy: actor,
  changeSummary: boundedText(1_000),
  compatibilityDeclaration: boundedText(1_000),
  createdAt: z.iso.datetime(),
  createdBy: actor,
  lifecycle: releaseLifecycle,
  manifestHash: contentHash,
  policyDecisionSnapshotRefs: z.array(stableId).max(20),
  projectId: projectIdSchema,
  provenance: z.literal('user-approved'),
  releaseSequence: z.number().int().min(1),
  releasedAt: z.iso.datetime(),
  releasedBy: actor,
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
};

export const budgetConstraintSchema = z
  .object({
    cloudExecutionRequiresApproval: z.boolean(),
    currency: z.string().regex(/^[A-Z]{3}$/u),
    maximumCostMinorUnits: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  })
  .strict();

export const rationalFrameRateSchema = z
  .object({
    denominator: z.number().int().min(1).max(100_000),
    numerator: z.number().int().min(1).max(1_000_000),
  })
  .strict();

export const deliveryOutputSpecificationSchema = z
  .object({
    audioCodec: z.enum(['aac', 'pcm']),
    audioSampleRateHz: z.union([z.literal(44_100), z.literal(48_000), z.literal(96_000)]),
    channelLayout: z.enum(['mono', 'stereo']),
    colorSpace: z.enum(['display-p3', 'rec709']),
    container: z.enum(['mov', 'mp4']),
    frameRate: rationalFrameRateSchema,
    heightPixels: z.number().int().min(144).max(8_192),
    videoCodec: z.enum(['h264', 'hevc', 'prores']),
    widthPixels: z.number().int().min(144).max(8_192),
  })
  .strict();

export const deliveryBriefReleaseSchema = z
  .object({
    ...releaseEnvelopeShape,
    budget: budgetConstraintSchema,
    deliveryBriefReleaseId: stableId,
    deliveryClassification: deliveryClassificationVersionSchema,
    deliverySpecification: deliveryOutputSpecificationSchema,
    ownerModule: z.literal('workspace-project'),
    revokedAt: z.iso.datetime().nullable(),
    revokedBy: actor.nullable(),
    schemaVersion: z.literal(1),
    revocationReason: boundedText(500).nullable(),
    supersededAt: z.iso.datetime().nullable(),
    supersededByReleaseId: stableId.nullable(),
    upstreamReleaseRefs: z.array(z.never()).max(0),
  })
  .strict()
  .superRefine(validateReleaseLifecycle);

export const deliveryBriefReleaseCollectionSchema = z
  .object({
    currentReleaseId: stableId.nullable(),
    items: z.array(deliveryBriefReleaseSchema).max(100),
    projectId: projectIdSchema,
    state: z.enum(['empty', 'ready']),
  })
  .strict();

export const scriptMemberKindSchema = z.enum(['action', 'beat', 'dialogue', 'scene']);
export const scriptMemberVersionRefSchema = z
  .object({
    memberId: stableId,
    memberKind: scriptMemberKindSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const dialogueFlowMemberKindSchema = z.enum([
  'dialogue_interaction',
  'performance_beat',
]);
export const dialogueFlowMemberVersionRefSchema = z
  .object({
    memberId: stableId,
    memberKind: dialogueFlowMemberKindSchema,
    version: z.number().int().min(1),
  })
  .strict();
export const dialogueFlowLockSchema = z
  .object({
    contentHash,
    memberVersionRefs: z.array(dialogueFlowMemberVersionRefSchema).max(20_000),
    ruleVersion: z.literal('nos.dialogue-flow:v1'),
    structuredScriptVersionId: stableId,
  })
  .strict();

export const releaseRefSchema = z
  .object({
    releaseId: stableId,
    releaseKind: z.literal('delivery_brief'),
    releaseSequence: z.number().int().min(1),
  })
  .strict();

export const versionRefKindSchema = z.enum([
  'delivery_brief',
  'narrative_classification',
  'ontology_release',
  'plot_plan',
  'story_baseline',
  'structured_script',
]);
export const versionRefSchema = z
  .object({
    id: z.string().trim().min(1).max(200),
    kind: versionRefKindSchema,
    version: z.number().int().min(1),
  })
  .strict();
export const dependencyKindSchema = z.enum([
  'audio',
  'rights',
  'semantic',
  'structural',
  'technical',
  'timing',
]);
export const dependencySelectorSchema = z
  .object({
    fieldPaths: z.array(z.string().regex(/^[a-z][a-zA-Z0-9.]{0,199}$/u)).max(50),
    memberIds: z.array(stableId).max(1_000),
    scope: z.enum(['fields', 'members', 'release']),
  })
  .strict()
  .superRefine((selector, context) => {
    if (
      selector.scope === 'release' &&
      (selector.fieldPaths.length > 0 || selector.memberIds.length > 0)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Release selector cannot include fields or members.',
      });
    }
    if (
      selector.scope === 'fields' &&
      (selector.fieldPaths.length === 0 || selector.memberIds.length > 0)
    ) {
      context.addIssue({ code: 'custom', message: 'Field selector requires only field paths.' });
    }
    if (
      selector.scope === 'members' &&
      (selector.memberIds.length === 0 || selector.fieldPaths.length > 0)
    ) {
      context.addIssue({ code: 'custom', message: 'Member selector requires only member IDs.' });
    }
  });
export const versionDependencySchema = z
  .object({
    compatibilityPolicyVersion: z.literal('nos.release.compatibility:v1'),
    createdAt: z.iso.datetime(),
    createdFrom: z.enum(['release_compilation', 'user_binding']),
    dependencyKind: dependencyKindSchema,
    selector: dependencySelectorSchema,
    upstreamVersionRef: versionRefSchema,
    versionDependencyId: stableId,
  })
  .strict();

export const scriptReleaseChangeItemSchema = z
  .object({
    changeType: z.enum(['added', 'modified', 'removed']),
    dependencyKinds: z.array(dependencyKindSchema).min(1).max(6),
    fieldPaths: z.array(z.string().regex(/^[a-z][a-zA-Z0-9.]{0,199}$/u)).max(50),
    memberId: stableId,
    memberKind: z.enum([
      'action',
      'beat',
      'dialogue',
      'dialogue_interaction',
      'performance_beat',
      'scene',
      'script',
    ]),
  })
  .strict();
export const scriptReleaseChangeSetSchema = z
  .object({
    actor,
    changeItems: z.array(scriptReleaseChangeItemSchema).max(10_000),
    createdAt: z.iso.datetime(),
    fromScriptReleaseId: stableId.nullable(),
    reason: boundedText(500),
    scriptReleaseChangeSetId: stableId,
    toScriptReleaseId: stableId,
  })
  .strict();

export const scriptReleaseSchema = z
  .object({
    ...releaseEnvelopeShape,
    branchId: stableId,
    canonScopeId: stableId,
    dependencies: z.array(versionDependencySchema).min(6).max(100),
    deliveryBriefReleaseId: stableId,
    dialogueFlowLock: dialogueFlowLockSchema.nullable().optional(),
    memberVersionRefs: z.array(scriptMemberVersionRefSchema).min(1).max(20_000),
    narrativeClassificationVersionId: stableId,
    narrativeRealizationId: stableId,
    ontologyReleaseId: boundedText(200),
    ownerModule: z.literal('narrative'),
    plotPlanVersionId: stableId,
    realityFrameId: stableId,
    revokedAt: z.iso.datetime().nullable(),
    revokedBy: actor.nullable(),
    revocationReason: boundedText(500).nullable(),
    scriptReleaseChangeSet: scriptReleaseChangeSetSchema,
    scriptReleaseId: stableId,
    storyBaselineId: stableId,
    structuredScriptVersionId: stableId,
    supersededAt: z.iso.datetime().nullable(),
    supersededByReleaseId: stableId.nullable(),
    upstreamReleaseRefs: z.array(releaseRefSchema).length(1),
  })
  .strict()
  .superRefine((release, context) => {
    validateReleaseLifecycle(release, context);
    const requiredKinds = [
      'delivery_brief',
      'narrative_classification',
      'ontology_release',
      'plot_plan',
      'story_baseline',
      'structured_script',
    ] as const;
    for (const kind of requiredKinds) {
      if (
        release.dependencies.filter((item) => item.upstreamVersionRef.kind === kind).length !== 1
      ) {
        context.addIssue({
          code: 'custom',
          message: `Script Release requires exactly one ${kind} dependency.`,
          path: ['dependencies'],
        });
      }
    }
    const memberKeys = release.memberVersionRefs.map(
      (item) => `${item.memberKind}:${item.memberId}`,
    );
    if (new Set(memberKeys).size !== memberKeys.length) {
      context.addIssue({
        code: 'custom',
        message: 'Script Release member references must be unique.',
        path: ['memberVersionRefs'],
      });
    }
    if (release.schemaVersion === 1 && release.dialogueFlowLock != null) {
      context.addIssue({
        code: 'custom',
        message: 'Script Release v1 cannot include a Dialogue Flow lock.',
        path: ['dialogueFlowLock'],
      });
    }
    if (release.schemaVersion === 2 && release.dialogueFlowLock == null) {
      context.addIssue({
        code: 'custom',
        message: 'Script Release v2 requires a Dialogue Flow lock.',
        path: ['dialogueFlowLock'],
      });
    }
    if (
      release.dialogueFlowLock !== null &&
      release.dialogueFlowLock !== undefined &&
      release.dialogueFlowLock.structuredScriptVersionId !== release.structuredScriptVersionId
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Dialogue Flow lock must reference the released Structured Script.',
        path: ['dialogueFlowLock', 'structuredScriptVersionId'],
      });
    }
    const flowMemberKeys =
      release.dialogueFlowLock?.memberVersionRefs.map(
        (item) => `${item.memberKind}:${item.memberId}`,
      ) ?? [];
    if (new Set(flowMemberKeys).size !== flowMemberKeys.length) {
      context.addIssue({
        code: 'custom',
        message: 'Dialogue Flow member references must be unique.',
        path: ['dialogueFlowLock', 'memberVersionRefs'],
      });
    }
  });

export const impactResultSchema = z.enum([
  'blocked',
  'compatible',
  'regeneration_required',
  'review_required',
  'unaffected',
]);
export const dependencyFreshnessSchema = z.enum(['blocked', 'current', 'stale', 'unknown']);
export const scriptReleaseImpactItemSchema = z
  .object({
    dependencyKind: dependencyKindSchema,
    fieldPath: z.string().regex(/^[a-z][a-zA-Z0-9.]{0,199}$/u),
    reason: boundedText(500),
    result: impactResultSchema,
  })
  .strict();
export const scriptReleaseImpactAssessmentSchema = z
  .object({
    assessedAt: z.iso.datetime(),
    assessedBy: actor,
    candidateDeliveryBriefReleaseId: stableId,
    evidenceDependencyIds: z.array(stableId).min(1).max(100),
    freshness: dependencyFreshnessSchema,
    impactAssessmentId: stableId,
    items: z.array(scriptReleaseImpactItemSchema).max(100),
    lockedDeliveryBriefReleaseId: stableId,
    overallResult: impactResultSchema,
    projectId: projectIdSchema,
    ruleVersion: z.literal('nos.release.compatibility:v1'),
    scriptReleaseId: stableId,
  })
  .strict();

export const scriptReleaseCollectionSchema = z
  .object({
    currentReleaseId: stableId.nullable(),
    impactAssessments: z.array(scriptReleaseImpactAssessmentSchema).max(100),
    items: z.array(scriptReleaseSchema).max(100),
    projectId: projectIdSchema,
    state: z.enum(['empty', 'ready']),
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

export const projectPublishDeliveryBriefRequestSchema = requestSchema(
  PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION,
  {
    budget: budgetConstraintSchema,
    changeSummary: boundedText(1_000),
    compatibilityDeclaration: boundedText(1_000),
    deliverySpecification: deliveryOutputSpecificationSchema,
    expectedCurrentDeliveryBriefReleaseId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
  },
);
export const projectGetDeliveryBriefsRequestSchema = requestSchema(
  PROJECT_GET_DELIVERY_BRIEFS_OPERATION,
  { deliveryBriefReleaseId: stableId.nullable(), projectId: projectIdSchema },
);
export const projectRevokeDeliveryBriefRequestSchema = requestSchema(
  PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION,
  {
    deliveryBriefReleaseId: stableId,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const narrativePublishScriptReleaseRequestSchema = requestSchema(
  NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION,
  {
    changeSummary: boundedText(1_000),
    compatibilityDeclaration: boundedText(1_000),
    deliveryBriefReleaseId: stableId,
    expectedCurrentScriptReleaseId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    structuredScriptVersionId: stableId,
  },
);
export const narrativeGetScriptReleasesRequestSchema = requestSchema(
  NARRATIVE_GET_SCRIPT_RELEASES_OPERATION,
  { projectId: projectIdSchema, scriptReleaseId: stableId.nullable() },
);
export const narrativeRevokeScriptReleaseRequestSchema = requestSchema(
  NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptReleaseId: stableId,
  },
);
export const narrativeAssessScriptReleaseImpactRequestSchema = requestSchema(
  NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION,
  {
    candidateDeliveryBriefReleaseId: stableId,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    scriptReleaseId: stableId,
  },
);

export const projectPublishDeliveryBriefResponseSchema = responseSchema(
  PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION,
  deliveryBriefReleaseSchema,
);
export const projectGetDeliveryBriefsResponseSchema = responseSchema(
  PROJECT_GET_DELIVERY_BRIEFS_OPERATION,
  deliveryBriefReleaseCollectionSchema,
);
export const projectRevokeDeliveryBriefResponseSchema = responseSchema(
  PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION,
  deliveryBriefReleaseSchema,
);
export const narrativePublishScriptReleaseResponseSchema = responseSchema(
  NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION,
  scriptReleaseSchema,
);
export const narrativeGetScriptReleasesResponseSchema = responseSchema(
  NARRATIVE_GET_SCRIPT_RELEASES_OPERATION,
  scriptReleaseCollectionSchema,
);
export const narrativeRevokeScriptReleaseResponseSchema = responseSchema(
  NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION,
  scriptReleaseSchema,
);
export const narrativeAssessScriptReleaseImpactResponseSchema = responseSchema(
  NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION,
  scriptReleaseImpactAssessmentSchema,
);

export type DeliveryBriefRelease = z.infer<typeof deliveryBriefReleaseSchema>;
export type DeliveryBriefReleaseCollection = z.infer<typeof deliveryBriefReleaseCollectionSchema>;
export type DeliveryBriefBudget = z.infer<typeof budgetConstraintSchema>;
export type DeliveryOutputSpecification = z.infer<typeof deliveryOutputSpecificationSchema>;
export type VersionDependency = z.infer<typeof versionDependencySchema>;
export type ScriptRelease = z.infer<typeof scriptReleaseSchema>;
export type ScriptReleaseCollection = z.infer<typeof scriptReleaseCollectionSchema>;
export type ScriptReleaseChangeSet = z.infer<typeof scriptReleaseChangeSetSchema>;
export type ScriptReleaseImpactAssessment = z.infer<typeof scriptReleaseImpactAssessmentSchema>;
export type ReleaseResponse =
  | z.infer<typeof projectPublishDeliveryBriefResponseSchema>
  | z.infer<typeof projectGetDeliveryBriefsResponseSchema>
  | z.infer<typeof projectRevokeDeliveryBriefResponseSchema>
  | z.infer<typeof narrativePublishScriptReleaseResponseSchema>
  | z.infer<typeof narrativeGetScriptReleasesResponseSchema>
  | z.infer<typeof narrativeRevokeScriptReleaseResponseSchema>
  | z.infer<typeof narrativeAssessScriptReleaseImpactResponseSchema>;
export type ProjectPublishDeliveryBriefRequest = z.infer<
  typeof projectPublishDeliveryBriefRequestSchema
>;
export type ProjectGetDeliveryBriefsRequest = z.infer<typeof projectGetDeliveryBriefsRequestSchema>;
export type ProjectRevokeDeliveryBriefRequest = z.infer<
  typeof projectRevokeDeliveryBriefRequestSchema
>;
export type NarrativePublishScriptReleaseRequest = z.infer<
  typeof narrativePublishScriptReleaseRequestSchema
>;
export type NarrativeGetScriptReleasesRequest = z.infer<
  typeof narrativeGetScriptReleasesRequestSchema
>;
export type NarrativeRevokeScriptReleaseRequest = z.infer<
  typeof narrativeRevokeScriptReleaseRequestSchema
>;
export type NarrativeAssessScriptReleaseImpactRequest = z.infer<
  typeof narrativeAssessScriptReleaseImpactRequestSchema
>;

export function createProjectPublishDeliveryBriefRequest(
  requestId: string,
  payload: ProjectPublishDeliveryBriefRequest['payload'],
): ProjectPublishDeliveryBriefRequest {
  return projectPublishDeliveryBriefRequestSchema.parse({
    operation: PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProjectGetDeliveryBriefsRequest(
  requestId: string,
  payload: ProjectGetDeliveryBriefsRequest['payload'],
): ProjectGetDeliveryBriefsRequest {
  return projectGetDeliveryBriefsRequestSchema.parse({
    operation: PROJECT_GET_DELIVERY_BRIEFS_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProjectRevokeDeliveryBriefRequest(
  requestId: string,
  payload: ProjectRevokeDeliveryBriefRequest['payload'],
): ProjectRevokeDeliveryBriefRequest {
  return projectRevokeDeliveryBriefRequestSchema.parse({
    operation: PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createNarrativePublishScriptReleaseRequest(
  requestId: string,
  payload: NarrativePublishScriptReleaseRequest['payload'],
): NarrativePublishScriptReleaseRequest {
  return narrativePublishScriptReleaseRequestSchema.parse({
    operation: NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createNarrativeGetScriptReleasesRequest(
  requestId: string,
  payload: NarrativeGetScriptReleasesRequest['payload'],
): NarrativeGetScriptReleasesRequest {
  return narrativeGetScriptReleasesRequestSchema.parse({
    operation: NARRATIVE_GET_SCRIPT_RELEASES_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createNarrativeRevokeScriptReleaseRequest(
  requestId: string,
  payload: NarrativeRevokeScriptReleaseRequest['payload'],
): NarrativeRevokeScriptReleaseRequest {
  return narrativeRevokeScriptReleaseRequestSchema.parse({
    operation: NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createNarrativeAssessScriptReleaseImpactRequest(
  requestId: string,
  payload: NarrativeAssessScriptReleaseImpactRequest['payload'],
): NarrativeAssessScriptReleaseImpactRequest {
  return narrativeAssessScriptReleaseImpactRequestSchema.parse({
    operation: NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export const releaseResponseSchemas = {
  [NARRATIVE_ASSESS_SCRIPT_RELEASE_IMPACT_OPERATION]:
    narrativeAssessScriptReleaseImpactResponseSchema,
  [NARRATIVE_GET_SCRIPT_RELEASES_OPERATION]: narrativeGetScriptReleasesResponseSchema,
  [NARRATIVE_PUBLISH_SCRIPT_RELEASE_OPERATION]: narrativePublishScriptReleaseResponseSchema,
  [NARRATIVE_REVOKE_SCRIPT_RELEASE_OPERATION]: narrativeRevokeScriptReleaseResponseSchema,
  [PROJECT_GET_DELIVERY_BRIEFS_OPERATION]: projectGetDeliveryBriefsResponseSchema,
  [PROJECT_PUBLISH_DELIVERY_BRIEF_OPERATION]: projectPublishDeliveryBriefResponseSchema,
  [PROJECT_REVOKE_DELIVERY_BRIEF_OPERATION]: projectRevokeDeliveryBriefResponseSchema,
} as const;

export function createReleaseErrorResponse(
  operation: keyof typeof releaseResponseSchemas,
  requestId: string,
  error: z.infer<typeof protocolErrorSchema>,
): ReleaseResponse {
  return releaseResponseSchemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as ReleaseResponse;
}

function validateReleaseLifecycle(
  release: {
    readonly lifecycle: 'released' | 'revoked' | 'superseded';
    readonly revocationReason: string | null;
    readonly revokedAt: string | null;
    readonly revokedBy: 'user' | null;
    readonly supersededAt: string | null;
    readonly supersededByReleaseId: string | null;
  },
  context: z.RefinementCtx,
): void {
  const hasRevocation =
    release.revokedAt !== null || release.revokedBy !== null || release.revocationReason !== null;
  const hasSupersession = release.supersededAt !== null || release.supersededByReleaseId !== null;
  if (release.lifecycle === 'released' && (hasRevocation || hasSupersession)) {
    context.addIssue({ code: 'custom', message: 'Released lifecycle metadata is inconsistent.' });
  }
  if (
    release.lifecycle === 'superseded' &&
    (release.supersededAt === null || release.supersededByReleaseId === null || hasRevocation)
  ) {
    context.addIssue({ code: 'custom', message: 'Superseded lifecycle metadata is incomplete.' });
  }
  if (
    release.lifecycle === 'revoked' &&
    (release.revokedAt === null ||
      release.revokedBy === null ||
      release.revocationReason === null ||
      hasSupersession)
  ) {
    context.addIssue({ code: 'custom', message: 'Revoked lifecycle metadata is incomplete.' });
  }
}
