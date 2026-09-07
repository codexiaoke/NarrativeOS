import type {
  ProjectSettings,
  ProjectUpdateSettingsRequest,
  ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import type {
  ProjectCreativeBrief,
  ProjectCreativeBriefVersion,
  ProjectSetCreativeBriefRequest,
} from '@narrativeos/contracts';
import {
  normalizeProjectCreationIntent,
  projectCreationIntentFingerprint,
  projectRelativePath,
  toProjectDetails,
  toProjectSummary,
  WorkspaceProjectError,
  type DeliveryClassificationSelection,
  type ProjectCreationSource,
  type ProjectDetails,
  type ProjectRecord,
  type ProjectSummary,
} from '../domain/project';
import {
  normalizeTextModelConfiguration,
  type TextModelConfiguration,
  type TextModelSettings,
} from '../domain/text-model-settings';
import type {
  Clock,
  IdGenerator,
  ProjectPackageStore,
  WorkspaceProjectLogger,
  WorkspaceRepository,
  ProjectScope,
} from './ports';

export interface CreateProjectInput {
  readonly creativeBrief?: ProjectCreativeBrief | undefined;
  readonly creationSource: ProjectCreationSource;
  readonly deliveryClassification: DeliveryClassificationSelection;
  readonly idempotencyKey: string;
  readonly name: string;
}

export class WorkspaceProjectService {
  readonly #clock: Clock;
  readonly #idGenerator: IdGenerator;
  readonly #inFlight = new Map<string, Promise<ProjectDetails>>();
  readonly #logger: WorkspaceProjectLogger;
  readonly #packageStore: ProjectPackageStore;
  readonly #repository: WorkspaceRepository;

  public constructor(options: {
    readonly clock: Clock;
    readonly idGenerator: IdGenerator;
    readonly logger: WorkspaceProjectLogger;
    readonly packageStore: ProjectPackageStore;
    readonly repository: WorkspaceRepository;
  }) {
    this.#clock = options.clock;
    this.#idGenerator = options.idGenerator;
    this.#logger = options.logger;
    this.#packageStore = options.packageStore;
    this.#repository = options.repository;
  }

  public createProject(input: CreateProjectInput): Promise<ProjectDetails> {
    const running = this.#inFlight.get(input.idempotencyKey);

    if (running !== undefined) {
      return running.then(
        () => this.#createProject(input),
        () => this.#createProject(input),
      );
    }

    const task = this.#createProject(input).finally(() => {
      this.#inFlight.delete(input.idempotencyKey);
    });
    this.#inFlight.set(input.idempotencyKey, task);
    return task;
  }

  public async listProjects(limit: number): Promise<readonly ProjectSummary[]> {
    const projects = await this.#repository.listActive(limit);
    return Promise.all(
      projects.map(async (project) => {
        const snapshot = await this.#packageStore.readPackage(project);
        return {
          ...toProjectSummary(project),
          structure: snapshot.deliveryClassification.structure,
          ...(snapshot.name === undefined ? {} : { name: snapshot.name }),
        };
      }),
    );
  }

  public async openProject(projectId: string): Promise<ProjectDetails> {
    const project = await this.#repository.findActiveById(projectId);

    if (project === undefined) {
      throw new WorkspaceProjectError('NOT_FOUND', 'Project was not found.');
    }

    try {
      const snapshot = await this.#packageStore.readPackage(project);
      return toProjectDetails(project, snapshot);
    } catch (error) {
      throw new WorkspaceProjectError(
        'DEPENDENCY_ERROR',
        'Project storage is unavailable or invalid.',
        true,
        { cause: error },
      );
    }
  }

  public async getSettings(projectId: string): Promise<ProjectSettings> {
    const project = await this.#repository.findActiveById(projectId);
    if (!project) throw new WorkspaceProjectError('NOT_FOUND', 'Project was not found.');
    return this.#packageStore.getSettings(project);
  }
  public async updateSettings(
    input: ProjectUpdateSettingsRequest['payload'],
  ): Promise<ProjectUpdateSettingsResult> {
    const project = await this.#repository.findActiveById(input.projectId);
    if (!project) throw new WorkspaceProjectError('NOT_FOUND', 'Project was not found.');
    return this.#packageStore.updateSettings(project, input, this.#clock.now());
  }
  public async setCreativeBrief(
    input: ProjectSetCreativeBriefRequest['payload'],
  ): Promise<ProjectCreativeBriefVersion> {
    const project = await this.#repository.findActiveById(input.projectId);
    if (project === undefined)
      throw new WorkspaceProjectError('NOT_FOUND', 'Project was not found.');
    return this.#packageStore.setCreativeBrief(project, input, this.#clock.now());
  }

  public getTextModelSettings(): Promise<TextModelSettings> {
    return this.#repository.getTextModelSettings();
  }

  public setTextModelSettings(input: {
    readonly configuration: TextModelConfiguration;
    readonly expectedRevision: number;
    readonly idempotencyKey: string;
  }): Promise<TextModelSettings> {
    return this.#repository.setTextModelSettings({
      configuration: normalizeTextModelConfiguration(input.configuration),
      expectedRevision: input.expectedRevision,
      idempotencyKey: input.idempotencyKey,
      updatedAt: this.#clock.now(),
    });
  }

  public async resolveProjectScope(projectId: string): Promise<ProjectScope> {
    const project = await this.#repository.findActiveById(projectId);

    if (project === undefined) {
      throw new WorkspaceProjectError('NOT_FOUND', 'Project was not found.');
    }

    await this.#packageStore.readPackage(project);
    return {
      projectId: project.projectId,
      projectRoot: await this.#packageStore.resolvePackageRoot(project),
    };
  }

  public async listProjectScopesForMaintenance(): Promise<readonly ProjectScope[]> {
    const projects = await this.#repository.listActiveForMaintenance();
    return Promise.all(
      projects.map(async (project) => ({
        projectId: project.projectId,
        projectRoot: await this.#packageStore.resolvePackageRoot(project),
      })),
    );
  }

  public async reconcileCreatingProjects(): Promise<void> {
    const projects = await this.#repository.listCreating();

    for (const project of projects) {
      try {
        await this.#completePackageCreation(project);
        this.#logger.info('workspace-project.recovered', { projectId: project.projectId });
      } catch (error) {
        await this.#recordFailure(project, error);
        this.#logger.error('workspace-project.recovery-failed', {
          error: describeError(error),
          projectId: project.projectId,
        });
      }
    }
  }

  public async prepareActiveProjects(): Promise<void> {
    const projects = await this.#repository.listActiveForMaintenance();

    for (const project of projects) {
      try {
        await this.#packageStore.preparePackage(project);
      } catch (error) {
        this.#logger.error('workspace-project.prepare-failed', {
          error: describeError(error),
          projectId: project.projectId,
        });
      }
    }
  }

  public close(): Promise<void> {
    return this.#repository.close();
  }

  async #createProject(input: CreateProjectInput): Promise<ProjectDetails> {
    const intent = normalizeProjectCreationIntent(input);
    const intentFingerprint = projectCreationIntentFingerprint(intent);
    const now = this.#clock.now();
    const projectId = this.#idGenerator.generate();
    let project = await this.#repository.reserveProject({
      createdAt: now,
      creativeBrief: intent.creativeBrief,
      creationSource: intent.creationSource,
      deliveryClassification: intent.deliveryClassification,
      deliveryClassificationVersionId: this.#idGenerator.generate(),
      idempotencyKey: input.idempotencyKey,
      intentFingerprint,
      name: intent.name,
      projectId,
      relativePath: projectRelativePath(projectId),
    });

    if (project.intentFingerprint !== intentFingerprint) {
      throw new WorkspaceProjectError(
        'CONFLICT',
        'Idempotency key was already used for a different project request.',
      );
    }

    if (project.state === 'active') {
      const snapshot = await this.#packageStore.readPackage(project);
      return toProjectDetails(project, snapshot);
    }

    if (project.state === 'failed') {
      project = await this.#repository.markCreating(project.projectId, now);
    }

    try {
      return await this.#completePackageCreation(project);
    } catch (error) {
      await this.#recordFailure(project, error);
      throw new WorkspaceProjectError(
        'DEPENDENCY_ERROR',
        'Project storage could not be created.',
        true,
        { cause: error },
      );
    }
  }

  async #completePackageCreation(project: ProjectRecord): Promise<ProjectDetails> {
    await this.#packageStore.ensurePackage(project);
    const active = await this.#repository.markActive(project.projectId, this.#clock.now());
    const snapshot = await this.#packageStore.readPackage(active);
    return toProjectDetails(active, snapshot);
  }

  async #recordFailure(project: ProjectRecord, error: unknown): Promise<void> {
    try {
      await this.#repository.markFailed(
        project.projectId,
        'PROJECT_PACKAGE_CREATE_FAILED',
        this.#clock.now(),
      );
    } catch {
      this.#logger.error('workspace-project.failure-recording-failed', {
        projectId: project.projectId,
      });
    }

    this.#logger.error('workspace-project.create-failed', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
      projectId: project.projectId,
    });
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
