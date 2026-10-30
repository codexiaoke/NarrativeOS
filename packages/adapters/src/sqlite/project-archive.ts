import { RecycleStateSchema, type RecycleState } from '@narrativeos/contracts/recycle';
import { StyleLibraryStateSchema, type StyleLibraryState } from '@narrativeos/contracts/styles';
import { GlobalWorkflowStateSchema } from '@narrativeos/contracts/production/workflows';
import { CreativeReviewStateSchema } from '@narrativeos/contracts/reviews';
import Database from 'better-sqlite3';
import { ContentSnapshotSchema } from '@narrativeos/contracts/changes';
import { MediaStateSchema } from '@narrativeos/contracts/media';
import { StudioStateSchema } from '@narrativeos/contracts/studio';
import { ProductionStateSchema, type ProductionState } from '@narrativeos/contracts/production';
import { Value } from '@narrativeos/contracts/common';
import { LibraryStateSchema } from '@narrativeos/contracts/library/semantics';
import { ProjectCoverStateSchema, type ProjectCoverState } from '@narrativeos/contracts/projects';

const tables = ['projects', 'branches', 'revisions', 'content_snapshots', 'current_claims', 'decision_records', 'media_states', 'studio_states', 'production_states', 'library_states', 'creative_review_states', 'operations', 'outbox', 'recycle_states'] as const;
const terminal = new Set(['succeeded', 'failed', 'cancelled']);
type Row = Record<string, string | number | null>;
function open(path: string) { const db = new Database(path, { readonly: true, fileMustExist: true }); db.pragma('trusted_schema = OFF'); return db; }
function checkDatabase(db: Database.Database) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type IN ('trigger','view') OR sql LIKE '%VIRTUAL TABLE%'").get()) throw new Error('作品包包含不支持的数据库结构。');
  if (db.pragma('integrity_check', { simple: true }) !== 'ok' || (db.pragma('foreign_key_check') as unknown[]).length) throw new Error('作品包数据库不完整。');
  for (const row of db.prepare('SELECT project_ref, cover_state_json FROM projects WHERE cover_state_json IS NOT NULL').all() as { project_ref: string; cover_state_json: string }[]) {
    const state: unknown = JSON.parse(row.cover_state_json);
    if (!Value.Check(ProjectCoverStateSchema, state) || state.projectRef !== row.project_ref) throw new Error('作品包中的封面数据不符合当前契约。');
  }
  for (const [table, schema, column] of [
    ['content_snapshots', ContentSnapshotSchema, 'snapshot_json'], ['media_states', MediaStateSchema, 'state_json'],
    ['studio_states', StudioStateSchema, 'state_json'], ['production_states', ProductionStateSchema, 'state_json'],
    ['recycle_states', RecycleStateSchema, 'state_json'],
    ['library_states', LibraryStateSchema, 'state_json'],
    ['creative_review_states', CreativeReviewStateSchema, 'state_json'],
    ['style_library', StyleLibraryStateSchema, 'state_json'],
    ['global_workflow_library', GlobalWorkflowStateSchema, 'state_json'],
  ] as const) for (const row of db.prepare(`SELECT ${column} AS value FROM ${table}`).all() as { value: string }[]) {
    if (!Value.Check(schema, JSON.parse(row.value))) throw new Error(`作品包中的 ${table} 数据不符合当前契约。`);
  }
}
export function archiveDatabaseInfo(path: string) {
  const db = open(path);
  try {
    checkDatabase(db);
    const projects = db.prepare('SELECT project_ref AS projectRef,name FROM projects ORDER BY project_ref').all() as { projectRef: string; name: string }[];
    const hashes = new Set<string>(); let activeTasks = 0;
    const collect = (file: { sha256: string } | undefined) => { if (file) hashes.add(file.sha256); };
    for (const row of db.prepare('SELECT cover_state_json FROM projects WHERE cover_state_json IS NOT NULL').all() as { cover_state_json: string }[]) {
      collect((JSON.parse(row.cover_state_json) as ProjectCoverState).cover ?? undefined);
    }
    for (const row of db.prepare('SELECT state_json FROM style_library').all() as { state_json: string }[]) {
      for (const style of (JSON.parse(row.state_json) as StyleLibraryState).styles) collect(style.cover);
    }
    for (const row of db.prepare('SELECT snapshot_json FROM content_snapshots').all() as { snapshot_json: string }[]) {
      const snapshot = JSON.parse(row.snapshot_json) as import('@narrativeos/contracts/changes').ContentSnapshot;
      for (const entity of snapshot.entities) if (entity.payload.entityType === 'DevelopmentProposal') collect(entity.payload.data.styleSelection?.style.cover);
    }
    for (const table of ['media_states' , 'studio_states', 'production_states']) for (const row of db.prepare(`SELECT state_json FROM ${table}`).all() as { state_json: string }[]) {
      const state = JSON.parse(row.state_json);
      if (table === 'production_states') {
        const production = state as ProductionState;
        // Only declared media fields refer to local files. Arbitrary workflow
        // input/metadata JSON must not be interpreted as archive dependencies.
        for (const file of production.referenceMedia ?? []) collect(file);
        for (const plan of production.plans) { plan.references.forEach(collect); plan.mediaReferences?.forEach(collect); }
        for (const job of production.jobs) { collect(job.output); job.outputArtifacts?.forEach(collect); }
        for (const film of production.filmExports ?? []) {
          collect(film.artifact); film.spec.audioFiles.forEach(collect);
          for (const entry of film.spec.entries) if (entry.kind === 'video') collect(entry);
        }
        activeTasks += production.jobs.filter(job => !terminal.has(job.status)).length;
        activeTasks += (production.filmExports ?? []).filter(job => !terminal.has(job.status)).length;
      } else (state.assets as { sha256: string }[]).forEach(collect);
    }
    for (const row of db.prepare('SELECT state_json FROM recycle_states').all() as { state_json: string }[]) {
      for (const entry of (JSON.parse(row.state_json) as RecycleState).entries) {
        for (const state of [entry.body.media, entry.body.studio]) state?.assets.forEach(collect);
        entry.body.styles?.styles.forEach(style => collect(style.cover));
        const state = entry.body.production;
        state?.referenceMedia?.forEach(collect);
        for (const plan of state?.plans ?? []) { plan.references.forEach(collect); plan.mediaReferences?.forEach(collect); }
        for (const job of state?.jobs ?? []) { collect(job.output); job.outputArtifacts?.forEach(collect); }
        for (const film of state?.filmExports ?? []) { collect(film.artifact); film.spec.audioFiles.forEach(collect); for (const item of film.spec.entries) if (item.kind === 'video') collect(item); }
      }
    }
    return { projects, hashes, activeTasks };
  } finally { db.close(); }
}
// Operates only on the private SQLite backup, never on the user's live database.
export function selectArchiveProject(path: string, projectRef: string) {
  const db = new Database(path);
  try {
    if (!db.prepare('SELECT 1 FROM projects WHERE project_ref=?').get(projectRef)) throw new Error('没有找到要导出的作品。');
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      for (const table of ['decision_records','current_claims','content_snapshots','media_states','studio_states','production_states','library_states', 'creative_review_states','operations','outbox','recycle_states']) db.prepare(`DELETE FROM ${table} WHERE scope_ref NOT IN (SELECT scope_ref FROM branches WHERE project_ref=?)`).run(projectRef);
      db.prepare('DELETE FROM revisions WHERE branch_ref NOT IN (SELECT branch_ref FROM branches WHERE project_ref=?)').run(projectRef);
      db.prepare('DELETE FROM branches WHERE project_ref<>?').run(projectRef);
      db.prepare('DELETE FROM projects WHERE project_ref<>?').run(projectRef);
      // Used global workflow versions are frozen in this project's production state.
      // Instance defaults and unrelated shared entries are not part of a project export.
      db.prepare('DELETE FROM global_workflow_library').run();
      db.prepare('DELETE FROM style_library').run();
      db.prepare('DELETE FROM autodl_creation_requests').run();
      // Instance operations are deliberately not portable.
      db.prepare("DELETE FROM operations WHERE scope_ref='instance'").run();
    }).immediate();
    // Remove deleted pages: a portable package must not retain other projects' text.
    db.exec('VACUUM');
    checkDatabase(db);
  } finally { db.close(); }
}
// Caller holds the instance locks and has already verified/copied immutable files.
export function assertArchiveDatabaseCompatibility(sourcePath: string, targetPath: string) {
  const source = open(sourcePath), target = open(targetPath);
  try { checkDatabase(source); checkDatabase(target); compare(source, target); } finally { source.close(); target.close(); }
}
function compare(source: Database.Database, target: Database.Database) {
  const structure = (db: Database.Database) => db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
  if (JSON.stringify(structure(source)) !== JSON.stringify(structure(target))) throw new Error('备份数据库结构与当前实例版本不一致。');
  for (const table of [...tables, 'schema_migrations']) {
    const a = source.prepare('SELECT sql FROM sqlite_master WHERE type=\'table\' AND name=?').pluck().get(table);
    const b = target.prepare('SELECT sql FROM sqlite_master WHERE type=\'table\' AND name=?').pluck().get(table);
    if (!a || a !== b) throw new Error('作品包数据库版本不同，请先使用匹配版本升级目标实例。');
  }
  if (JSON.stringify(source.prepare('SELECT * FROM schema_migrations ORDER BY name').all()) !== JSON.stringify(target.prepare('SELECT * FROM schema_migrations ORDER BY name').all())) throw new Error('作品包迁移版本不一致。');
}
export function importArchiveProject(sourcePath: string, targetPath: string) {
  const source = open(sourcePath), target = new Database(targetPath);
  try {
    checkDatabase(source); checkDatabase(target);
    compare(source, target);
    const projects = source.prepare('SELECT project_ref FROM projects').all() as { project_ref: string }[];
    if (projects.length !== 1) throw new Error('作品包必须只包含一部作品。');
    if (target.prepare('SELECT 1 FROM projects WHERE project_ref=?').get(projects[0]!.project_ref)) throw new Error('目标实例已有同一作品，未覆盖；请使用版本恢复或完整实例恢复。');
    // Fixed shared IP links require the exact source version in the target instance.
    for (const row of source.prepare('SELECT snapshot_json FROM content_snapshots').all() as { snapshot_json: string }[]) {
      const snapshot = JSON.parse(row.snapshot_json);
      for (const entity of snapshot.entities) {
        const shared = entity.payload.entityType === 'IPBible' && entity.payload.data.sharedBible;
        if (shared && !source.prepare('SELECT 1 FROM content_snapshots WHERE scope_ref=? AND revision=?').get(shared.scopeRef, shared.revision) && !target.prepare('SELECT 1 FROM content_snapshots WHERE scope_ref=? AND revision=?').get(shared.scopeRef, shared.revision)) throw new Error('作品引用了另一作品的固定 IP 版本，请先导入该来源作品。');
      }
    }
    target.pragma('foreign_keys = ON');
    target.transaction(() => {
      for (const table of tables) {
        const columns = (target.pragma(`table_info(${table})`) as { name: string }[]).map(row => row.name).filter(name => !(table === 'outbox' && name === 'event_id'));
        const insert = target.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`);
        for (const row of source.prepare(`SELECT ${columns.join(',')} FROM ${table}${table === 'outbox' ? ' ORDER BY event_id' : ''}`).all() as Row[]) insert.run(...columns.map(name => row[name]!));
      }
      if ((target.pragma('foreign_key_check') as unknown[]).length) throw new Error('作品包关联检查未通过，未导入。');
    }).immediate();
    return { projectRef: projects[0]!.project_ref };
  } finally { source.close(); target.close(); }
}
