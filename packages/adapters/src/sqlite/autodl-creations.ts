import type Database from 'better-sqlite3';
import { Value } from '@narrativeos/contracts/common';
import { AutoDLCreateRecordSchema, type AutoDLCreateRecord } from '@narrativeos/contracts/configuration/autodl';
import type { AutoDLCreationRepository } from '@narrativeos/core/ports';
export function createAutoDLCreationRepository(db: Database.Database): AutoDLCreationRepository {
  const decode = (row: unknown): AutoDLCreateRecord | undefined => {
    if (!row) return undefined;
    const value: unknown = JSON.parse((row as { state_json: string }).state_json);
    if (!Value.Check(AutoDLCreateRecordSchema, value)) throw new Error('AutoDL 创建记录格式无效。');
    return value;
  };
  return {
    read: ref => decode(db.prepare('SELECT state_json FROM autodl_creation_requests WHERE request_ref = ?').get(ref)),
    find: (clientId, key) => decode(db.prepare('SELECT state_json FROM autodl_creation_requests WHERE client_id = ? AND idempotency_key = ?').get(clientId, key)),
    list: () => db.prepare('SELECT state_json FROM autodl_creation_requests ORDER BY requested_at DESC, request_ref').all().map(row => decode(row)!),
    save(record) {
      if (!Value.Check(AutoDLCreateRecordSchema, record)) throw new Error('AutoDL 创建记录格式无效。');
      db.prepare(`INSERT INTO autodl_creation_requests VALUES (?, ?, ?, ?, ?) ON CONFLICT(request_ref) DO UPDATE SET state_json = excluded.state_json`)
        .run(record.requestRef, record.clientId, record.idempotencyKey, record.requestedAt, JSON.stringify(record));
    },
  };
}
