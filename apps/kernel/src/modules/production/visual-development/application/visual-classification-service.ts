import type {
  ProductionGetVisualClassificationRequest,
  ProductionSetVisualClassificationRequest,
  VisualClassificationCollection,
  VisualClassificationVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import {
  ProductionVisualError,
  assessVisualClassificationChanges,
  createVisualClassificationChanges,
  normalizeVisualClassificationReason,
  normalizeVisualClassificationSelection,
  visualClassificationIntentFingerprint,
} from '../domain/visual-classification';
import {
  SqliteVisualClassificationRepository,
  type VisualClassificationMutation,
} from '../infrastructure/sqlite-visual-classification-repository';
import type {
  Clock,
  DeliveryBriefReader,
  IdGenerator,
  ProjectScopeResolver,
  ScriptReleaseReader,
} from './ports';

export class VisualClassificationService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<VisualClassificationVersion> }
  >();

  public constructor(
    private readonly options: {
      readonly clock: Clock;
      readonly deliveryBriefs: DeliveryBriefReader;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
      readonly scriptReleases: ScriptReleaseReader;
    },
  ) {}

  public set(
    input: ProductionSetVisualClassificationRequest['payload'],
  ): Promise<VisualClassificationVersion> {
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const fingerprint = visualClassificationIntentFingerprint(input);
    const running = this.#inFlight.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionVisualError(
            'CONFLICT',
            'Idempotency key was used for a different Visual Classification intent.',
          ),
        );
      }
      return running.task;
    }
    const task = this.#executeSet(input).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }

  public async get(
    input: ProductionGetVisualClassificationRequest['payload'],
  ): Promise<VisualClassificationCollection> {
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteVisualClassificationRepository.open(scope);
    try {
      return repository.get(input);
    } finally {
      await repository.close();
    }
  }

  async #executeSet(
    input: ProductionSetVisualClassificationRequest['payload'],
  ): Promise<VisualClassificationVersion> {
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteVisualClassificationRepository.open(scope);
    try {
      const replay = repository.replay(input);
      if (replay !== undefined) return replay;
      const [deliveryBrief, scriptRelease] = await Promise.all([
        this.#requireCurrentDeliveryBrief(input.projectId, input.deliveryBriefReleaseId),
        this.#requireCurrentScriptRelease(input.projectId, input.scriptReleaseId),
      ]);
      if (scriptRelease.deliveryBriefReleaseId !== deliveryBrief.deliveryBriefReleaseId) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Script Release does not use the selected Delivery Brief Release.',
        );
      }
      const current = repository.getCurrentVersion();
      if ((current?.visualClassificationVersionId ?? null) !== input.expectedCurrentVersionId) {
        throw new ProductionVisualError('CONFLICT', 'Visual Classification changed concurrently.');
      }
      const vocabulary = repository.getVocabularyRelease();
      const selection = normalizeVisualClassificationSelection(input.selection, vocabulary.terms);
      const reason = normalizeVisualClassificationReason(input.reason);
      const changes = createVisualClassificationChanges(current?.selection ?? null, selection);
      if (changes.length === 0) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Visual Classification has no classification changes.',
        );
      }
      const createdAt = this.options.clock.now();
      const mutation: VisualClassificationMutation = {
        auditId: this.options.idGenerator.generate(),
        changeSetId: this.options.idGenerator.generate(),
        changes,
        createdAt,
        deliveryBriefReleaseSequence: deliveryBrief.releaseSequence,
        dependencyIds: [this.options.idGenerator.generate(), this.options.idGenerator.generate()],
        eventId: this.options.idGenerator.generate(),
        impactAssessmentId: this.options.idGenerator.generate(),
        impacts: assessVisualClassificationChanges(changes),
        intentFingerprint: visualClassificationIntentFingerprint({
          ...input,
          reason,
          selection,
        }),
        scriptReleaseSequence: scriptRelease.releaseSequence,
        selection,
        visualClassificationId:
          current?.visualClassificationId ?? this.options.idGenerator.generate(),
        visualClassificationVersionId: this.options.idGenerator.generate(),
      };
      const result = repository.set({ ...input, reason, selection }, mutation);
      this.options.logger.info('production.visual-classification-set', {
        projectId: input.projectId,
        version: result.version,
        visualClassificationVersionId: result.visualClassificationVersionId,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  async #requireCurrentDeliveryBrief(projectId: string, releaseId: string) {
    try {
      const collection = await this.options.deliveryBriefs.get({
        deliveryBriefReleaseId: releaseId,
        projectId,
      });
      const release = collection.items[0];
      if (
        release === undefined ||
        collection.currentReleaseId !== releaseId ||
        release.lifecycle !== 'released'
      ) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Visual Classification requires the current released Delivery Brief.',
        );
      }
      return release;
    } catch (error) {
      if (error instanceof ProductionVisualError) throw error;
      throw mapUpstreamError(error, 'Delivery Brief Release');
    }
  }

  async #requireCurrentScriptRelease(projectId: string, releaseId: string) {
    try {
      const collection = await this.options.scriptReleases.get({
        projectId,
        scriptReleaseId: releaseId,
      });
      const release = collection.items[0];
      if (
        release === undefined ||
        collection.currentReleaseId !== releaseId ||
        release.lifecycle !== 'released'
      ) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Visual Classification requires the current released Script Release.',
        );
      }
      return release;
    } catch (error) {
      if (error instanceof ProductionVisualError) throw error;
      throw mapUpstreamError(error, 'Script Release');
    }
  }
}

function mapUpstreamError(error: unknown, label: string): ProductionVisualError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'CONFLICT' || error.code === 'NOT_FOUND' || error.code === 'VALIDATION_ERROR')
  ) {
    return new ProductionVisualError(
      error.code,
      `${label} is unavailable for Visual Classification.`,
    );
  }
  return new ProductionVisualError(
    'DEPENDENCY_ERROR',
    `${label} could not be resolved for Visual Classification.`,
    false,
    error instanceof Error ? { cause: error } : undefined,
  );
}
