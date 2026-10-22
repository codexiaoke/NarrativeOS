import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence, backupDatabase, archiveDatabaseInfo, selectArchiveProject, importArchiveProject } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, loadOntology, loadStyleCatalog } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { createCapabilities } from '@narrativeos/core/capabilities';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { StyleListOutputSchema, StyleProjectReadOutputSchema, type StyleSaveInput } from '@narrativeos/contracts/styles';
import { createServer } from '@narrativeos/server/http';
const ctx: ExecutionContext={clientId:'style-test',permissions:['read','write'],allowedProjectRefs:null};
const migrationsDirectory=resolve('packages/adapters/src/sqlite/migrations');
const ontology=loadOntology(resolve('ontologies/filmmaking/versions/0.4.0/manifest.json'));
const catalog=loadStyleCatalog(resolve('styles'));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6hmAAAAAASUVORK5CYII=','base64');
const code=(expected:string)=>(error:unknown)=>error instanceof BusinessError&&error.detail.code===expected;
async function fixture(t:{after(fn:()=>Promise<void>):void}){
  const root=await mkdtemp(join(tmpdir(),'narrativeos-styles-'));const options={databasePath:join(root,'data.sqlite'),migrationsDirectory};
  const db=createSqlitePersistence(options),files=createMediaFiles(join(root,'media'));
  const app=createApplication({persistence:db,system,ontology,mediaFiles:files,styleCatalog:catalog});
  const project=app.projectCreate({name:'风格隔离测试',idempotencyKey:'project'},ctx);
  t.after(async()=>{db.close();await rm(root,{recursive:true,force:true});});
  const save=(extra:Partial<StyleSaveInput>={}):StyleSaveInput=>({expectedLibraryRevision:app.styles.list({},ctx).revision,idempotencyKey:system.newRef('test'),definition:structuredClone(catalog.list()[0]!.definition),...extra});
  return {root,options,db,files,app,project,save};
}
test('风格目录提供分层摘要、准确版本、分页基线、收藏与可恢复个人风格',async t=>{
 const f=await fixture(t),initial=f.app.styles.list({limit:3},ctx);assert.ok(Value.Check(StyleListOutputSchema,initial));assert.equal(initial.total,32);assert.equal(initial.styles.length,3);
 const next=f.app.styles.list({after:initial.nextCursor!,catalogVersion:initial.catalogVersion,limit:3},ctx);assert.equal(new Set([...initial.styles,...next.styles].map(x=>x.styleRef)).size,6);
 assert.throws(()=>f.app.styles.list({after:initial.nextCursor!},ctx),code('INVALID_INPUT'));
 const request=f.save(),saved=await f.app.styles.save(request,ctx);assert.deepEqual(await f.app.styles.save(request,ctx),{...saved,replayed:true});
 assert.throws(()=>f.app.styles.list({catalogVersion:initial.catalogVersion},ctx),code('REVISION_CONFLICT'));
 const changed=f.save({styleRef:saved.styleRef});changed.definition.name='我的自然光';const second=await f.app.styles.save(changed,ctx);assert.equal(second.version,2);assert.notEqual(f.app.styles.read({styleRef:saved.styleRef,version:1},ctx).style.definition.name,'我的自然光');
 const favorite={expectedLibraryRevision:second.revision,idempotencyKey:'favorite',styleRef:saved.styleRef,favorite:true};const liked=f.app.styles.favorite(favorite,ctx);assert.equal(f.app.styles.list({view:'favorites'},ctx).styles[0]!.name,'我的自然光');
 const archived=f.app.styles.archive({expectedLibraryRevision:liked.revision,idempotencyKey:'archive',styleRef:saved.styleRef,archived:true},ctx);assert.equal(f.app.styles.list({view:'mine'},ctx).total,0);assert.equal(f.app.styles.list({view:'archived'},ctx).total,1);
 f.app.styles.archive({expectedLibraryRevision:archived.revision,idempotencyKey:'restore',styleRef:saved.styleRef,archived:false},ctx);assert.equal(f.app.styles.list({view:'mine'},ctx).total,1);
 await assert.rejects(f.app.styles.save({...request,definition:{...request.definition,name:'不同请求'}},ctx),code('IDEMPOTENCY_CONFLICT'));
});
test('权限、图片格式与库版本由服务校验，历史封面保留',async t=>{
 const f=await fixture(t),request=f.save({cover:{declaredMimeType:'image/png',dataBase64:png.toString('base64')}});
 await assert.rejects(f.app.styles.save(request,{...ctx,permissions:['read']}),code('FORBIDDEN'));
 await assert.rejects(f.app.styles.save(request,{...ctx,allowedProjectRefs:[f.project.project.projectRef]}),code('FORBIDDEN'));
 await assert.rejects(f.app.styles.save({...request,cover:{declaredMimeType:'image/jpeg',dataBase64:png.toString('base64')}},ctx),code('INVALID_INPUT'));
 const saved=await f.app.styles.save(request,ctx);assert.deepEqual((await f.app.styles.preview({styleRef:saved.styleRef,version:saved.version},ctx)).bytes,png);
 await assert.rejects(f.app.styles.save({...f.save(),expectedLibraryRevision:'styles:empty'},ctx),code('REVISION_CONFLICT'));
 const cleared=await f.app.styles.save(f.save({styleRef:saved.styleRef,cover:null}),ctx);await assert.rejects(f.app.styles.preview({styleRef:cleared.styleRef,version:cleared.version},ctx),code('NOT_FOUND'));assert.deepEqual((await f.app.styles.preview({styleRef:saved.styleRef,version:saved.version},ctx)).bytes,png);
 await assert.rejects(f.app.styles.save(f.save({styleRef:catalog.list()[0]!.styleRef}),ctx),code('INVALID_INPUT'));
});
test('选择保存正式快照、来源与影响关联，编辑库不改作品；取消、恢复和重试不丢失版本',async t=>{
 const f=await fixture(t),scopeRef=f.project.scope.scopeRef;
 const seeded=await f.app.changesCommit({scopeRef,expectedRevision:f.project.scope.revision,idempotencyKey:'seed',summary:'角色',operations:[{action:'entity_create',localRef:'new:person',payload:{entityType:'Character',data:{name:'小林'}}}]},ctx);
 const saved=await f.app.styles.save(f.save(),ctx),request={scopeRef,expectedRevision:seeded.revision,idempotencyKey:'apply',kind:'visual' as const,selection:{styleRef:saved.styleRef,version:1,adjustment:'人物衣服更鲜亮'},resultRefs:[seeded.created[0]!.ref]};
 const applied=await f.app.styles.apply(request,ctx);const read=f.app.styles.projectRead({scopeRef},ctx);assert.ok(Value.Check(StyleProjectReadOutputSchema,read));assert.equal(read.selections.length,1);
 const entityRef=read.selections[0]!.entityRef,snapshot=f.db.read.content.read(scopeRef,applied.revision)!;
 assert.ok(snapshot.claims.some(row=>row.claim.subjectRef===seeded.created[0]!.ref&&row.claim.object.kind==='reference'&&row.claim.object.entityRef===entityRef&&row.claim.predicate==='depends_on'));
 assert.ok(snapshot.claims.some(row=>row.claim.subjectRef===entityRef&&row.claim.predicate==='depends_on'));
 const edit=f.save({styleRef:saved.styleRef});edit.definition.summary='库里的新版';await f.app.styles.save(edit,ctx);
 assert.deepEqual(f.app.styles.projectRead({scopeRef},ctx),read);assert.deepEqual(await f.app.styles.apply(request,ctx),{...applied,replayed:true});
 await assert.rejects(f.app.styles.apply({...request,selection:{...request.selection,version:2}},ctx),code('IDEMPOTENCY_CONFLICT'));
 await assert.rejects(f.app.changesCommit({scopeRef,expectedRevision:applied.revision,idempotencyKey:'forge',summary:'绕过选择',operations:[{action:'entity_update',entityRef,changes:{entityType:'DevelopmentProposal',data:{styleSelection:{...read.selections[0]!.selection,adjustment:'伪造修改'}}}}]},ctx),code('INVALID_INPUT'));
 const removed=await f.app.styles.apply({scopeRef,expectedRevision:applied.revision,idempotencyKey:'clear',kind:'visual',selection:null},ctx);assert.equal(f.app.styles.projectRead({scopeRef},ctx).selections.length,0);
 const restored=await f.app.changesCommit({scopeRef,expectedRevision:removed.revision,idempotencyKey:'restore',summary:'恢复风格版本',operations:[{action:'restore_revision',revision:applied.revision}]},ctx);assert.equal(f.app.styles.projectRead({scopeRef},ctx).selections[0]!.selection.style.version,1);assert.notEqual(restored.revision,applied.revision);
 await assert.rejects(f.app.styles.apply({...request,idempotencyKey:'stale'},ctx),code('REVISION_CONFLICT'));
 assert.throws(()=>f.app.styles.projectRead({scopeRef},{...ctx,allowedProjectRefs:[]}),code('FORBIDDEN'));
});
test('风格快照与封面进入作品归档，个人库不会随单个作品泄露',async t=>{
 const f=await fixture(t),saved=await f.app.styles.save(f.save({cover:{declaredMimeType:'image/png',dataBase64:png.toString('base64')}}),ctx);
 await f.app.styles.apply({scopeRef:f.project.scope.scopeRef,expectedRevision:f.project.scope.revision,idempotencyKey:'apply',kind:'visual',selection:{styleRef:saved.styleRef,version:1,adjustment:''}},ctx);
 const source=join(f.root,'backup.sqlite');await backupDatabase(f.options.databasePath,source);selectArchiveProject(source,f.project.project.projectRef);
 const hash=f.app.styles.read({styleRef:saved.styleRef,version:saved.version},ctx).style.cover!.sha256;assert.ok(archiveDatabaseInfo(source).hashes.has(hash));
 const targetPath=join(f.root,'target.sqlite'),target=createSqlitePersistence({databasePath:targetPath,migrationsDirectory});target.close();importArchiveProject(source,targetPath);
 const db=createSqlitePersistence({databasePath:targetPath,migrationsDirectory});try{const resumed=createApplication({persistence:db,system,ontology,mediaFiles:f.files});assert.equal(resumed.styles.projectRead({scopeRef:f.project.scope.scopeRef},ctx).selections[0]!.selection.style.cover!.sha256,hash);assert.equal(resumed.styles.list({view:'mine'},ctx).total,0);assert.deepEqual((await resumed.styles.preview({styleRef:saved.styleRef,version:1,scopeRef:f.project.scope.scopeRef},ctx)).bytes,png);}finally{db.close();}
});
test('HTTP 与 MCP 能力复用正式服务，封面需要认证且不能成为生产图片候选',async t=>{
 const f=await fixture(t),saved=await f.app.styles.save(f.save({cover:{declaredMimeType:'image/png',dataBase64:png.toString('base64')}}),ctx);
 const server=createServer({application:f.app,instanceId:'styles-test',credentials:[{token:'style-token',context:ctx}]});t.after(()=>server.close());
 const url=`/api/styles/previews/${encodeURIComponent(saved.styleRef)}/1`;
 assert.equal((await server.inject({method:'GET',url})).statusCode,401);
 const image=await server.inject({method:'GET',url,headers:{authorization:'Bearer style-token'}});assert.equal(image.statusCode,200);assert.deepEqual(image.rawPayload,png);
 const list=await server.inject({method:'POST',url:'/api/styles/list',headers:{authorization:'Bearer style-token'},payload:{view:'mine'}});assert.equal(list.statusCode,200);assert.equal(list.json().styles[0].styleRef,saved.styleRef);
 const capability=createCapabilities(f.app).find(row=>row.name==='style_apply')!;assert.ok(capability);assert.equal(capability.external,false);
 const preview=createCapabilities(f.app).find(row=>row.name==='style_preview')!;const output=await preview.invoke({styleRef:saved.styleRef,version:1},ctx);assert.ok(output.style);
 assert.equal(f.app.library!.assetLibraryRead({projectRef:f.project.project.projectRef},ctx).assets.length,0);
});

test('旧作品选择风格时增量启用本体并与选择同版保存，失败不部分升级',async t=>{
 const f=await fixture(t),oldApp=createApplication({persistence:f.db,system,ontology:loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'))});
 const old=oldApp.projectCreate({name:'旧本体作品',idempotencyKey:'old'},ctx),style=await f.app.styles.save(f.save(),ctx);
 await assert.rejects(f.app.styles.apply({scopeRef:old.scope.scopeRef,expectedRevision:old.scope.revision,idempotencyKey:'bad',kind:'visual',selection:{styleRef:style.styleRef,version:1,adjustment:''},resultRefs:['missing:entity']},ctx));
 assert.equal(f.app.projectOpen({projectRef:old.project.projectRef},ctx).scope.revision,old.scope.revision);
 const applied=await f.app.styles.apply({scopeRef:old.scope.scopeRef,expectedRevision:old.scope.revision,idempotencyKey:'old-apply',kind:'visual',selection:{styleRef:style.styleRef,version:1,adjustment:''}},ctx);
 assert.equal(f.db.read.content.read(old.scope.scopeRef,applied.revision)!.ontology.version,'0.4.0');assert.equal(f.app.styles.projectRead({scopeRef:old.scope.scopeRef},ctx).selections.length,1);
});
