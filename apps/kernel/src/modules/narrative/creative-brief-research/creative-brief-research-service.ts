import { createHash, randomUUID } from 'node:crypto';

import {
  RESEARCH_RUNTIME_SEARCH_OPERATION,
  researchRuntimeSearchRequestSchema,
} from '@narrativeos/contracts/internal';
import type {
  CreativeBriefResearchQuestion,
  CreativeResearchDossier,
  DeliveryClassificationVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { ResearchRuntimePort } from '../../../platform/research-runtime/research-runtime-port';
import type { ProjectScopeResolver } from '../application/ports';
import {
  SqliteCreativeBriefResearchRepository,
  type ClaimedResearchTask,
  type ResearchSourceSeed,
  type ResearchTaskSeed,
} from './sqlite-creative-brief-research-repository';

const LEASE_MILLISECONDS = 30_000;

export class CreativeBriefResearchService {
  readonly #reconciledProjects = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectPolicy: {
        openProject(projectId: string): Promise<{
          readonly deliveryClassification: DeliveryClassificationVersion;
        }>;
      };
      readonly projectScopes: ProjectScopeResolver;
      readonly runtime: ResearchRuntimePort;
    },
  ) {}

  public async ensureCandidate(
    projectId: string,
    candidateId: string,
    questions: readonly CreativeBriefResearchQuestion[],
  ): Promise<void> {
    if (questions.length === 0) return;
    const project = await this.options.projectPolicy.openProject(projectId);
    const createdAt = new Date().toISOString();
    const language = researchLanguage(project.deliveryClassification.language);
    const outboundAllowed = project.deliveryClassification.privacy !== 'local-only';
    const uniqueQuestions = [
      ...new Map(questions.map((question) => [question.question, question])).values(),
    ];
    const tasks = uniqueQuestions.map((question) =>
      createTaskSeed(candidateId, question, language),
    );
    await this.#withRepository(projectId, (repository) => {
      repository.ensureDossier({
        candidateId,
        createdAt,
        dossierId: randomUUID(),
        attentionEventIds: { auditId: randomUUID(), eventId: randomUUID() },
        eventIds: { auditId: randomUUID(), eventId: randomUUID() },
        language,
        outboundAllowed,
        tasks,
      });
    });
    if (outboundAllowed) this.kick(projectId);
  }

  public async getDossier(
    projectId: string,
    candidateId: string,
  ): Promise<CreativeResearchDossier | null> {
    await this.#reconcile(projectId);
    return this.#withRepository(projectId, (repository) => repository.getDossier(candidateId));
  }

  public kick(projectId: string): void {
    if (this.#tasks.has(projectId)) return;
    const task = this.#run(projectId)
      .catch(() => {
        this.options.logger.error('narrative.creative-research-coordinator-failed', { projectId });
      })
      .finally(() => this.#tasks.delete(projectId));
    this.#tasks.set(projectId, task);
  }

  public async close(): Promise<void> {
    await Promise.allSettled(this.#tasks.values());
  }

  async #run(projectId: string): Promise<void> {
    await this.#reconcile(projectId);
    while (true) {
      const claimed = await this.#withRepository(projectId, (repository) => {
        const now = new Date();
        return repository.claimNext({
          attemptId: randomUUID(),
          fencingToken: randomUUID(),
          leaseExpiresAt: new Date(now.getTime() + LEASE_MILLISECONDS).toISOString(),
          now: now.toISOString(),
        });
      });
      if (claimed === undefined) return;
      const willRetry = await this.#execute(projectId, claimed);
      if (willRetry) await delay(Math.min(4_000, 500 * 2 ** (claimed.attemptNumber - 1)));
    }
  }

  async #execute(projectId: string, claimed: ClaimedResearchTask): Promise<boolean> {
    try {
      const request = researchRuntimeSearchRequestSchema.parse({
        operation: RESEARCH_RUNTIME_SEARCH_OPERATION,
        payload: {
          language: claimed.language,
          maxResults: 3,
          providerId: 'bing_web',
          query: claimed.question,
          taskId: claimed.taskId,
        },
        requestId: randomUUID(),
      });
      const response = await this.options.runtime.search(request);
      if (!response.ok) {
        return this.#fail(projectId, claimed, response.error.code, response.error.retryable);
      }
      const sources = response.result.sources.map<ResearchSourceSeed>((source) => ({
        ...source,
        contentHash: createHash('sha256').update(JSON.stringify(source)).digest('hex'),
        sourceId: randomUUID(),
      }));
      await this.#withRepository(projectId, (repository) => {
        repository.completeTask({
          claimed,
          completedAt: new Date().toISOString(),
          eventIds: { auditId: randomUUID(), eventId: randomUUID() },
          sources,
        });
      });
      this.options.logger.info('narrative.creative-research-task-completed', {
        projectId,
        sourceCount: sources.length,
        taskId: claimed.taskId,
      });
      return false;
    } catch {
      return this.#fail(projectId, claimed, 'RESEARCH_RUNTIME_UNAVAILABLE', true);
    }
  }

  async #fail(
    projectId: string,
    claimed: ClaimedResearchTask,
    errorCode: string,
    retryable: boolean,
  ): Promise<boolean> {
    const failedAt = new Date();
    const result = await this.#withRepository(projectId, (repository) =>
      repository.failTask({
        claimed,
        errorCode,
        eventIds: { auditId: randomUUID(), eventId: randomUUID() },
        failedAt: failedAt.toISOString(),
        nextAttemptAt: new Date(
          failedAt.getTime() + 500 * 2 ** claimed.attemptNumber,
        ).toISOString(),
        retryable,
      }),
    );
    this.options.logger.warn('narrative.creative-research-task-failed', {
      errorCode,
      projectId,
      taskId: claimed.taskId,
      willRetry: result.willRetry,
    });
    return result.willRetry;
  }

  async #reconcile(projectId: string): Promise<void> {
    if (this.#reconciledProjects.has(projectId)) return;
    await this.#withRepository(projectId, (repository) => {
      repository.reconcileExpiredLeases(new Date().toISOString(), () => ({
        auditId: randomUUID(),
        eventId: randomUUID(),
      }));
    });
    this.#reconciledProjects.add(projectId);
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteCreativeBriefResearchRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteCreativeBriefResearchRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function createTaskSeed(
  candidateId: string,
  question: CreativeBriefResearchQuestion,
  language: 'en' | 'ja' | 'ko' | 'zh',
): ResearchTaskSeed {
  const taskId = randomUUID();
  const inputSnapshot = {
    candidateId,
    language,
    providerId: 'bing_web',
    purpose: question.purpose,
    question: question.question,
    taskId,
  };
  const inputSnapshotJson = JSON.stringify(inputSnapshot);
  return {
    inputHash: createHash('sha256').update(inputSnapshotJson).digest('hex'),
    inputSnapshotJson,
    operationId: randomUUID(),
    purpose: question.purpose,
    question: question.question,
    taskId,
  };
}

function researchLanguage(
  language: DeliveryClassificationVersion['language'],
): 'en' | 'ja' | 'ko' | 'zh' {
  if (language === 'ja' || language === 'ko') return language;
  if (language === 'zh-CN' || language === 'zh-TW') return 'zh';
  return 'en';
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
