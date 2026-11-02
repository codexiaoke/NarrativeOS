import { VideoPlanReadInputSchema, VideoInputsCompareInputSchema } from '@narrativeos/contracts/production/director';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm, mkdir, cp, symlink, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { buildClientBundle } from './export-client.js';
import { EntityPayloadSchema, ClaimInputSchema, ChangesCommitInputSchema } from '@narrativeos/contracts/changes';
import { FilmExportSubmitInputSchema } from '@narrativeos/contracts/films';
import { VideoPlanSaveInputSchema, LatentInspectInputSchema, ContinuationSourceReviewSaveInputSchema } from '@narrativeos/contracts/production';
import { VideoInspectInputSchema } from '@narrativeos/contracts/production/inspection';
import { VideoRevisionSaveInputSchema, VideoRevisionReviewSaveInputSchema } from '@narrativeos/contracts/production/reviews';
import { AssetSemanticsSaveInputSchema, AssetSemanticSearchInputSchema } from '@narrativeos/contracts/library/semantics';
import { TaskReadInputSchema } from '@narrativeos/contracts/tasks';

const skillNames = ['co-creation', 'storycraft', 'creative-research', 'revision-review', 'visual-assets', 'shot-planning', 'video-prompting', 'seedance-video-prompting', 'video-plan-review', 'fantasy-drama', 'revenge-drama', 'family-drama', 'period-power-drama', 'serial-creation', 'romance-drama', 'suspense-drama', 'comedy-drama', 'novel-adaptation', 'plot-development', 'literary-drama', 'art-direction', 'voice-performance', 'video-review', 'scene-direction', 'cinematography', 'film-editing', 'script-review', 'sound-design'];

async function checkPortableReferences(root: string, directory = root): Promise<void> {
  for (const file of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, file.name);
    if (file.isDirectory()) { await checkPortableReferences(root, path); continue; }
    if (!file.name.endsWith('.md')) continue;
    const content = await readFile(path, 'utf8');
    const links = [...content.matchAll(/\]\(([^)]+)\)|@((?:references\/)[^\s）]+)/g)];
    for (const match of links) {
      const target = match[1] ?? match[2]!;
      if (/^https?:\/\//.test(target)) continue;
      const resolved = resolve(dirname(path), target.split('#')[0]!);
      const local = relative(root, resolved);
      assert.ok(!isAbsolute(local) && local !== '..' && !local.startsWith('../'), `${path} escapes its skill: ${target}`);
      assert.ok((await stat(resolved)).isFile(), `${path} has a missing reference: ${target}`);
    }
  }
}

test('Codex bundle preserves launch arguments, resource provenance and standalone professional skills', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-clients-'));
  try {
    for (const client of ['codex'] as const) {
      const destination = join(scratch, client, 'narrativeos');
      const input = { resources: resolve('.'), destination, client, nodePath: '/Node 24/$(literal)/node', launcher: '/用户/应用 "demo"/launcher.mjs', releaseVersion: '0.1.0-dev.1' };
      await buildClientBundle(input);
      const mcp = JSON.parse(await readFile(join(destination, client === 'codex' ? '.mcp.json' : 'mcp.json'), 'utf8'));
      assert.deepEqual(mcp.mcpServers.narrativeos, { command: input.nodePath, args: [input.launcher, 'mcp', '--stdio', '--client', client] });
      assert.equal('env' in mcp.mcpServers.narrativeos, false);
      const manifest = JSON.parse(await readFile(join(destination, 'narrativeos-resources.json'), 'utf8'));
      for (const [file, digest] of Object.entries(manifest.files)) assert.equal(createHash('sha256').update(await readFile(join(destination, file))).digest('hex'), digest);
      assert.equal(manifest.releaseVersion, '0.1.0-dev.1');
      const integration = JSON.parse(await readFile(join('integrations', client, 'integration.json'), 'utf8'));
      assert.equal(manifest.resourceVersion, integration.resourceVersion);
      assert.equal(manifest.contractVersion, integration.contractVersion);
      const metadataFile = client === 'codex' ? '.codex-plugin/plugin.json' : 'connector-meta.json';
      assert.equal(JSON.parse(await readFile(join(destination, metadataFile), 'utf8')).version, client === 'codex' ? input.releaseVersion : manifest.resourceVersion);
      if (client === 'codex') {
        const next = join(scratch, 'next-codex');
        await buildClientBundle({ ...input, destination: next, releaseVersion: '0.1.0-dev.2' });
        assert.equal(JSON.parse(await readFile(join(next, metadataFile), 'utf8')).version, '0.1.0-dev.2');
        assert.notEqual(JSON.parse(await readFile(join(next, 'narrativeos-resources.json'), 'utf8')).files[metadataFile], manifest.files[metadataFile]);
      }
      assert.ok(!Object.keys(manifest.files).some(file => file.includes('continuity_pair_check')));
      const shared = await readFile(join(destination, 'skills/co-creation/references/common.md'), 'utf8');
      assert.ok(!/decision_evaluate|research_claim_check|continuity_pair_check/.test(shared));
      for (const reference of ['skills/video-prompting/references/minimax-h3.md', 'skills/video-prompting/references/h3-writing-playbook.md',
        'skills/video-prompting/references/h3-examples.md', 'skills/romance-drama/references/relationship-scenes.md',
        'skills/family-drama/references/family-scenes.md', 'skills/literary-drama/references/perception-scenes.md', 'skills/fantasy-drama/references/payoff-scenes.md', 'skills/art-direction/references/visual-design.md', 'skills/voice-performance/references/dialogue-and-sound.md', 'skills/voice-performance/references/h3-voice.md', 'skills/film-editing/references/editing-decisions.md', 'skills/sound-design/references/soundscape-and-mix.md']) {
        assert.equal(await readFile(join(destination, reference), 'utf8'), await readFile(reference, 'utf8'));
        assert.ok(manifest.files[reference]);
      }
      for (const name of ['scene-direction', 'cinematography', 'shot-planning']) {
        const reference = `skills/${name}/references/camera-and-focus.md`;
        assert.equal(await readFile(join(destination, reference), 'utf8'), await readFile('skills/_shared/camera-and-focus.md', 'utf8'));
        assert.ok(manifest.files[reference]);
      }
      assert.deepEqual((await readdir(join(destination, 'skills'))).sort(), [...skillNames].sort());
      // Consumer installs have no repository: each reference must be complete
      // and identical to the server's contract, including required fields.
      for (const name of skillNames) {
        const skillDirectory = join(destination, 'skills', name);
        for (const schema of EntityPayloadSchema.anyOf) {
          const file = `skills/${name}/references/contracts/${schema.properties.entityType.const}.json`;
          assert.deepEqual(JSON.parse(await readFile(join(destination, file), 'utf8')), JSON.parse(JSON.stringify(schema)));
          assert.ok(manifest.files[file]);
        }
        assert.deepEqual(JSON.parse(await readFile(join(skillDirectory, 'references/contracts/claim.json'), 'utf8')), JSON.parse(JSON.stringify(ClaimInputSchema)));
        for (const [tool, schema] of Object.entries({ video_plan_read: VideoPlanReadInputSchema, video_inputs_compare: VideoInputsCompareInputSchema, film_export_submit: FilmExportSubmitInputSchema, video_plan_save: VideoPlanSaveInputSchema, task_read: TaskReadInputSchema, video_inspect: VideoInspectInputSchema, latent_inspect: LatentInspectInputSchema, continuation_source_review_save: ContinuationSourceReviewSaveInputSchema, video_revision_save: VideoRevisionSaveInputSchema, video_revision_review_save: VideoRevisionReviewSaveInputSchema, asset_semantics_save: AssetSemanticsSaveInputSchema, asset_library_search: AssetSemanticSearchInputSchema })) {
          const path = `skills/${name}/references/contracts/tools/${tool}.json`, text = await readFile(join(destination, path), 'utf8');
          assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(schema))); assert.ok(manifest.files[path]); assert.ok(text.length < 30000);
        }
        for (const tool of ['latent_inspect', 'continuation_source_review_save']) {
          assert.ok((await readFile(join(skillDirectory, 'references/contracts.md'), 'utf8')).includes(`tools/${tool}.json`));
        }
        for (const schema of ChangesCommitInputSchema.properties.operations.items.anyOf) {
          const file = `skills/${name}/references/contracts/operations/${schema.properties.action.const}.json`;
          const content = await readFile(join(destination, file), 'utf8');
          assert.deepEqual(JSON.parse(content), JSON.parse(JSON.stringify(schema)));
          assert.ok(content.length < 30000, 'Each operation must fit the observed host truncation boundary');
          assert.ok(manifest.files[file]);
        }
        const source = await readFile(`skills/${name}/SKILL.md`, 'utf8');
        for (const [, shared] of source.matchAll(/\]\(\.\.\/_shared\/([a-z-]+\.md)\)/g)) {
          assert.equal(await readFile(join(skillDirectory, 'references', shared!), 'utf8'), await readFile(join('skills/_shared', shared!), 'utf8'));
        }
        const skill = await readFile(join(skillDirectory, 'SKILL.md'), 'utf8');
        if (client === 'codex') assert.equal(skill, source.replaceAll('](../_shared/', '](references/'));
        else { assert.ok(skill.includes('description_en:')); assert.ok(skill.includes('@references/persistence.md')); }
        // Move just this skill away from the bundle: no sibling skill or repo
        // may be needed to resolve its entry point or nested contract references.
        const isolated = join(scratch, 'standalone', client, name);
        await cp(skillDirectory, isolated, { recursive: true });
        await checkPortableReferences(isolated);
      }
      for (const name of ['shot-planning', 'video-prompting', 'video-review', 'film-editing']) {
        const reference = `skills/${name}/references/latent-continuation.md`;
        assert.equal(await readFile(join(destination, reference), 'utf8'), await readFile('skills/_shared/latent-continuation.md', 'utf8'));
        assert.ok(manifest.files[reference]);
      }
      await writeFile(join(destination, 'user-note'), 'retain');
      await assert.rejects(buildClientBundle(input), { code: 'EEXIST' });
      assert.equal(await readFile(join(destination, 'user-note'), 'utf8'), 'retain');
    }
  } finally { await rm(scratch, { recursive: true, force: true }); }
});

test('missing, symlinked or colliding shared references abort the entire export', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-shared-skills-'));
  try {
    for (const failure of ['missing', 'symlink', 'collision'] as const) {
      const resources = join(scratch, failure);
      await mkdir(resources);
      await cp('integrations', join(resources, 'integrations'), { recursive: true });
      await cp('skills', join(resources, 'skills'), { recursive: true });
      const shared = join(resources, 'skills/_shared/common.md');
      if (failure === 'collision') {
        await mkdir(join(resources, 'skills/co-creation/references'), { recursive: true });
        await writeFile(join(resources, 'skills/co-creation/references/common.md'), 'local reference');
      } else {
        await rm(shared);
        if (failure === 'symlink') await symlink(resolve('skills/_shared/common.md'), shared);
      }
      const destination = join(resources, 'export');
      const expected = failure === 'missing' ? { code: 'ENOENT' } : failure === 'collision' ? { code: 'EEXIST' } : /符号链接/;
      await assert.rejects(buildClientBundle({ resources, destination, client: 'codex', nodePath: '/node', launcher: '/launcher', releaseVersion: '0.1.0' }), expected);
      await assert.rejects(stat(destination), { code: 'ENOENT' });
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


test('nested shared guides include cycles once and fail atomically on broken dependencies', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-nested-guides-'));
  try {
    const resources = join(scratch, 'resources');
    await mkdir(resources);
    await cp('integrations', join(resources, 'integrations'), { recursive: true });
    await cp('skills', join(resources, 'skills'), { recursive: true });
    const shared = join(resources, 'skills/_shared');
    await writeFile(join(shared, 'common.md'), '[First](nested-first.md#section)');
    await writeFile(join(shared, 'nested-first.md'), '[Second](nested-second.md)');
    await writeFile(join(shared, 'nested-second.md'), '[Cycle](nested-first.md)');
    const base = { resources, client: 'codex' as const, nodePath: '/node', launcher: '/launcher', releaseVersion: 'test' };
    const destination = join(scratch, 'good');
    await buildClientBundle({ ...base, destination });
    const standalone = join(destination, 'skills/co-creation');
    await checkPortableReferences(standalone);
    assert.equal(await readFile(join(standalone, 'references/nested-second.md'), 'utf8'), '[Cycle](nested-first.md)');
    const manifest = JSON.parse(await readFile(join(destination, 'narrativeos-resources.json'), 'utf8'));
    assert.equal(manifest.files['skills/co-creation/references/nested-second.md'], createHash('sha256').update('[Cycle](nested-first.md)').digest('hex'));
    await rm(join(shared, 'nested-second.md'));
    const broken = join(scratch, 'broken');
    await assert.rejects(buildClientBundle({ ...base, destination: broken }), { code: 'ENOENT' });
    await assert.rejects(stat(broken), { code: 'ENOENT' });
    await symlink(join(shared, 'nested-first.md'), join(shared, 'nested-second.md'));
    await assert.rejects(buildClientBundle({ ...base, destination: broken }), /符号链接/);
    await assert.rejects(stat(broken), { code: 'ENOENT' });
  } finally { await rm(scratch, { recursive: true, force: true }); }
});

test('section links from a skill entry remain portable in both client bundles', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-section-guides-'));
  try {
    const resources = join(scratch, 'resources');
    await mkdir(resources);
    await cp('integrations', join(resources, 'integrations'), { recursive: true });
    await cp('skills', join(resources, 'skills'), { recursive: true });
    for (const name of ['co-creation', 'narrativeos']) {
      const entry = join(resources, 'skills', name, 'SKILL.md');
      await writeFile(entry, (await readFile(entry, 'utf8')) + '\n[Focused guidance](../_shared/director-staging.md#声源与切点必须一起设计)\n');
    }
    for (const client of ['codex', 'workbuddy'] as const) {
      const destination = join(scratch, client);
      await buildClientBundle({ resources, destination, client, nodePath: '/node', launcher: '/launcher', releaseVersion: 'test' });
      const standalone = join(destination, 'skills', client === 'codex' ? 'co-creation' : 'narrativeos');
      await checkPortableReferences(standalone);
      assert.equal(await readFile(join(standalone, 'references/director-staging.md'), 'utf8'), await readFile('skills/_shared/director-staging.md', 'utf8'));
      const text = await readFile(join(standalone, 'SKILL.md'), 'utf8');
      assert.ok(text.includes('references/director-staging.md#声源与切点必须一起设计'));
      assert.ok(!text.includes('../_shared/'));
    }
  } finally { await rm(scratch, { recursive: true, force: true }); }
});
