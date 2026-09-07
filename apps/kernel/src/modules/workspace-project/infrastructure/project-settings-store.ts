import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  deliveryClassificationSelectionSchema,
  projectCreativeBriefSchema,
  projectDetailsSchema,
  projectUpdateSettingsRequestSchema,
  projectUpdateSettingsResultSchema,
  type ProjectDetails,
  type ProjectUpdateSettingsRequest,
  type ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import { WorkspaceProjectError } from '../domain/project';
import { saveProjectCreativeBrief } from './project-creative-brief-store';

export const PROJECT_SETTINGS_MIGRATION_SQL = `
 CREATE TABLE project_settings_versions (
   project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
   revision INTEGER NOT NULL CHECK(revision >= 1),
   idempotency_key TEXT NOT NULL,
   intent_hash TEXT NOT NULL,
   result_json TEXT NOT NULL CHECK(json_valid(result_json)),
   PRIMARY KEY(project_id,revision), UNIQUE(project_id,idempotency_key)
 ) STRICT;
`;
export function readProjectSettingsHead(
  db: Database.Database,
  projectId: string,
): ProjectUpdateSettingsResult | undefined {
  const row = db
    .prepare(
      'SELECT result_json FROM project_settings_versions WHERE project_id=? ORDER BY revision DESC LIMIT 1',
    )
    .get(projectId) as { result_json: string } | undefined;
  return row === undefined
    ? undefined
    : projectUpdateSettingsResultSchema.parse(JSON.parse(row.result_json));
}
export function saveProjectSettings(
  db: Database.Database,
  raw: ProjectUpdateSettingsRequest['payload'],
  now: string,
  read: () => ProjectDetails,
): ProjectUpdateSettingsResult {
  const input = projectUpdateSettingsRequestSchema.shape.payload.parse(raw);
  const { idempotencyKey, ...intent } = input;
  const hash = createHash('sha256').update(JSON.stringify(intent)).digest('hex');
  return db
    .transaction(() => {
      const receipt = db
        .prepare(
          'SELECT intent_hash,result_json FROM project_settings_versions WHERE project_id=? AND idempotency_key=?',
        )
        .get(input.projectId, idempotencyKey) as
        { intent_hash: string; result_json: string } | undefined;
      if (receipt) {
        if (receipt.intent_hash !== hash)
          throw new WorkspaceProjectError('CONFLICT', '此请求已用于另一项项目修改。');
        return projectUpdateSettingsResultSchema.parse(JSON.parse(receipt.result_json));
      }
      const current = read();
      const revision = readProjectSettingsHead(db, input.projectId)?.revision ?? 0;
      if (
        revision !== input.expectedRevision ||
        (current.creativeBrief?.revision ?? 0) !== input.expectedCreativeBriefRevision ||
        current.deliveryClassification.deliveryClassificationVersionId !==
          input.expectedDeliveryClassificationVersionId
      )
        throw new WorkspaceProjectError(
          'CONFLICT',
          '项目资料已被修改。请读取最新资料、核对后再保存。',
        );
      const patch = input.patch;
      const selection = deliveryClassificationSelectionSchema.parse(
        Object.fromEntries(
          Object.keys(deliveryClassificationSelectionSchema.shape).map((key) => [
            key,
            current.deliveryClassification[key as keyof typeof current.deliveryClassification],
          ]),
        ),
      );
      let nextDelivery = current.deliveryClassification;
      if (patch.deliveryClassification) {
        const delta = patch.deliveryClassification;
        const requestedKind =
          delta.structure !== undefined && 'kind' in delta.structure
            ? delta.structure.kind
            : undefined;
        const structure =
          delta.structure === undefined
            ? selection.structure
            : requestedKind !== undefined && requestedKind !== selection.structure.kind
              ? delta.structure
              : { ...selection.structure, ...delta.structure };
        const parsed = deliveryClassificationSelectionSchema.safeParse({
          ...selection,
          ...delta,
          structure,
        });
        if (!parsed.success)
          throw new WorkspaceProjectError(
            'VALIDATION_ERROR',
            '项目规格无效；切换单部或系列时，请同时提供对应的时长或集数。',
          );
        if (JSON.stringify(parsed.data) !== JSON.stringify(selection)) {
          const d = parsed.data;
          const id = randomUUID();
          nextDelivery = {
            ...current.deliveryClassification,
            ...d,
            deliveryClassificationVersionId: id,
            version: current.deliveryClassification.version + 1,
            createdAt: now,
            reason: '用户修改项目基础信息',
          };
          db.prepare(
            `INSERT INTO delivery_classification_versions (
     delivery_classification_version_id,project_id,version,vocabulary_release_id,content_form_term_id,primary_platform,language,aspect_ratio,structure_kind,target_duration_seconds,target_episode_count,target_episode_duration_seconds,quality,privacy,rights,provenance,review_status,reason,created_by,created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'user-confirmed','accepted',?,'user',?)`,
          ).run(
            id,
            input.projectId,
            nextDelivery.version,
            nextDelivery.vocabularyReleaseId,
            d.contentFormTermId,
            d.primaryPlatform,
            d.language,
            d.aspectRatio,
            d.structure.kind,
            d.structure.kind === 'single' ? d.structure.targetDurationSeconds : null,
            d.structure.kind === 'series' ? d.structure.targetEpisodeCount : null,
            d.structure.kind === 'series' ? d.structure.targetEpisodeDurationSeconds : null,
            d.quality,
            d.privacy,
            d.rights,
            nextDelivery.reason,
            now,
          );
          db.prepare(
            'UPDATE delivery_classification_bindings SET current_delivery_classification_version_id=? WHERE project_id=?',
          ).run(id, input.projectId);
          const payload = JSON.stringify({
            deliveryClassificationVersionId: id,
            previousVersionId: current.deliveryClassification.deliveryClassificationVersionId,
          });
          db.prepare(
            "INSERT INTO delivery_classification_audit_log VALUES (?,?,?,'DeliveryClassificationCreated',?,?)",
          ).run(randomUUID(), input.projectId, id, now, payload);
          db.prepare(
            "INSERT INTO delivery_classification_outbox VALUES (?,?,?,'DeliveryClassificationCreated',?,?,NULL)",
          ).run(randomUUID(), input.projectId, id, now, payload);
        }
      }
      const creativeBrief =
        patch.creativeBrief === undefined
          ? current.creativeBrief
          : saveProjectCreativeBrief(
              db,
              {
                projectId: input.projectId,
                idempotencyKey: randomUUID(),
                expectedRevision: input.expectedCreativeBriefRevision,
                content: projectCreativeBriefSchema.parse({
                  ...current.creativeBrief?.content,
                  ...patch.creativeBrief,
                }),
              },
              now,
            );
      const result = projectUpdateSettingsResultSchema.parse({
        revision: revision + 1,
        project: projectDetailsSchema.parse({
          ...current,
          name: patch.name ?? current.name,
          deliveryClassification: nextDelivery,
          structure: nextDelivery.structure,
          creativeBrief,
        }),
        notice:
          nextDelivery.deliveryClassificationVersionId !==
          current.deliveryClassification.deliveryClassificationVersionId
            ? '项目规格已更新。已有故事、剧本和发布版本保持原样；后续创作使用新规格，已有内容需要另行核对或调整。'
            : '项目资料已更新，已有故事和剧本保持原样。',
      });
      db.prepare('INSERT INTO project_settings_versions VALUES (?,?,?,?,?)').run(
        input.projectId,
        result.revision,
        idempotencyKey,
        hash,
        JSON.stringify(result),
      );
      return result;
    })
    .immediate();
}
