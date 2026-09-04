import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { MEDIA_ASSET_SLOT_REPAIR_MIGRATION_SQL } from './infrastructure/media-asset-slot-repair-migration';

describe('media asset slot repair migration', () => {
  let database: Database.Database | undefined;

  afterEach(() => database?.close());

  it('merges duplicate primary-slot assets into one chronological version chain', () => {
    database = new Database(':memory:');
    database.exec(`
      CREATE TABLE media_assets (
        asset_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        media_kind TEXT NOT NULL,
        state TEXT NOT NULL,
        current_version_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE media_asset_versions (
        version_id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        parent_version_id TEXT,
        version_number INTEGER NOT NULL CHECK (version_number >= 1),
        candidate_id TEXT NOT NULL,
        artifact_id TEXT NOT NULL,
        generation_snapshot_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(asset_id, version_number)
      );
      CREATE TABLE media_asset_bindings (
        binding_id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        role TEXT NOT NULL,
        is_primary INTEGER NOT NULL,
        bound_at TEXT NOT NULL,
        UNIQUE(project_id, asset_id, target_type, target_id, role)
      );
      CREATE UNIQUE INDEX media_asset_bindings_primary_idx
        ON media_asset_bindings(project_id, target_type, target_id, role)
        WHERE is_primary = 1;

      INSERT INTO media_assets VALUES
        ('asset-old', 'project-1', '林晚秋标准图', 'image', 'active', 'version-old',
          '2026-09-04T01:00:00.000Z', '2026-09-04T01:00:00.000Z'),
        ('asset-new', 'project-1', '林晚秋标准图', 'image', 'active', 'version-new',
          '2026-09-04T02:00:00.000Z', '2026-09-04T02:00:00.000Z'),
        ('asset-other', 'project-1', '林晚秋背面图', 'image', 'active', 'version-other',
          '2026-09-04T03:00:00.000Z', '2026-09-04T03:00:00.000Z');
      INSERT INTO media_asset_versions VALUES
        ('version-old', 'asset-old', NULL, 1, 'candidate-old', 'artifact-old', '{}',
          '2026-09-04T01:00:00.000Z'),
        ('version-new', 'asset-new', NULL, 1, 'candidate-new', 'artifact-new', '{}',
          '2026-09-04T02:00:00.000Z'),
        ('version-other', 'asset-other', NULL, 1, 'candidate-other', 'artifact-other', '{}',
          '2026-09-04T03:00:00.000Z');
      INSERT INTO media_asset_bindings VALUES
        ('binding-old', 'project-1', 'asset-old', 'character', '林晚秋', '正面全身标准图', 0,
          '2026-09-04T01:00:00.000Z'),
        ('binding-new', 'project-1', 'asset-new', 'character', '林晚秋', '正面全身标准图', 1,
          '2026-09-04T02:00:00.000Z'),
        ('binding-other', 'project-1', 'asset-other', 'character', '林晚秋', '背面全身标准图', 1,
          '2026-09-04T03:00:00.000Z');
    `);

    database.exec(MEDIA_ASSET_SLOT_REPAIR_MIGRATION_SQL);

    expect(database.prepare('SELECT asset_id FROM media_assets ORDER BY asset_id').all()).toEqual([
      { asset_id: 'asset-old' },
      { asset_id: 'asset-other' },
    ]);
    expect(
      database
        .prepare(
          `SELECT version_id, asset_id, parent_version_id, version_number
          FROM media_asset_versions WHERE asset_id = 'asset-old' ORDER BY version_number`,
        )
        .all(),
    ).toEqual([
      {
        asset_id: 'asset-old',
        parent_version_id: null,
        version_id: 'version-old',
        version_number: 1,
      },
      {
        asset_id: 'asset-old',
        parent_version_id: 'version-old',
        version_id: 'version-new',
        version_number: 2,
      },
    ]);
    expect(
      database
        .prepare("SELECT current_version_id FROM media_assets WHERE asset_id = 'asset-old'")
        .get(),
    ).toEqual({ current_version_id: 'version-new' });
    expect(
      database
        .prepare(
          `SELECT binding_id, asset_id, is_primary, bound_at
          FROM media_asset_bindings WHERE role = '正面全身标准图'`,
        )
        .all(),
    ).toEqual([
      {
        asset_id: 'asset-old',
        binding_id: 'binding-old',
        bound_at: '2026-09-04T02:00:00.000Z',
        is_primary: 1,
      },
    ]);
  });
});
