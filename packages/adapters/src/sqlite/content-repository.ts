import type Database from 'better-sqlite3';
import type { ContentRepository } from '@narrativeos/core/ports';
import type { ContentSnapshot, ClaimRecord } from '@narrativeos/contracts/changes';
import { BusinessError } from '@narrativeos/contracts/common';
export function createContentRepository(db: Database.Database): ContentRepository {
  return {
    listRevisions(scopeRef, revision, before, limit) {
      const position = (ref: string) => (db.prepare('SELECT event_id FROM outbox WHERE scope_ref=? AND revision=?').get(scopeRef, ref) as { event_id: number } | undefined)?.event_id;
      const upper = position(revision); const cursor = before ? position(before) : undefined;
      if (upper === undefined || (before && (cursor === undefined || cursor > upper))) throw new BusinessError({ code: 'NOT_FOUND', message: '未找到这个范围内的版本或游标。', retryable: false });
      const rows = db.prepare(`SELECT r.revision,r.client_id,r.created_at,r.snapshot_json FROM revisions r
        JOIN outbox e ON e.revision=r.revision WHERE e.scope_ref=? AND e.event_id<=? AND e.event_id<?
        ORDER BY e.event_id DESC LIMIT ?`).all(scopeRef, upper, cursor ?? upper + 1, limit) as { revision: string; client_id: string; created_at: string; snapshot_json: string }[];
      return rows.map(row => { const metadata = JSON.parse(row.snapshot_json); return { revision: row.revision, parentRevision: metadata.parentRevision ?? null,
        summary: metadata.summary ?? '创建作品', ...(metadata.restoredFrom ? { restoredFrom: metadata.restoredFrom } : {}), clientId: row.client_id, createdAt: row.created_at }; });
    },
    isInitialRevision(scopeRef, revision) {
      return !!db.prepare("SELECT 1 FROM outbox WHERE scope_ref=? AND revision=? AND event_type='project.created'").get(scopeRef, revision);
    },
    initialize(snapshot) {
      db.prepare('INSERT INTO content_snapshots(revision,scope_ref,snapshot_json) VALUES(?,?,?)').run(snapshot.revision, snapshot.scopeRef, JSON.stringify(snapshot));
    },
    read(scopeRef, revision) {
      const row = db.prepare('SELECT snapshot_json FROM content_snapshots WHERE scope_ref=? AND revision=?').get(scopeRef, revision) as { snapshot_json: string } | undefined;
      return row ? JSON.parse(row.snapshot_json) as ContentSnapshot : undefined;
    },
    save({ snapshot, expectedRevision, projectRef, branchRef, clientId, createdAt, summary, restoredFrom }) {
      const updated = db.prepare('UPDATE branches SET revision=? WHERE branch_ref=? AND scope_ref=? AND revision=?').run(snapshot.revision, branchRef, snapshot.scopeRef, expectedRevision);
      if (updated.changes !== 1) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '此分支已更新，请重新读取。', retryable: false });
      const json = JSON.stringify(snapshot);
      db.prepare('INSERT INTO revisions(revision,branch_ref,client_id,created_at,snapshot_json) VALUES(?,?,?,?,?)').run(snapshot.revision, branchRef, clientId, createdAt, JSON.stringify({ summary, parentRevision: expectedRevision, ...(restoredFrom ? { restoredFrom } : {}) }));
      db.prepare('INSERT INTO content_snapshots(revision,scope_ref,snapshot_json) VALUES(?,?,?)').run(snapshot.revision, snapshot.scopeRef, json);
      db.prepare('DELETE FROM current_claims WHERE scope_ref=?').run(snapshot.scopeRef);
      const insert = db.prepare('INSERT INTO current_claims(scope_ref,claim_ref,subject_ref,predicate,object_ref,record_json) VALUES(?,?,?,?,?,?)');
      for (const record of snapshot.claims) insert.run(snapshot.scopeRef, record.claimRef, record.claim.subjectRef, record.claim.predicate, record.claim.object.kind === 'reference' ? record.claim.object.entityRef : null, JSON.stringify(record));
      db.prepare('INSERT INTO outbox(project_ref,scope_ref,revision,event_type,payload_json,created_at) VALUES(?,?,?,?,?,?)').run(projectRef, snapshot.scopeRef, snapshot.revision, 'content.committed', JSON.stringify({ summary, ...(restoredFrom ? { restoredFrom } : {}) }), createdAt);
    },
    adjacent(scopeRef, entityRef) {
      return (db.prepare('SELECT record_json FROM current_claims WHERE scope_ref=? AND (subject_ref=? OR object_ref=?)').all(scopeRef, entityRef, entityRef) as { record_json: string }[]).map(row => JSON.parse(row.record_json) as ClaimRecord);
    },
  };
}
