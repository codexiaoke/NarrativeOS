import { randomUUID } from 'node:crypto';

import type {
  NarrativeAnalyzeStructuredScriptRequest,
  NarrativeGetStructuredScriptRequest,
  NarrativeSaveStructuredScriptRequest,
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import { NarrativeError } from '../domain/narrative';
import { analyzeStructuredScript } from '../domain/structured-script';
import { SqliteNarrativePlotRepository } from '../infrastructure/sqlite-narrative-plot-repository';
import { SqliteStructuredScriptRepository } from '../infrastructure/sqlite-structured-script-repository';
import type { ProjectScopeResolver } from './ports';

export class StructuredScriptService {
  readonly #inFlight = new Map<string, Promise<StructuredScriptVersion>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public save(
    input: NarrativeSaveStructuredScriptRequest['payload'],
  ): Promise<StructuredScriptVersion> {
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) return running;
    const task = this.#withRepositories(input.projectId, async (scripts, plots) => {
      const plotSnapshot = await plots.get({
        plotPlanVersionId: input.plotPlanVersionId,
        projectId: input.projectId,
      });
      const plotPlan = plotSnapshot.currentVersion;
      if (plotPlan === null) throw new NarrativeError('NOT_FOUND', 'Plot Plan was not found.');
      return scripts.save(input, scriptMutationIds(), plotPlan);
    })
      .then((result) => {
        this.options.logger.info('narrative.structured-script-saved', {
          narrativeRealizationId: result.narrativeRealizationId,
          projectId: input.projectId,
          structuredScriptVersionId: result.structuredScriptVersionId,
          version: result.version,
        });
        return result;
      })
      .finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, task);
    return task;
  }

  public get(
    input: NarrativeGetStructuredScriptRequest['payload'],
  ): Promise<StructuredScriptCollection> {
    return this.#withRepositories(input.projectId, (scripts) => scripts.get(input));
  }

  public analyze(
    input: NarrativeAnalyzeStructuredScriptRequest['payload'],
  ): Promise<StructuredScriptAnalysis> {
    return this.#withRepositories(input.projectId, async (scripts, plots) => {
      const collection = await scripts.get({
        narrativeRealizationId: null,
        projectId: input.projectId,
        structuredScriptVersionId: input.structuredScriptVersionId,
      });
      const script = collection.items[0];
      if (script === undefined)
        throw new NarrativeError('NOT_FOUND', 'Script Version was not found.');
      const plotSnapshot = await plots.get({
        plotPlanVersionId: script.plotPlanVersionId,
        projectId: input.projectId,
      });
      const plotPlan = plotSnapshot.currentVersion;
      if (plotPlan === null) throw new NarrativeError('NOT_FOUND', 'Plot Plan was not found.');
      return analyzeStructuredScript(script, plotPlan);
    });
  }

  async #withRepositories<T>(
    projectId: string,
    action: (
      scripts: SqliteStructuredScriptRepository,
      plots: SqliteNarrativePlotRepository,
    ) => Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const scripts = await SqliteStructuredScriptRepository.open(scope);
    const plots = await SqliteNarrativePlotRepository.open(scope);
    try {
      return await action(scripts, plots);
    } finally {
      await plots.close();
      await scripts.close();
    }
  }
}

export interface ScriptMutationIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly narrativeRealizationId: string;
  readonly occurredAt: string;
  readonly scriptChangeSetId: string;
  readonly structuredScriptVersionId: string;
}

function scriptMutationIds(): ScriptMutationIds {
  return {
    auditId: randomUUID(),
    eventId: randomUUID(),
    narrativeRealizationId: randomUUID(),
    occurredAt: new Date().toISOString(),
    scriptChangeSetId: randomUUID(),
    structuredScriptVersionId: randomUUID(),
  };
}
