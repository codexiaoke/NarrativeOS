import {
  workflowCatalogSchema,
  workflowDependencyReviewSchema,
  workflowImportCandidateSchema,
  type ComfyUiWorkflowAnalysis,
  type ExecutionAnalyzeComfyUiWorkflowRequest,
  type ExecutionGetWorkflowCatalogRequest,
  type ExecutionImportWorkflowCandidateRequest,
  type ExecutionMatchWorkflowProfilesRequest,
  type ExecutionPublishWorkflowProfileRequest,
  type ExecutionReviewWorkflowDependencyRequest,
  type ExecutionRevokeWorkflowProfileRequest,
  type ExecutionValidateWorkflowCandidateRequest,
  type WorkflowCatalog,
  type WorkflowDependencyReview,
  type WorkflowImportCandidate,
  type WorkflowProfileVersion,
  type WorkflowSelectionPlan,
  type WorkflowValidationReport,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import {
  buildWorkflowImportCandidate,
  buildWorkflowProfile,
  buildWorkflowValidationReport,
  analyzeComfyUiWorkflow,
  matchWorkflowProfiles,
  parseWorkflowGraphs,
  parseWorkflowGraphsForImport,
  revokeWorkflowProfile,
  validateWorkflowManifest,
  WorkflowCatalogError,
  workflowIntentFingerprint,
} from '../domain/workflow-catalog';
import {
  SqliteWorkflowCatalogRepository,
  type WorkflowCommandResult,
  type WorkflowPersistenceIds,
} from '../infrastructure/sqlite-workflow-catalog-repository';
import type {
  Clock,
  IdGenerator,
  ProjectScopeResolver,
  WorkflowArtifactReader,
  WorkflowRuntimeInspector,
} from './ports';

export class WorkflowCatalogService {
  readonly #inFlight = new Map<string, Promise<WorkflowCommandResult>>();

  public constructor(
    private readonly options: {
      readonly artifacts: WorkflowArtifactReader;
      readonly clock: Clock;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
      readonly runtimeInspector: WorkflowRuntimeInspector;
    },
  ) {}

  public async analyzeComfyUiWorkflow(
    input: ExecutionAnalyzeComfyUiWorkflowRequest['payload'],
  ): Promise<ComfyUiWorkflowAnalysis> {
    const resolved = await this.options.artifacts.readVerifiedJsonArtifact(
      input.projectId,
      input.workflowArtifact.artifactId,
    );
    if (resolved.artifact.sha256 !== input.workflowArtifact.expectedSha256) {
      throw new WorkflowCatalogError('CONFLICT', 'Workflow Artifact hash does not match.');
    }
    return analyzeComfyUiWorkflow({
      artifactId: resolved.artifact.artifactId,
      artifactSha256: resolved.artifact.sha256,
      displayName: input.displayName,
      generateId: () => this.#id(),
      mediaKind: input.mediaKind,
      text: resolved.text,
    });
  }

  public importCandidate(
    input: ExecutionImportWorkflowCandidateRequest['payload'],
  ): Promise<WorkflowImportCandidate> {
    return this.#once('import', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = workflowIntentFingerprint('import', input);
      try {
        const replay = repository.replay('import', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireCandidate(replay);
        const resolved = await this.#resolveGraphs(input, true);
        const staticFindings = [
          ...(resolved.format === 'ui'
            ? [
                {
                  code: 'API_GRAPH_INVALID' as const,
                  dependencyId: null,
                  message:
                    '已保存界面工作流分析草稿；真实试跑前必须导入同一工作流的 API 格式并重新核对端口。',
                  nodeId: null,
                  severity: 'blocking' as const,
                },
              ]
            : []),
          ...validateWorkflowManifest(input.manifest, resolved.graphs),
        ];
        const result = buildWorkflowImportCandidate({
          apiSha256: resolved.apiSha256,
          authorSha256: resolved.authorSha256,
          candidateId: this.#id(),
          createdAt: this.options.clock.now(),
          graphs: resolved.graphs,
          payload: input,
          staticFindings,
        });
        const saved = repository.saveCandidate({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
        this.options.logger.info('execution.workflow-imported', {
          candidateId: saved.candidateId,
          projectId: saved.projectId,
          status: saved.status,
        });
        return saved;
      } finally {
        await repository.close();
      }
    }) as Promise<WorkflowImportCandidate>;
  }

  public validateCandidate(
    input: ExecutionValidateWorkflowCandidateRequest['payload'],
  ): Promise<WorkflowValidationReport> {
    return this.#once('validate', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = workflowIntentFingerprint('validate', input);
      try {
        const replay = repository.replay('validate', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireValidation(replay);
        const candidate = repository.getCandidate(input.candidateId);
        const resolved = await this.#resolveGraphs({
          manifest: candidate.manifest,
          projectId: candidate.projectId,
        });
        const staticFindings = validateWorkflowManifest(candidate.manifest, resolved.graphs);
        const runtime = await this.options.runtimeInspector.inspect({
          candidate,
          manifest: candidate.manifest,
          nodeTypes: resolved.graphs.nodeTypes,
          runtimeSnapshot: input.runtimeSnapshot,
        });
        const result = buildWorkflowValidationReport({
          candidate,
          createdAt: this.options.clock.now(),
          runtime: runtime.runtime,
          runtimeFindings: runtime.findings,
          staticFindings,
          validationReportId: this.#id(),
        });
        const updatedCandidate = workflowImportCandidateSchema.parse({
          ...candidate,
          staticFindings,
          status: result.status === 'passed' ? 'validated' : 'blocked',
        });
        return repository.saveValidation({
          candidate: updatedCandidate,
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<WorkflowValidationReport>;
  }

  public reviewDependency(
    input: ExecutionReviewWorkflowDependencyRequest['payload'],
  ): Promise<WorkflowDependencyReview> {
    return this.#once('review', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = workflowIntentFingerprint('review', input);
      try {
        const replay = repository.replay('review', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireReview(replay);
        const candidate = repository.getCandidate(input.candidateId);
        if (
          !candidate.manifest.dependencies.some(
            (dependency) => dependency.dependencyId === input.dependencyId,
          )
        ) {
          throw new WorkflowCatalogError('NOT_FOUND', 'Workflow dependency was not found.');
        }
        const result = workflowDependencyReviewSchema.parse({
          candidateId: candidate.candidateId,
          createdAt: this.options.clock.now(),
          createdBy: 'user',
          decision: input.decision,
          dependencyId: input.dependencyId,
          projectId: candidate.projectId,
          reason: input.reason,
          reviewId: this.#id(),
        });
        return repository.saveReview({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<WorkflowDependencyReview>;
  }

  public publishProfile(
    input: ExecutionPublishWorkflowProfileRequest['payload'],
  ): Promise<WorkflowProfileVersion> {
    return this.#once('publish', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = workflowIntentFingerprint('publish', input);
      try {
        const replay = repository.replay('publish', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireProfile(replay);
        const candidate = repository.getCandidate(input.candidateId);
        const validation = repository.getLatestValidation(candidate.candidateId);
        if (validation === null) {
          throw new WorkflowCatalogError(
            'DEPENDENCY_ERROR',
            'Workflow Profile requires validation.',
          );
        }
        const profileId = input.profileId ?? this.#id();
        const current = input.profileId === null ? null : repository.getLatestProfile(profileId);
        const result = buildWorkflowProfile({
          candidate,
          createdAt: this.options.clock.now(),
          dependencyReviews: repository.listReviews(candidate.candidateId),
          profileId,
          profileVersionId: this.#id(),
          validation,
          version: (current?.version ?? 0) + 1,
        });
        return repository.saveProfile({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<WorkflowProfileVersion>;
  }

  public revokeProfile(
    input: ExecutionRevokeWorkflowProfileRequest['payload'],
  ): Promise<WorkflowProfileVersion> {
    return this.#once('revoke', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = workflowIntentFingerprint('revoke', input);
      try {
        const replay = repository.replay('revoke', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireProfile(replay);
        const result = revokeWorkflowProfile(
          repository.getProfile(input.profileVersionId),
          this.options.clock.now(),
          input.reason,
        );
        return repository.saveRevocation({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<WorkflowProfileVersion>;
  }

  public async getCatalog(
    input: ExecutionGetWorkflowCatalogRequest['payload'],
  ): Promise<WorkflowCatalog> {
    const repository = await this.#open(input.projectId);
    try {
      return workflowCatalogSchema.parse(repository.getCatalog(input.limit));
    } finally {
      await repository.close();
    }
  }

  public async getProfile(
    projectId: string,
    profileVersionId: string,
  ): Promise<WorkflowProfileVersion> {
    const repository = await this.#open(projectId);
    try {
      return repository.getProfile(profileVersionId);
    } finally {
      await repository.close();
    }
  }

  public async matchProfiles(
    input: ExecutionMatchWorkflowProfilesRequest['payload'],
  ): Promise<WorkflowSelectionPlan> {
    const repository = await this.#open(input.projectId);
    try {
      const catalog = repository.getCatalog(2_000);
      if (catalog.isTruncated) {
        throw new WorkflowCatalogError(
          'DEPENDENCY_ERROR',
          'Workflow Catalog exceeds the safe matching limit.',
        );
      }
      return matchWorkflowProfiles({
        createdAt: this.options.clock.now(),
        profiles: catalog.profiles,
        projectId: input.projectId,
        requirement: input.requirement,
        scope: input.scope,
        selectionPlanId: this.#id(),
      });
    } finally {
      await repository.close();
    }
  }

  async #resolveGraphs(
    input: {
      readonly manifest: ExecutionImportWorkflowCandidateRequest['payload']['manifest'];
      readonly projectId: string;
    },
    allowUiDraft = false,
  ) {
    const [author, api] = await Promise.all([
      this.options.artifacts.readVerifiedJsonArtifact(
        input.projectId,
        input.manifest.authorWorkflowArtifact.artifactId,
      ),
      this.options.artifacts.readVerifiedJsonArtifact(
        input.projectId,
        input.manifest.apiWorkflowArtifact.artifactId,
      ),
    ]);
    if (
      author.artifact.sha256 !== input.manifest.authorWorkflowArtifact.expectedSha256 ||
      api.artifact.sha256 !== input.manifest.apiWorkflowArtifact.expectedSha256
    ) {
      throw new WorkflowCatalogError('CONFLICT', 'Workflow Artifact hash does not match.');
    }
    const graphs = allowUiDraft
      ? parseWorkflowGraphsForImport({ apiText: api.text, authorText: author.text })
      : {
          ...parseWorkflowGraphs({ apiText: api.text, authorText: author.text }),
          format: 'api' as const,
        };
    return {
      apiSha256: api.artifact.sha256,
      authorSha256: author.artifact.sha256,
      format: graphs.format,
      graphs,
    };
  }

  async #open(projectId: string): Promise<SqliteWorkflowCatalogRepository> {
    return SqliteWorkflowCatalogRepository.open(
      await this.options.projectScopes.resolveProjectScope(projectId),
    );
  }

  #persistenceIds(): WorkflowPersistenceIds {
    return { auditId: this.#id(), eventId: this.#id() };
  }

  #id(): string {
    return this.options.idGenerator.generate();
  }

  #once(
    operation: string,
    input: { readonly idempotencyKey: string; readonly projectId: string },
    run: () => Promise<WorkflowCommandResult>,
  ): Promise<WorkflowCommandResult> {
    const key = `${input.projectId}:${operation}:${input.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;
    const task = run().finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }
}

function requireCandidate(result: WorkflowCommandResult): WorkflowImportCandidate {
  if ('candidateId' in result && 'graphSummary' in result) return result;
  throw new WorkflowCatalogError('DEPENDENCY_ERROR', 'Stored command result is invalid.');
}
function requireValidation(result: WorkflowCommandResult): WorkflowValidationReport {
  if ('validationReportId' in result && 'runtime' in result) return result;
  throw new WorkflowCatalogError('DEPENDENCY_ERROR', 'Stored command result is invalid.');
}
function requireReview(result: WorkflowCommandResult): WorkflowDependencyReview {
  if ('reviewId' in result) return result;
  throw new WorkflowCatalogError('DEPENDENCY_ERROR', 'Stored command result is invalid.');
}
function requireProfile(result: WorkflowCommandResult): WorkflowProfileVersion {
  if ('profileVersionId' in result) return result;
  throw new WorkflowCatalogError('DEPENDENCY_ERROR', 'Stored command result is invalid.');
}
