import { randomUUID } from 'node:crypto';

import type {
  DeliveryBriefRelease,
  DeliveryBriefReleaseCollection,
  DialogueFlowSnapshot,
  NarrativeAssessScriptReleaseImpactRequest,
  NarrativeGetDialogueFlowRequest,
  NarrativeGetScriptReleasesRequest,
  NarrativePublishScriptReleaseRequest,
  NarrativeRevokeScriptReleaseRequest,
  ScriptRelease,
  ScriptReleaseCollection,
  ScriptReleaseImpactAssessment,
  StructuredScriptVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import { NarrativeError } from '../domain/narrative';
import {
  assessDeliveryBriefImpact,
  buildScriptReleaseChangeSet,
  buildScriptReleaseDependencies,
  dialogueFlowLock,
  dialogueFlowMemberVersionRefs,
  scriptReleaseIntentFingerprint,
  scriptMemberVersionRefs,
} from '../domain/script-release';
import {
  blockingStructuredScriptReleaseDiagnostics,
  buildDialogueFlowSnapshot,
} from '../domain/structured-script';
import {
  SqliteScriptReleaseRepository,
  type ScriptReleaseMutationIds,
} from '../infrastructure/sqlite-script-release-repository';
import type { NarrativePlotService } from './narrative-plot-service';
import type { NarrativeService } from './narrative-service';
import type { ProjectScopeResolver } from './ports';
import type { StructuredScriptService } from './structured-script-service';

interface DeliveryBriefReader {
  get(input: {
    readonly deliveryBriefReleaseId: string | null;
    readonly projectId: string;
  }): Promise<DeliveryBriefReleaseCollection>;
  getRelease(projectId: string, releaseId: string): Promise<DeliveryBriefRelease>;
}

export class ScriptReleaseService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<unknown> }
  >();

  public constructor(
    private readonly options: {
      readonly deliveryBriefs: DeliveryBriefReader;
      readonly logger: Logger;
      readonly narrative: NarrativeService;
      readonly plots: NarrativePlotService;
      readonly projectScopes: ProjectScopeResolver;
      readonly structuredScripts: StructuredScriptService;
    },
  ) {}

  public publish(input: NarrativePublishScriptReleaseRequest['payload']): Promise<ScriptRelease> {
    return this.#once(
      input.projectId,
      input.idempotencyKey,
      scriptReleaseIntentFingerprint('publish', input),
      async () => {
        const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
        const repository = await SqliteScriptReleaseRepository.open(scope);
        try {
          const replay = repository.replay('publish', input.idempotencyKey, input);
          if (replay !== undefined) return repository.getRelease(replay);
          const currentRelease = await repository.getCurrentRelease();
          const deliveryBrief = await this.#requireCurrentDeliveryBrief(
            input.projectId,
            input.deliveryBriefReleaseId,
          );
          if (!['authorized', 'original'].includes(deliveryBrief.deliveryClassification.rights)) {
            throw new NarrativeError(
              'CONFLICT',
              'Script Release requires original or authorized delivery rights.',
            );
          }
          const script = await this.#requireCurrentScript(
            input.projectId,
            input.structuredScriptVersionId,
          );
          const analysis = await this.options.structuredScripts.analyze({
            projectId: input.projectId,
            structuredScriptVersionId: script.structuredScriptVersionId,
          });
          if (blockingStructuredScriptReleaseDiagnostics(analysis).length > 0) {
            throw new NarrativeError(
              'CONFLICT',
              'Structured Script has unresolved release diagnostics.',
            );
          }
          const currentPlot = await this.options.plots.get({
            plotPlanVersionId: null,
            projectId: input.projectId,
          });
          if (currentPlot.currentVersion?.plotPlanVersionId !== script.plotPlanVersionId) {
            throw new NarrativeError(
              'CONFLICT',
              'Structured Script does not use the current Plot Plan.',
            );
          }
          const overview = await this.options.narrative.getOverview(input.projectId);
          if (
            overview === null ||
            overview.currentStoryBaseline.storyBaselineId !==
              script.storyBaseline.storyBaselineId ||
            overview.targetCanon.canonScopeId !== script.canonScopeId
          ) {
            throw new NarrativeError(
              'CONFLICT',
              'Structured Script does not use the current Story Baseline.',
            );
          }
          const classificationData = await this.options.narrative.getClassificationSnapshotData(
            input.projectId,
          );
          const classification = classificationData.scopes.find(
            (scopeItem) => scopeItem.canonScope.kind === 'target',
          )?.currentClassification;
          if (classification === null || classification === undefined) {
            throw new NarrativeError('CONFLICT', 'Target Narrative Classification is required.');
          }
          const ontology = await this.options.narrative.getOntology(input.projectId);
          if (
            ontology.state !== 'ready' ||
            ontology.release.ontologyReleaseId !== script.storyBaseline.ontologyReleaseId
          ) {
            throw new NarrativeError(
              'CONFLICT',
              'Structured Script Ontology Release is not current.',
            );
          }
          const previousScript =
            currentRelease === null
              ? null
              : await this.#getScriptVersion(
                  input.projectId,
                  currentRelease.structuredScriptVersionId,
                );
          const occurredAt = new Date().toISOString();
          const scriptReleaseId = randomUUID();
          const scriptReleaseChangeSetId = randomUUID();
          const flow = buildDialogueFlowSnapshot({
            script,
            scriptReleaseId,
            scriptSceneId: null,
          });
          const changeSet = buildScriptReleaseChangeSet({
            createdAt: occurredAt,
            fromReleaseId: currentRelease?.scriptReleaseId ?? null,
            previousScript,
            reason: input.reason,
            script,
            scriptReleaseChangeSetId,
            toReleaseId: scriptReleaseId,
          });
          const dependencies = buildScriptReleaseDependencies({
            createdAt: occurredAt,
            deliveryBrief,
            dependencyIds: [
              randomUUID(),
              randomUUID(),
              randomUUID(),
              randomUUID(),
              randomUUID(),
              randomUUID(),
            ],
            narrativeClassificationVersion: classification.version,
            narrativeClassificationVersionId: classification.narrativeClassificationVersionId,
            ontologyReleaseId: ontology.release.ontologyReleaseId,
            plotPlanVersion: currentPlot.currentVersion.version,
            plotPlanVersionId: currentPlot.currentVersion.plotPlanVersionId,
            script,
          });
          const ids: ScriptReleaseMutationIds = {
            auditId: randomUUID(),
            changeItemIds: changeSet.changeItems.map(() => randomUUID()),
            eventId: randomUUID(),
            impactItemIds: [],
            occurredAt,
            scriptReleaseId,
          };
          const result = await repository.publish(
            input,
            {
              branchId: script.branchId,
              canonScopeId: script.canonScopeId,
              changeSet,
              deliveryBriefReleaseId: deliveryBrief.deliveryBriefReleaseId,
              deliveryBriefReleaseSequence: deliveryBrief.releaseSequence,
              dependencies,
              dialogueFlowLock: dialogueFlowLock(flow, script),
              memberVersionRefs: scriptMemberVersionRefs(script),
              narrativeClassificationVersionId: classification.narrativeClassificationVersionId,
              narrativeRealizationId: script.narrativeRealizationId,
              ontologyReleaseId: ontology.release.ontologyReleaseId,
              plotPlanVersionId: script.plotPlanVersionId,
              realityFrameId: script.realityFrameId,
              storyBaselineId: script.storyBaseline.storyBaselineId,
              structuredScriptVersionId: script.structuredScriptVersionId,
            },
            ids,
          );
          this.options.logger.info('narrative.script-released', {
            projectId: input.projectId,
            releaseSequence: result.releaseSequence,
            scriptReleaseId: result.scriptReleaseId,
          });
          return result;
        } finally {
          await repository.close();
        }
      },
    );
  }

  public get(
    input: NarrativeGetScriptReleasesRequest['payload'],
  ): Promise<ScriptReleaseCollection> {
    return this.#withRepository(input.projectId, (repository) => repository.get(input));
  }

  public getDialogueFlow(
    input: NarrativeGetDialogueFlowRequest['payload'],
  ): Promise<DialogueFlowSnapshot> {
    return this.#withRepository(input.projectId, async (repository) => {
      const release = await repository.getRelease(input.scriptReleaseId);
      if (release.dialogueFlowLock == null || release.schemaVersion !== 2) {
        throw new NarrativeError(
          'CONFLICT',
          'Script Release does not lock a Dialogue Flow projection.',
        );
      }
      const script = await this.#getScriptVersion(
        input.projectId,
        release.structuredScriptVersionId,
      );
      const complete = buildDialogueFlowSnapshot({
        script,
        scriptReleaseId: release.scriptReleaseId,
        scriptSceneId: null,
      });
      const memberRefs = dialogueFlowMemberVersionRefs(script);
      if (
        complete.contentHash !== release.dialogueFlowLock.contentHash ||
        JSON.stringify(memberRefs) !== JSON.stringify(release.dialogueFlowLock.memberVersionRefs)
      ) {
        throw new NarrativeError(
          'DEPENDENCY_ERROR',
          'Released Dialogue Flow no longer matches its locked Structured Script.',
        );
      }
      return input.scriptSceneId === null
        ? complete
        : buildDialogueFlowSnapshot({
            script,
            scriptReleaseId: release.scriptReleaseId,
            scriptSceneId: input.scriptSceneId,
          });
    });
  }

  public revoke(input: NarrativeRevokeScriptReleaseRequest['payload']): Promise<ScriptRelease> {
    return this.#once(
      input.projectId,
      input.idempotencyKey,
      scriptReleaseIntentFingerprint('revoke', input),
      async () => {
        const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
        const repository = await SqliteScriptReleaseRepository.open(scope);
        try {
          const replay = repository.replay('revoke', input.idempotencyKey, input);
          if (replay !== undefined) return repository.getRelease(replay);
          const result = await repository.revoke(input, mutationIds());
          this.options.logger.info('narrative.script-release-revoked', {
            projectId: input.projectId,
            scriptReleaseId: result.scriptReleaseId,
          });
          return result;
        } finally {
          await repository.close();
        }
      },
    );
  }

  public assessImpact(
    input: NarrativeAssessScriptReleaseImpactRequest['payload'],
  ): Promise<ScriptReleaseImpactAssessment> {
    return this.#once(
      input.projectId,
      input.idempotencyKey,
      scriptReleaseIntentFingerprint('assess', input),
      async () => {
        const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
        const repository = await SqliteScriptReleaseRepository.open(scope);
        try {
          const replay = repository.replay('assess', input.idempotencyKey, input);
          if (replay !== undefined) return repository.getAssessment(replay);
          const scriptRelease = await repository.getRelease(input.scriptReleaseId);
          const [locked, candidate] = await Promise.all([
            this.options.deliveryBriefs.getRelease(
              input.projectId,
              scriptRelease.deliveryBriefReleaseId,
            ),
            this.options.deliveryBriefs.getRelease(
              input.projectId,
              input.candidateDeliveryBriefReleaseId,
            ),
          ]);
          const assessedAt = new Date().toISOString();
          const assessment = assessDeliveryBriefImpact({
            assessedAt,
            candidate,
            dependencies: scriptRelease.dependencies,
            impactAssessmentId: randomUUID(),
            locked,
            projectId: input.projectId,
            scriptReleaseId: scriptRelease.scriptReleaseId,
          });
          const ids = mutationIds(assessment.items.length);
          const result = await repository.saveAssessment(input, assessment, ids);
          this.options.logger.info('narrative.script-release-impact-assessed', {
            freshness: result.freshness,
            impactAssessmentId: result.impactAssessmentId,
            projectId: input.projectId,
            scriptReleaseId: result.scriptReleaseId,
          });
          return result;
        } finally {
          await repository.close();
        }
      },
    );
  }

  async #requireCurrentDeliveryBrief(projectId: string, releaseId: string) {
    const [release, collection] = await Promise.all([
      this.options.deliveryBriefs.getRelease(projectId, releaseId),
      this.options.deliveryBriefs.get({ deliveryBriefReleaseId: null, projectId }),
    ]);
    if (collection.currentReleaseId !== releaseId || release.lifecycle !== 'released') {
      throw new NarrativeError('CONFLICT', 'Script Release requires the current Delivery Brief.');
    }
    return release;
  }

  async #requireCurrentScript(projectId: string, versionId: string) {
    const script = await this.#getScriptVersion(projectId, versionId);
    const current = await this.options.structuredScripts.get({
      narrativeRealizationId: script.narrativeRealizationId,
      projectId,
      structuredScriptVersionId: null,
    });
    if (current.items[0]?.structuredScriptVersionId !== versionId) {
      throw new NarrativeError(
        'CONFLICT',
        'Script Release requires the current Structured Script.',
      );
    }
    return script;
  }

  async #getScriptVersion(projectId: string, versionId: string): Promise<StructuredScriptVersion> {
    const collection = await this.options.structuredScripts.get({
      narrativeRealizationId: null,
      projectId,
      structuredScriptVersionId: versionId,
    });
    const script = collection.items[0];
    if (script === undefined)
      throw new NarrativeError('NOT_FOUND', 'Structured Script was not found.');
    return script;
  }

  #once<T>(
    projectId: string,
    idempotencyKey: string,
    fingerprint: string,
    execute: () => Promise<T>,
  ): Promise<T> {
    const key = `${projectId}:${idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new NarrativeError(
            'CONFLICT',
            'Idempotency key was used for a different Script Release intent.',
          ),
        );
      }
      return running.task as Promise<T>;
    }
    const task = execute().finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }

  async #withRepository<T>(
    projectId: string,
    use: (repository: SqliteScriptReleaseRepository) => Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteScriptReleaseRepository.open(scope);
    try {
      return await use(repository);
    } finally {
      await repository.close();
    }
  }
}

function mutationIds(impactItemCount = 0): Omit<ScriptReleaseMutationIds, 'scriptReleaseId'> {
  return {
    auditId: randomUUID(),
    changeItemIds: [],
    eventId: randomUUID(),
    impactItemIds: Array.from({ length: impactItemCount }, () => randomUUID()),
    occurredAt: new Date().toISOString(),
  };
}
