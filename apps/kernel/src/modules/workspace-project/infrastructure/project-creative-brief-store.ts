import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  projectCreativeBriefSchema,
  projectCreativeBriefVersionSchema,
  type ProjectCreativeBrief,
  type ProjectCreativeBriefVersion,
  type ProjectSetCreativeBriefRequest,
} from '@narrativeos/contracts';
import { WorkspaceProjectError } from '../domain/project';

export const PROJECT_CREATIVE_BRIEF_MIGRATION_SQL = `
  CREATE TABLE project_creative_brief_versions (
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    revision INTEGER NOT NULL CHECK (revision >= 1),
    content_json TEXT NOT NULL CHECK (json_valid(content_json)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (project_id, revision)
  ) STRICT;
  CREATE TABLE project_creative_brief_commands (
    project_id TEXT NOT NULL REFERENCES project_metadata(project_id),
    idempotency_key TEXT NOT NULL,
    intent_hash TEXT NOT NULL,
    result_json TEXT NOT NULL CHECK (json_valid(result_json)),
    PRIMARY KEY (project_id, idempotency_key)
  ) STRICT;
`;

export function readProjectCreativeBrief(
  database: Database.Database,
  projectId: string,
): ProjectCreativeBriefVersion | undefined {
  const row = database
    .prepare(
      `SELECT content_json, revision, updated_at FROM project_creative_brief_versions WHERE project_id = ? ORDER BY revision DESC LIMIT 1`,
    )
    .get(projectId) as { content_json: string; revision: number; updated_at: string } | undefined;
  return row === undefined
    ? undefined
    : projectCreativeBriefVersionSchema.parse({
        content: JSON.parse(row.content_json),
        revision: row.revision,
        updatedAt: row.updated_at,
      });
}

export function initializeProjectCreativeBrief(
  database: Database.Database,
  projectId: string,
  content: ProjectCreativeBrief | undefined,
  updatedAt: string,
): void {
  if (content === undefined) return;
  database
    .prepare(
      `INSERT INTO project_creative_brief_versions (project_id, revision, content_json, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT (project_id, revision) DO NOTHING`,
    )
    .run(projectId, JSON.stringify(projectCreativeBriefSchema.parse(content)), updatedAt);
}

export function saveProjectCreativeBrief(
  database: Database.Database,
  input: ProjectSetCreativeBriefRequest['payload'],
  updatedAt: string,
): ProjectCreativeBriefVersion {
  const content = projectCreativeBriefSchema.parse(input.content);
  const intentHash = createHash('sha256')
    .update(JSON.stringify({ content, expectedRevision: input.expectedRevision }))
    .digest('hex');
  return database
    .transaction(() => {
      const receipt = database
        .prepare(
          `SELECT intent_hash, result_json FROM project_creative_brief_commands WHERE project_id = ? AND idempotency_key = ?`,
        )
        .get(input.projectId, input.idempotencyKey) as
        { intent_hash: string; result_json: string } | undefined;
      if (receipt !== undefined) {
        if (receipt.intent_hash !== intentHash)
          throw new WorkspaceProjectError('CONFLICT', '此保存请求已用于另一份创作简报。');
        return projectCreativeBriefVersionSchema.parse(JSON.parse(receipt.result_json));
      }
      const current = readProjectCreativeBrief(database, input.projectId);
      if ((current?.revision ?? 0) !== input.expectedRevision) {
        throw new WorkspaceProjectError(
          'CONFLICT',
          '创作简报已在其他窗口修改。请重新打开最新简报后再保存。',
        );
      }
      const result = projectCreativeBriefVersionSchema.parse({
        content,
        revision: input.expectedRevision + 1,
        updatedAt,
      });
      database
        .prepare(
          `INSERT INTO project_creative_brief_versions (project_id, revision, content_json, updated_at) VALUES (?, ?, ?, ?)`,
        )
        .run(input.projectId, result.revision, JSON.stringify(content), updatedAt);
      database
        .prepare(
          `INSERT INTO project_creative_brief_commands (project_id, idempotency_key, intent_hash, result_json) VALUES (?, ?, ?, ?)`,
        )
        .run(input.projectId, input.idempotencyKey, intentHash, JSON.stringify(result));
      return result;
    })
    .immediate();
}
