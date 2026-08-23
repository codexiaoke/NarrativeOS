import {
  normalizeProjectName,
  projectRelativePath,
  toProjectSummary,
  WorkspaceProjectError,
  type ProjectRecord,
  type ProjectSummary,
} from '../domain/project';
import type {
  Clock,
  IdGenerator,
  ProjectPackageStore,
  WorkspaceProjectLogger,
  WorkspaceRepository,
} from './ports';

export interface CreateProjectInput {
  readonly idempotencyKey: string;
  readonly name: string;
}

export class WorkspaceProjectService {
  readonly #clock: Clock;
  readonly #idGenerator: IdGenerator;
  readonly #inFlight = new Map<string, Promise<ProjectSummary>>();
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

  public createProject(input: CreateProjectInput): Promise<ProjectSummary> {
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
    return projects.map(toProjectSummary);
  }

  public async openProject(projectId: string): Promise<ProjectSummary> {
    const project = await this.#repository.findActiveById(projectId);

    if (project === undefined) {
      throw new WorkspaceProjectError('NOT_FOUND', 'Project was not found.');
    }

    try {
      await this.#packageStore.validatePackage(project);
    } catch (error) {
      throw new WorkspaceProjectError(
        'DEPENDENCY_ERROR',
        'Project storage is unavailable or invalid.',
        true,
        { cause: error },
      );
    }

    return toProjectSummary(project);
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
          projectId: project.projectId,
        });
      }
    }
  }

  public close(): Promise<void> {
    return this.#repository.close();
  }

  async #createProject(input: CreateProjectInput): Promise<ProjectSummary> {
    const name = normalizeProjectName(input.name);
    const now = this.#clock.now();
    const projectId = this.#idGenerator.generate();
    let project = await this.#repository.reserveProject({
      createdAt: now,
      idempotencyKey: input.idempotencyKey,
      intentName: name,
      name,
      projectId,
      relativePath: projectRelativePath(projectId),
    });

    if (project.intentName !== name) {
      throw new WorkspaceProjectError(
        'CONFLICT',
        'Idempotency key was already used for a different project request.',
      );
    }

    if (project.state === 'active') {
      return toProjectSummary(project);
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

  async #completePackageCreation(project: ProjectRecord): Promise<ProjectSummary> {
    await this.#packageStore.ensurePackage(project);
    const active = await this.#repository.markActive(project.projectId, this.#clock.now());
    return toProjectSummary(active);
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
