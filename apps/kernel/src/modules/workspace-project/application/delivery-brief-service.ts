import { randomUUID } from 'node:crypto';

import type {
  DeliveryBriefRelease,
  DeliveryBriefReleaseCollection,
  ProjectGetDeliveryBriefsRequest,
  ProjectPublishDeliveryBriefRequest,
  ProjectRevokeDeliveryBriefRequest,
} from '@narrativeos/contracts';

import type { ProjectScope } from './ports';
import { SqliteDeliveryBriefRepository } from '../infrastructure/sqlite-delivery-brief-repository';

interface ProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<ProjectScope>;
}

interface DeliveryBriefLogger {
  info(event: string, context?: Readonly<Record<string, unknown>>): void;
}

export class DeliveryBriefService {
  readonly #logger: DeliveryBriefLogger;
  readonly #projectScopes: ProjectScopeResolver;

  public constructor(options: {
    readonly logger: DeliveryBriefLogger;
    readonly projectScopes: ProjectScopeResolver;
  }) {
    this.#logger = options.logger;
    this.#projectScopes = options.projectScopes;
  }

  public publish(
    input: ProjectPublishDeliveryBriefRequest['payload'],
  ): Promise<DeliveryBriefRelease> {
    return this.#withRepository(input.projectId, async (repository) => {
      const result = await repository.publish(input, {
        auditId: randomUUID(),
        deliveryBriefReleaseId: randomUUID(),
        eventId: randomUUID(),
        occurredAt: new Date().toISOString(),
      });
      this.#logger.info('project.delivery-brief-released', {
        deliveryBriefReleaseId: result.deliveryBriefReleaseId,
        projectId: result.projectId,
        releaseSequence: result.releaseSequence,
      });
      return result;
    });
  }

  public get(
    input: ProjectGetDeliveryBriefsRequest['payload'],
  ): Promise<DeliveryBriefReleaseCollection> {
    return this.#withRepository(input.projectId, (repository) => repository.get(input));
  }

  public getRelease(projectId: string, releaseId: string): Promise<DeliveryBriefRelease> {
    return this.#withRepository(projectId, (repository) => repository.getRelease(releaseId));
  }

  public revoke(
    input: ProjectRevokeDeliveryBriefRequest['payload'],
  ): Promise<DeliveryBriefRelease> {
    return this.#withRepository(input.projectId, async (repository) => {
      const result = await repository.revoke(input, {
        auditId: randomUUID(),
        eventId: randomUUID(),
        occurredAt: new Date().toISOString(),
      });
      this.#logger.info('project.delivery-brief-revoked', {
        deliveryBriefReleaseId: result.deliveryBriefReleaseId,
        projectId: result.projectId,
      });
      return result;
    });
  }

  async #withRepository<T>(
    projectId: string,
    use: (repository: SqliteDeliveryBriefRepository) => Promise<T>,
  ): Promise<T> {
    const scope = await this.#projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteDeliveryBriefRepository.open(scope);
    try {
      return await use(repository);
    } finally {
      await repository.close();
    }
  }
}
