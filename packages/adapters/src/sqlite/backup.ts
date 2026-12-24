import Database from 'better-sqlite3';
import { copyFile, chmod, open, readFile, rename, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
const digest = async (path: string) => createHash('sha256').update(await readFile(path)).digest('hex');
async function sync(path: string) { const file = await open(path, 'r'); try { await file.sync(); } finally { await file.close(); } }
function verify(path: string) {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try { if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('数据库备份完整性检查未通过。'); }
  finally { db.close(); }
}
export async function backupDatabase(source: string, destination: string): Promise<string> {
  // SQLite backup includes committed WAL content; copying only the live main file does not.
  const reserve = await open(destination, 'wx', 0o600); await reserve.close();
  const db = new Database(source, { readonly: true, fileMustExist: true });
  try { await db.backup(destination); } finally { db.close(); }
  await chmod(destination, 0o600); verify(destination); await sync(destination); await sync(dirname(destination));
  return digest(destination);
}
// Caller must hold the instance maintenance/start locks and verify all server processes stopped.
export async function restoreDatabase(source: string, destination: string, expectedHash: string): Promise<void> {
  if (await digest(source) !== expectedHash) throw new Error('数据库备份校验不一致，未恢复任何数据。');
  verify(source);
  const temporary = `${destination}.${randomUUID()}.restore`;
  try {
    await copyFile(source, temporary, constants.COPYFILE_EXCL); await chmod(temporary, 0o600); await sync(temporary);
    await rm(`${destination}-wal`, { force: true }); await rm(`${destination}-shm`, { force: true });
    await rename(temporary, destination); await sync(dirname(destination));
  } finally { await rm(temporary, { force: true }); }
}
