import { randomUUID } from 'node:crypto';

import type {
  NarrativeAnalyzePlotPlanRequest,
  NarrativeGetPlotPlanRequest,
  NarrativePublishPlotPlanRequest,
  PlotPlanAnalysis,
  PlotPlanSnapshot,
  PlotPlanVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import { SqliteNarrativePlotRepository } from '../infrastructure/sqlite-narrative-plot-repository';
import type { ProjectScopeResolver } from './ports';

export class NarrativePlotService {
  readonly #inFlight = new Map<string, Promise<PlotPlanVersion>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public publish(input: NarrativePublishPlotPlanRequest['payload']): Promise<PlotPlanVersion> {
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;
    const task = this.#withRepository(input.projectId, (repository) =>
      repository.publish(input, mutationIds()),
    )
      .then((result) => {
        this.options.logger.info('narrative.plot-plan-published', {
          plotPlanVersionId: result.plotPlanVersionId,
          projectId: input.projectId,
          version: result.version,
        });
        return result;
      })
      .finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }

  public get(input: NarrativeGetPlotPlanRequest['payload']): Promise<PlotPlanSnapshot> {
    return this.#withRepository(input.projectId, (repository) => repository.get(input));
  }

  public analyze(input: NarrativeAnalyzePlotPlanRequest['payload']): Promise<PlotPlanAnalysis> {
    return this.#withRepository(input.projectId, (repository) => repository.analyze(input));
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteNarrativePlotRepository) => Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteNarrativePlotRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

export interface PlotPlanMutationIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly plotChangeSetId: string;
  readonly plotPlanId: string;
  readonly plotPlanVersionId: string;
}

function mutationIds(): PlotPlanMutationIds {
  return {
    auditId: randomUUID(),
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    plotChangeSetId: randomUUID(),
    plotPlanId: randomUUID(),
    plotPlanVersionId: randomUUID(),
  };
}
