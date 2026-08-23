import path from 'node:path';

import {
  deliveryBriefReleaseCollectionSchema,
  deliveryBriefReleaseSchema,
  deliveryClassificationVersionSchema,
  type DeliveryBriefRelease,
  type DeliveryBriefReleaseCollection,
  type ProjectGetDeliveryBriefsRequest,
  type ProjectPublishDeliveryBriefRequest,
  type ProjectRevokeDeliveryBriefRequest,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import {
  deliveryBriefIntentFingerprint,
  deliveryBriefManifestHash,
  validateDeliverySpecification,
} from '../domain/delivery-brief-release';
import { CORE_DELIVERY_VOCABULARY_RELEASE_ID, WorkspaceProjectError } from '../domain/project';

interface PublishIds {
  readonly auditId: string;
  readonly deliveryBriefReleaseId: string;
  readonly eventId: string;
  readonly occurredAt: string;
}

interface MutationIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly occurredAt: string;
}

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: 'publish' | 'revoke';
  readonly resultDeliveryBriefReleaseId: string;
}

interface ClassificationRow {
  readonly aspectRatio: string;
  readonly contentFormTermId: string;
  readonly createdAt: string;
  readonly deliveryClassificationVersionId: string;
  readonly language: string;
  readonly primaryPlatform: string;
  readonly privacy: string;
  readonly projectId: string;
  readonly quality: string;
  readonly reason: string;
  readonly rights: string;
  readonly structureKind: 'series' | 'single';
  readonly targetDurationSeconds: number | null;
  readonly targetEpisodeCount: number | null;
  readonly targetEpisodeDurationSeconds: number | null;
  readonly version: number;
  readonly vocabularyReleaseId: string;
}

interface ReleaseRow extends Omit<ClassificationRow, 'createdAt'> {
  readonly approvedAt: string;
  readonly approvedBy: 'user';
  readonly audioCodec: 'aac' | 'pcm';
  readonly audioSampleRateHz: 44_100 | 48_000 | 96_000;
  readonly changeSummary: string;
  readonly channelLayout: 'mono' | 'stereo';
  readonly cloudExecutionRequiresApproval: number;
  readonly colorSpace: 'display-p3' | 'rec709';
  readonly compatibilityDeclaration: string;
  readonly container: 'mov' | 'mp4';
  readonly createdBy: 'user';
  readonly classificationCreatedAt: string;
  readonly createdAt: string;
  readonly currency: string;
  readonly deliveryBriefReleaseId: string;
  readonly frameRateDenominator: number;
  readonly frameRateNumerator: number;
  readonly heightPixels: number;
  readonly lifecycle: 'released' | 'revoked' | 'superseded';
  readonly manifestHash: string;
  readonly maximumCostMinorUnits: number | null;
  readonly releaseSequence: number;
  readonly releasedAt: string;
  readonly releasedBy: 'user';
  readonly revocationReason: string | null;
  readonly revokedAt: string | null;
  readonly revokedBy: 'user' | null;
  readonly supersededAt: string | null;
  readonly supersededByReleaseId: string | null;
  readonly videoCodec: 'h264' | 'hevc' | 'prores';
  readonly widthPixels: number;
}

const RELEASE_SELECTION = `
  release.delivery_brief_release_id AS deliveryBriefReleaseId,
  release.project_id AS projectId, release.release_sequence AS releaseSequence,
  release.lifecycle, release.currency,
  release.maximum_cost_minor_units AS maximumCostMinorUnits,
  release.cloud_execution_requires_approval AS cloudExecutionRequiresApproval,
  release.width_pixels AS widthPixels, release.height_pixels AS heightPixels,
  release.frame_rate_numerator AS frameRateNumerator,
  release.frame_rate_denominator AS frameRateDenominator,
  release.audio_sample_rate_hz AS audioSampleRateHz, release.container,
  release.video_codec AS videoCodec, release.audio_codec AS audioCodec,
  release.color_space AS colorSpace, release.channel_layout AS channelLayout,
  release.manifest_hash AS manifestHash, release.change_summary AS changeSummary,
  release.compatibility_declaration AS compatibilityDeclaration,
  release.created_by AS createdBy, release.approved_by AS approvedBy,
  release.released_by AS releasedBy, release.created_at AS createdAt,
  release.approved_at AS approvedAt, release.released_at AS releasedAt,
  release.superseded_at AS supersededAt,
  release.superseded_by_release_id AS supersededByReleaseId,
  release.revoked_at AS revokedAt, release.revoked_by AS revokedBy,
  release.revocation_reason AS revocationReason,
  classification.delivery_classification_version_id AS deliveryClassificationVersionId,
  classification.version, classification.vocabulary_release_id AS vocabularyReleaseId,
  classification.content_form_term_id AS contentFormTermId,
  classification.primary_platform AS primaryPlatform, classification.language,
  classification.aspect_ratio AS aspectRatio,
  classification.structure_kind AS structureKind,
  classification.target_duration_seconds AS targetDurationSeconds,
  classification.target_episode_count AS targetEpisodeCount,
  classification.target_episode_duration_seconds AS targetEpisodeDurationSeconds,
  classification.quality, classification.privacy, classification.rights,
  classification.reason, classification.created_at AS classificationCreatedAt`;

export class SqliteDeliveryBriefRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteDeliveryBriefRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0013_project_delivery_script_release') === undefined
    ) {
      database.close();
      throw new WorkspaceProjectError('DEPENDENCY_ERROR', 'Delivery Brief storage is unavailable.');
    }
    return new SqliteDeliveryBriefRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public publish(
    input: ProjectPublishDeliveryBriefRequest['payload'],
    ids: PublishIds,
  ): Promise<DeliveryBriefRelease> {
    this.#assertProject(input.projectId);
    const fingerprint = deliveryBriefIntentFingerprint('publish', input);
    try {
      const result = this.#database.transaction(() => {
        const receipt = this.#findReceipt(input.idempotencyKey);
        if (receipt !== undefined) {
          this.#assertReceipt(receipt, 'publish', fingerprint);
          return this.#readRelease(receipt.resultDeliveryBriefReleaseId);
        }
        const classification = this.#readCurrentClassification();
        validateDeliverySpecification(classification.aspectRatio, input.deliverySpecification);
        this.#ensureBinding();
        const current = this.#currentReleaseId();
        if (current !== input.expectedCurrentDeliveryBriefReleaseId) {
          throw new WorkspaceProjectError(
            'CONFLICT',
            'Delivery Brief Release changed concurrently.',
          );
        }
        const releaseSequence = this.#nextSequence();
        const immutableManifest = {
          budget: input.budget,
          changeSummary: input.changeSummary,
          compatibilityDeclaration: input.compatibilityDeclaration,
          createdAt: ids.occurredAt,
          deliveryBriefReleaseId: ids.deliveryBriefReleaseId,
          deliveryClassificationVersionId: classification.deliveryClassificationVersionId,
          deliverySpecification: input.deliverySpecification,
          ownerModule: 'workspace-project',
          policyDecisionSnapshotRefs: [],
          projectId: this.#projectId,
          provenance: 'user-approved',
          releaseSequence,
          schemaVersion: 1,
          upstreamReleaseRefs: [],
        };
        const manifestHash = deliveryBriefManifestHash(immutableManifest);
        const specification = input.deliverySpecification;
        this.#database
          .prepare(
            `INSERT INTO project_delivery_brief_releases (
              delivery_brief_release_id, project_id, release_sequence, schema_version,
              delivery_classification_version_id, lifecycle, currency,
              maximum_cost_minor_units, cloud_execution_requires_approval,
              width_pixels, height_pixels, frame_rate_numerator, frame_rate_denominator,
              audio_sample_rate_hz, container, video_codec, audio_codec, color_space,
              channel_layout, manifest_hash, change_summary, compatibility_declaration,
              provenance, created_by, approved_by, released_by,
              created_at, approved_at, released_at, superseded_at,
              superseded_by_release_id, revoked_at, revoked_by, revocation_reason
            ) VALUES (
              ?, ?, ?, 1, ?, 'released', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              'user-approved', 'user', 'user', 'user', ?, ?, ?, NULL, NULL, NULL, NULL, NULL
            )`,
          )
          .run(
            ids.deliveryBriefReleaseId,
            this.#projectId,
            releaseSequence,
            classification.deliveryClassificationVersionId,
            input.budget.currency,
            input.budget.maximumCostMinorUnits,
            input.budget.cloudExecutionRequiresApproval ? 1 : 0,
            specification.widthPixels,
            specification.heightPixels,
            specification.frameRate.numerator,
            specification.frameRate.denominator,
            specification.audioSampleRateHz,
            specification.container,
            specification.videoCodec,
            specification.audioCodec,
            specification.colorSpace,
            specification.channelLayout,
            manifestHash,
            input.changeSummary,
            input.compatibilityDeclaration,
            ids.occurredAt,
            ids.occurredAt,
            ids.occurredAt,
          );
        if (current !== null) {
          const superseded = this.#database
            .prepare(
              `UPDATE project_delivery_brief_releases
              SET lifecycle = 'superseded', superseded_at = ?, superseded_by_release_id = ?
              WHERE delivery_brief_release_id = ? AND project_id = ? AND lifecycle = 'released'`,
            )
            .run(ids.occurredAt, ids.deliveryBriefReleaseId, current, this.#projectId);
          if (superseded.changes !== 1) {
            throw new WorkspaceProjectError(
              'CONFLICT',
              'Current Delivery Brief is not releasable.',
            );
          }
        }
        const updated = this.#database
          .prepare(
            `UPDATE project_delivery_brief_bindings
            SET current_delivery_brief_release_id = ?
            WHERE project_id = ? AND current_delivery_brief_release_id IS ?`,
          )
          .run(ids.deliveryBriefReleaseId, this.#projectId, current);
        if (updated.changes !== 1) {
          throw new WorkspaceProjectError(
            'CONFLICT',
            'Delivery Brief Release changed concurrently.',
          );
        }
        this.#recordCommand(
          input.idempotencyKey,
          'publish',
          fingerprint,
          ids.deliveryBriefReleaseId,
          ids.occurredAt,
        );
        this.#recordEvent(
          ids,
          ids.deliveryBriefReleaseId,
          'DeliveryBriefReleased',
          JSON.stringify({
            deliveryBriefReleaseId: ids.deliveryBriefReleaseId,
            manifestHash,
            releaseSequence,
          }),
        );
        return this.#readRelease(ids.deliveryBriefReleaseId);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof WorkspaceProjectError) throw error;
      throw new WorkspaceProjectError('INTERNAL_ERROR', 'Delivery Brief publish failed.', false, {
        cause: error,
      });
    }
  }

  public get(
    input: ProjectGetDeliveryBriefsRequest['payload'],
  ): Promise<DeliveryBriefReleaseCollection> {
    this.#assertProject(input.projectId);
    this.#ensureBinding();
    const currentReleaseId = this.#currentReleaseId();
    const items =
      input.deliveryBriefReleaseId === null
        ? (
            this.#database
              .prepare(
                `SELECT release.delivery_brief_release_id AS releaseId
                FROM project_delivery_brief_releases release
                WHERE release.project_id = ?
                ORDER BY release.release_sequence DESC LIMIT 100`,
              )
              .all(this.#projectId) as readonly { readonly releaseId: string }[]
          ).map((row) => this.#readRelease(row.releaseId))
        : [this.#readRelease(input.deliveryBriefReleaseId)];
    return Promise.resolve(
      deliveryBriefReleaseCollectionSchema.parse({
        currentReleaseId,
        items,
        projectId: this.#projectId,
        state: items.length === 0 ? 'empty' : 'ready',
      }),
    );
  }

  public getRelease(releaseId: string): Promise<DeliveryBriefRelease> {
    return Promise.resolve(this.#readRelease(releaseId));
  }

  public revoke(
    input: ProjectRevokeDeliveryBriefRequest['payload'],
    ids: MutationIds,
  ): Promise<DeliveryBriefRelease> {
    this.#assertProject(input.projectId);
    const fingerprint = deliveryBriefIntentFingerprint('revoke', input);
    try {
      const result = this.#database.transaction(() => {
        const receipt = this.#findReceipt(input.idempotencyKey);
        if (receipt !== undefined) {
          this.#assertReceipt(receipt, 'revoke', fingerprint);
          return this.#readRelease(receipt.resultDeliveryBriefReleaseId);
        }
        this.#ensureBinding();
        const current = this.#currentReleaseId();
        if (current !== input.deliveryBriefReleaseId) {
          throw new WorkspaceProjectError(
            'CONFLICT',
            'Only the current released Delivery Brief can be revoked.',
          );
        }
        const revoked = this.#database
          .prepare(
            `UPDATE project_delivery_brief_releases
            SET lifecycle = 'revoked', revoked_at = ?, revoked_by = 'user', revocation_reason = ?
            WHERE delivery_brief_release_id = ? AND project_id = ? AND lifecycle = 'released'`,
          )
          .run(ids.occurredAt, input.reason, input.deliveryBriefReleaseId, this.#projectId);
        if (revoked.changes !== 1) {
          throw new WorkspaceProjectError('CONFLICT', 'Delivery Brief cannot be revoked.');
        }
        this.#database
          .prepare(
            `UPDATE project_delivery_brief_bindings
            SET current_delivery_brief_release_id = NULL
            WHERE project_id = ? AND current_delivery_brief_release_id = ?`,
          )
          .run(this.#projectId, input.deliveryBriefReleaseId);
        this.#recordCommand(
          input.idempotencyKey,
          'revoke',
          fingerprint,
          input.deliveryBriefReleaseId,
          ids.occurredAt,
        );
        this.#recordEvent(
          ids,
          input.deliveryBriefReleaseId,
          'DeliveryBriefRevoked',
          JSON.stringify({ deliveryBriefReleaseId: input.deliveryBriefReleaseId }),
        );
        return this.#readRelease(input.deliveryBriefReleaseId);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof WorkspaceProjectError) throw error;
      throw new WorkspaceProjectError('INTERNAL_ERROR', 'Delivery Brief revoke failed.', false, {
        cause: error,
      });
    }
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.#projectId) {
      throw new WorkspaceProjectError('VALIDATION_ERROR', 'Project scope does not match.');
    }
  }

  #ensureBinding(): void {
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO project_delivery_brief_bindings (
          project_id, current_delivery_brief_release_id
        ) VALUES (?, NULL)`,
      )
      .run(this.#projectId);
  }

  #currentReleaseId(): string | null {
    const row = this.#database
      .prepare(
        `SELECT current_delivery_brief_release_id AS releaseId
        FROM project_delivery_brief_bindings WHERE project_id = ?`,
      )
      .get(this.#projectId) as { readonly releaseId: string | null } | undefined;
    if (row === undefined) {
      throw new WorkspaceProjectError('NOT_FOUND', 'Project Delivery Brief binding was not found.');
    }
    return row.releaseId;
  }

  #nextSequence(): number {
    const row = this.#database
      .prepare(
        `SELECT coalesce(max(release_sequence), 0) + 1 AS nextSequence
        FROM project_delivery_brief_releases WHERE project_id = ?`,
      )
      .get(this.#projectId) as { readonly nextSequence: number };
    return row.nextSequence;
  }

  #readCurrentClassification(): DeliveryBriefRelease['deliveryClassification'] {
    const row = this.#database
      .prepare(
        `SELECT classification.delivery_classification_version_id AS deliveryClassificationVersionId,
          classification.project_id AS projectId, classification.version,
          classification.vocabulary_release_id AS vocabularyReleaseId,
          classification.content_form_term_id AS contentFormTermId,
          classification.primary_platform AS primaryPlatform, classification.language,
          classification.aspect_ratio AS aspectRatio,
          classification.structure_kind AS structureKind,
          classification.target_duration_seconds AS targetDurationSeconds,
          classification.target_episode_count AS targetEpisodeCount,
          classification.target_episode_duration_seconds AS targetEpisodeDurationSeconds,
          classification.quality, classification.privacy, classification.rights,
          classification.reason, classification.created_at AS createdAt
        FROM delivery_classification_bindings binding
        JOIN delivery_classification_versions classification
          ON classification.delivery_classification_version_id =
            binding.current_delivery_classification_version_id
        WHERE binding.project_id = ?`,
      )
      .get(this.#projectId) as ClassificationRow | undefined;
    if (row === undefined) {
      throw new WorkspaceProjectError('NOT_FOUND', 'Delivery Classification was not found.');
    }
    return mapClassification(row);
  }

  #readRelease(releaseId: string): DeliveryBriefRelease {
    const row = this.#database
      .prepare(
        `SELECT ${RELEASE_SELECTION}
        FROM project_delivery_brief_releases release
        JOIN delivery_classification_versions classification
          ON classification.delivery_classification_version_id =
            release.delivery_classification_version_id
        WHERE release.delivery_brief_release_id = ? AND release.project_id = ?`,
      )
      .get(releaseId, this.#projectId) as ReleaseRow | undefined;
    if (row === undefined) {
      throw new WorkspaceProjectError('NOT_FOUND', 'Delivery Brief Release was not found.');
    }
    return deliveryBriefReleaseSchema.parse({
      approvedAt: row.approvedAt,
      approvedBy: row.approvedBy,
      budget: {
        cloudExecutionRequiresApproval: row.cloudExecutionRequiresApproval === 1,
        currency: row.currency,
        maximumCostMinorUnits: row.maximumCostMinorUnits,
      },
      changeSummary: row.changeSummary,
      compatibilityDeclaration: row.compatibilityDeclaration,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      deliveryBriefReleaseId: row.deliveryBriefReleaseId,
      deliveryClassification: mapClassification(row, row.classificationCreatedAt),
      deliverySpecification: {
        audioCodec: row.audioCodec,
        audioSampleRateHz: row.audioSampleRateHz,
        channelLayout: row.channelLayout,
        colorSpace: row.colorSpace,
        container: row.container,
        frameRate: {
          denominator: row.frameRateDenominator,
          numerator: row.frameRateNumerator,
        },
        heightPixels: row.heightPixels,
        videoCodec: row.videoCodec,
        widthPixels: row.widthPixels,
      },
      lifecycle: row.lifecycle,
      manifestHash: row.manifestHash,
      ownerModule: 'workspace-project',
      policyDecisionSnapshotRefs: [],
      projectId: row.projectId,
      provenance: 'user-approved',
      releaseSequence: row.releaseSequence,
      releasedAt: row.releasedAt,
      releasedBy: row.releasedBy,
      revocationReason: row.revocationReason,
      revokedAt: row.revokedAt,
      revokedBy: row.revokedBy,
      schemaVersion: 1,
      supersededAt: row.supersededAt,
      supersededByReleaseId: row.supersededByReleaseId,
      upstreamReleaseRefs: [],
    });
  }

  #findReceipt(idempotencyKey: string): ReceiptRow | undefined {
    return this.#database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_delivery_brief_release_id AS resultDeliveryBriefReleaseId
        FROM project_delivery_brief_commands WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(idempotencyKey, this.#projectId) as ReceiptRow | undefined;
  }

  #assertReceipt(
    receipt: ReceiptRow,
    operation: ReceiptRow['operation'],
    fingerprint: string,
  ): void {
    if (receipt.operation !== operation || receipt.intentFingerprint !== fingerprint) {
      throw new WorkspaceProjectError(
        'CONFLICT',
        'Idempotency key was used for a different Delivery Brief intent.',
      );
    }
  }

  #recordCommand(
    idempotencyKey: string,
    operation: ReceiptRow['operation'],
    fingerprint: string,
    releaseId: string,
    occurredAt: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO project_delivery_brief_commands (
          idempotency_key, operation, intent_fingerprint,
          result_delivery_brief_release_id, project_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, operation, fingerprint, releaseId, this.#projectId, occurredAt);
  }

  #recordEvent(
    ids: MutationIds,
    releaseId: string,
    eventType: 'DeliveryBriefReleased' | 'DeliveryBriefRevoked',
    payloadJson: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO project_delivery_brief_audit_log (
          audit_id, project_id, delivery_brief_release_id, event_type,
          payload_json, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(ids.auditId, this.#projectId, releaseId, eventType, payloadJson, ids.occurredAt);
    this.#database
      .prepare(
        `INSERT INTO project_delivery_brief_outbox (
          event_id, project_id, delivery_brief_release_id, event_type,
          payload_json, occurred_at, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(ids.eventId, this.#projectId, releaseId, eventType, payloadJson, ids.occurredAt);
  }
}

function mapClassification(
  row: ClassificationRow,
  createdAt = row.createdAt,
): DeliveryBriefRelease['deliveryClassification'] {
  const structure =
    row.structureKind === 'single'
      ? { kind: 'single' as const, targetDurationSeconds: row.targetDurationSeconds ?? 0 }
      : {
          kind: 'series' as const,
          targetEpisodeCount: row.targetEpisodeCount ?? 0,
          targetEpisodeDurationSeconds: row.targetEpisodeDurationSeconds ?? 0,
        };
  return deliveryClassificationVersionSchema.parse({
    aspectRatio: row.aspectRatio,
    contentFormTermId: row.contentFormTermId,
    createdAt,
    createdBy: 'user',
    deliveryClassificationVersionId: row.deliveryClassificationVersionId,
    language: row.language,
    primaryPlatform: row.primaryPlatform,
    privacy: row.privacy,
    projectId: row.projectId,
    provenance: 'user-confirmed',
    quality: row.quality,
    reason: row.reason,
    reviewStatus: 'accepted',
    rights: row.rights,
    structure,
    version: row.version,
    vocabularyReleaseId: CORE_DELIVERY_VOCABULARY_RELEASE_ID,
  });
}
