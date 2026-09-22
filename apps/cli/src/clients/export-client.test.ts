import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm, mkdir, cp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildClientBundle } from './export-client.js';
import { EntityPayloadSchema, ClaimInputSchema, ChangesCommitInputSchema } from '@narrativeos/contracts/changes';

test('client bundles preserve launch arguments, resource provenance and shared skills without overwriting existing files', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-clients-'));
  try {
    for (const client of ['codex', 'workbuddy'] as const) {
      const destination = join(scratch, client, 'narrativeos');
      const input = { resources: resolve('.'), destination, client, nodePath: '/Node 24/$(literal)/node', launcher: '/用户/应用 "demo"/launcher.mjs', releaseVersion: '0.1.0-dev.1' };
      await buildClientBundle(input);
      const mcp = JSON.parse(await readFile(join(destination, client === 'codex' ? '.mcp.json' : 'mcp.json'), 'utf8'));
      assert.deepEqual(mcp.mcpServers.narrativeos, { command: input.nodePath, args: [input.launcher, 'mcp', '--stdio', '--client', client] });
      assert.equal('env' in mcp.mcpServers.narrativeos, false);
      const manifest = JSON.parse(await readFile(join(destination, 'narrativeos-resources.json'), 'utf8'));
      for (const [file, digest] of Object.entries(manifest.files)) assert.equal(createHash('sha256').update(await readFile(join(destination, file))).digest('hex'), digest);
      assert.equal(manifest.releaseVersion, '0.1.0-dev.1');
      // Consumer installs have no repository: each reference must be complete
      // and identical to the server's contract, including required fields.
      for (const schema of EntityPayloadSchema.anyOf) {
        const file = `skills/co-creation/references/contracts/${schema.properties.entityType.const}.json`;
        assert.deepEqual(JSON.parse(await readFile(join(destination, file), 'utf8')), JSON.parse(JSON.stringify(schema)));
        assert.ok(manifest.files[file]);
      }
      assert.deepEqual(JSON.parse(await readFile(join(destination, 'skills/co-creation/references/contracts/claim.json'), 'utf8')), JSON.parse(JSON.stringify(ClaimInputSchema)));
      for (const schema of ChangesCommitInputSchema.properties.operations.items.anyOf) {
        const file = `skills/co-creation/references/contracts/operations/${schema.properties.action.const}.json`;
        const content = await readFile(join(destination, file), 'utf8');
        assert.deepEqual(JSON.parse(content), JSON.parse(JSON.stringify(schema)));
        assert.ok(content.length < 30000, 'Each operation must fit the observed host truncation boundary');
        assert.ok(manifest.files[file]);
      }
      const source = await readFile('skills/co-creation/references/persistence.md', 'utf8');
      assert.equal(await readFile(join(destination, 'skills/co-creation/references/persistence.md'), 'utf8'), source);
      const skill = await readFile(join(destination, 'skills/co-creation/SKILL.md'), 'utf8');
      if (client === 'codex') assert.equal(skill, await readFile('skills/co-creation/SKILL.md', 'utf8'));
      else { assert.ok(skill.includes('description_en:')); assert.ok(skill.includes('@references/persistence.md')); }
      await writeFile(join(destination, 'user-note'), 'retain');
      await assert.rejects(buildClientBundle(input), { code: 'EEXIST' });
      assert.equal(await readFile(join(destination, 'user-note'), 'utf8'), 'retain');
    }
  } finally { await rm(scratch, { recursive: true, force: true }); }
});

test('a failed or symlinked resource bundle is not left as a successful export', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-clients-'));
  try {
    const resources = join(scratch, 'resources'); await mkdir(resources);
    await cp('integrations', join(resources, 'integrations'), { recursive: true });
    await cp('skills', join(resources, 'skills'), { recursive: true });
    await symlink('/not-an-exportable-source', join(resources, 'skills/co-creation/linked.md'));
    const destination = join(scratch, 'narrativeos');
    await assert.rejects(buildClientBundle({ resources, destination, client: 'codex', nodePath: '/node', launcher: '/launcher', releaseVersion: '0.1.0' }), /符号链接/);
    await assert.rejects(readFile(join(destination, '.mcp.json')), { code: 'ENOENT' });
  } finally { await rm(scratch, { recursive: true, force: true }); }
});
