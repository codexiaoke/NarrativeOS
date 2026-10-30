// Real-host acceptance fixture. No installed data, account credentials, paid
// generation or remote compute. The bridge uses the same standard MCP transport.
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { createApplication } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createFilmRenderer, createMediaInspector } from '@narrativeos/adapters/rendering';
import { createMediaFiles, createVideoFiles, createRecycleFiles, loadGuidanceCatalog, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createServer } from '@narrativeos/server/http';

const bridgeAt = process.argv.indexOf('--bridge');
if (bridgeAt >= 0) {
  const config = JSON.parse(await readFile(process.argv[bridgeAt + 1]!, 'utf8')) as { address: string; token: string };
  const remote = new Client({ name: 'workbuddy-acceptance-bridge', version: '1' });
  await remote.connect(new StreamableHTTPClientTransport(new URL(config.address + '/mcp'), { requestInit: { headers: {
    authorization: 'Bearer ' + config.token, 'x-narrativeos-read-format': 'compact-v3', 'x-narrativeos-profile': 'creation',
  } } }) as unknown as Transport);
  const server = new Server({ name: 'NarrativeOS', version: 'guidance-acceptance' }, { capabilities: { tools: {} }, instructions: remote.getInstructions() ?? '' });
  server.setRequestHandler(ListToolsRequestSchema, req => remote.listTools(req.params));
  server.setRequestHandler(CallToolRequestSchema, req => remote.callTool(req.params));
  let closed = false;
  const close = async () => { if (closed) return; closed = true; await server.close(); await remote.close(); };
  process.stdin.once('end', () => { void close(); });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => { void close(); });
  await server.connect(new StdioServerTransport());
} else {
  const resumeAt = process.argv.indexOf('--resume');
  const previous = resumeAt >= 0 ? JSON.parse(await readFile(join(process.argv[resumeAt + 1]!, 'session.json'), 'utf8')) as { root: string; token: string; address: string } : undefined;
  const root = previous?.root ?? await mkdtemp(join(tmpdir(), 'narrativeos-workbuddy-guidance-'));
  const db = createSqlitePersistence({ databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  const app = createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json')),
    guidanceCatalog: loadGuidanceCatalog(resolve('skills'), resolve('integrations/guidance/catalog.json')),
    mediaInspector: createMediaInspector({ root: join(root, 'inspections'), videoRoot: join(root, 'video') }),
    filmRenderer: createFilmRenderer({ root: join(root, 'films'), videoRoot: join(root, 'video'), imageRoot: join(root, 'media'), referenceRoot: join(root, 'references'), fontPath: resolve('packaging/fonts/NotoSansSC-Regular.otf') }),
    mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')),
    recycleFiles: createRecycleFiles({ media: join(root, 'media'), video: join(root, 'video'), references: join(root, 'references'), films: join(root, 'films') }),
    getComfyUrl: async () => '', comfy: { submit: async () => { throw new Error('External generation is prohibited in this fixture'); },
      inspect: async () => { throw new Error('No generation task exists'); }, reconcile: async () => undefined, collect: async () => { throw new Error('No remote media'); } },
  });
  const audit = (row: Record<string, unknown>) => appendFileSync(join(root, 'audit.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n', { mode: 0o600 });
  const readGuide = app.guidance.read;
  app.guidance.read = (input, context) => {
    const result = readGuide(input, context);
    audit({ kind: 'guidance', clientId: context.clientId, topic: input.topic, guideRef: result.guideRef, offset: result.offset,
      resourceVersion: result.resourceVersion, contentSha256: createHash('sha256').update(result.content).digest('hex'), nextOffset: result.nextOffset });
    return result;
  };
  const token = previous?.token ?? randomUUID();
  const server = createServer({ application: app, instanceId: 'workbuddy-guidance-isolation', credentials: [{ token,
    context: { clientId: 'workbuddy', permissions: ['read', 'write'], allowedProjectRefs: null } }] });
  server.addHook('preHandler', async request => {
    const body = request.body as { method?: string; params?: { name?: string } } | undefined;
    if (request.url === '/mcp' && body?.method === 'tools/call') audit({ kind: 'tool_request', name: body.params?.name });
  });
  const ctx = { clientId: 'acceptance-fixture-seed', permissions: ['read', 'write'] as const, allowedProjectRefs: null };
  const project = app.projectCreate({ name: '桥下书摊', idempotencyKey: 'fixture-project' }, ctx), scopeRef = project.scope.scopeRef;
  const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'fixture-story', summary: '固定验收夹具，不是创作质量结论', operations: [
    { action: 'entity_create', localRef: 'new:lin', payload: { entityType: 'Character', data: { name: '小林', description: '27岁，女，帮阿姨看旧书摊。米白长袖、蓝牛仔裤、墨绿短围裙和灰运动鞋。与阿姨相处熟悉，想帮忙时常抢着做。' } } },
    { action: 'entity_create', localRef: 'new:aunt', payload: { entityType: 'Character', data: { name: '陈阿姨', description: '小林的阿姨，经营桥下旧书摊，收钱仔细，习惯自己归还零钱。' } } },
    { action: 'entity_create', localRef: 'new:place', payload: { entityType: 'Location', data: { name: '桥下旧书摊', description: '雨后的桥洞下，一张木桌摆旧书，桌角有零钱盒和纸袋。' } } },
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '雨停之后', characterRefs: ['new:lin', 'new:aunt'], locationRef: 'new:place', blocks: [
      { blockRef: 'new:b1', kind: 'action', text: '雨停了。小林把桌上的旧书装进纸袋，陈阿姨从零钱盒里数出两枚硬币。', characterRefs: ['new:lin', 'new:aunt'] },
      { blockRef: 'new:b2', kind: 'dialogue', speakerRef: 'new:lin', text: '阿姨，我装好这袋就回去了。' },
      { blockRef: 'new:b3', kind: 'action', text: '陈阿姨把两枚硬币递回给小林。小林接住，放进桌角的零钱盒。', characterRefs: ['new:aunt', 'new:lin'] },
      { blockRef: 'new:b4', kind: 'dialogue', speakerRef: 'new:aunt', text: '好的，谢谢你对我工作的帮助。' },
    ] } } },
  ] }, ctx);
  const ref = (name: string) => saved.created.find(row => row.localRef === 'new:' + name)!.ref;
  const prepared = app.media!.imagePrepare({ scopeRef, expectedMediaRevision: 'media:empty', idempotencyKey: 'fixture-look', characterRef: ref('lin'),
    look: { mode: 'save', name: '小林的书摊日常', description: '米白长袖、蓝牛仔裤、墨绿短围裙、灰运动鞋，与人物说明一致。' },
    requirement: { purpose: 'full_body', brief: '测试人物设定板：左侧大幅脸部特写，右侧正侧背完整全身三视图。' },
    prompt: { framing: 'head_to_toe', focus: '同一身份和装造的完整设定板', text: '单张人物设定板，左侧正面脸部特写，右侧正面、侧面、背面头脚完整全身三视图，统一浅灰背景。' },
    source: { kind: 'ai', note: '固定测试用途，不请求图片生成；候选原图复用本软件内置原创资料。' } }, ctx);
  const image = await readFile('craft/media/95ac9c26ced1398f8f68a39c4bb621f65337876ada27f33bb6de660d165a08c9.png');
  const imported = await app.media!.assetImport({ scopeRef, expectedMediaRevision: prepared.revision, idempotencyKey: 'fixture-image',
    requirementRef: prepared.prepared.requirementRef, promptRef: prepared.prepared.promptRef, declaredMimeType: 'image/png', dataBase64: image.toString('base64'), source: { kind: 'user_import' } }, ctx);
  const address = await server.listen({ host: '127.0.0.1', port: previous ? Number(new URL(previous.address).port) : 0 });
  const sessionPath = join(root, 'session.json');
  await writeFile(sessionPath, JSON.stringify({ address, token, root, scopeRef, projectRef: project.project.projectRef,
    sceneRef: ref('scene'), linRef: ref('lin'), candidateRef: imported.ref, requirementRef: prepared.prepared.requirementRef }), { mode: 0o600 });
  console.log(JSON.stringify({ root, address, sessionPath, pid: process.pid }));
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => { void server.close().then(() => { db.close(); process.exit(0); }); });
}
