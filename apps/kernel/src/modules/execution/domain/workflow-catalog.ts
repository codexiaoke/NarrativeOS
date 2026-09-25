import { createHash } from 'node:crypto';

import {
  comfyUiWorkflowAnalysisSchema,
  isComfyUiImageSlot,
  resolveComfyUiApiGraph,
  workflowControlHasInput,
  workflowImportCandidateSchema,
  workflowProfileVersionSchema,
  workflowSelectionPlanSchema,
  workflowValidationReportSchema,
  type ExecutionImportWorkflowCandidateRequest,
  type ComfyUiWorkflowAnalysis,
  type ComfyUiWorkflowMediaKind,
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

export interface ParsedWorkflowImportGraphs extends ParsedWorkflowGraphs {
  readonly format: 'api' | 'ui';
}

export function analyzeComfyUiWorkflow(input: {
  readonly artifactId: string;
  readonly artifactSha256: string;
  readonly displayName: string;
  readonly generateId: () => string;
  readonly mediaKind: ComfyUiWorkflowMediaKind;
  readonly text: string;
}): ComfyUiWorkflowAnalysis {
  let root: Readonly<Record<string, unknown>>;
  try {
    root = parseObject(input.text, 'ComfyUI Workflow');
  } catch {
    return comfyUiWorkflowAnalysisSchema.parse({
      discoveredInputs: [],
      executable: false,
      findings: [
        {
          code: 'API_GRAPH_INVALID',
          message: '这个文件不是有效的 ComfyUI 工作流 JSON。',
          severity: 'blocking',
        },
      ],
      format: 'unknown',
      modelFiles: [],
      nodeTypes: [],
      suggestedManifest: null,
    });
  }
  let graphs: ParsedWorkflowGraphs;
  const format = isUiWorkflow(root) ? 'ui' : 'api';
  try {
    graphs =
      format === 'ui'
        ? parseUiWorkflowGraphs(root)
        : parseWorkflowGraphs({ apiText: input.text, authorText: input.text });
  } catch {
    return comfyUiWorkflowAnalysisSchema.parse({
      discoveredInputs: [],
      executable: false,
      findings: [
        {
          code: 'API_GRAPH_INVALID',
          message: '没有识别出可执行的 ComfyUI API 节点图。',
          severity: 'blocking',
        },
      ],
      format,
      modelFiles: [],
      nodeTypes: [],
      suggestedManifest: null,
    });
  }

  const outputSlots = inferOutputSlots(graphs.apiGraph, input.mediaKind);
  const inputSlots = inferInputSlots(
    graphs.apiGraph,
    upstreamNodeIds(
      graphs.apiGraph,
      outputSlots.map((slot) => slot.nodeId),
    ),
  );
  const discoveredInputs = discoverPrimitiveInputs(graphs.apiGraph, inputSlots);
  const models = inferModelRequirements(graphs.apiGraph);
  const findings: Array<{
    readonly code: 'MAPPING_INCOMPLETE' | 'OUTPUT_MISSING' | 'UI_FORMAT';
    readonly message: string;
    readonly severity: 'blocking' | 'warning';
  }> = [];
  if (format === 'ui') {
    findings.push({
      code: 'UI_FORMAT',
      message:
        '已读取普通界面工作流并提取节点与入参；可以保存为分析草稿。真实试跑前仍需从兼容的 ComfyUI 环境取得 API 格式，不能直接提交这份界面图。',
      severity: 'blocking',
    });
  }
  if (!inputSlots.some((slot) => slot.slotId === 'positive_prompt')) {
    findings.push({
      code: 'MAPPING_INCOMPLETE',
      message: '尚未自动识别正向提示词输入，导入后需要手动指定。',
      severity: 'warning',
    });
  }
  if (outputSlots.length === 0) {
    findings.push({
      code: 'OUTPUT_MISSING',
      message: '没有找到可归档的图片或视频输出节点。',
      severity: 'blocking',
    });
  }
  if (outputSlots.length === 0 || inputSlots.length === 0) {
    return comfyUiWorkflowAnalysisSchema.parse({
      discoveredInputs,
      executable: false,
      findings,
      format,
      modelFiles: models.map((model) => model.fileName),
      nodeTypes: graphs.nodeTypes,
      suggestedManifest: null,
    });
  }

  const dependencies = [
    {
      dependencyId: input.generateId(),
      kind: 'core_node' as const,
      license: '由当前 ComfyUI 环境提供',
      nodeTypes: graphs.nodeTypes,
      packageName: 'ComfyUI 运行时节点',
      registryId: null,
      sha256: input.artifactSha256,
      version: '当前运行时',
    },
    ...models.map((model) => ({
      dependencyId: input.generateId(),
      kind: 'model' as const,
      license: '由用户确认模型使用许可',
      nodeTypes: [model.nodeType],
      packageName: model.fileName,
      registryId: null,
      sha256: sha256(model.fileName),
      version: '工作流声明版本',
    })),
  ];
  const artifact = { artifactId: input.artifactId, expectedSha256: input.artifactSha256 };
  return comfyUiWorkflowAnalysisSchema.parse({
    discoveredInputs,
    executable: !findings.some((finding) => finding.severity === 'blocking'),
    findings,
    format,
    modelFiles: models.map((model) => model.fileName),
    nodeTypes: graphs.nodeTypes,
    suggestedManifest: {
      apiWorkflowArtifact: artifact,
      authorWorkflowArtifact: artifact,
      capability: {
        cancellation: 'reliable',
        controlCapabilities: [],
        maximumHeightPixels: 16_384,
        maximumReferenceCount: inputSlots.filter(isComfyUiImageSlot).length,
        maximumWidthPixels: 16_384,
        privacyModes: ['local_only', 'cloud_allowed'],
        scopes: [
          'continuity_group',
          'script_scene',
          'sequence_segment',
          'shot_selection',
          'single_panel',
          'single_shot',
        ],
        targetMedia: [input.mediaKind === 'image' ? 'still_image' : 'video'],
      },
      compatibility: {
        adapterContractVersion: 1,
        maximumRuntimeVersion: null,
        minimumRuntimeVersion: '0.0.0',
        runtimeKind: 'comfyui',
      },
      dependencies,
      displayName: input.displayName,
      inputSlots,
      knownLimitations: findings.map((finding) => finding.message),
      outputSlots,
      permissions: {
        customEndpoint: false,
        externalApi: false,
        networkAccess: false,
        projectFileRead: inputSlots.some((slot) => slot.valueType === 'artifact'),
        projectFileWrite: true,
      },
      reproducibility: inputSlots.some((slot) => slot.slotId === 'seed')
        ? 'seed_replayable'
        : 'configuration_replayable',
      schemaVersion: 2,
    },
  });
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
  const apiGraph = resolveComfyUiApiGraph(parseObject(input.apiText, 'API Workflow'));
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

export function parseWorkflowGraphsForImport(input: {
  readonly apiText: string;
  readonly authorText: string;
}): ParsedWorkflowImportGraphs {
  if (
    Buffer.byteLength(input.apiText, 'utf8') > MAXIMUM_GRAPH_BYTES ||
    Buffer.byteLength(input.authorText, 'utf8') > MAXIMUM_GRAPH_BYTES
  ) {
    throw new WorkflowCatalogError('VALIDATION_ERROR', 'Workflow Artifact exceeds the size limit.');
  }
  try {
    return { ...parseWorkflowGraphs(input), format: 'api' };
  } catch (error) {
    const apiRoot = parseObject(input.apiText, 'API Workflow');
    if (!isUiWorkflow(apiRoot)) throw error;
    const authorRoot = parseObject(input.authorText, 'Author Workflow');
    return { ...parseUiWorkflowGraphs(apiRoot, authorRoot), format: 'ui' };
  }
}

export function validateWorkflowManifest(
  manifest: WorkflowManifest,
  graphs: ParsedWorkflowGraphs,
): readonly WorkflowValidationFinding[] {
  const findings: WorkflowValidationFinding[] = [];
  const declaredNodeTypes = new Map<string, string>();
  for (const dependency of manifest.dependencies) {
    if (dependency.kind === 'model') continue;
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
  for (const control of manifest.capability.controlCapabilities) {
    if (!workflowControlHasInput(manifest, control)) {
      findings.push(
        finding(
          'INPUT_SLOT_INVALID',
          `Control capability ${control} has no compatible declared input slot.`,
          null,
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
        (control) =>
          !capability.controlCapabilities.includes(control) ||
          !workflowControlHasInput(profile.manifest, control),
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

function inferInputSlots(
  graph: Readonly<Record<string, unknown>>,
  outputUpstream: ReadonlySet<string>,
): WorkflowManifest['inputSlots'] {
  const slots: WorkflowManifest['inputSlots'][number][] = [];
  const add = (slot: WorkflowManifest['inputSlots'][number]): void => {
    if (
      !slots.some(
        (existing) => existing.nodeId === slot.nodeId && existing.inputName === slot.inputName,
      )
    )
      slots.push(slot);
  };
  const samplers = workflowNodes(graph).filter(({ node }) =>
    /sampler/iu.test(String(node.class_type)),
  );
  for (const sampler of samplers) {
    for (const [inputName, slotId] of [
      ['positive', 'positive_prompt'],
      ['negative', 'negative_prompt'],
    ] as const) {
      const sourceId = linkedNodeId(sampler.node.inputs[inputName]);
      const source = sourceId === null ? null : findLinkedTextInput(graph, sourceId);
      if (source !== null) {
        add({
          inputName: source.inputName,
          nodeId: source.nodeId,
          required: true,
          runtimeSource:
            slotId === 'positive_prompt'
              ? { kind: 'positive_prompt' }
              : { kind: 'negative_prompt' },
          slotId,
          valueType: 'text',
        });
      }
    }
  }
  const textNodes = workflowNodes(graph).filter(
    ({ node }) =>
      /text.*encode|cliptext/iu.test(String(node.class_type)) &&
      ('text' in node.inputs || 'prompt' in node.inputs),
  );
  if (!slots.some((slot) => slot.slotId === 'positive_prompt') && textNodes[0] !== undefined) {
    add({
      inputName: 'text' in textNodes[0].node.inputs ? 'text' : 'prompt',
      nodeId: textNodes[0].nodeId,
      required: true,
      runtimeSource: { kind: 'positive_prompt' },
      slotId: 'positive_prompt',
      valueType: 'text',
    });
  }
  if (
    samplers.length === 0 &&
    !slots.some((slot) => slot.slotId === 'negative_prompt') &&
    textNodes[1] !== undefined
  ) {
    add({
      inputName: 'text' in textNodes[1].node.inputs ? 'text' : 'prompt',
      nodeId: textNodes[1].nodeId,
      required: false,
      runtimeSource: { kind: 'negative_prompt' },
      slotId: 'negative_prompt',
      valueType: 'text',
    });
  }
  for (const { node, nodeId } of workflowNodes(graph)) {
    if (node.class_type !== 'MiniMaxH3ReferenceToVideo' || !outputUpstream.has(nodeId)) continue;
    const expressionId = linkedNodeId(node.inputs.length);
    const expression = expressionId === null ? null : graph[expressionId];
    if (
      !isRecord(expression) ||
      expression.class_type !== 'ComfyMathExpression' ||
      !isRecord(expression.inputs) ||
      typeof expression.inputs.expression !== 'string' ||
      !/\b(?:round|floor|ceil)\s*\(\s*a\s*\*\s*\d+/u.test(expression.inputs.expression)
    )
      continue;
    const secondsId = linkedNodeId(expression.inputs['values.a']);
    if (secondsId === null) continue;
    const seconds = graph[secondsId];
    if (
      !isRecord(seconds) ||
      seconds.class_type !== 'PrimitiveFloat' ||
      !isRecord(seconds.inputs) ||
      typeof seconds.inputs.value !== 'number'
    )
      continue;
    add({
      inputName: 'value',
      nodeId: secondsId,
      required: true,
      runtimeSource: parameterSource('durationSeconds', seconds.inputs.value),
      slotId: 'duration_seconds',
      valueType: 'number',
    });
  }
  const directPromptNodes = workflowNodes(graph).filter(
    ({ node }) => typeof node.inputs.prompt === 'string',
  );
  if (
    !slots.some((slot) => slot.slotId === 'positive_prompt') &&
    directPromptNodes.length === 1 &&
    directPromptNodes[0] !== undefined
  ) {
    add({
      inputName: 'prompt',
      nodeId: directPromptNodes[0].nodeId,
      required: true,
      runtimeSource: { kind: 'positive_prompt' },
      slotId: 'positive_prompt',
      valueType: 'text',
    });
  }
  for (const { node, nodeId } of workflowNodes(graph)) {
    for (const [inputName, value] of Object.entries(node.inputs)) {
      if (linkedNodeId(value) !== null) continue;
      if (/^(seed|noise_seed)$/u.test(inputName)) {
        add({
          inputName,
          nodeId,
          required: false,
          runtimeSource: parameterSource('seed', value),
          slotId: 'seed',
          valueType: 'integer',
        });
      } else if (inputName === 'width') {
        add({
          inputName,
          nodeId,
          required: false,
          runtimeSource: parameterSource('width', value),
          slotId: 'width',
          valueType: 'integer',
        });
      } else if (inputName === 'height') {
        add({
          inputName,
          nodeId,
          required: false,
          runtimeSource: parameterSource('height', value),
          slotId: 'height',
          valueType: 'integer',
        });
      } else if (/^(length|num_frames)$/u.test(inputName)) {
        add({
          inputName,
          nodeId,
          required: false,
          runtimeSource: parameterSource('durationFrames', value),
          slotId: 'duration_frames',
          valueType: 'integer',
        });
      } else if (/^(fps|frame_rate)$/u.test(inputName) && typeof value === 'number') {
        add({
          inputName,
          nodeId,
          required: false,
          runtimeSource: parameterSource('frameRate', value),
          slotId: 'frame_rate',
          valueType: Number.isInteger(value) ? 'integer' : 'number',
        });
      } else if (['denoise', 'steps', 'cfg'].includes(inputName) && typeof value === 'number') {
        add({
          inputName,
          nodeId,
          required: false,
          runtimeSource: parameterSource(inputName, value),
          slotId: inputName as 'denoise' | 'steps' | 'cfg',
          valueType: 'number',
        });
      } else if (
        ['LoadImage', 'LoadImageMask'].includes(node.class_type) &&
        inputName === 'image' &&
        typeof value === 'string' &&
        outputUpstream.has(nodeId)
      ) {
        add({
          inputName,
          nodeId,
          required: true,
          runtimeSource: { kind: 'artifact' },
          slotId: node.class_type === 'LoadImageMask' ? 'mask' : 'source_image',
          valueType: 'artifact',
        });
      } else if (
        node.class_type === 'LoadVideo' &&
        inputName === 'file' &&
        typeof value === 'string' &&
        outputUpstream.has(nodeId)
      ) {
        add({
          inputName,
          nodeId,
          required: true,
          runtimeSource: { kind: 'artifact' },
          slotId: 'video_reference',
          valueType: 'artifact',
        });
      } else if (
        node.class_type === 'LoadAudio' &&
        inputName === 'audio' &&
        typeof value === 'string' &&
        outputUpstream.has(nodeId)
      ) {
        add({
          inputName,
          nodeId,
          required: true,
          runtimeSource: { kind: 'artifact' },
          slotId: 'audio',
          valueType: 'artifact',
        });
      }
    }
  }
  return slots;
}

/** Only loaders contributing to the selected saved output are executable references. */
function upstreamNodeIds(
  graph: Readonly<Record<string, unknown>>,
  outputNodeIds: readonly string[],
): ReadonlySet<string> {
  const visited = new Set<string>();
  const pending = [...outputNodeIds];
  while (pending.length > 0) {
    const nodeId = pending.pop();
    if (nodeId === undefined || visited.has(nodeId)) continue;
    visited.add(nodeId);
    const node = graph[nodeId];
    if (!isRecord(node) || !isRecord(node.inputs)) continue;
    for (const value of Object.values(node.inputs)) {
      const linked = linkedNodeId(value);
      if (linked !== null) pending.push(linked);
    }
  }
  return visited;
}

function parameterSource(parameterKey: string, value: unknown) {
  return {
    ...(typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string'
      ? { defaultValue: value }
      : {}),
    kind: 'parameter' as const,
    parameterKey,
  };
}

function discoverPrimitiveInputs(
  graph: Readonly<Record<string, unknown>>,
  slots: WorkflowManifest['inputSlots'],
) {
  return workflowNodes(graph)
    .flatMap(({ node, nodeId }) =>
      Object.entries(node.inputs).flatMap(([inputName, currentValue]) => {
        if (
          linkedNodeId(currentValue) !== null ||
          !['boolean', 'number', 'string'].includes(typeof currentValue)
        ) {
          return [];
        }
        const slot = slots.find(
          (candidate) => candidate.nodeId === nodeId && candidate.inputName === inputName,
        );
        if (
          ((inputName === 'image' && ['LoadImage', 'LoadImageMask'].includes(node.class_type)) ||
            (inputName === 'file' && node.class_type === 'LoadVideo') ||
            (inputName === 'audio' && node.class_type === 'LoadAudio')) &&
          slot === undefined
        )
          return [];
        const valueType =
          typeof currentValue === 'boolean'
            ? ('boolean' as const)
            : typeof currentValue === 'string'
              ? ('text' as const)
              : Number.isInteger(currentValue)
                ? ('integer' as const)
                : ('number' as const);
        const sensitive = /(?:api[_-]?key|auth|bearer|credential|password|secret|token)/iu.test(
          inputName,
        );
        return [
          {
            currentValue:
              sensitive || (typeof currentValue === 'string' && currentValue.trim() === '')
                ? null
                : typeof currentValue === 'string'
                  ? currentValue.slice(0, 500)
                  : (currentValue as boolean | number),
            inputName,
            nodeId,
            nodeType: node.class_type,
            sensitive,
            suggestedParameterKey:
              slot?.runtimeSource?.kind === 'parameter' ? slot.runtimeSource.parameterKey : null,
            valueType,
          },
        ];
      }),
    )
    .slice(0, 10_000);
}

function inferOutputSlots(
  graph: Readonly<Record<string, unknown>>,
  mediaKind: ComfyUiWorkflowMediaKind,
): WorkflowManifest['outputSlots'] {
  const candidates = workflowNodes(graph).filter(({ node }) => {
    const nodeType = String(node.class_type);
    return mediaKind === 'video'
      ? /video|animated|vhs.*combine/iu.test(nodeType)
      : /saveimage|previewimage|image.*save/iu.test(nodeType);
  });
  const output = candidates.sort((left, right) => {
    return (
      outputNodePriority(right.node.class_type, mediaKind) -
      outputNodePriority(left.node.class_type, mediaKind)
    );
  })[0];
  if (output === undefined) return [];
  return [
    {
      candidateEligible: true,
      mediaType: mediaKind === 'video' ? 'video/mp4' : 'image/png',
      nodeId: output.nodeId,
      outputIndex: 0,
      quantityMaximum: 100,
      slotId: mediaKind === 'video' ? 'primary_video' : 'primary_image',
    },
  ];
}

function outputNodePriority(nodeType: string, mediaKind: ComfyUiWorkflowMediaKind): number {
  if (mediaKind === 'video') {
    if (/^(?:save.*video|video.*save)$/iu.test(nodeType)) return 4;
    if (/vhs.*combine|combine.*video/iu.test(nodeType)) return 3;
    if (/^createvideo$/iu.test(nodeType)) return 2;
    return 1;
  }
  if (/^saveimage$/iu.test(nodeType) || /image.*save/iu.test(nodeType)) return 3;
  if (/^previewimage$/iu.test(nodeType)) return 2;
  return 1;
}

function inferModelRequirements(
  graph: Readonly<Record<string, unknown>>,
): readonly { readonly fileName: string; readonly nodeType: string }[] {
  const models = new Map<string, { readonly fileName: string; readonly nodeType: string }>();
  for (const { node } of workflowNodes(graph)) {
    for (const [inputName, value] of Object.entries(node.inputs)) {
      if (
        typeof value === 'string' &&
        (/(?:ckpt|clip|diffusion|lora|model|unet|vae).*name|^(?:model|unet|vae)$/iu.test(
          inputName,
        ) ||
          (inputName === 'name' && /loader/iu.test(node.class_type))) &&
        value.trim() !== ''
      ) {
        models.set(value, { fileName: value, nodeType: String(node.class_type) });
      }
    }
  }
  return [...models.values()].sort((left, right) => left.fileName.localeCompare(right.fileName));
}

function workflowNodes(graph: Readonly<Record<string, unknown>>): readonly {
  readonly node: Readonly<Record<string, unknown>> & {
    readonly class_type: string;
    readonly inputs: Readonly<Record<string, unknown>>;
  };
  readonly nodeId: string;
}[] {
  return Object.entries(graph).flatMap(([nodeId, value]) => {
    if (!isRecord(value) || typeof value.class_type !== 'string' || !isRecord(value.inputs)) {
      return [];
    }
    return [{ node: { ...value, class_type: value.class_type, inputs: value.inputs }, nodeId }];
  });
}

function isUiWorkflow(root: Readonly<Record<string, unknown>>): boolean {
  return Array.isArray(root.nodes) && ('last_node_id' in root || Array.isArray(root.links));
}

function parseUiWorkflowGraphs(
  root: Readonly<Record<string, unknown>>,
  authorGraph: Readonly<Record<string, unknown>> = root,
): ParsedWorkflowGraphs {
  if (
    !Array.isArray(root.nodes) ||
    root.nodes.length === 0 ||
    root.nodes.length > MAXIMUM_NODE_COUNT
  ) {
    throw new WorkflowCatalogError('VALIDATION_ERROR', 'UI Workflow node count is invalid.');
  }
  const links = new Map<string, readonly [string, number]>();
  if (Array.isArray(root.links)) {
    for (const value of root.links) {
      if (
        Array.isArray(value) &&
        (typeof value[0] === 'number' || typeof value[0] === 'string') &&
        (typeof value[1] === 'number' || typeof value[1] === 'string') &&
        typeof value[2] === 'number'
      ) {
        links.set(String(value[0]), [String(value[1]), value[2]]);
      }
    }
  }
  const apiGraph: Record<string, unknown> = {};
  const nodeTypes: string[] = [];
  for (const value of root.nodes) {
    if (
      !isRecord(value) ||
      (typeof value.id !== 'number' && typeof value.id !== 'string') ||
      typeof value.type !== 'string' ||
      value.type.trim() === '' ||
      value.type.length > 200
    ) {
      throw new WorkflowCatalogError('VALIDATION_ERROR', 'UI Workflow contains an invalid node.');
    }
    if (value.mode === 4) continue;
    const inputs: Record<string, unknown> = {};
    const widgetInputs = Array.isArray(value.inputs)
      ? value.inputs.filter((item) => isRecord(item) && isRecord(item.widget))
      : [];
    const widgetValues = value.widgets_values;
    const namedWidgetValues = isRecord(value.widgets_values_named)
      ? value.widgets_values_named
      : null;
    if (Array.isArray(value.inputs)) {
      for (const input of value.inputs) {
        if (!isRecord(input) || typeof input.name !== 'string') continue;
        const linked =
          typeof input.link === 'number' || typeof input.link === 'string'
            ? links.get(String(input.link))
            : undefined;
        if (linked !== undefined) {
          inputs[input.name] = linked;
          continue;
        }
        if (!isRecord(input.widget)) continue;
        const widgetIndex = widgetInputs.indexOf(input);
        const widgetValue =
          namedWidgetValues !== null && input.name in namedWidgetValues
            ? namedWidgetValues[input.name]
            : isRecord(widgetValues) && input.name in widgetValues
              ? widgetValues[input.name]
              : Array.isArray(widgetValues)
                ? widgetValues[widgetIndex]
                : undefined;
        if (widgetValue !== undefined) inputs[input.name] = widgetValue;
      }
    }
    if (namedWidgetValues !== null) {
      for (const [inputName, widgetValue] of Object.entries(namedWidgetValues)) {
        if (
          !(inputName in inputs) &&
          /^[A-Za-z_][A-Za-z0-9_]{0,119}$/u.test(inputName) &&
          widgetValue !== undefined
        ) {
          inputs[inputName] = widgetValue;
        }
      }
    }
    const nodeId = String(value.id);
    apiGraph[nodeId] = { class_type: value.type, inputs };
    nodeTypes.push(value.type);
  }
  if (Object.keys(apiGraph).length === 0) {
    throw new WorkflowCatalogError('VALIDATION_ERROR', 'UI Workflow has no active nodes.');
  }
  return {
    apiGraph,
    authorGraph,
    maximumDepth: Math.max(measureGraph(authorGraph), measureGraph(apiGraph)),
    nodeTypes: [...new Set(nodeTypes)].sort(),
  };
}

function linkedNodeId(value: unknown): string | null {
  return Array.isArray(value) && typeof value[0] === 'string' && Number.isInteger(value[1])
    ? value[0]
    : null;
}

function findLinkedTextInput(
  graph: Readonly<Record<string, unknown>>,
  startNodeId: string,
): { readonly inputName: string; readonly nodeId: string } | null {
  const queue = [startNodeId];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const nodeId = queue.shift();
    if (nodeId === undefined || visited.has(nodeId)) continue;
    visited.add(nodeId);
    const node = graph[nodeId];
    if (!isRecord(node) || !isRecord(node.inputs)) continue;
    for (const inputName of ['prompt', 'text', 'value']) {
      if (typeof node.inputs[inputName] === 'string') return { inputName, nodeId };
    }
    for (const input of Object.values(node.inputs)) {
      const linked = linkedNodeId(input);
      if (linked !== null) queue.push(linked);
    }
  }
  return null;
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
