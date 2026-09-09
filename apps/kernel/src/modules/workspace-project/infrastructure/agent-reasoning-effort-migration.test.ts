import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { AGENT_REASONING_EFFORT_MIGRATION_SQL } from './agent-reasoning-effort-migration';

it('adds optional reasoning snapshots without rewriting existing runs, constraints or children', () => {
  const database = new Database(':memory:');
  const tables = [
    'agent_runs',
    'narrative_stage_agent_runs',
    'narrative_plot_stage_agent_runs',
    'narrative_screenplay_agent_runs',
    'narrative_screenplay_generation_batches',
    'production_scene_directing_agent_runs',
    'production_scene_shot_agent_runs',
    'production_storyboard_panel_agent_runs',
  ];
  try {
    database.pragma('foreign_keys = ON');
    for (const table of tables) {
      database.exec(`
        CREATE TABLE ${table}(id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status = 'prepared'));
        CREATE UNIQUE INDEX ${table}_status ON ${table}(status);
        CREATE TABLE child_${table}(parent TEXT REFERENCES ${table}(id));
        INSERT INTO ${table} VALUES ('legacy', 'prepared');
        INSERT INTO child_${table} VALUES ('legacy');
      `);
    }
    database.transaction(() => database.exec(AGENT_REASONING_EFFORT_MIGRATION_SQL))();
    for (const table of tables) {
      expect(database.prepare(`SELECT * FROM ${table}`).get()).toEqual({
        id: 'legacy',
        status: 'prepared',
        reasoning_effort: null,
      });
      expect(database.prepare(`SELECT * FROM child_${table}`).get()).toEqual({ parent: 'legacy' });
      const update = database.prepare(`UPDATE ${table} SET reasoning_effort = ?`);
      for (const effort of ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', null]) {
        update.run(effort);
        expect(database.prepare(`SELECT reasoning_effort FROM ${table}`).get()).toEqual({
          reasoning_effort: effort,
        });
      }
      expect(() => update.run('unknown')).toThrow(/CHECK/);
      expect(() =>
        database.exec(`INSERT INTO ${table}(id, status) VALUES ('duplicate', 'prepared')`),
      ).toThrow(/UNIQUE/);
    }
    expect(database.pragma('foreign_key_check')).toEqual([]);
  } finally {
    database.close();
  }
});
