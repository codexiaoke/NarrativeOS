import { GuidanceReadInputSchema, GuidanceReadOutputSchema } from '@narrativeos/contracts/guidance';
import { ProjectOverviewInputSchema, ProjectOverviewOutputSchema } from '@narrativeos/contracts/projects/overview';
import { CREATION_ACTIONS } from '@narrativeos/core/capabilities';
import * as Recycle from '@narrativeos/contracts/recycle';
import { packageArchiveName, parseReleaseVersion } from '../apps/cli/src/runtime/release-version.js';
import { ImagePrepareOutputSchema, MediaReadOutputSchema } from '@narrativeos/contracts/media';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema, WorkflowCheckOutputSchema, LatentInspectInputSchema,
  LatentInspectOutputSchema, ContinuationSourceReviewSaveInputSchema } from '@narrativeos/contracts/production';
import { GlobalWorkflowReadOutputSchema, GlobalWorkflowReadInputSchema, GlobalWorkflowRegisterInputSchema, GlobalWorkflowPublishInputSchema, GlobalWorkflowDefaultInputSchema, GlobalWorkflowCheckInputSchema } from '@narrativeos/contracts/production/workflows';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, cp, copyFile, chmod, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import assert from 'node:assert/strict';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
import { IdentitySchema, ActiveReleaseSchema } from '@narrativeos/contracts/runtime';
import { readPrivateJson, initializeRuntime } from '@narrativeos/adapters/files';
import { VideoJobCloseInputSchema } from '@narrativeos/contracts/production';
import { Value } from '@narrativeos/contracts/common';
import { ProjectCreateOutputSchema, ProjectCoverImportInputSchema, ProjectCoverWriteOutputSchema, ProjectCoverStateSchema } from '@narrativeos/contracts/projects';
import { ChangesCommitInputSchema, ChangesCommitOutputSchema, ContentReadOutputSchema, EntityPayloadSchema, ImpactOutputSchema } from '@narrativeos/contracts/changes';
import { VersionsListOutputSchema, VersionsCompareOutputSchema } from '@narrativeos/contracts/versions';
import { COMFY_COMPANION_FILES } from './package-resource-filter.js';
import { RecommendedWorkflowReadOutputSchema, RecommendedWorkflowFileOutputSchema } from '@narrativeos/contracts/production/recommended-workflows';
import { StyleListOutputSchema, StyleReadInputSchema, StyleReadOutputSchema, StylePreviewInputSchema, StylePreviewOutputSchema } from '@narrativeos/contracts/styles';
import { AutoDLCreateReadOutputSchema } from '@narrativeos/contracts/configuration/autodl';
const reuseIndex = process.argv.indexOf('--reuse-installed-root');
const reuseRoot = reuseIndex >= 0 ? process.argv[reuseIndex + 1] : undefined;
if (reuseIndex >= 0 && !reuseRoot) throw new Error('--reuse-installed-root requires an instance root');
const codexOnly = process.argv.includes('--codex-only');
const publicRegistry = process.argv.includes('--public-registry');
if (publicRegistry && reuseRoot) throw new Error('公开注册表验收不能复用已安装目录。');
const clientNames = codexOnly ? ['codex'] : ['codex', 'workbuddy'];
const manifest = JSON.parse(await readFile('dist/package/package.json', 'utf8')) as { name: string; version: string; license: string };
assert.equal(manifest.license, 'MIT');
const archive = resolve(`dist/${packageArchiveName(manifest.name, manifest.version)}`);
const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-install-'));
const root = join(scratch, 'instance'); const cache = join(scratch, 'npm-cache');
const env = { ...process.env, npm_config_registry: 'https://registry.npmjs.org/', ...(publicRegistry ? { npm_config_userconfig: join(scratch, 'anonymous.npmrc') } : {}), npm_config_cache: cache, npm_config_ignore_scripts: 'true', CC: '/usr/bin/false', CXX: '/usr/bin/false' };
const launcher = join(root, 'program', 'bin', 'launcher.mjs');
const configPath = join(root, 'config', 'config.json');
const checks: string[] = [];
const started = Date.now();
async function command(executable: string, args: string[]) {
  return new Promise<string>((done, reject) => {
    const child = spawn(executable, args, { cwd: scratch, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = ''; let error = '';
    child.stdout.on('data', part => { output += String(part); }); child.stderr.on('data', part => { error += String(part); });
    child.once('error', reject); child.once('exit', code => code === 0 ? done(output) : reject(new Error(`验收命令失败 ${args[0]} (${code})\n${error}\n${output}`)));
  });
}
async function availablePort() {
  const server = createServer(); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address(); assert.ok(address && typeof address !== 'string'); const port = address.port;
  await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())); return port;
}
try {
  await mkdir(join(root, 'config'), { recursive: true, mode: 0o700 });
  if (publicRegistry) await writeFile(join(scratch, 'anonymous.npmrc'), '', { mode: 0o600 });
  const config = defaultApplicationConfig(); config.server.port = await availablePort();
  await writeFile(configPath, JSON.stringify(config), { mode: 0o600 }); const originalConfig = await readFile(configPath, 'utf8');
  const members = (await command('tar', ['-tzf', archive])).trim().split('\n');
  const companionPrefix = 'package/resources/integrations/comfyui/narrativeos-h3-continuation/';
  const allowedCompanionMember = (name: string) => name.startsWith(companionPrefix) && COMFY_COMPANION_FILES.some(file => name === companionPrefix + file);
  const allowedRecommendedMember = (name: string) => /^package\/resources\/integrations\/autodl\/recommended\/[a-z][a-z0-9-]{0,79}\/versions\/[0-9]+[.][0-9]+[.][0-9]+\/(manifest[.]json|workflow-api[.]json|input-mapping[.]json|README[.]md)$/.test(name);
  const h3V8Files = ['optional-media/web/optional_upload.js', 'recovery/aiter-jit-manifest.json', 'input-mapping.json', 'node-sources.json', 'optional-media/provenance.json', 'v8-models-manifest.json', 'workflow-api.json', 'workflow-ui.json', 'easy-node-requirements.lock', 'node-requirements.lock', 'README.md', 'recovery/README.md', 'kitchen-int8-int64-index.patch', 'optional-media/__init__.py', 'ensure-kitchen-index-fix.py', 'h3_aiter_dense.py', 'recovery/recover-instance.py', 'recovery/easytier.sh', 'recovery/restore-instance.sh', 'recovery/run-comfy.sh', 'recovery/runtime-env.sh'];
  const allowedH3V8Member = (name: string) => h3V8Files.some(file => name === 'package/resources/integrations/comfyui/h3-v8-amd-gfx942/' + file);
  const unexpectedMembers = members.filter(name => !(/^package\/(dist\/(cli\.mjs|server\.mjs|launcher\.mjs|web\/.+)|resources\/fonts\/(NotoSansSC-Regular\.otf|OFL\.txt|README\.md)|resources\/migrations\/[^/]+\.sql|resources\/(skills\/((narrativeos|co-creation|storycraft|creative-research|revision-review|visual-assets|shot-planning|video-prompting|seedance-video-prompting|video-plan-review|fantasy-drama|revenge-drama|family-drama|period-power-drama|serial-creation|romance-drama|suspense-drama|comedy-drama|novel-adaptation|plot-development|literary-drama|art-direction|voice-performance|video-review|scene-direction|cinematography|film-editing|script-review|sound-design)\/SKILL\.md|video-prompting\/references\/(minimax-h3|h3-writing-playbook|h3-examples)\.md|romance-drama\/references\/relationship-scenes\.md|family-drama\/references\/family-scenes\.md|literary-drama\/references\/perception-scenes\.md|fantasy-drama\/references\/payoff-scenes\.md|art-direction\/references\/visual-design\.md|cinematography\/references\/camera-and-focus\.md|film-editing\/references\/editing-decisions\.md|sound-design\/references\/soundscape-and-mix\.md|voice-performance\/references\/(dialogue-and-sound|h3-voice)\.md|_shared\/(project-overview|recycle|adaptation-workshop|ensemble-staging-workshop|timing-and-performance|revision-workshop|generation-readiness-workshop|multi-character-workshop|camera-movement-workshop|craft-library|continuity-workshop|common|decisions|graph|research|persistence|reference-assets|video-production|creative-routing|short-drama-craft|professional-craft|performance-and-editing|chinese-character-and-dialogue|chinese-writing-examples|scene-writing-workshop|storyboard-workshop|style-library|asset-retrieval|creative-collaboration|creative-review|development-trials|director-staging|camera-and-focus|production-records|production-research|workflow-binding|shot-reference-continuity|seedance-2-0-prompting|seedance-2-5-prompting|seedance-video|serial-quality|asset-production|production-roles|latent-continuation|video-plan-review)\.md)|integrations\/(codex\/(integration\.json|README\.md|templates\/plugin\.json)|workbuddy\/(integration\.json|README\.md|templates\/(connector-meta\.json|icon\.svg|expert\.json|agent\.md|expert\.png))))|resources\/ontologies\/(README\.md|filmmaking\/versions\/0\.(1|2|3|4)\.0\/manifest\.json)|package\.json|npm-shrinkwrap\.json|README\.md|LICENSE)$/.test(name) || allowedCompanionMember(name) || allowedRecommendedMember(name) || allowedH3V8Member(name) || name === 'package/resources/integrations/guidance/catalog.json' || /^package\/resources\/craft\/(catalog\.json|asset-provenance\.json|README\.md|media\/[a-f0-9]{64}\.png)$/.test(name) || /^package\/resources\/styles\/(catalog\.json|asset-provenance\.json|previews\/[a-f0-9]{64}\.png)$/.test(name)));
  assert.deepEqual(unexpectedMembers, [], 'Unexpected archive members');
  assert.ok(members.includes('package/LICENSE'));
  assert.ok(members.includes('package/resources/ontologies/filmmaking/versions/0.1.0/manifest.json'));
  assert.ok(members.includes('package/resources/skills/video-prompting/references/minimax-h3.md'));
  assert.ok(members.includes('package/resources/skills/video-prompting/references/h3-writing-playbook.md'));
  assert.ok(members.includes('package/resources/skills/video-prompting/references/h3-examples.md'));
  assert.ok(members.includes('package/resources/skills/_shared/shot-reference-continuity.md'));
  assert.ok(members.includes('package/resources/skills/_shared/recycle.md'));
  assert.ok(members.includes('package/resources/migrations/20261030000100-recycle-bin.sql'));
  assert.ok(members.includes('package/resources/skills/_shared/latent-continuation.md'));
  for (const guide of ['recycle', 'camera-and-focus', 'production-records', 'production-research', 'workflow-binding']) {
    assert.ok(members.includes(`package/resources/skills/_shared/${guide}.md`));
  }
  assert.ok(members.includes('package/resources/skills/_shared/chinese-character-and-dialogue.md'));
  assert.ok(members.includes('package/resources/skills/_shared/chinese-writing-examples.md'));
  assert.ok(members.includes('package/resources/skills/_shared/scene-writing-workshop.md'));
  assert.ok(members.includes('package/resources/skills/_shared/storyboard-workshop.md'));
  assert.ok(members.includes('package/resources/skills/_shared/style-library.md'));
  assert.ok(members.includes('package/resources/styles/catalog.json'));
  assert.ok(members.includes('package/resources/styles/asset-provenance.json'));
  assert.equal(members.filter(name=>name.startsWith('package/resources/styles/previews/')).length,24);
  assert.deepEqual(members.filter(name => name.startsWith(companionPrefix)).sort(), COMFY_COMPANION_FILES.map(file => companionPrefix + file).sort());
  assert.ok(!members.some(name => name.includes('/__pycache__/') || /\.(?:pyc|pyo)$/.test(name)));
  assert.ok(members.includes('package/resources/migrations/20261003000100-continuity-pairs.sql'));
  assert.ok(members.includes('package/resources/fonts/NotoSansSC-Regular.otf'));
  checks.push('archive contains only explicit release whitelist');
  if (reuseRoot) {
    const source = await readPrivateJson(join(reuseRoot, 'program', 'active.json'), ActiveReleaseSchema);
    assert.equal(source.version, manifest.version, 'Reuse only this exact installed release');
    const destination = join(root, 'program', 'releases', 'isolated-cached-release');
    await cp(dirname(dirname(dirname(source.packageDirectory))), destination, { recursive: true });
    await initializeRuntime(root);
    const packageDirectory = await realpath(join(destination, 'node_modules', ...manifest.name.split('/')));
    await writeFile(join(root, 'program', 'active.json'), JSON.stringify({ ...source, packageDirectory, nodePath: process.execPath }), { mode: 0o600 });
    await mkdir(join(root, 'program', 'bin'), { recursive: true });
    await copyFile(join(packageDirectory, 'dist', 'launcher.mjs'), launcher); await chmod(launcher, 0o700);
    await command(process.execPath, [join(packageDirectory, 'dist', 'cli.mjs'), 'setup', '--root', root]);
    checks.push('isolated exact installed package reuse; fresh FFmpeg download is not tested in this mode');
  } else {
    console.log('正在仓库外用隔离 npm 缓存安装；已禁用安装脚本及 C/C++ 编译器。');
    await command('npm', ['exec', '--yes', '--package', publicRegistry ? `${manifest.name}@${manifest.version}` : archive, '--', 'narrativeos', 'setup', ...(publicRegistry ? [] : ['--package', archive]), '--root', root]);
    checks.push(publicRegistry ? 'anonymous public-registry npm exec setup with no local package or repository dependency' : 'outside-repository local-tgz npm exec install with scripts disabled and compilers unavailable');
  }
  const active = await readPrivateJson(join(root, 'program', 'active.json'), ActiveReleaseSchema);
  assert.ok(active.packageDirectory.startsWith(join(await realpath(root), 'program', 'releases')));
  const identity = await readPrivateJson(join(root, 'config', 'instance.json'), IdentitySchema);
  const origin = `http://127.0.0.1:${config.server.port}`;
  const request = async (path: string, body: unknown) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { authorization: `Bearer ${identity.clientTokens.codex}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(response.status, 200); return response.json() as Promise<Record<string, unknown>>;
  };
  assert.equal((await fetch(origin)).status, 200); checks.push('built webpage served from installed package');
  const styleLibrary = await request('/api/styles/list', {});
  assert.ok(Value.Check(StyleListOutputSchema, styleLibrary)); assert.equal(styleLibrary.total,32);
  const covers=styleLibrary.styles.filter(row=>row.cover); assert.equal(covers.length,24);
  for(const style of covers){
    const response=await fetch(origin+'/api/styles/previews/'+encodeURIComponent(style.styleRef)+'/'+style.version,{headers:{authorization:`Bearer ${identity.clientTokens.codex}`}});
    assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
    const bytes=Buffer.from(await response.arrayBuffer());assert.equal(createHash('sha256').update(bytes).digest('hex'),style.cover!.sha256);assert.equal(bytes.length,style.cover!.sizeBytes);
  }
  checks.push('installed 32-style catalog and all 24 original preview files are served with exact hashes');
  const rendering = await request('/api/films/readiness', {}); assert.equal(rendering.ready, true); assert.ok(typeof rendering.ffmpegVersion === 'string'); checks.push('installed FFmpeg and bundled Chinese font are executable with general lifecycle scripts disabled');
  const created = await request('/api/projects/create', { name: '发行包持久化验收', idempotencyKey: 'acceptance-one' });
  assert.ok(Value.Check(ProjectCreateOutputSchema, created));
  const coverInput = { projectRef: created.project.projectRef, expectedCoverRevision: 'cover:empty', idempotencyKey: 'packaged-cover',
    declaredMimeType: 'image/png', dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6hmAAAAAASUVORK5CYII=', source: { kind: 'user_import' } };
  const cover = await request('/api/projects/cover/import', coverInput);
  assert.ok(Value.Check(ProjectCoverWriteOutputSchema, cover)); assert.ok(cover.cover);
  const draft = await request('/api/changes/commit', { scopeRef: created.scope.scopeRef, expectedRevision: created.scope.revision, idempotencyKey: 'draft-one', summary: '保存场次草稿与待定项', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '收起招牌', blocks: [{ blockRef: 'new:action', kind: 'action', text: '女儿关掉门口的灯。父亲没有交出钥匙。' }, { blockRef: 'new:line', kind: 'dialogue', text: '明天还来吗？' }] } } },
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '钥匙最后由谁保管？', status: 'open' } } },
  ] });
  assert.ok(Value.Check(ChangesCommitOutputSchema, draft));
  const status = JSON.parse(await command(process.execPath, [launcher, 'status'])); assert.ok(status.running.pid); checks.push('service remains running after installer exits');
  await command(process.execPath, [launcher, 'stop']);
  await rm(cache, { recursive: true, force: true });
  const starts = await Promise.all([command(process.execPath, [launcher, 'start']), command(process.execPath, [launcher, 'start'])]);
  assert.equal(JSON.parse(starts[0]!).pid, JSON.parse(starts[1]!).pid); checks.push('concurrent start resolves to one instance after npx cache removal');
  const replay = await request('/api/projects/create', { name: '发行包持久化验收', idempotencyKey: 'acceptance-one' });
  assert.deepEqual(replay, { ...created, replayed: true }); checks.push('project and idempotency survive service restart');
  assert.deepEqual(await request('/api/projects/cover/import', coverInput), { ...cover, replayed: true });
  const currentCover = await request('/api/projects/cover/read', { projectRef: created.project.projectRef });
  assert.ok(Value.Check(ProjectCoverStateSchema, currentCover)); assert.deepEqual(currentCover.cover, cover.cover);
  const coverFile = await fetch(`${origin}/api/projects/${created.project.projectRef}/cover/${cover.cover.assetRef}`, { headers: { authorization: `Bearer ${identity.clientTokens.codex}` } });
  assert.equal(coverFile.status, 200); assert.deepEqual(Buffer.from(await coverFile.arrayBuffer()), Buffer.from(coverInput.dataBase64, 'base64'));
  checks.push('packaged project cover, original image and idempotent import survive service restart');
  const content = await request('/api/context/read', { scopeRef: created.scope.scopeRef });
  assert.ok(Value.Check(ContentReadOutputSchema, content));
  assert.equal(content.revision, draft.revision); assert.equal(content.total, 2); assert.equal(content.ontology.version, '0.4.0');
  checks.push('packaged ontology validates scene and open question; immutable content survives restart');
  await command(process.execPath, [launcher, 'setup']);
  assert.equal(await readFile(configPath, 'utf8'), originalConfig); assert.deepEqual(await readPrivateJson(join(root, 'config', 'instance.json'), IdentitySchema), identity); checks.push('repeated setup preserves configuration and credentials');
  for (const client of clientNames) {
    const destination = join(scratch, client, 'narrativeos');
    const exported = JSON.parse(await command(process.execPath, [launcher, 'connect', '--client', client, '--output', destination]));
    assert.equal(exported.installed, false);
    const mcp = JSON.parse(await readFile(exported.mcpConfig, 'utf8'));
    assert.equal(mcp.mcpServers.narrativeos.command, active.nodePath);
    assert.deepEqual(mcp.mcpServers.narrativeos.args, [await realpath(launcher), 'mcp', '--stdio', '--client', client, ...(client === 'workbuddy' ? ['--profile', 'creation'] : [])]);
    const entrySkill = client === 'codex' ? 'co-creation' : 'narrativeos';
    for (const skill of client === 'workbuddy' ? ['narrativeos'] : ['co-creation', 'storycraft', 'creative-research', 'revision-review', 'visual-assets', 'shot-planning', 'video-prompting', 'seedance-video-prompting', 'video-plan-review', 'fantasy-drama', 'revenge-drama', 'family-drama', 'period-power-drama', 'serial-creation', 'romance-drama', 'suspense-drama', 'comedy-drama', 'novel-adaptation', 'plot-development', 'literary-drama', 'art-direction', 'voice-performance', 'video-review', 'scene-direction', 'cinematography', 'film-editing', 'script-review', 'sound-design']) {
      const directory = join(destination, 'skills', skill);
      assert.ok((await readFile(join(directory, 'SKILL.md'), 'utf8')).includes('NarrativeOS'));
      if (client === 'codex') assert.ok(await readFile(join(directory, 'references/common.md'), 'utf8'));
      assert.deepEqual(JSON.parse(await readFile(join(directory, 'references/contracts/operations/entity_update.json'), 'utf8')), JSON.parse(JSON.stringify(ChangesCommitInputSchema.properties.operations.items.anyOf.find(schema => schema.properties.action.const === 'entity_update'))));
    }
    assert.ok((await readFile(join(destination, 'narrativeos-resources.json'), 'utf8')).includes(manifest.version));
    if (client === 'codex') assert.equal(await readFile(join(destination, 'skills/video-prompting/references/minimax-h3.md'), 'utf8'),
      await readFile(join(active.packageDirectory, 'resources/skills/video-prompting/references/minimax-h3.md'), 'utf8'));
    const resources = JSON.parse(await readFile(join(destination, 'narrativeos-resources.json'), 'utf8'));
    assert.equal(resources.contractVersion, '0.27.0');
    for (const [file, digest] of Object.entries(resources.files)) assert.equal(createHash('sha256').update(await readFile(join(destination, file))).digest('hex'), digest);
    for (const schema of EntityPayloadSchema.anyOf) {
      const file = join(destination, 'skills', entrySkill, 'references/contracts', `${schema.properties.entityType.const}.json`);
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), JSON.parse(JSON.stringify(schema)));
    }
    for (const schema of ChangesCommitInputSchema.properties.operations.items.anyOf) {
      const file = join(destination, 'skills', entrySkill, 'references/contracts/operations', `${schema.properties.action.const}.json`);
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), JSON.parse(JSON.stringify(schema)));
    }
    for (const [tool, schema] of [['narrativeos_guide', GuidanceReadInputSchema], ['content_delete', Recycle.RecycleDeleteInputSchema], ['recycle_bin_restore', Recycle.RecycleRestoreInputSchema], ['latent_inspect', LatentInspectInputSchema],
      ['continuation_source_review_save', ContinuationSourceReviewSaveInputSchema],
      ['global_workflow_read', GlobalWorkflowReadInputSchema], ['global_workflow_register', GlobalWorkflowRegisterInputSchema],
      ['global_workflow_publish', GlobalWorkflowPublishInputSchema], ['global_workflow_default_set', GlobalWorkflowDefaultInputSchema],
      ['global_workflow_check', GlobalWorkflowCheckInputSchema]] as const) {
      assert.deepEqual(JSON.parse(await readFile(join(destination, 'skills', entrySkill, 'references/contracts/tools', `${tool}.json`), 'utf8')),
        JSON.parse(JSON.stringify(schema)));
    }
    for (const skill of client === 'codex' ? ['shot-planning', 'video-prompting', 'video-review', 'film-editing'] : []) {
      assert.equal(await readFile(join(destination, 'skills', skill, 'references/latent-continuation.md'), 'utf8'),
        await readFile(join(active.packageDirectory, 'resources/skills/_shared/latent-continuation.md'), 'utf8'));
    }
  }
  checks.push(`installed release exports ${clientNames.join(', ')} client bundles, shared skills and complete typed operation references without repository access`);
  if (clientNames.includes('workbuddy')) {
    const common = new Client({ name: 'installed-workbuddy-default', version: '1' });
    try {
      await common.connect(new StdioClientTransport({ command: process.execPath, args: [launcher, 'mcp', '--stdio', '--client', 'workbuddy'], cwd: scratch }));
      const tools = (await common.listTools()).tools;
      assert.deepEqual(new Set(tools.map(tool => tool.name)), CREATION_ACTIONS);
      for (const topic of ['overview', 'script', 'shots', 'assets', 'recycle'] as const) {
        const result = await common.callTool({ name: 'narrativeos_guide', arguments: { topic } });
        assert.ok(Value.Check(GuidanceReadOutputSchema, result.structuredContent));
        assert.equal(result.structuredContent.profile, 'creation');
      }
      checks.push('installed WorkBuddy default has a fixed common tool set and directly serves script, shot, asset and recycle guidance');
    } finally { await common.close(); }
  }
  const clients: Client[] = [];
  try {
    for (const name of clientNames) {
      const client = new Client({ name: `installed-${name}-probe`, version: '1' });
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [launcher, 'mcp', '--stdio', '--client', name, '--profile', 'full'], cwd: scratch }));
      clients.push(client);
      const tools = (await client.listTools()).tools;
      assert.equal(tools.length, 117);
      for (const [toolName, inputSchema, outputSchema] of [
        ['narrativeos_guide', GuidanceReadInputSchema, GuidanceReadOutputSchema],
        ['project_overview', ProjectOverviewInputSchema, ProjectOverviewOutputSchema],
        ['video_job_close', VideoJobCloseInputSchema, ProductionWriteOutputSchema],
        ['content_catalog_read', Recycle.RecycleCatalogInputSchema, Recycle.RecycleCatalogOutputSchema],
        ['content_delete_preview', Recycle.RecyclePreviewInputSchema, Recycle.RecyclePreviewOutputSchema],
        ['content_delete', Recycle.RecycleDeleteInputSchema, Recycle.RecycleWriteOutputSchema],
        ['recycle_bin_read', Recycle.RecycleReadInputSchema, Recycle.RecycleReadOutputSchema],
        ['recycle_bin_restore', Recycle.RecycleRestoreInputSchema, Recycle.RecycleWriteOutputSchema],
        ['project_cover_import', ProjectCoverImportInputSchema, ProjectCoverWriteOutputSchema],
        ['style_read', StyleReadInputSchema, StyleReadOutputSchema],
        ['style_preview', StylePreviewInputSchema, StylePreviewOutputSchema],
        ['latent_inspect', LatentInspectInputSchema, LatentInspectOutputSchema],
        ['continuation_source_review_save', ContinuationSourceReviewSaveInputSchema, ProductionWriteOutputSchema],
      ] as const) {
        const tool = tools.find(item => item.name === toolName)!;
        assert.deepEqual(tool.inputSchema, JSON.parse(JSON.stringify(inputSchema)));
        assert.deepEqual(tool.outputSchema, JSON.parse(JSON.stringify(outputSchema)));
      }
      for (const requiredTool of ['video_api_read', 'video_job_reconcile', 'compute_status', 'compute_power', 'image_prepare', 'video_inspect', 'video_revision_save', 'video_revision_review_save', 'asset_semantics_read', 'asset_semantics_save', 'asset_library_search', 'novel_source_import', 'series_context_read', 'asset_context_read', 'character_look_save', 'asset_requirement_save', 'image_prompt_save', 'asset_import', 'asset_adopt',
        'recommended_workflow_read', 'recommended_workflow_select', 'recommended_workflow_file_read', 'compute_application_check', 'compute_instance_create', 'compute_creation_read', 'compute_creation_status', 'film_preview_read', 'film_preview_submit',
        'film_readiness', 'film_export_read', 'film_export_submit', 'film_export_cancel', 'film_export_retry', 'video_batch_submit', 'video_batch_cancel', 'task_read', 'generation_server_read', 'studio_read', 'image_preview', 'shot_save', 'video_prompt_delete', 'video_prompt_save', 'workflow_register', 'workflow_check', 'global_workflow_read', 'global_workflow_register', 'global_workflow_publish', 'global_workflow_default_set', 'global_workflow_check', 'script_outline_read', 'ontology_upgrade_preview', 'continuity_report_read', 'asset_library_read', 'asset_library_reuse', 'voice_identity_read', 'voice_identity_save', 'reference_media_reuse', 'video_plan_save', 'video_job_submit', 'sequence_save', 'latent_inspect', 'continuation_source_review_save', 'style_library_read', 'style_read', 'style_preview', 'style_save', 'style_favorite_set', 'style_archive_set', 'style_project_read', 'style_apply']) {
        assert.ok(tools.some(tool => tool.name === requiredTool), `${name} missing ${requiredTool}`);
      }
      const styleList=await client.callTool({name:'style_library_read',arguments:{kind:'visual',limit:1}});
      assert.ok(Value.Check(StyleListOutputSchema,styleList.structuredContent));
      const firstStyle=styleList.structuredContent.styles[0]!;
      const preview=await client.callTool({name:'style_preview',arguments:{styleRef:firstStyle.styleRef,version:firstStyle.version}});
      assert.ok(Value.Check(StylePreviewOutputSchema,preview.structuredContent));
      assert.ok(Array.isArray(preview.content)); const image=preview.content.find(row=>row.type==='image');assert.ok(image&&typeof image.data==='string');
      assert.equal(createHash('sha256').update(Buffer.from(image.data,'base64')).digest('hex'),firstStyle.cover!.sha256);
      const recommendations = await client.callTool({ name: 'recommended_workflow_read', arguments: {} });
      assert.ok(Value.Check(RecommendedWorkflowReadOutputSchema, recommendations.structuredContent));
      const preset = recommendations.structuredContent.presets.find(row => row.presetRef === 'h3-v8-guide' && row.version === '1.0.0')!;
      assert.equal(preset.application.uuid, 'spcwDDc6XW'); assert.equal(preset.application.version, 'v9.43');
      const original = await client.callTool({ name: 'recommended_workflow_file_read', arguments: { presetRef: preset.presetRef, version: preset.version, file: 'api' } });
      assert.ok(Value.Check(RecommendedWorkflowFileOutputSchema, original.structuredContent));
      assert.equal(createHash('sha256').update(original.structuredContent.content).digest('hex'), preset.apiSha256);
      const library = await client.callTool({ name: 'global_workflow_read', arguments: {} });
      assert.ok(Value.Check(GlobalWorkflowReadOutputSchema, library.structuredContent));
      const selectInput = { presetRef: preset.presetRef, expectedPresetVersion: preset.version, expectedLibraryRevision: library.structuredContent.revision, idempotencyKey: 'installed-recommendation-' + name, setDefault: false };
      const selected = await client.callTool({ name: 'recommended_workflow_select', arguments: selectInput });
      assert.ok(Value.Check(ProductionWriteOutputSchema, selected.structuredContent));
      const selectedReplay = await client.callTool({ name: 'recommended_workflow_select', arguments: selectInput });
      assert.deepEqual(selectedReplay.structuredContent, { ...selected.structuredContent, replayed: true });
      const creations = await client.callTool({ name: 'compute_creation_read', arguments: {} });
      assert.ok(Value.Check(AutoDLCreateReadOutputSchema, creations.structuredContent)); assert.equal(creations.structuredContent.total, 0);
      checks.push(`packaged recommended fixed application, original bytes, selection replay and empty creation ledger via ${name}`);
      const production = await client.callTool({ name: 'production_read', arguments: { scopeRef: created.scope.scopeRef } });
      assert.ok(Value.Check(ProductionReadOutputSchema, production.structuredContent));
      const registered = await client.callTool({ name: 'workflow_register', arguments: { scopeRef: created.scope.scopeRef,
        expectedProductionRevision: production.structuredContent.revision, idempotencyKey: 'installed-workflow-' + name,
        name: '发行包原始工作流', fileName: 'user-api.json', apiJson: JSON.stringify({ '1': { class_type: 'Text', inputs: { text: '', audio: '' } }, '2': { class_type: 'SaveVideo', inputs: {} } }),
        promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '2',
        referenceMediaSlots: [{ slotId: 'voice', label: '可选声音', kind: 'audio', port: { nodeId: '1', inputName: 'audio' }, optional: true }],
        source: { kind: 'user', note: '隔离验收原始文件' } } });
      assert.ok(Value.Check(ProductionWriteOutputSchema, registered.structuredContent));
      const installedWorkflowRef = registered.structuredContent.ref;
      const globalBefore = await client.callTool({ name: 'global_workflow_read', arguments: {} });
      assert.ok(Value.Check(GlobalWorkflowReadOutputSchema, globalBefore.structuredContent));
      const sharedGlobal = await client.callTool({ name: 'global_workflow_publish', arguments: { scopeRef: created.scope.scopeRef, workflowRef: installedWorkflowRef, expectedWorkflowVersion: 1,
        expectedLibraryRevision: globalBefore.structuredContent.revision, idempotencyKey: 'installed-global-' + name, setDefault: true } });
      assert.ok(Value.Check(ProductionWriteOutputSchema, sharedGlobal.structuredContent));
      const sharedGlobalRef = sharedGlobal.structuredContent.ref;
      const globalAfter = await client.callTool({ name: 'global_workflow_read', arguments: {} });
      assert.ok(Value.Check(GlobalWorkflowReadOutputSchema, globalAfter.structuredContent));
      assert.equal(globalAfter.structuredContent.defaultWorkflowRef, sharedGlobalRef);
      const sharedProject = await client.callTool({ name: 'project_create', arguments: { name: '全局工作流共用验收 ' + name, idempotencyKey: 'installed-global-project-' + name } });
      assert.ok(Value.Check(ProjectCreateOutputSchema, sharedProject.structuredContent));
      const sharedProduction = await client.callTool({ name: 'production_read', arguments: { scopeRef: sharedProject.structuredContent.scope.scopeRef } });
      assert.ok(Value.Check(ProductionReadOutputSchema, sharedProduction.structuredContent));
      assert.equal(sharedProduction.structuredContent.defaultWorkflowRef, sharedGlobalRef);
      assert.ok(sharedProduction.structuredContent.workflows.some(row => row.workflowRef === sharedGlobalRef && row.libraryScope === 'global'));
      const checkedWorkflow = await client.callTool({ name: 'workflow_check', arguments: { scopeRef: created.scope.scopeRef, workflowRef: installedWorkflowRef, expectedWorkflowVersion: 1 } });
      assert.ok(Value.Check(WorkflowCheckOutputSchema, checkedWorkflow.structuredContent));
      assert.equal(checkedWorkflow.structuredContent.status, 'unavailable');
      const productionAfter = await client.callTool({ name: 'production_read', arguments: { scopeRef: created.scope.scopeRef } });
      assert.ok(Value.Check(ProductionReadOutputSchema, productionAfter.structuredContent));
      assert.equal(productionAfter.structuredContent.workflows.find(row => row.workflowRef === installedWorkflowRef)?.referenceMediaSlots?.[0]?.optional, true);
      assert.equal(productionAfter.structuredContent.jobs.length, 0);
      checks.push('installed original workflow import, optional audio and readonly unavailable-server check via ' + name);
      const listed = await client.callTool({ name: 'project_list', arguments: {} });
      assert.ok(JSON.stringify(listed.structuredContent).includes('发行包持久化验收'));
      const overview = await client.callTool({ name: 'project_overview', arguments: { projectRef: created.project.projectRef } });
      assert.ok(Value.Check(ProjectOverviewOutputSchema, overview.structuredContent));
      assert.equal(overview.structuredContent.scope.scopeRef, created.scope.scopeRef);
      assert.equal(overview.structuredContent.coverage.historyIncluded, false);
      assert.equal(overview.structuredContent.production.videoJobs.active, 0);
      assert.ok(JSON.stringify(overview.structuredContent).length < 10000);
      const resumed = await client.callTool({ name: 'context_read', arguments: { scopeRef: created.scope.scopeRef } });
      assert.deepEqual(resumed.structuredContent, content);
    }
    checks.push('packaged compact project overview shares current counts across client bridges without returning history or workflow payloads');
    for (const [index, client] of clients.entries()) {
      const project = await client.callTool({ name: 'project_create', arguments: { name: '发行小说改编验收-' + index, idempotencyKey: 'adapt-project-' + index } });
      assert.ok(Value.Check(ProjectCreateOutputSchema, project.structuredContent));
      const scopeRef = project.structuredContent.scope.scopeRef;
      const novelInput = { scopeRef, expectedRevision: project.structuredContent.scope.revision, idempotencyKey: 'novel-' + index, title: '第一章', text: '她抱着牌位。师父推门进来。', locator: '第一章第一段' };
      const imported = await client.callTool({ name: 'novel_source_import', arguments: novelInput });
      assert.ok(Value.Check(ChangesCommitOutputSchema, imported.structuredContent));
      const repeated = await client.callTool({ name: 'novel_source_import', arguments: novelInput });
      assert.deepEqual(repeated.structuredContent, { ...imported.structuredContent, replayed: true });
      const sourceRef = imported.structuredContent.created[0]!.ref;
      const saved = await client.callTool({ name: 'changes_commit', arguments: { scopeRef, expectedRevision: imported.structuredContent.revision, idempotencyKey: 'adapt-' + index, summary: '保存改编与候选', operations: [
        { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门口', body: '她抱着牌位。师父伸手拿走牌位。' } } },
        { action: 'entity_create', localRef: 'new:adapt', payload: { entityType: 'AdaptationPlan', data: { title: '首章改编', sourceRefs: [sourceRef], mappings: [{ sourceRef, targetRefs: ['new:scene'], approach: '外显反差。' }] } } },
        { action: 'entity_create', localRef: 'new:idea', payload: { entityType: 'DevelopmentProposal', data: { title: '装死躲债', status: 'proposed', contextRefs: ['new:adapt'], resultRefs: ['new:scene'] } } },
      ] } });
      assert.ok(Value.Check(ChangesCommitOutputSchema, saved.structuredContent));
      const crossRead = await clients[(index + 1) % clients.length]!.callTool({ name: 'context_read', arguments: { scopeRef } });
      assert.ok(Value.Check(ContentReadOutputSchema, crossRead.structuredContent));
      assert.equal(crossRead.structuredContent.ontology.version, '0.4.0');
      assert.equal(crossRead.structuredContent.entities.length, 4);
      const source = crossRead.structuredContent.entities.find(row => row.entityRef === sourceRef)!;
      assert.ok(source.payload.entityType === 'Source'); assert.equal(source.payload.data.excerpt, novelInput.text); assert.equal(source.payload.data.document?.part, 1);
      const idea = crossRead.structuredContent.entities.find(row => row.payload.entityType === 'DevelopmentProposal')!;
      assert.ok(idea.payload.entityType === 'DevelopmentProposal'); assert.equal(idea.payload.data.status, 'proposed');
      checks.push('packaged novel import retry, adaptation mapping and separate plot proposal shared across clients ' + index);
      const person = await client.callTool({ name: 'changes_commit', arguments: { scopeRef, expectedRevision: saved.structuredContent.revision,
        idempotencyKey: 'prepare-person', summary: '图片组合保存验收', operations: [
          { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '图片验收人物' } } },
        ] } });
      assert.ok(Value.Check(ChangesCommitOutputSchema, person.structuredContent));
      const characterRef = person.structuredContent.created[0]!.ref;
      const args = { scopeRef, characterRef, expectedMediaRevision: 'media:empty', idempotencyKey: 'prepare-image',
        look: { mode: 'save', name: '蓝衣', description: '蓝色服装。' }, requirement: { purpose: 'full_body', brief: '完整全身三视图。' },
        prompt: { framing: 'head_to_toe', focus: '身份服装', text: '蓝色服装同一人物的正侧背全身图。' }, source: { kind: 'ai', note: '安装包协议验收' } };
      const prepared = await client.callTool({ name: 'image_prepare', arguments: args });
      assert.ok(Value.Check(ImagePrepareOutputSchema, prepared.structuredContent));
      assert.deepEqual((await client.callTool({ name: 'image_prepare', arguments: args })).structuredContent, { ...prepared.structuredContent, replayed: true });
      const compact = await clients[(index + 1) % clients.length]!.callTool({ name: 'asset_context_read', arguments: { scopeRef, characterRef } });
      assert.ok(Value.Check(MediaReadOutputSchema, compact.structuredContent));
      assert.equal(compact.structuredContent.promptsIncluded, false); assert.equal(compact.structuredContent.promptCount, 1);
      assert.equal(compact.structuredContent.prompts.length, 0); assert.equal(compact.structuredContent.requirements.length, 1);
      const full = await client.callTool({ name: 'asset_context_read', arguments: { scopeRef, characterRef, detail: 'full' } });
      assert.ok(Value.Check(MediaReadOutputSchema, full.structuredContent));
      assert.equal(full.structuredContent.prompts[0]!.promptRef, prepared.structuredContent.prepared.promptRef);
      checks.push('packaged atomic image preparation replay and compact/full asset reads shared across clients ' + index);

    }
    checks.push('retired inference tools are absent from packaged discovery');
    for (const client of clients) { const catalog = await client.listTools(); for (const name of ['decision_evaluate', 'research_claim_check', 'continuity_pair_check']) assert.ok(!catalog.tools.some(t => t.name === name)); }
    const reader = clients[codexOnly ? 0 : 1]!;
    const scene = content.entities.find(e => e.payload.entityType === 'Scene')!;
    assert.ok(scene.payload.entityType === 'Scene');
    const beforeBlocks = scene.payload.data.blocks!;
    const edited = await clients[0]!.callTool({ name: 'changes_commit', arguments: { scopeRef: created.scope.scopeRef, expectedRevision: content.revision, idempotencyKey: 'installed-scene-edit', summary: '只改一句对白', operations: [{ action: 'scene_edit', sceneRef: scene.entityRef, edits: [{ action: 'update', blockRef: beforeBlocks[1]!.blockRef, changes: { kind: 'dialogue', text: '明天我陪你来。' } }] }] } });
    assert.ok(Value.Check(ChangesCommitOutputSchema, edited.structuredContent));
    const resumedScene = await reader.callTool({ name: 'context_read', arguments: { scopeRef: created.scope.scopeRef, entityRef: scene.entityRef } });
    assert.ok(Value.Check(ContentReadOutputSchema, resumedScene.structuredContent));
    const payload = resumedScene.structuredContent.entities[0]!.payload; assert.ok(payload.entityType === 'Scene');
    assert.deepEqual(payload.data.blocks, [beforeBlocks[0], { ...beforeBlocks[1], text: '明天我陪你来。' }]);
    const historical = await reader.callTool({ name: 'context_read', arguments: { scopeRef: created.scope.scopeRef, revision: content.revision } });
    assert.deepEqual(historical.structuredContent, content);
    checks.push('packaged structured scene edits retain block references and history across stdio reads');
    const history = await reader.callTool({ name: 'versions_list', arguments: { scopeRef: created.scope.scopeRef } });
    assert.ok(Value.Check(VersionsListOutputSchema, history.structuredContent));
    assert.deepEqual(history.structuredContent.versions.map(v => v.revision), [edited.structuredContent.revision, content.revision, created.scope.revision]);
    const difference = await reader.callTool({ name: 'versions_compare', arguments: { scopeRef: created.scope.scopeRef, fromRevision: content.revision, toRevision: edited.structuredContent.revision } });
    assert.ok(Value.Check(VersionsCompareOutputSchema, difference.structuredContent));
    assert.equal(difference.structuredContent.total, 1);
    const change = difference.structuredContent.differences[0]!;
    assert.ok(change.kind === 'entity'); assert.deepEqual(change.before, scene); assert.deepEqual(change.after, resumedScene.structuredContent.entities[0]);
    const restoreArguments = { scopeRef: created.scope.scopeRef, expectedRevision: edited.structuredContent.revision, idempotencyKey: 'installed-version-restore', summary: '恢复修改前场次', operations: [{ action: 'restore_revision', revision: content.revision }] };
    const restored = await clients[0]!.callTool({ name: 'changes_commit', arguments: restoreArguments });
    assert.ok(Value.Check(ChangesCommitOutputSchema, restored.structuredContent));
    const restoredContent = await request('/api/context/read', { scopeRef: created.scope.scopeRef });
    assert.ok(Value.Check(ContentReadOutputSchema, restoredContent));
    assert.deepEqual(restoredContent.entities.map(e => e.payload), content.entities.map(e => e.payload));
    const retained = await reader.callTool({ name: 'context_read', arguments: { scopeRef: created.scope.scopeRef, revision: edited.structuredContent.revision, entityRef: scene.entityRef } });
    assert.deepEqual(retained.structuredContent, resumedScene.structuredContent);
    await command(process.execPath, [launcher, 'stop']); await command(process.execPath, [launcher, 'start']);
    assert.deepEqual(await request('/api/context/read', { scopeRef: created.scope.scopeRef }), restoredContent);
    assert.deepEqual(await request('/api/changes/commit', restoreArguments), { ...restored.structuredContent, replayed: true });
    const restoredHistory = await request('/api/versions/list', { scopeRef: created.scope.scopeRef });
    assert.ok(Value.Check(VersionsListOutputSchema, restoredHistory));
    assert.equal(restoredHistory.versions[0]!.restoredFrom, content.revision);
    assert.equal(restoredHistory.versions[0]!.parentRevision, edited.structuredContent.revision);
    checks.push('packaged version comparison and restore retain replaced history, metadata and idempotency after restart');
    const evidenceSaved = await clients[0]!.callTool({ name: 'changes_commit', arguments: {
      scopeRef: created.scope.scopeRef, expectedRevision: restored.structuredContent.revision, idempotencyKey: 'installed-evidence-impact', summary: '保存合成资料引用以核对影响查询', operations: [
        { action: 'entity_create', localRef: 'new:source', payload: { entityType: 'Source', data: { title: '合成核对资料', kind: 'user', excerpt: '场次的营业时间仍需核实。' } } },
        { action: 'claim_create', localRef: 'new:citation', claim: { subjectRef: scene.entityRef, predicate: 'state', object: { kind: 'text', value: '营业时间仍需核实。' }, text: '营业时间仍需核实。', perspective: { kind: 'hypothesis' }, narrativeScope: {}, status: 'proposed', evidenceRefs: ['new:source'] } },
      ],
    } });
    assert.ok(Value.Check(ChangesCommitOutputSchema, evidenceSaved.structuredContent));
    const sourceRef = evidenceSaved.structuredContent.created.find(r => r.localRef === 'new:source')!.ref;
    const citationRef = evidenceSaved.structuredContent.created.find(r => r.localRef === 'new:citation')!.ref;
    const impactInput = { scopeRef: created.scope.scopeRef, entityRef: sourceRef };
    const impact = await reader.callTool({ name: 'impact_assess', arguments: impactInput });
    assert.ok(Value.Check(ImpactOutputSchema, impact.structuredContent));
    assert.deepEqual(impact.structuredContent.affected, []);
    assert.deepEqual(impact.structuredContent.evidenceAffected, [{ claimRef: citationRef, subjectRef: scene.entityRef }]);
    assert.equal(impact.structuredContent.evidenceTruncated, false);
    await command(process.execPath, [launcher, 'stop']); await command(process.execPath, [launcher, 'start']);
    assert.deepEqual(await request('/api/impact/assess', impactInput), impact.structuredContent);
    checks.push('installed MCP and HTTP distinguish direct evidence review from dependency propagation and preserve results after restart');
    {
      const project = await request('/api/projects/create', { name: '发行包待核对保存验收', idempotencyKey: 'pending-review-project' });
      assert.ok(Value.Check(ProjectCreateOutputSchema, project));
      const scopeRef = project.scope.scopeRef;
      const pending = await clients[0]!.callTool({ name: 'changes_commit', arguments: { scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'save-client-decision', summary: '保存原话和暂未核对的决定', operations: [
        { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: '钥匙先留在柜台。' } } },
        { action: 'entity_create', localRef: 'new:decision', payload: { entityType: 'UserDecision', data: { title: '钥匙去向', text: '钥匙留在柜台。', sourceRef: 'new:words' } } },
        { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '钥匙最后放哪？', status: 'resolved', resolution: '留在柜台。', decisionRef: 'new:decision' } } },
      ] } });
      assert.ok(Value.Check(ChangesCommitOutputSchema, pending.structuredContent));
      const read = await reader.callTool({ name: 'context_read', arguments: { scopeRef } });
      assert.ok(Value.Check(ContentReadOutputSchema, read.structuredContent));
      const choice = read.structuredContent.entities.find(e => e.payload.entityType === 'UserDecision')!;
      const question = read.structuredContent.entities.find(e => e.payload.entityType === 'OpenQuestion')!;
      assert.equal(choice.pendingReview, undefined); assert.equal(choice.confirmation, undefined);
      assert.ok(question.payload.entityType === 'OpenQuestion'); assert.equal(question.payload.data.status, 'resolved');
      assert.deepEqual(read.structuredContent.reviewRefs, []);
      await command(process.execPath, [launcher, 'stop']); await command(process.execPath, [launcher, 'start']);
      assert.deepEqual(await request('/api/context/read', { scopeRef }), read.structuredContent);
      checks.push('client-authored decision and resolved answer survive packaged restart');

      const directProject = await request('/api/projects/create', { name: '发行包本地决定验收', idempotencyKey: 'local-decision-project' });
      assert.ok(Value.Check(ProjectCreateOutputSchema, directProject));
      const directScope = directProject.scope.scopeRef;
      const words = '我决定把结尾留白。';
      const direct = await clients[0]!.callTool({ name: 'changes_commit', arguments: { scopeRef: directScope, expectedRevision: directProject.scope.revision, idempotencyKey: 'literal-decision', summary: '逐字保存用户决定', operations: [
        { action: 'entity_create', localRef: 'new:words', payload: { entityType: 'Source', data: { title: '用户原话', kind: 'user', excerpt: words } } },
        { action: 'entity_create', localRef: 'new:decision', payload: { entityType: 'UserDecision', data: { title: '用户原话', text: words, sourceRef: 'new:words' } } },
      ] } });
      assert.ok(Value.Check(ChangesCommitOutputSchema, direct.structuredContent));
      const directRead = await reader.callTool({ name: 'context_read', arguments: { scopeRef: directScope } });
      assert.ok(Value.Check(ContentReadOutputSchema, directRead.structuredContent));
      const directChoice = directRead.structuredContent.entities.find(e => e.payload.entityType === 'UserDecision')!;
      assert.equal(directChoice.confirmation, undefined); assert.equal(directChoice.contextVersions?.length, 1);
      assert.deepEqual(directRead.structuredContent.reviewRefs, []);
      await command(process.execPath, [launcher, 'stop']); await command(process.execPath, [launcher, 'start']);
      assert.deepEqual(await request('/api/context/read', { scopeRef: directScope }), directRead.structuredContent);
      checks.push('installed service preserves client-authored decisions without software semantic classification');
    }


    // One shared recycle group crosses the installed WorkBuddy/Codex bridges and
    // an actual service restart; HTTP observes the same current content.
    const recycleProject = await request('/api/projects/create', { name: '发行包删除恢复验收', idempotencyKey: 'packaged-recycle-project' });
    assert.ok(Value.Check(ProjectCreateOutputSchema, recycleProject));
    const recycleScope = recycleProject.scope.scopeRef;
    const seeded = await request('/api/changes/commit', { scopeRef: recycleScope, expectedRevision: recycleProject.scope.revision, idempotencyKey: 'packaged-recycle-scene', summary: '隔离发行包回收站测试', operations: [
      { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '发行包待删场次', blocks: [] } } },
    ] });
    assert.ok(Value.Check(ChangesCommitOutputSchema, seeded));
    const sceneTarget = { kind: 'entity', ref: seeded.created[0]!.ref };
    const recycleWriter = clients[clients.length - 1]!;
    const deletePreview = await recycleWriter.callTool({ name: 'content_delete_preview', arguments: { scopeRef: recycleScope, targets: [sceneTarget] } });
    assert.ok(Value.Check(Recycle.RecyclePreviewOutputSchema, deletePreview.structuredContent));
    assert.deepEqual(deletePreview.structuredContent.blockers, []);
    const deleteArguments = { scopeRef: recycleScope, targets: [sceneTarget], expectedCatalogVersion: deletePreview.structuredContent.catalogVersion, includeDependents: true, reason: '发行包隔离删除验收', idempotencyKey: 'packaged-recycle-delete' };
    const deleted = await recycleWriter.callTool({ name: 'content_delete', arguments: deleteArguments });
    assert.ok(Value.Check(Recycle.RecycleWriteOutputSchema, deleted.structuredContent));
    const deletedContent = await request('/api/context/read', { scopeRef: recycleScope });
    assert.ok(Value.Check(ContentReadOutputSchema, deletedContent));
    assert.equal(deletedContent.entities.length, 0);
    const deleteReplay = await recycleWriter.callTool({ name: 'content_delete', arguments: deleteArguments });
    assert.deepEqual(deleteReplay.structuredContent, { ...deleted.structuredContent, replayed: true });
    await command(process.execPath, [launcher, 'stop']); await command(process.execPath, [launcher, 'start']);
    const trash = await clients[0]!.callTool({ name: 'recycle_bin_read', arguments: { scopeRef: recycleScope } });
    assert.ok(Value.Check(Recycle.RecycleReadOutputSchema, trash.structuredContent));
    assert.equal(trash.structuredContent.entries.length, 1);
    const restoreCatalog = await clients[0]!.callTool({ name: 'content_catalog_read', arguments: { scopeRef: recycleScope } });
    assert.ok(Value.Check(Recycle.RecycleCatalogOutputSchema, restoreCatalog.structuredContent));
    const recovered = await clients[0]!.callTool({ name: 'recycle_bin_restore', arguments: { scopeRef: recycleScope, trashRef: deleted.structuredContent.trashRef, expectedCatalogVersion: restoreCatalog.structuredContent.catalogVersion, idempotencyKey: 'packaged-recycle-restore' } });
    assert.ok(Value.Check(Recycle.RecycleWriteOutputSchema, recovered.structuredContent));
    const recoveredContent = await request('/api/context/read', { scopeRef: recycleScope });
    assert.ok(Value.Check(ContentReadOutputSchema, recoveredContent));
    assert.equal(recoveredContent.entities[0]!.entityRef, sceneTarget.ref);
    checks.push('packaged shared deletion, idempotent retry and recycle recovery cross installed client bridges and survive service restart');

  } finally { await Promise.all(clients.map(client => client.close())); }
  assert.ok(JSON.parse(await command(process.execPath, [launcher, 'status'])).running);
  checks.push('stdio client reads shared data; bridge closure leaves service running');
  const url = (await command(process.execPath, [launcher, 'open', '--print-url'])).trim();
  assert.equal(url, origin + '/');
  const password = 'isolated-acceptance-password';
  const setupResponse = await fetch(origin + '/api/session/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) });
  assert.equal(setupResponse.status, 200);
  assert.equal((await command(process.execPath, [launcher, 'open', '--print-url'])).trim(), origin + '/');
  await command(process.execPath, [launcher, 'stop']); await command(process.execPath, [launcher, 'start']);
  const loginResponse = await fetch(origin + '/api/session/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password }) });
  assert.equal(loginResponse.status, 200);
  const cookie = loginResponse.headers.get('set-cookie'); assert.ok(cookie);
  const projectsResponse = await fetch(origin + '/api/projects/list', { method: 'POST', headers: { 'content-type': 'application/json', cookie, 'x-narrativeos-csrf': (await loginResponse.json() as { csrf: string }).csrf }, body: '{}' });
  assert.equal(projectsResponse.status, 200);
  assert.ok((await projectsResponse.json() as { projects: unknown[] }).projects.length > 0);
  checks.push('first-run password setup, stable open URL, login and works list survive restart');
  const evidence = { installationMode: reuseRoot ? 'isolated_exact_installed_package' : publicRegistry ? 'anonymous_public_registry_install' : 'fresh_local_tgz_install', freshRendererDownloadTested: !reuseRoot, checkedAt: new Date().toISOString(), version: manifest.version, platform: process.platform, architecture: process.arch, node: process.version, elapsedMs: Date.now() - started, checks,  actualClientAppsTested: false, publicRegistryTested: publicRegistry };
  await mkdir('.narrativeos/evidence', { recursive: true }); await writeFile('.narrativeos/evidence/install.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  try {
    const launcherExists = await access(launcher).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    if (launcherExists) await command(process.execPath, [launcher, 'stop']);
    await rm(scratch, { recursive: true, force: true });
  }
  catch { console.error(`未确认停止，保留隔离验收目录用于诊断：${scratch}`); }
}
