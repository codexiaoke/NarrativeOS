import { createHash } from 'node:crypto';

import {
  workflowImportCandidateSchema,
  workflowProfileVersionSchema,
  workflowSelectionPlanSchema,
  workflowValidationReportSchema,
  type ExecutionImportWorkflowCandidateRequest,
  type ShotCapabilityRequirement,
  type WorkflowDependencyReview,
  type WorkflowImportCandidate,
  type WorkflowManifest,
  type WorkflowMatchReasonCode,
  type WorkflowProfileVersion,
  type WorkflowRuntimeValidation,
  type WorkflowScope,
  type WorkflowSelectionPlan,
  type WorkflowValidationFinding,
  type WorkflowValidationReport,
} from '@narrativeos/contracts';

const MAXIMUM_GRAPH_BYTES = 2_097_152;
const MAXIMUM_GRAPH_DEPTH = 32;
const MAXIMUM_NODE_COUNT = 2_000;

export interface ParsedWorkflowGraphs {
  readonly apiGraph: Readonly<Record<string, unknown>>;
  readonly authorGraph: Readonly<Record<string, unknown>>;
  readonly maximumDepth: number;
  readonly nodeTypes: readonly string[];
}

export function parseWorkflowGraphs(input: {
  readonly apiText: string;
  readonly authorText: string;
}): ParsedWorkflowGraphs {
  if (
    Buffer.byteLength(input.apiText, 'utf8') > MAXIMUM_GRAPH_BYTES ||
    Buffer.byteLength(input.authorText, 'utf8') > MAXIMUM_GRAPH_BYTES
  ) {
    throw new WorkflowCatalogError('VALIDATION_ERROR', 'Workflow Artifact exceeds the size limit.');
  }
  const apiGraph = parseObject(input.apiText, 'API Workflow');
  const authorGraph = parseObject(input.authorText, 'Author Workflow');
  const maximumDepth = Math.max(measureGraph(authorGraph), measureGraph(apiGraph));
  const nodeTypes: string[] = [];
  const nodeIds = Object.keys(apiGraph);
  if (nodeIds.length === 0 || nodeIds.length > MAXIMUM_NODE_COUNT) {
    throw new WorkflowCatalogError('VALIDATION_ERROR', 'API Workflow node count is invalid.');
  }
  for (const nodeId of nodeIds) {
    const node = apiGraph[nodeId];
    if (!isRecord(node) || typeof node.class_type !== 'string' || !isRecord(node.inputs)) {
      throw new WorkflowCatalogError('VALIDATION_ERROR', 'API Workflow contains an invalid node.');
    }
    if (node.class_type.length < 1 || node.class_type.length > 200) {
      throw new WorkflowCatalogError('VALIDATION_ERROR', 'API Workflow node type is invalid.');
    }
    nodeTypes.push(node.class_type);
  }
  return {
    apiGraph,
    authorGraph,
    maximumDepth,
    nodeTypes: [...new Set(nodeTypes)].sort(),
  };
}

export function validateWorkflowManifest(
  manifest: WorkflowManifest,
  graphs: ParsedWorkflowGraphs,
): readonly WorkflowValidationFinding[] {
  const findings: WorkflowValidationFinding[] = [];
  const declaredNodeTypes = new Map<string, string>();
  for (const dependency of manifest.dependencies) {
    for (const nodeType of dependency.nodeTypes) {
      const existing = declaredNodeTypes.get(nodeType);
      if (existing !== undefined && existing !== dependency.dependencyId) {
        findings.push(
          finding(
            'CUSTOM_NODE_UNDECLARED',
            `Node type ${nodeType} has multiple owners.`,
            null,
            null,
          ),
        );
      }
      declaredNodeTypes.set(nodeType, dependency.dependencyId);
    }
  }
  for (const nodeType of graphs.nodeTypes) {
    if (!declaredNodeTypes.has(nodeType)) {
      findings.push(
        finding('CUSTOM_NODE_UNDECLARED', `Node type ${nodeType} is not declared.`, null, null),
      );
    }
  }
  for (const slot of manifest.inputSlots) {
    const node = graphs.apiGraph[slot.nodeId];
    if (!isRecord(node) || !isRecord(node.inputs) || !(slot.inputName in node.inputs)) {
      findings.push(
        finding(
          'INPUT_SLOT_INVALID',
          `Input slot ${slot.slotId} does not resolve to a declared node input.`,
          slot.nodeId,
          null,
        ),
      );
    }
  }
  for (const slot of manifest.outputSlots) {
    const node = graphs.apiGraph[slot.nodeId];
    if (!isRecord(node)) {
      findings.push(
        finding(
          'OUTPUT_SLOT_INVALID',
          `Output slot ${slot.slotId} does not resolve to a declared node.`,
          slot.nodeId,
          null,
        ),
      );
    }
  }
  return findings;
}

export function buildWorkflowImportCandidate(input: {
  readonly apiSha256: string;
  readonly authorSha256: string;
  readonly candidateId: string;
  readonly createdAt: string;
  readonly graphs: ParsedWorkflowGraphs;
  readonly payload: ExecutionImportWorkflowCandidateRequest['payload'];
  readonly staticFindings: readonly WorkflowValidationFinding[];
}): WorkflowImportCandidate {
  return workflowImportCandidateSchema.parse({
    candidateId: input.candidateId,
    createdAt: input.createdAt,
    createdBy: 'user',
    graphSummary: {
      apiGraphSha256: input.apiSha256,
      authorGraphSha256: input.authorSha256,
      maximumDepth: input.graphs.maximumDepth,
      nodeCount: Object.keys(input.graphs.apiGraph).length,
      nodeTypes: input.graphs.nodeTypes,
    },
    manifest: input.payload.manifest,
    projectId: input.payload.projectId,
    reason: input.payload.reason,
    staticFindings: input.staticFindings,
    status: input.staticFindings.some((item) => item.severity === 'blocking')
      ? 'blocked'
      : 'imported',
  });
}

export function buildWorkflowValidationReport(input: {
  readonly candidate: WorkflowImportCandidate;
  readonly createdAt: string;
  readonly runtime: WorkflowRuntimeValidation;
  readonly runtimeFindings: readonly WorkflowValidationFinding[];
  readonly staticFindings: readonly WorkflowValidationFinding[];
  readonly validationReportId: string;
}): WorkflowValidationReport {
  const findings = [...input.staticFindings, ...input.runtimeFindings];
  const staticValidationPassed = !input.staticFindings.some((item) => item.severity === 'blocking');
  const passed =
    staticValidationPassed &&
    input.runtime.status === 'compatible' &&
    input.runtime.dryRunPassed &&
    !findings.some((item) => item.severity === 'blocking');
  return workflowValidationReportSchema.parse({
    candidateId: input.candidate.candidateId,
    createdAt: input.createdAt,
    findings,
    projectId: input.candidate.projectId,
    runtime: input.runtime,
    staticValidationPassed,
    status: passed ? 'passed' : 'blocked',
    validatorVersion: 'nos.workflow-registration:v1',
    validationReportId: input.validationReportId,
  });
}

export function buildWorkflowProfile(input: {
  readonly candidate: WorkflowImportCandidate;
  readonly createdAt: string;
  readonly dependencyReviews: readonly WorkflowDependencyReview[];
  readonly profileId: string;
  readonly profileVersionId: string;
  readonly validation: WorkflowValidationReport;
  readonly version: number;
}): WorkflowProfileVersion {
  if (input.validation.status !== 'passed') {
    throw new WorkflowCatalogError(
      'DEPENDENCY_ERROR',
      'Workflow Profile requires a passing validation report.',
    );
  }
  const latestReviews = new Map<string, WorkflowDependencyReview>();
  for (const review of input.dependencyReviews) latestReviews.set(review.dependencyId, review);
  const approved = input.candidate.manifest.dependencies.map((dependency) => {
    const review = latestReviews.get(dependency.dependencyId);
    if (review === undefined || review.decision !== 'approved') {
      throw new WorkflowCatalogError(
        'DEPENDENCY_ERROR',
        'Workflow Profile requires approval for every locked dependency.',
      );
    }
    return review;
  });
  const contentHash = sha256({
    candidateId: input.candidate.candidateId,
    dependencyReviewIds: approved.map((review) => review.reviewId),
    manifest: input.candidate.manifest,
    validationReportId: input.validation.validationReportId,
    version: input.version,
  });
  return workflowProfileVersionSchema.parse({
    capability: input.candidate.manifest.capability,
    candidateId: input.candidate.candidateId,
    contentHash,
    createdAt: input.createdAt,
    createdBy: 'user',
    dependencyReviewIds: approved.map((review) => review.reviewId),
    manifest: input.candidate.manifest,
    profileId: input.profileId,
    profileVersionId: input.profileVersionId,
    projectId: input.candidate.projectId,
    publishedAt: input.createdAt,
    revocation: null,
    status: 'published',
    validationReportId: input.validation.validationReportId,
    version: input.version,
  });
}

export function revokeWorkflowProfile(
  profile: WorkflowProfileVersion,
  revokedAt: string,
  reason: string,
): WorkflowProfileVersion {
  if (profile.status === 'revoked') return profile;
  return workflowProfileVersionSchema.parse({
    ...profile,
    revocation: { reason, revokedAt },
    status: 'revoked',
  });
}

export function matchWorkflowProfiles(input: {
  readonly createdAt: string;
  readonly profiles: readonly WorkflowProfileVersion[];
  readonly projectId: string;
  readonly requirement: ShotCapabilityRequirement;
  readonly scope: WorkflowScope;
  readonly selectionPlanId: string;
}): WorkflowSelectionPlan {
  const entries = input.profiles.map((profile) => {
    const reasons: WorkflowMatchReasonCode[] = [];
    const capability = profile.capability;
    if (profile.status === 'revoked') reasons.push('PROFILE_REVOKED');
    if (!capability.scopes.includes(input.scope)) reasons.push('SCOPE_UNSUPPORTED');
    if (!capability.targetMedia.includes(input.requirement.targetMedia)) {
      reasons.push('MEDIA_UNSUPPORTED');
    }
    if (!capability.privacyModes.includes(input.requirement.privacy)) {
      reasons.push('PRIVACY_UNSUPPORTED');
    }
    if (
      input.requirement.widthPixels > capability.maximumWidthPixels ||
      input.requirement.heightPixels > capability.maximumHeightPixels
    ) {
      reasons.push('RESOLUTION_UNSUPPORTED');
    }
    if (input.requirement.maximumReferenceCount > capability.maximumReferenceCount) {
      reasons.push('REFERENCE_LIMIT_EXCEEDED');
    }
    if (
      input.requirement.controlCapabilities.some(
        (control) => !capability.controlCapabilities.includes(control),
      )
    ) {
      reasons.push('CONTROL_CAPABILITY_MISSING');
    }
    if (input.requirement.cancellation === 'required' && capability.cancellation !== 'reliable') {
      reasons.push('CANCELLATION_UNSUPPORTED');
    }
    return {
      isEligible: reasons.length === 0,
      profileVersionId: profile.profileVersionId,
      reasonCodes: reasons.length === 0 ? (['MATCHED'] as const) : reasons,
    };
  });
  const selected = entries.find((entry) => entry.isEligible);
  return workflowSelectionPlanSchema.parse({
    createdAt: input.createdAt,
    entries,
    projectId: input.projectId,
    requirement: input.requirement,
    scope: input.scope,
    selectedProfileVersionId: selected?.profileVersionId ?? null,
    selectionPlanId: input.selectionPlanId,
    status: selected === undefined ? 'unavailable' : 'matched',
    unavailableCode: selected === undefined ? 'WORKFLOW_CAPABILITY_UNAVAILABLE' : null,
  });
}

export function workflowIntentFingerprint(operation: string, payload: unknown): string {
  return sha256({ operation, payload });
}

function parseObject(text: string, label: string): Readonly<Record<string, unknown>> {
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch (error) {
    throw new WorkflowCatalogError('VALIDATION_ERROR', `${label} is not valid JSON.`, false, {
      cause: error,
    });
  }
  if (!isRecord(value)) {
    throw new WorkflowCatalogError('VALIDATION_ERROR', `${label} root must be an object.`);
  }
  return value;
}

function measureGraph(root: Readonly<Record<string, unknown>>): number {
  const stack: Array<{ readonly depth: number; readonly value: unknown }> = [
    { depth: 1, value: root },
  ];
  let maximumDepth = 1;
  let visited = 0;
  while (stack.length > 0) {
    const item = stack.pop();
    if (item === undefined) break;
    visited += 1;
    if (visited > 200_000 || item.depth > MAXIMUM_GRAPH_DEPTH) {
      throw new WorkflowCatalogError('VALIDATION_ERROR', 'Workflow graph is too complex.');
    }
    maximumDepth = Math.max(maximumDepth, item.depth);
    if (Array.isArray(item.value)) {
      for (const child of item.value) stack.push({ depth: item.depth + 1, value: child });
    } else if (isRecord(item.value)) {
      for (const child of Object.values(item.value)) {
        stack.push({ depth: item.depth + 1, value: child });
      }
    }
  }
  return maximumDepth;
}

function finding(
  code: WorkflowValidationFinding['code'],
  message: string,
  nodeId: string | null,
  dependencyId: string | null,
): WorkflowValidationFinding {
  return { code, dependencyId, message, nodeId, severity: 'blocking' };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export type WorkflowCatalogErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class WorkflowCatalogError extends Error {
  public constructor(
    public readonly code: WorkflowCatalogErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkflowCatalogError';
  }
}
