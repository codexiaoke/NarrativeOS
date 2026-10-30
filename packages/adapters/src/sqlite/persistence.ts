import type { RecycleState } from '@narrativeos/contracts/recycle';
import type { StyleLibraryState } from '@narrativeos/contracts/styles';
import type { CreativeReviewState } from '@narrativeos/contracts/reviews';
import { createContentRepository } from './content-repository.js';
import { createAutoDLCreationRepository } from './autodl-creations.js';
import Database from 'better-sqlite3';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Persistence, UnitOfWork, OperationRecord, ProjectRepository, StoredDecision } from '@narrativeos/core/ports';
import type { Project, ProjectOpen, ProjectCoverState } from '@narrativeos/contracts/projects';
import type { MediaState } from '@narrativeos/contracts/media';
import type { StudioState } from '@narrativeos/contracts/studio';
import type { GlobalWorkflowState } from '@narrativeos/contracts/production/workflows';
import type { ProductionState } from '@narrativeos/contracts/production';
import type { LibraryState } from '@narrativeos/contracts/library/semantics';
import { BusinessError } from '@narrativeos/contracts/common';

export function createSqlitePersistence(options: { databasePath: string; migrationsDirectory: string }): Persistence {
  if (options.databasePath !== ':memory:') mkdirSync(dirname(options.databasePath), { recursive: true, mode: 0o700 });
  const db = new Database(options.databasePath);
  try {
    db.pragma('foreign_keys = ON');
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    migrate(db, options.migrationsDirectory);
  } catch (error) { db.close(); throw error; }
  const projects: ProjectRepository = {
    listScopes({ allowedProjectRefs, includeDeleted }) {
      if (allowedProjectRefs?.length === 0) return [];
      const rows = db.prepare(`SELECT p.project_ref AS projectRef, p.name, p.created_at AS createdAt, b.scope_ref AS scopeRef, b.branch_ref AS branchRef, b.revision
        FROM projects p JOIN branches b ON b.project_ref=p.project_ref WHERE ${includeDeleted ? '1=1' : 'p.deleted_at IS NULL'} ${allowedProjectRefs ? `AND p.project_ref IN (${allowedProjectRefs.map(() => '?').join(',')})` : ''} ORDER BY b.scope_ref`)
        .all(...(allowedProjectRefs ?? [])) as (Project & ProjectOpen['scope'])[];
      return rows.map(row => ({ project: withCover({ projectRef: row.projectRef, name: row.name, createdAt: row.createdAt }), scope: { projectRef: row.projectRef, scopeRef: row.scopeRef, branchRef: row.branchRef, revision: row.revision } }));
    },
    list({ after, limit, allowedProjectRefs }) {
      if (allowedProjectRefs?.length === 0) return [];
      const clauses: string[] = ['deleted_at IS NULL']; const parameters: (string | number)[] = [];
      if (after !== undefined) { clauses.push('project_ref > ?'); parameters.push(after); }
      if (allowedProjectRefs !== null) {
        clauses.push(`project_ref IN (${allowedProjectRefs.map(() => '?').join(',')})`);
        parameters.push(...allowedProjectRefs);
      }
      parameters.push(limit);
      return (db.prepare(`SELECT project_ref AS projectRef, name, created_at AS createdAt FROM projects
        ${clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''} ORDER BY project_ref LIMIT ?`).all(...parameters) as Project[]).map(withCover);
    },
    open(projectRef, branchRef, includeDeleted) {
      const project = db.prepare('SELECT project_ref AS projectRef, name, created_at AS createdAt FROM projects WHERE project_ref = ? AND (? OR deleted_at IS NULL)').get(projectRef, includeDeleted ? 1 : 0) as Project | undefined;
      if (!project) return undefined;
      const scope = db.prepare(`SELECT scope_ref AS scopeRef, project_ref AS projectRef, branch_ref AS branchRef, revision
        FROM branches WHERE project_ref = ? AND ${branchRef ? 'branch_ref = ?' : 'is_default = 1'}`)
        .get(...(branchRef ? [projectRef, branchRef] : [projectRef])) as ProjectOpen['scope'] | undefined;
      return scope ? { project: withCover(project), scope } : undefined;
    },
    openScope(scopeRef, includeDeleted) {
      const row = db.prepare('SELECT project_ref, branch_ref FROM branches WHERE scope_ref=?').get(scopeRef) as { project_ref: string; branch_ref: string } | undefined;
      return row ? projects.open(row.project_ref, row.branch_ref, includeDeleted) : undefined;
    },
    create({ project, scope }) {
      db.prepare('INSERT INTO projects(project_ref,name,created_at) VALUES (?,?,?)').run(project.projectRef, project.name, project.createdAt);
      db.prepare('INSERT INTO branches(branch_ref,project_ref,scope_ref,revision) VALUES (?,?,?,?)')
        .run(scope.branchRef, scope.projectRef, scope.scopeRef, scope.revision);
    },
    deletion(projectRef) { return (db.prepare('SELECT deleted_at FROM projects WHERE project_ref=?').get(projectRef) as { deleted_at: string | null } | undefined)?.deleted_at ?? undefined; },
    setDeleted(projectRef, deletedAt) { if (db.prepare('UPDATE projects SET deleted_at=? WHERE project_ref=?').run(deletedAt, projectRef).changes !== 1) throw new Error('Missing project.'); },
    readCover(projectRef) {
      const row = db.prepare('SELECT cover_state_json FROM projects WHERE project_ref=?').get(projectRef) as { cover_state_json: string | null } | undefined;
      return row?.cover_state_json ? JSON.parse(row.cover_state_json) as ProjectCoverState : undefined;
    },
    saveCover(state, expectedRevision) {
      const result = db.prepare(`UPDATE projects SET cover_state_json=? WHERE project_ref=?
        AND COALESCE(json_extract(cover_state_json, '$.revision'), 'cover:empty')=?`)
        .run(JSON.stringify(state), state.projectRef, expectedRevision);
      if (result.changes !== 1) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '作品封面已更新，请重新读取。', retryable: false });
    },
  };
  function withCover(project: Project): Project {
    const cover = projects.readCover(project.projectRef)?.cover;
    return cover ? { ...project, cover } : project;
  }
  const tx: UnitOfWork = {
    projects,
    recycle: {
      read(scopeRef) { const row = db.prepare('SELECT state_json FROM recycle_states WHERE scope_ref=?').get(scopeRef) as { state_json: string } | undefined; return row ? JSON.parse(row.state_json) as RecycleState : undefined; },
      list() { return (db.prepare('SELECT state_json FROM recycle_states ORDER BY scope_ref').all() as { state_json: string }[]).map(row => JSON.parse(row.state_json) as RecycleState); },
      save(state, expectedRevision) {
        const conflict = () => { throw new BusinessError({ code: 'REVISION_CONFLICT', message: '回收站已更新，请重新读取。', retryable: false }); };
        if (expectedRevision === 'recycle:empty') {
          if (db.prepare('SELECT 1 FROM recycle_states WHERE scope_ref=?').get(state.scopeRef)) conflict();
          db.prepare('INSERT INTO recycle_states(scope_ref,revision,state_json) VALUES(?,?,?)').run(state.scopeRef, state.revision, JSON.stringify(state));
        } else if (db.prepare('UPDATE recycle_states SET revision=?,state_json=? WHERE scope_ref=? AND revision=?').run(state.revision, JSON.stringify(state), state.scopeRef, expectedRevision).changes !== 1) conflict();
      },
    },
    content: createContentRepository(db),
    autodlCreations: createAutoDLCreationRepository(db),
    media: {
      read(scopeRef) {
        const row = db.prepare('SELECT state_json FROM media_states WHERE scope_ref=?').get(scopeRef) as { state_json: string } | undefined;
        return row ? JSON.parse(row.state_json) as MediaState : undefined;
      },
      save(state, expectedRevision) {
        if (expectedRevision === 'media:empty') {
          const prior = db.prepare('SELECT revision FROM media_states WHERE scope_ref=?').get(state.scopeRef);
          if (prior) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '人物资产已更新，请重新读取。', retryable: false });
          db.prepare('INSERT INTO media_states(scope_ref,revision,state_json) VALUES(?,?,?)').run(state.scopeRef, state.revision, JSON.stringify(state));
          return;
        }
        const changed = db.prepare('UPDATE media_states SET revision=?,state_json=? WHERE scope_ref=? AND revision=?')
          .run(state.revision, JSON.stringify(state), state.scopeRef, expectedRevision);
        if (changed.changes !== 1) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '人物资产已更新，请重新读取。', retryable: false });
      },
    },
    studio: {
      read(scopeRef) {
        const row = db.prepare('SELECT state_json FROM studio_states WHERE scope_ref=?').get(scopeRef) as { state_json: string } | undefined;
        return row ? JSON.parse(row.state_json) as StudioState : undefined;
      },
      save(state, expectedRevision) {
        if (expectedRevision === 'studio:empty') {
          const prior = db.prepare('SELECT revision FROM studio_states WHERE scope_ref=?').get(state.scopeRef);
          if (prior) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '视觉素材已更新，请重新读取。', retryable: false });
          db.prepare('INSERT INTO studio_states(scope_ref,revision,state_json) VALUES(?,?,?)').run(state.scopeRef, state.revision, JSON.stringify(state));
          return;
        }
        const changed = db.prepare('UPDATE studio_states SET revision=?,state_json=? WHERE scope_ref=? AND revision=?')
          .run(state.revision, JSON.stringify(state), state.scopeRef, expectedRevision);
        if (changed.changes !== 1) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '视觉素材已更新，请重新读取。', retryable: false });
      },
    },
    styles: {
      read() { const row = db.prepare('SELECT state_json FROM style_library WHERE singleton=1').get() as { state_json: string } | undefined; return row ? JSON.parse(row.state_json) as StyleLibraryState : undefined; },
      save(state, expectedRevision) {
        const conflict = () => { throw new BusinessError({ code: 'REVISION_CONFLICT', message: '风格库已更新，请重新读取。', retryable: false }); };
        if (expectedRevision === 'styles:empty') {
          if (db.prepare('SELECT 1 FROM style_library WHERE singleton=1').get()) conflict();
          db.prepare('INSERT INTO style_library(singleton,revision,state_json) VALUES(1,?,?)').run(state.revision, JSON.stringify(state));
        } else if (db.prepare('UPDATE style_library SET revision=?,state_json=? WHERE singleton=1 AND revision=?').run(state.revision, JSON.stringify(state), expectedRevision).changes !== 1) conflict();
      },
    },
    globalWorkflows: {
      read() {
        const row = db.prepare('SELECT state_json FROM global_workflow_library WHERE singleton=1').get() as { state_json: string } | undefined;
        return row ? JSON.parse(row.state_json) as GlobalWorkflowState : undefined;
      },
      save(state, expectedRevision) {
        if (expectedRevision === 'workflows:empty') {
          if (db.prepare('SELECT revision FROM global_workflow_library WHERE singleton=1').get())
            throw new BusinessError({ code: 'REVISION_CONFLICT', message: '全局工作流库已更新，请重新读取。', retryable: false });
          db.prepare('INSERT INTO global_workflow_library(singleton,revision,state_json) VALUES(1,?,?)').run(state.revision, JSON.stringify(state));
        } else if (db.prepare('UPDATE global_workflow_library SET revision=?,state_json=? WHERE singleton=1 AND revision=?')
          .run(state.revision, JSON.stringify(state), expectedRevision).changes !== 1)
          throw new BusinessError({ code: 'REVISION_CONFLICT', message: '全局工作流库已更新，请重新读取。', retryable: false });
      },
    },
    production: {
      read(scopeRef) {
        const row = db.prepare('SELECT state_json FROM production_states WHERE scope_ref=?').get(scopeRef) as { state_json: string } | undefined;
        return row ? JSON.parse(row.state_json) as ProductionState : undefined;
      },
      save(state, expectedRevision) {
        if (expectedRevision === 'production:empty') {
          const prior = db.prepare('SELECT revision FROM production_states WHERE scope_ref=?').get(state.scopeRef);
          if (prior) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '视频制作记录已更新，请重新读取。', retryable: false });
          db.prepare('INSERT INTO production_states(scope_ref,revision,state_json) VALUES(?,?,?)').run(state.scopeRef, state.revision, JSON.stringify(state));
          return;
        }
        const changed = db.prepare('UPDATE production_states SET revision=?,state_json=? WHERE scope_ref=? AND revision=?')
          .run(state.revision, JSON.stringify(state), state.scopeRef, expectedRevision);
        if (changed.changes !== 1) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '视频制作记录已更新，请重新读取。', retryable: false });
      },
      pending() {
        return (db.prepare("SELECT scope_ref, json_extract(value,'$.jobRef') AS job_ref FROM production_states, json_each(state_json,'$.jobs') WHERE json_extract(value,'$.status') IN ('queued','submitting','running','reconciling','collecting')").all() as { scope_ref: string; job_ref: string }[])
          .map(row => ({ scopeRef: row.scope_ref, jobRef: row.job_ref }));
      },
    },
    library: {
      read(scopeRef) {
        const row = db.prepare('SELECT state_json FROM library_states WHERE scope_ref=?').get(scopeRef) as { state_json: string } | undefined;
        return row ? JSON.parse(row.state_json) as LibraryState : undefined;
      },
      save(state, expectedRevision) {
        if (expectedRevision === 'library:empty') {
          if (db.prepare('SELECT 1 FROM library_states WHERE scope_ref=?').get(state.scopeRef)) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '素材索引已变化，请重新读取。', retryable: false });
          db.prepare('INSERT INTO library_states(scope_ref,revision,state_json) VALUES(?,?,?)').run(state.scopeRef, state.revision, JSON.stringify(state)); return;
        }
        if (db.prepare('UPDATE library_states SET revision=?,state_json=? WHERE scope_ref=? AND revision=?').run(state.revision, JSON.stringify(state), state.scopeRef, expectedRevision).changes !== 1) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '素材索引已变化，请重新读取。', retryable: false });
      },
    },
    reviews: {
      read(scopeRef) {
        const row = db.prepare('SELECT state_json FROM creative_review_states WHERE scope_ref=?').get(scopeRef) as { state_json: string } | undefined;
        return row ? JSON.parse(row.state_json) as CreativeReviewState : undefined;
      },
      save(state, expectedRevision) {
        if (expectedRevision === 'review:empty') {
          if (db.prepare('SELECT 1 FROM creative_review_states WHERE scope_ref=?').get(state.scopeRef)) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '审读记录已变化，请重新读取。', retryable: false });
          db.prepare('INSERT INTO creative_review_states(scope_ref,revision,state_json) VALUES(?,?,?)').run(state.scopeRef, state.revision, JSON.stringify(state)); return;
        }
        if (db.prepare('UPDATE creative_review_states SET revision=?,state_json=? WHERE scope_ref=? AND revision=?').run(state.revision, JSON.stringify(state), state.scopeRef, expectedRevision).changes !== 1) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '审读记录已变化，请重新读取。', retryable: false });
      },
    },
    decisions: {
      continuityPair(scopeRef, firstRef, secondRef) {
        const rows = db.prepare(`SELECT data_json FROM decision_records WHERE scope_ref=? AND json_extract(data_json,'$.record.request.scenario')='continuity'
          AND ((json_extract(data_json,'$.record.request.first.claimRef')=? AND json_extract(data_json,'$.record.request.second.claimRef')=?)
          OR (json_extract(data_json,'$.record.request.first.claimRef')=? AND json_extract(data_json,'$.record.request.second.claimRef')=?)) ORDER BY rowid DESC LIMIT 20`)
          .all(scopeRef, firstRef, secondRef, secondRef, firstRef) as { data_json: string }[];
        return rows.map(row => JSON.parse(row.data_json) as StoredDecision);
      },
      find(scopeRef, fingerprint, providerIdentity) {
        const row = db.prepare('SELECT data_json FROM decision_records WHERE scope_ref=? AND fingerprint=? AND provider_identity=? ORDER BY rowid DESC LIMIT 1').get(scopeRef, fingerprint, providerIdentity) as { data_json: string } | undefined;
        return row ? JSON.parse(row.data_json) as StoredDecision : undefined;
      },
      read(scopeRef, decisionRef) {
        const row = db.prepare('SELECT data_json FROM decision_records WHERE scope_ref=? AND decision_ref=?').get(scopeRef, decisionRef) as { data_json: string } | undefined;
        return row ? JSON.parse(row.data_json) as StoredDecision : undefined;
      },
      save(value) {
        db.prepare('INSERT INTO decision_records(decision_ref,scope_ref,source_revision,fingerprint,provider_identity,data_json) VALUES(?,?,?,?,?,?)').run(value.record.decisionRef, value.record.scopeRef, value.record.sourceRevision, value.fingerprint, value.providerIdentity, JSON.stringify(value));
      },
    },
    operations: {
      find(input) {
        const row = db.prepare('SELECT fingerprint, result_json FROM operations WHERE client_id=? AND action=? AND scope_ref=? AND operation_key=?')
          .get(input.clientId, input.action, input.scopeRef, input.key) as { fingerprint: string; result_json: string } | undefined;
        return row ? { ...input, fingerprint: row.fingerprint, result: JSON.parse(row.result_json) as OperationRecord['result'] } : undefined;
      },
      save(input) {
        db.prepare('INSERT INTO operations(client_id,action,scope_ref,operation_key,fingerprint,result_json) VALUES (?,?,?,?,?,?)')
          .run(input.clientId, input.action, input.scopeRef, input.key, input.fingerprint, JSON.stringify(input.result));
      },
    },
    appendProjectCreated(value, clientId) {
      const json = JSON.stringify(value);
      db.prepare('INSERT INTO revisions(revision,branch_ref,client_id,created_at,snapshot_json) VALUES (?,?,?,?,?)')
        .run(value.scope.revision, value.scope.branchRef, clientId, value.project.createdAt, json);
      db.prepare('INSERT INTO outbox(project_ref,scope_ref,revision,event_type,payload_json,created_at) VALUES (?,?,?,?,?,?)')
        .run(value.project.projectRef, value.scope.scopeRef, value.scope.revision, 'project.created', json, value.project.createdAt);
    },
  };
  return {
    read: { recycle: tx.recycle, projects, decisions: tx.decisions, content: tx.content, media: tx.media, studio: tx.studio, production: tx.production, globalWorkflows: tx.globalWorkflows, styles: tx.styles, library: tx.library, reviews: tx.reviews, autodlCreations: tx.autodlCreations },
    transaction(work) {
      return db.transaction(() => {
        const result = work(tx);
        if (result && typeof result === 'object' && 'then' in result) throw new Error('Database transactions must not contain asynchronous work.');
        return result;
      }).immediate();
    },
    close() { db.close(); },
  };
}

function migrate(db: Database.Database, directory: string): void {
  const files = readdirSync(directory).filter(name => /^\d{14}-[a-z0-9-]+\.sql$/.test(name)).sort();
  if (files.length === 0) throw new Error('No database migrations found.');
  db.transaction(() => {
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, hash TEXT NOT NULL) STRICT');
    const applied = db.prepare('SELECT name, hash FROM schema_migrations ORDER BY name').all() as { name: string; hash: string }[];
    for (let index = 0; index < applied.length; index++) {
      if (applied[index]!.name !== files[index]) throw new Error('Database migration history is incompatible with this release.');
    }
    for (const name of files) {
      const sql = readFileSync(join(directory, name), 'utf8');
      const hash = createHash('sha256').update(sql).digest('hex');
      const prior = applied.find(row => row.name === name);
      if (prior) { if (prior.hash !== hash) throw new Error(`Applied migration was modified: ${name}`); continue; }
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations(name,hash) VALUES (?,?)').run(name, hash);
    }
  }).immediate();
}
