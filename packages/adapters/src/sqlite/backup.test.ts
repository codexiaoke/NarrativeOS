import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtemp, rm, readFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { backupDatabase, restoreDatabase } from './backup.js';
test('一致备份包含 WAL 已提交数据；恢复前校验，损坏备份不改现有库', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'narrativeos-backup-'));
  const source = join(dir, 'source.sqlite'), backup = join(dir, 'backup.sqlite');
  try {
    const db = new Database(source); db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE scenes (body TEXT); INSERT INTO scenes VALUES (\'原来的场次\')');
    const hash = await backupDatabase(source, backup);
    db.exec('UPDATE scenes SET body = \'修改后的场次\''); db.close();
    await restoreDatabase(backup, source, hash);
    const restored = new Database(source); assert.equal(restored.prepare('SELECT body FROM scenes').pluck().get(), '原来的场次'); restored.close();
    const original = await readFile(source); await appendFile(backup, 'corrupt');
    await assert.rejects(restoreDatabase(backup, source, hash), /校验不一致/);
    assert.deepEqual(await readFile(source), original);
    await assert.rejects(backupDatabase(source, backup), /EEXIST/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
