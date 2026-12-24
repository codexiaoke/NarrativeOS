import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, createOutputArtifactFiles, createH3LatentFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient, MediaInspector } from '@narrativeos/core/ports';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProductionReadOutputSchema, type ContinuationDependencyInput, type VideoBatchSubmitInput } from '@narrativeos/contracts/production';

const ctx: ExecutionContext = { clientId: 'queue-test', permissions: ['read', 'write'], allowedProjectRefs: null };
const source = { kind: 'user' as const, note: '用户预先明确接续关系与上下文；隔离调度验收，不是画面质量通过。' };
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const invalid = (error: unknown) => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT';
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-queued-latent-'));
  const options = { databasePath: join(dir, 'state.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') };
  let db = createSqlitePersistence(options);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const videoSize = 24 * 57 * 2 * 2 * 4, audioSize = 32 * 2 * 320 * 4;
  const header = Buffer.from(JSON.stringify({ 'latent.0.0': { dtype: 'F32', shape: [1, 24, 57, 2, 2], data_offsets: [0, videoSize] },
    'latent.0.1': { dtype: 'F32', shape: [1, 32, 2, 320], data_offsets: [videoSize, videoSize + audioSize] } }));
  const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(header.length));
  const latent = Buffer.concat([size, header, Buffer.alloc(videoSize + audioSize)]), sha256 = hash(latent), packId = 'a'.repeat(32);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
  const wav = Buffer.alloc(44); wav.write('RIFF'); wav.write('WAVE', 8);
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 16]), Buffer.from('ftypisom0000')]);
  const files: Record<string, Buffer> = { 'frame-000000.png': png, 'native-audio.wav': wav, 'executed-api.json': Buffer.from('{}'), 'latent.safetensors': latent };
  const manifest = Buffer.from(JSON.stringify({ schemaVersion: 1, status: 'auxiliary_files_saved', packId,
    files: Object.entries(files).map(([file, bytes]) => ({ file, sizeBytes: bytes.length, sha256: hash(bytes) })) }));
  const submissions: Parameters<ComfyClient['submit']>[0][] = [];
  let failSubmit = false, uncertainSubmit = false, serverReady = true;
  const comfy: ComfyClient = {
    async checkWorkflow() { return { status: serverReady ? 'ready' : 'unavailable', message: serverReady ? 'ready' : '实例未开机', issues: [], truncated: false }; },
    async submit(input) { submissions.push(input); if (input.latentReferences) assert.deepEqual(await input.readLatentArtifact!(input.latentReferences[0]!.sha256), latent);
      if (failSubmit || uncertainSubmit) throw Object.assign(new Error('simulated'), { uncertain: uncertainSubmit }); return { promptId: input.jobRef }; },
    async inspect() { return { status: 'complete', filename: 'shot.mp4', subfolder: '', type: 'output', pack: { filename: 'manifest.json', subfolder: `narrativeos_packs/${packId}`, type: 'output' } }; },
    async reconcile(input) { return { promptId: input.jobRef }; },
    async collect(input) { return input.filename === 'manifest.json' ? manifest : files[input.filename] ?? mp4; },
  };
  const mediaInspector: MediaInspector = {
    async inspect(sourceSha256, selection) { return { inspectionRef: 'b'.repeat(64), sourceSha256, processorVersion: '1', durationSeconds: 8,
      fps: 24, width: 32, height: 32, hasAudio: true, selection, artifacts: [] }; },
    async lookup() { throw new Error('unused'); }, async file() { throw new Error('unused'); },
  };
  const application = () => createApplication({ persistence: db, system, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.2.0/manifest.json')),
    mediaFiles: createMediaFiles(join(dir, 'media')), videoFiles: createVideoFiles(join(dir, 'video')), outputArtifactFiles: createOutputArtifactFiles(join(dir, 'video')),
    h3LatentFiles: createH3LatentFiles(join(dir, 'video')), mediaInspector, comfy, getComfyUrl: async () => 'https://comfy.example.test' });
  let app = application();
  const project = app.projectCreate({ name: '续接队列', idempotencyKey: 'project' }, ctx), scopeRef = project.scope.scopeRef;
  return { dir, latent, sha256, scopeRef, submissions,
    get app() { return app; }, get production() { return app.production!; }, get db() { return db; },
    restart() { db.close(); db = createSqlitePersistence(options); app = application(); },
    fail() { failSubmit = true; }, uncertain() { uncertainSubmit = true; },
    setServerReady(value: boolean) { serverReady = value; },
    read() { return app.production!.productionRead({ scopeRef }, ctx); },
    base() { return { scopeRef, expectedProductionRevision: app.production!.productionRead({ scopeRef }, ctx).revision, idempotencyKey: system.newRef('op') }; },
    async prepare() {
      const saved = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'story', summary: '已定连续动作', operations: [
        { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '桌旁', blocks: [{ blockRef: 'new:block', kind: 'action', text: '连续翻书。' }] } } },
      ] }, ctx);
      const sceneRef = saved.created.find(x => x.localRef === 'new:scene')!.ref, blockRef = saved.created.find(x => x.localRef === 'new:block')!.ref;
      const base = () => this.base();
      const graph = { '1': { class_type: 'Text', inputs: { text: 'draft' } }, '2': { class_type: 'Duration', inputs: { seconds: 8 } },
        '3': { class_type: 'Output', inputs: {} }, '4': { class_type: 'NarrativeOSOutputPack', inputs: {} },
        '5': { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } },
        '6': { class_type: 'NarrativeOSH3Continuation', inputs: { context_frames: 22, source_end_frames: 192, strategy: 'guide' } } };
      const workflow = this.production.workflowRegister({ ...base(), name: '用户AV API图', fileName: 'user-api.json', apiJson: JSON.stringify(graph),
        promptPort: { nodeId: '1', inputName: 'text' }, durationControl: { port: { nodeId: '2', inputName: 'seconds' }, unit: 'seconds', minimum: 1, maximum: 14.375, integer: false },
        imageSlots: [], outputNodeId: '3', outputPackNodeId: '4', source,
        latentSlots: [{ slotId: 'av', label: '上段AV', optional: true, format: 'narrativeos-h3-av-v1', port: { nodeId: '5', inputName: 'filename' }, sha256Port: { nodeId: '5', inputName: 'sha256' } }],
        continuationControls: { strategy: 'guide', unit: 'frames', sourceEndPort: { nodeId: '6', inputName: 'source_end_frames' }, contextPort: { nodeId: '6', inputName: 'context_frames' }, strategyPort: { nodeId: '6', inputName: 'strategy' } },
      }, ctx);
      const plans = [0, 1, 2].map(index => {
        const shot = this.production.shotSave({ ...base(), sceneRef, blockRefs: [blockRef], title: '段'+index, action: '连续翻书', camera: '同侧固定镜头', durationSeconds: 8,
          characterRefs: [], visualSubjectRefs: [], source }, ctx);
        const prompt = this.production.videoPromptSave({ ...base(), shotRef: shot.ref, positive: '段'+index, source }, ctx);
        return this.production.videoPlanSave({ ...base(), shotRef: shot.ref, promptRef: prompt.ref, workflowRef: workflow.ref, generationDuration: 8,
          generationMode: index ? 'latent_continuation' : 'independent', references: [] }, ctx);
      });
      return plans;
    },
  };
}
const dependency = (itemIndex: number): ContinuationDependencyInput => ({ source: { kind: 'batch_item', itemIndex }, sourceEnd: 'artifact_end',
  slotId: 'av', artifactFilename: 'latent.safetensors', contextSeconds: 22/24, newContentStartSeconds: 22/24, newContentDurationSeconds: 170/24, note: '客户端已声明末尾22帧上下文，取全归档结束点，不选择最新候选。' });
async function complete(f: ReturnType<typeof fixture>, jobRef: string) { for (let step=0;step<3;step++) await f.production.advanceJob(f.scopeRef,jobRef); }
async function batch(f: ReturnType<typeof fixture>, items: VideoBatchSubmitInput['items']) {
  const input = { ...f.base(), name: '三段明确依赖', source, items };
  const receipt = await f.production.videoBatchSubmit(input,ctx);
  return { input, receipt, jobs: f.read().batches!.find(x=>x.batchRef===receipt.ref)!.items.map(x=>x.jobRef) };
}

test('真实归档回收后后台绑定明确前项，三段跨重启接续、幂等与谱系保持，不依赖客户端追加提交',async t=>{
  const f=fixture(t),plans=await f.prepare();
  const b=await batch(f,plans.map((p,i)=>({planRef:p.ref,expectedPlanVersion:1,...(i?{continuationFrom:dependency(i-1)}:{})})));
  const [a,bRef,c]=b.jobs as [string,string,string];
  assert.equal(f.read().jobs.filter(x=>x.status==='queued').length,3);
  assert.equal(f.read().jobs.find(x=>x.jobRef===bRef)!.continuationDependency!.sourceJobRef,a);
  assert.equal(f.read().plans.find(x=>x.planRef===plans[1]!.ref)!.continuation,undefined,'未生成来源时没有伪造SHA');
  await f.production.advanceJob(f.scopeRef,bRef);assert.equal(f.submissions.length,0);
  await f.production.advanceJob(f.scopeRef,a);await f.production.advanceJob(f.scopeRef,a);
  await f.production.advanceJob(f.scopeRef,bRef);assert.equal(f.submissions.length,1,'collecting还不算源完整入库');
  await f.production.advanceJob(f.scopeRef,a);f.restart();
  assert.deepEqual(await f.production.videoBatchSubmit(b.input,ctx),{...b.receipt,replayed:true});
  await complete(f,bRef);f.restart();await complete(f,c);
  assert.equal(f.submissions.length,3);assert.ok(f.read().jobs.every(x=>x.status==='succeeded'));
  const resolved=f.read().plans.filter(x=>x.planRef===plans[1]!.ref).at(-1)!;
  assert.equal(resolved.version,2);assert.equal(resolved.continuation!.sourceJobRef,a);assert.equal(resolved.continuation!.sha256,f.sha256);assert.equal(resolved.continuation!.sourceEndSeconds,8);
  assert.equal(f.submissions[1]!.latentReferences![0]!.sha256,f.sha256);assert.equal(f.read().batches!.at(-1)!.items[1]!.planVersion,2);
  const lineage=await f.production.latentInspect({scopeRef:f.scopeRef,jobRef:c},ctx);assert.deepEqual(lineage.lineage.map(x=>x.jobRef),[bRef,a]);
  assert.ok(Value.Check(ProductionReadOutputSchema,f.read()));assert.equal(f.read().videoAdoptions?.length??0,0);
});

test('前项失败导致依赖段停止，独立的顺序任务仍保留原行为',async t=>{
  const f=fixture(t),plans=await f.prepare();const b=await batch(f,plans.map((p,i)=>({planRef:p.ref,expectedPlanVersion:1,...(i?{continuationFrom:dependency(i-1)}:{})})));
  f.fail();for(const j of b.jobs)await f.production.advanceJob(f.scopeRef,j);
  assert.equal(f.submissions.length,1);assert.ok(f.read().jobs.every(x=>x.status==='failed'));assert.equal(f.read().jobs[1]!.errorCode,'continuation_source_failed');
});

test('取消上段不会让等待来源的后段独立生成',async t=>{
  const f=fixture(t),plans=await f.prepare();const b=await batch(f,plans.map((p,i)=>({planRef:p.ref,expectedPlanVersion:1,...(i?{continuationFrom:dependency(i-1)}:{})})));
  f.production.videoJobCancel({...f.base(),jobRef:b.jobs[0]!},ctx);
  await f.production.advanceJob(f.scopeRef,b.jobs[1]!);await f.production.advanceJob(f.scopeRef,b.jobs[2]!);
  assert.deepEqual(f.read().jobs.map(x=>x.status),['cancelled','failed','failed']);assert.equal(f.submissions.length,0);
});

test('未开机或ComfyUI暂未就绪时保持持久排队，服务恢复后自动提交，不将启动等待误报生成失败',async t=>{
  const f=fixture(t),plans=await f.prepare();const b=await batch(f,plans.slice(0,2).map((p,i)=>({planRef:p.ref,expectedPlanVersion:1,...(i?{continuationFrom:dependency(0)}:{})})));
  f.setServerReady(false);await f.production.advanceJob(f.scopeRef,b.jobs[0]!);f.restart();await f.production.advanceJob(f.scopeRef,b.jobs[0]!);
  assert.equal(f.read().jobs[0]!.status,'queued');assert.equal(f.submissions.length,0);assert.equal(f.production.pendingJobs().length,2);
  f.setServerReady(true);await complete(f,b.jobs[0]!);await complete(f,b.jobs[1]!);assert.equal(f.submissions.length,2);assert.ok(f.read().jobs.every(x=>x.status==='succeeded'));
});

test('unordered也不能越过真实潜空间来源，待源关系不依赖轮转或服务器顺序',async t=>{
  const f=fixture(t),plans=await f.prepare();
  const r=await f.production.videoBatchSubmit({...f.base(),name:'显式无序但有来源',executionOrder:'unordered',source,
    items:[{planRef:plans[0]!.ref,expectedPlanVersion:1},{planRef:plans[1]!.ref,expectedPlanVersion:1,continuationFrom:dependency(0)}]},ctx);
  const [a,b]=f.read().batches!.find(x=>x.batchRef===r.ref)!.items.map(x=>x.jobRef);
  assert.equal(f.read().jobs[1]!.dispatchAfterJobRef,undefined);
  assert.deepEqual(f.production.schedulableJobs(new Set(),1).map(x=>x.jobRef),[a]);
  await complete(f,a!);await complete(f,b!);assert.equal(f.submissions.length,2);
});

test('损坏归档在云端上传前拒绝，不把续接静默改成独立生成',async t=>{
  const f=fixture(t),plans=await f.prepare();const b=await batch(f,plans.slice(0,2).map((p,i)=>({planRef:p.ref,expectedPlanVersion:1,...(i?{continuationFrom:dependency(0)}:{})})));
  await complete(f,b.jobs[0]!);writeFileSync(join(f.dir,'video',f.sha256.slice(0,2),f.sha256),Buffer.from('corrupt'));
  await f.production.advanceJob(f.scopeRef,b.jobs[1]!);assert.equal(f.submissions.length,1);assert.equal(f.read().jobs[1]!.status,'failed');assert.equal(f.read().jobs[1]!.errorCode,'continuation_dependency_failed');
});

test('待源期间目标方案或提示变化不被自动绑定覆盖',async t=>{
  const f=fixture(t),plans=await f.prepare();const b=await batch(f,plans.slice(0,2).map((p,i)=>({planRef:p.ref,expectedPlanVersion:1,...(i?{continuationFrom:dependency(0)}:{})})));
  await complete(f,b.jobs[0]!);const old=f.read().plans.find(x=>x.planRef===plans[1]!.ref)!;
  f.production.videoPromptSave({...f.base(),promptRef:old.promptRef,shotRef:old.shotRef,positive:'客户端新决定',source},ctx);
  await f.production.advanceJob(f.scopeRef,b.jobs[1]!);assert.equal(f.submissions.length,1);assert.equal(f.read().jobs[1]!.status,'failed');assert.equal(f.read().plans.filter(x=>x.planRef===old.planRef).length,1);
});

test('自指/前向来源、未选方式与错误窗口整体拒绝且不提交半批',async t=>{
  const f=fixture(t),plans=await f.prepare();
  for(const index of[1,2,49])await assert.rejects(batch(f,[{planRef:plans[0]!.ref,expectedPlanVersion:1},{planRef:plans[1]!.ref,expectedPlanVersion:1,continuationFrom:dependency(index)}]),invalid);
  await assert.rejects(batch(f,[{planRef:plans[0]!.ref,expectedPlanVersion:1,continuationFrom:{...dependency(0),source:{kind:'job',jobRef:'missing'}}}]),invalid);
  await assert.rejects(batch(f,[{planRef:plans[0]!.ref,expectedPlanVersion:1},{planRef:plans[1]!.ref,expectedPlanVersion:1,continuationFrom:{...dependency(0),contextSeconds:1}}]),invalid);
  assert.equal(f.read().jobs.length,0);assert.equal(f.read().batches?.length??0,0);
});

test('可以从指定已完成任务继续，而不是默认重生成首段或选择最新候选',async t=>{
  const f=fixture(t),plans=await f.prepare();const a=await f.production.videoJobSubmit({...f.base(),planRef:plans[0]!.ref,expectedPlanVersion:1},ctx);await complete(f,a.ref);
  const b=await batch(f,[{planRef:plans[1]!.ref,expectedPlanVersion:1,continuationFrom:{...dependency(0),source:{kind:'job',jobRef:a.ref}}},
    {planRef:plans[2]!.ref,expectedPlanVersion:1,continuationFrom:dependency(0)}]);
  await complete(f,b.jobs[0]!);await complete(f,b.jobs[1]!);assert.equal(f.submissions.length,3);
  assert.equal(f.read().plans.filter(x=>x.planRef===plans[1]!.ref).at(-1)!.continuation!.sourceJobRef,a.ref);
});

test('未知提交状态占容量且跨重启先对账，依赖段等待成功归档，不重复生成',async t=>{
  const f=fixture(t),plans=await f.prepare();const b=await batch(f,plans.slice(0,2).map((p,i)=>({planRef:p.ref,expectedPlanVersion:1,...(i?{continuationFrom:dependency(0)}:{})})));
  f.uncertain();await f.production.advanceJob(f.scopeRef,b.jobs[0]!);assert.equal(f.read().jobs[0]!.status,'reconciling');f.restart();
  await f.production.advanceJob(f.scopeRef,b.jobs[1]!);assert.equal(f.submissions.length,1);
  await complete(f,b.jobs[0]!);assert.equal(f.read().jobs[0]!.status,'succeeded');assert.equal(f.submissions.length,1);
});
