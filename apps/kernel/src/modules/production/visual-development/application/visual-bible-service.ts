import type {
  ProductionGetVisualBibleRequest,
  ProductionPublishVisualBibleRequest,
  ProductionRevokeVisualBibleRequest,
  ProductionSaveVisualBibleRequest,
  ScriptRelease,
  VisualBibleRelease,
  VisualBibleVersion,
  VisualBibleWorkspace,
  VisualClassificationVersion,
} from '@narrativeos/contracts';
import { visualBibleWorkspaceSchema } from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import {
  buildVisualBibleRelease,
  buildVisualBibleVersion,
  normalizeVisualBibleDraft,
  validateVisualBibleRelations,
  visualBibleIntentFingerprint,
} from '../domain/visual-bible';
import { ProductionVisualError } from '../domain/visual-classification';
import { SqliteVisualBibleRepository } from '../infrastructure/sqlite-visual-bible-repository';
import type {
  ArtifactReader,
  Clock,
  IdGenerator,
  ProjectScopeResolver,
  ScriptReleaseReader,
  StructuredScriptReader,
  VisualClassificationReader,
  WorldStateReader,
} from './ports';

const SUBJECT_TYPES = {
  'nos.core.character': 'character',
  'nos.core.location': 'location',
  'nos.core.prop': 'prop',
} as const;
const IMAGE_MEDIA_TYPES = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/webp']);

export class VisualBibleService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<unknown> }
  >();

  public constructor(
    private readonly options: {
      readonly artifacts: ArtifactReader;
      readonly clock: Clock;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
      readonly scriptReleases: ScriptReleaseReader;
      readonly structuredScripts: StructuredScriptReader;
      readonly visualClassifications: VisualClassificationReader;
      readonly worldState: WorldStateReader;
    },
  ) {}

  public save(input: ProductionSaveVisualBibleRequest['payload']): Promise<VisualBibleVersion> {
    return this.#once('save', input, () => this.#executeSave(input));
  }

  public publish(
    input: ProductionPublishVisualBibleRequest['payload'],
  ): Promise<VisualBibleRelease> {
    return this.#once('publish', input, () => this.#executePublish(input));
  }

  public revoke(input: ProductionRevokeVisualBibleRequest['payload']): Promise<VisualBibleRelease> {
    return this.#once('revoke', input, () => this.#executeRevoke(input));
  }

  public async get(
    input: ProductionGetVisualBibleRequest['payload'],
  ): Promise<VisualBibleWorkspace> {
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteVisualBibleRepository.open(scope);
    try {
      const versions = repository.listVersions(input.visualBibleVersionId);
      const releases = repository.listReleases(input.visualBibleReleaseId);
      const currentVersion = repository.getCurrentVersion();
      const currentRelease = repository.getCurrentRelease();
      const selectors = await this.#selectors(input.projectId);
      return visualBibleWorkspaceSchema.parse({
        currentReleaseId: currentRelease?.visualBibleReleaseId ?? null,
        currentVersionId: currentVersion?.visualBibleVersionId ?? null,
        projectId: input.projectId,
        referenceArtifacts: selectors?.referenceArtifacts ?? [],
        releases,
        scenes: selectors?.scenes ?? [],
        state: selectors === null ? 'blocked' : versions.length === 0 ? 'empty' : 'ready',
        subjects: selectors?.subjects ?? [],
        upstream: selectors?.upstream ?? null,
        versions,
      });
    } finally {
      await repository.close();
    }
  }

  async #executeSave(
    input: ProductionSaveVisualBibleRequest['payload'],
  ): Promise<VisualBibleVersion> {
    const fingerprint = visualBibleIntentFingerprint('save', input);
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteVisualBibleRepository.open(scope);
    try {
      const replay = repository.replayVersion('save', input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay;
      const { classification, scriptRelease } = await this.#requireUpstream(
        input.projectId,
        input.scriptReleaseId,
        input.visualClassificationVersionId,
      );
      const script = await this.#requireScript(input.projectId, scriptRelease);
      const draft = normalizeVisualBibleDraft(input.draft);
      const subjectIds = [
        ...new Set([
          ...draft.looks.map((item) => item.storyEntityId),
          ...draft.continuityGroups.map((item) => item.storyEntityId),
          ...draft.lookBindings.map((item) => item.storyEntityId),
        ]),
      ];
      const worldOrdinal = Math.max(
        0,
        ...draft.continuityGroups.map((item) => item.worldRange.startOrdinal),
        ...draft.lookBindings.map((item) => item.worldRange.startOrdinal),
      );
      const world = await this.options.worldState.getWorldState({
        branchId: scriptRelease.branchId,
        canonScopeId: scriptRelease.canonScopeId,
        entityIds: subjectIds,
        projectId: input.projectId,
        realityFrameId: scriptRelease.realityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: scriptRelease.storyBaselineId,
        worldOrdinal,
      });
      const subjects = new Map<string, 'character' | 'location' | 'prop'>();
      for (const entity of world.entities) {
        const kind = SUBJECT_TYPES[entity.entityTypeId as keyof typeof SUBJECT_TYPES];
        if (kind !== undefined) subjects.set(entity.storyEntityId, kind);
      }
      const sceneKeys = new Set(
        scriptRelease.memberVersionRefs
          .filter((item) => item.memberKind === 'scene')
          .map((item) => `${item.memberId}:${item.version}`),
      );
      const actualSceneKeys = new Set(
        script.scenes.map((scene) => `${scene.scriptSceneId}:${scene.version}`),
      );
      for (const key of sceneKeys) {
        if (!actualSceneKeys.has(key)) {
          throw new ProductionVisualError(
            'DEPENDENCY_ERROR',
            'Script Release Scene manifest does not match Structured Script.',
          );
        }
      }
      validateVisualBibleRelations(draft, subjects, sceneKeys);
      const references = await this.#resolveReferences(input.projectId, draft);
      const createdAt = this.options.clock.now();
      const version = buildVisualBibleVersion({
        context: {
          branchId: scriptRelease.branchId,
          canonScopeId: scriptRelease.canonScopeId,
          createdAt,
          deliveryBriefReleaseId: scriptRelease.deliveryBriefReleaseId,
          projectId: input.projectId,
          realityFrameId: scriptRelease.realityFrameId,
          referenceArtifacts: references,
          scriptReleaseId: scriptRelease.scriptReleaseId,
          storyBaselineId: scriptRelease.storyBaselineId,
          visualClassificationVersionId: classification.visualClassificationVersionId,
        },
        current: repository.getCurrentVersion(),
        draft,
        ids: {
          continuityGroupVersionId: () => this.options.idGenerator.generate(),
          impactAssessmentId: this.options.idGenerator.generate(),
          lookBindingVersionId: () => this.options.idGenerator.generate(),
          visualBibleChangeSetId: this.options.idGenerator.generate(),
          visualBibleVersionId: this.options.idGenerator.generate(),
          visualLookVersionId: () => this.options.idGenerator.generate(),
          visualStyleBibleVersionId: this.options.idGenerator.generate(),
        },
        reason: input.reason,
      });
      const result = repository.save(
        {
          expectedCurrentVersionId: draft.expectedCurrentVersionId,
          idempotencyKey: input.idempotencyKey,
        },
        version,
        fingerprint,
        {
          auditId: this.options.idGenerator.generate(),
          eventId: this.options.idGenerator.generate(),
        },
      );
      this.options.logger.info('production.visual-bible-saved', {
        projectId: input.projectId,
        version: result.version,
        visualBibleVersionId: result.visualBibleVersionId,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  async #executePublish(
    input: ProductionPublishVisualBibleRequest['payload'],
  ): Promise<VisualBibleRelease> {
    const fingerprint = visualBibleIntentFingerprint('publish', input);
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteVisualBibleRepository.open(scope);
    try {
      const replay = repository.replayRelease('publish', input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay;
      const version = repository.getVersion(input.visualBibleVersionId);
      const currentVersion = repository.getCurrentVersion();
      if (currentVersion?.visualBibleVersionId !== version.visualBibleVersionId) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Only the current Visual Bible can be released.',
        );
      }
      await this.#requireUpstream(
        input.projectId,
        version.scriptReleaseId,
        version.visualClassificationVersionId,
      );
      const currentRelease = repository.getCurrentRelease();
      if ((currentRelease?.visualBibleReleaseId ?? null) !== input.expectedCurrentReleaseId) {
        throw new ProductionVisualError('CONFLICT', 'Visual Bible Release changed concurrently.');
      }
      const release = buildVisualBibleRelease({
        changeSummary: input.changeSummary,
        compatibilityDeclaration: input.compatibilityDeclaration,
        createdAt: this.options.clock.now(),
        current: repository.getLatestRelease(),
        releaseId: this.options.idGenerator.generate(),
        version,
      });
      const dependencyCount =
        5 + version.looks.length + version.continuityGroups.length + version.lookBindings.length;
      const result = repository.publish(
        input,
        release,
        fingerprint,
        {
          auditId: this.options.idGenerator.generate(),
          eventId: this.options.idGenerator.generate(),
        },
        Array.from({ length: dependencyCount }, () => this.options.idGenerator.generate()),
      );
      this.options.logger.info('production.visual-bible-released', {
        projectId: input.projectId,
        releaseSequence: result.releaseSequence,
        visualBibleReleaseId: result.visualBibleReleaseId,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  async #executeRevoke(
    input: ProductionRevokeVisualBibleRequest['payload'],
  ): Promise<VisualBibleRelease> {
    const fingerprint = visualBibleIntentFingerprint('revoke', input);
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const repository = await SqliteVisualBibleRepository.open(scope);
    try {
      const replay = repository.replayRelease('revoke', input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay;
      const occurredAt = this.options.clock.now();
      const result = repository.revoke(input, fingerprint, occurredAt, {
        auditId: this.options.idGenerator.generate(),
        eventId: this.options.idGenerator.generate(),
      });
      this.options.logger.info('production.visual-bible-release-revoked', {
        projectId: input.projectId,
        visualBibleReleaseId: result.visualBibleReleaseId,
      });
      return result;
    } finally {
      await repository.close();
    }
  }

  async #requireUpstream(
    projectId: string,
    scriptReleaseId: string,
    visualClassificationVersionId: string,
  ): Promise<{
    readonly classification: VisualClassificationVersion;
    readonly scriptRelease: ScriptRelease;
  }> {
    try {
      const [scriptCollection, classificationCollection] = await Promise.all([
        this.options.scriptReleases.get({ projectId, scriptReleaseId }),
        this.options.visualClassifications.get({ projectId, visualClassificationVersionId }),
      ]);
      const scriptRelease = scriptCollection.items[0];
      const classification = classificationCollection.items[0];
      if (
        scriptRelease === undefined ||
        scriptCollection.currentReleaseId !== scriptReleaseId ||
        scriptRelease.lifecycle !== 'released'
      ) {
        throw new ProductionVisualError('CONFLICT', 'Current released Script Release is required.');
      }
      if (
        classification === undefined ||
        classificationCollection.currentVersionId !== visualClassificationVersionId ||
        classification.scriptReleaseId !== scriptReleaseId ||
        classification.deliveryBriefReleaseId !== scriptRelease.deliveryBriefReleaseId
      ) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Current Visual Classification does not match Script Release.',
        );
      }
      return { classification, scriptRelease };
    } catch (error) {
      if (error instanceof ProductionVisualError) throw error;
      throw new ProductionVisualError(
        'DEPENDENCY_ERROR',
        'Visual Bible upstream versions could not be resolved.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  async #requireScript(projectId: string, release: ScriptRelease) {
    const collection = await this.options.structuredScripts.get({
      narrativeRealizationId: release.narrativeRealizationId,
      projectId,
      structuredScriptVersionId: release.structuredScriptVersionId,
    });
    const script = collection.items[0];
    if (
      script === undefined ||
      script.structuredScriptVersionId !== release.structuredScriptVersionId
    ) {
      throw new ProductionVisualError(
        'DEPENDENCY_ERROR',
        'Released Structured Script was not found.',
      );
    }
    return script;
  }

  async #resolveReferences(
    projectId: string,
    draft: ProductionSaveVisualBibleRequest['payload']['draft'],
  ): Promise<ReadonlyMap<string, { readonly mediaType: string; readonly sha256: string }>> {
    const ids = [
      ...new Set(
        draft.looks.flatMap((look) => look.referenceArtifacts.map((item) => item.artifactId)),
      ),
    ];
    const artifacts = await Promise.all(
      ids.map((artifactId) =>
        this.options.artifacts.resolveActiveArtifactRef(projectId, artifactId),
      ),
    );
    const result = new Map<string, { readonly mediaType: string; readonly sha256: string }>();
    for (const artifact of artifacts) {
      if (!IMAGE_MEDIA_TYPES.has(artifact.mediaType)) {
        throw new ProductionVisualError(
          'VALIDATION_ERROR',
          'Visual reference must be an image Artifact.',
        );
      }
      result.set(artifact.artifactId, { mediaType: artifact.mediaType, sha256: artifact.sha256 });
    }
    return result;
  }

  async #selectors(projectId: string): Promise<{
    readonly referenceArtifacts: readonly unknown[];
    readonly scenes: readonly {
      readonly heading: string;
      readonly order: number;
      readonly scriptSceneId: string;
      readonly version: number;
    }[];
    readonly subjects: readonly {
      readonly displayName: string;
      readonly storyEntityId: string;
      readonly storyEntityVersionId: string;
      readonly subjectKind: 'character' | 'location' | 'prop';
    }[];
    readonly upstream: {
      readonly deliveryBriefReleaseId: string;
      readonly scriptReleaseId: string;
      readonly visualClassificationVersionId: string;
    };
  } | null> {
    try {
      const [scriptCollection, classificationCollection, referenceArtifacts] = await Promise.all([
        this.options.scriptReleases.get({ projectId, scriptReleaseId: null }),
        this.options.visualClassifications.get({ projectId, visualClassificationVersionId: null }),
        this.options.artifacts.listArtifacts(projectId, 'active', 500),
      ]);
      const scriptRelease = scriptCollection.items[0];
      const classification = classificationCollection.items[0];
      if (
        scriptRelease === undefined ||
        classification === undefined ||
        scriptCollection.currentReleaseId !== scriptRelease.scriptReleaseId ||
        classificationCollection.currentVersionId !==
          classification.visualClassificationVersionId ||
        classification.scriptReleaseId !== scriptRelease.scriptReleaseId
      )
        return null;
      const script = await this.#requireScript(projectId, scriptRelease);
      const world = await this.options.worldState.getWorldState({
        branchId: scriptRelease.branchId,
        canonScopeId: scriptRelease.canonScopeId,
        entityIds: [],
        projectId,
        realityFrameId: scriptRelease.realityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: scriptRelease.storyBaselineId,
        worldOrdinal: 0,
      });
      const releasedScenes = new Set(
        scriptRelease.memberVersionRefs
          .filter((item) => item.memberKind === 'scene')
          .map((item) => `${item.memberId}:${item.version}`),
      );
      return {
        referenceArtifacts: referenceArtifacts.filter((item) =>
          IMAGE_MEDIA_TYPES.has(item.mediaType),
        ),
        scenes: script.scenes
          .filter((item) => releasedScenes.has(`${item.scriptSceneId}:${item.version}`))
          .map((item) => ({
            heading: item.heading,
            order: item.order,
            scriptSceneId: item.scriptSceneId,
            version: item.version,
          })),
        subjects: world.entities.flatMap((entity) => {
          const subjectKind = SUBJECT_TYPES[entity.entityTypeId as keyof typeof SUBJECT_TYPES];
          return subjectKind === undefined
            ? []
            : [
                {
                  displayName: entity.displayName,
                  storyEntityId: entity.storyEntityId,
                  storyEntityVersionId: entity.storyEntityVersionId,
                  subjectKind,
                },
              ];
        }),
        upstream: {
          deliveryBriefReleaseId: scriptRelease.deliveryBriefReleaseId,
          scriptReleaseId: scriptRelease.scriptReleaseId,
          visualClassificationVersionId: classification.visualClassificationVersionId,
        },
      };
    } catch {
      return null;
    }
  }

  #once<T>(
    operation: 'publish' | 'revoke' | 'save',
    input: { readonly idempotencyKey: string; readonly projectId: string },
    action: () => Promise<T>,
  ): Promise<T> {
    const key = `${input.projectId}:${operation}:${input.idempotencyKey}`;
    const fingerprint = visualBibleIntentFingerprint(operation, input as never);
    const running = this.#inFlight.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionVisualError(
            'CONFLICT',
            'Idempotency key was used for a different Visual Bible intent.',
          ),
        );
      }
      return running.task as Promise<T>;
    }
    const task = action().finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }
}
