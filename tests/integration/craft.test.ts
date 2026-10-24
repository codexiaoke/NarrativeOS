import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { loadCraftCatalog } from '@narrativeos/adapters/files';
import { Value, type TSchema, type Static } from '@narrativeos/contracts/common';
import { CraftListOutputSchema, CraftReadOutputSchema, CraftApplyOutputSchema, ExampleCreateOutputSchema, type CraftRecord } from '@narrativeos/contracts/craft';
import { ContentReadOutputSchema, GraphReadOutputSchema } from '@narrativeos/contracts/changes';
import { ProductionReadOutputSchema } from '@narrativeos/contracts/production';
import { MediaReadOutputSchema } from '@narrativeos/contracts/media';
import { StudioReadOutputSchema } from '@narrativeos/contracts/studio';
const options = (dir: string) => ({ databasePath: join(dir,'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'), ontologyPath: resolve('ontologies/filmmaking/versions/0.4.0/manifest.json'), craftDirectory: resolve('craft'), instanceId: 'craft-test', credentials: [
  { token: 'owner-fixture', context: { clientId: 'owner', permissions: ['read','write'] as const, allowedProjectRefs: null } },
  { token: 'reader-fixture', context: { clientId: 'reader', permissions: ['read'] as const, allowedProjectRefs: null } },
  { token: 'limited-fixture', context: { clientId: 'limited', permissions: ['read','write'] as const, allowedProjectRefs: ['unrelated-project'] } },
] });
test('创作库纯 MCP 查、看原图、建完整示例、选拍法和素材；来源、版本与网页一致，重启不重复创建', async()=>{
  const dir=await mkdtemp(join(tmpdir(),'narrativeos-craft-'));let server=bootstrap(options(dir));const clients:Client[]=[];
  try {
    let address=await server.listen({host:'127.0.0.1',port:0});
    const client=new Client({name:'craft-owner',version:'1'});clients.push(client);await client.connect(new StreamableHTTPClientTransport(new URL(address+'/mcp'),{requestInit:{headers:{authorization:'Bearer owner-fixture','x-narrativeos-read-format':'compact-v3'}}}) as unknown as Transport);
    async function call<T extends TSchema>(name:string,args:Record<string,unknown>,schema:T):Promise<Static<T>>{const result=await client.callTool({name,arguments:args});assert.equal(result.isError,undefined,JSON.stringify(result));assert.ok(Value.Check(schema,result.structuredContent),JSON.stringify([...Value.Errors(schema,result.structuredContent)].map(e=>({path:e.path,message:e.message}))));return result.structuredContent as Static<T>;}
    async function http(path:string,body:unknown,token='owner-fixture'){return fetch(address+path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});}
    const toolNames=(await client.listTools()).tools.map(t=>t.name);
    for(const name of ['craft_library_read','craft_read','craft_preview','shot_recipe_apply','life_asset_apply','example_project_create'])assert.ok(toolNames.includes(name));
    const catalogRefs=[...new Set(loadCraftCatalog(resolve('craft')).list().map(row=>row.entryRef))].sort();
    const first=await call('craft_library_read',{limit:4},CraftListOutputSchema);assert.equal(first.total,catalogRefs.length);assert.equal(first.entries.length,4);
    const next=await call('craft_library_read',{limit:50,after:first.nextCursor,catalogVersion:first.catalogVersion},CraftListOutputSchema);assert.equal(next.entries.length,catalogRefs.length-first.entries.length);
    assert.deepEqual([...first.entries,...next.entries].map(row=>row.entryRef).sort(),catalogRefs);assert.equal(next.nextCursor,null);
    assert.equal((await http('/api/craft/list',{after:first.nextCursor})).status,400);
    const detail=await call('craft_read',{entryRef:'craft:life:breakfast-shop',version:1},CraftReadOutputSchema);assert.equal(detail.entry.kind,'asset-pack');if(detail.entry.kind!=='asset-pack')throw new Error();
    for(const item of detail.entry.assets){const result=await client.callTool({name:'craft_preview',arguments:{entryRef:detail.entry.entryRef,version:1,assetKey:item.assetKey}});const picture=(result.content as {type:string;data?:string}[]).find(c=>c.type==='image');assert.ok(picture?.data);assert.equal(createHash('sha256').update(Buffer.from(picture.data,'base64')).digest('hex'),item.image.sha256);}
    const request={entryRef:'craft:example:six-forty',version:1,name:'隔离示例',idempotencyKey:'example'};
    const created=await call('example_project_create',request,ExampleCreateOutputSchema);assert.equal(created.assetCount,5);assert.equal(created.shotCount,8);const scopeRef=created.scope.scopeRef;
    const content=await call('context_read',{scopeRef,entityTypes:['Character','Location','Scene','StoryPlan'],limit:20},ContentReadOutputSchema);assert.equal(content.entities.length,7);const mother=content.entities.find(e=>e.payload.entityType==='Character'&&e.payload.data.name==='罗秀兰')!;
    const scenes=content.entities.filter(e=>e.payload.entityType==='Scene');assert.equal(scenes.length,3);
    const graph=await call('graph_query',{scopeRef,limit:100},GraphReadOutputSchema);assert.ok(graph.claims.length>0);
    const media=await call('asset_context_read',{scopeRef,characterRef:mother.entityRef,includePrompts:true},MediaReadOutputSchema);assert.equal(media.candidates.length,1);assert.equal(media.adoptions.length,0);assert.match(media.prompts[0]!.text,/左侧/);assert.ok(media.candidates[0]!.promptRef);
    const studio=await call('studio_read',{scopeRef,includePrompts:true},StudioReadOutputSchema);assert.equal(studio.candidates.length,3);assert.equal(studio.adoptions.length,0);
    const production=await call('production_read',{scopeRef},ProductionReadOutputSchema);assert.equal(production.shots.length,8);assert.equal(production.spatialLayouts?.length,1);assert.ok(production.shots.every(s=>s.spatialLayoutRef&&s.visualSubjectRefs.length>=1));assert.equal(production.prompts.length,8);assert.equal(production.sequences.length,1);assert.equal(production.jobs.length,0);assert.equal(production.workflows.length,0);assert.equal(production.shots.reduce((n,s)=>n+s.durationSeconds,0),90);
    const shot=production.shots[0]!;const shotRequest={entryRef:'craft:shot:shared-frame',version:1,scopeRef,expectedNarrativeRevision:created.scope.revision,expectedProductionRevision:production.revision,shotRef:shot.shotRef,camera:'固定双人中景，保留两人的手和早餐袋，入口天光来自画面左侧。',note:'保留既有剧情，用同框动作看分工。',idempotencyKey:'shot'};
    const applied=await call('shot_recipe_apply',shotRequest,CraftApplyOutputSchema);assert.deepEqual(await call('shot_recipe_apply',shotRequest,CraftApplyOutputSchema),{...applied,replayed:true});
    const now=await call('production_read',{scopeRef},ProductionReadOutputSchema);assert.equal(now.shots.filter(s=>s.shotRef===shot.shotRef).at(-1)?.camera,shotRequest.camera);assert.equal(now.shots.filter(s=>s.shotRef===shot.shotRef).at(-1)?.action,shot.action);
    const imported=await call('life_asset_apply',{entryRef:detail.entry.entryRef,version:1,assetKey:'mother',anchorRef:mother.entityRef,scopeRef,expectedNarrativeRevision:applied.narrativeRevision,expectedAssetRevision:media.revision,note:'另一份造型候选，供审看。',idempotencyKey:'asset'},CraftApplyOutputSchema);
    const updated=await call('asset_context_read',{scopeRef,characterRef:mother.entityRef,includePrompts:true},MediaReadOutputSchema);assert.equal(updated.candidates.length,2);assert.equal(updated.adoptions.length,0);
    assert.deepEqual(await (await http('/api/assets/context',{scopeRef,characterRef:mother.entityRef,includePrompts:true})).json(),updated);
    const frozen=await call('context_read',{scopeRef,entityRef:imported.sourceRef},ContentReadOutputSchema);assert.match(JSON.stringify(frozen.entities),/左侧/);assert.match(JSON.stringify(frozen.entities),/江淮/);
    assert.equal((await http('/api/craft/shot/apply',{...shotRequest,idempotencyKey:'stale'})).status,409);
    assert.equal((await http('/api/craft/example/create',request,'limited-fixture')).status,403);
    assert.equal((await http('/api/craft/asset/apply',{entryRef:detail.entry.entryRef,version:1,assetKey:'mother',anchorRef:mother.entityRef,scopeRef,expectedNarrativeRevision:imported.narrativeRevision,expectedAssetRevision:updated.revision,note:'无权限',idempotencyKey:'denied'},'limited-fixture')).status,403);
    assert.equal((await http('/api/craft/example/create',request,'reader-fixture')).status,403);
    await client.close();clients.length=0;await server.close();server=bootstrap(options(dir));address=await server.listen({host:'127.0.0.1',port:0});
    const replay=await http('/api/craft/example/create',request);assert.equal(replay.status,200);assert.deepEqual(await replay.json(),{...created,replayed:true});
    assert.equal((await (await http('/api/projects/list',{})).json() as {projects:unknown[]}).projects.length,1);
    assert.equal((await http('/api/craft/example/create',{...request,name:'changed'})).status,409);
  } finally {for(const c of clients)await c.close();await server.close();await rm(dir,{recursive:true,force:true});}
});
test('示例末段引用失败回滚全部正式内容；错误图片校验阻止创建',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'narrativeos-craft-atomic-'));const craft=join(dir,'craft');await cp(resolve('craft'),craft,{recursive:true});
  const records=JSON.parse(await readFile(join(craft,'catalog.json'),'utf8')) as CraftRecord[];const example=records.find(r=>r.kind==='example')!;if(example.kind!=='example')throw new Error();example.shots.at(-1)!.blockRefs=['new:missing'];await writeFile(join(craft,'catalog.json'),JSON.stringify(records));
  const server=bootstrap({...options(dir),craftDirectory:craft});
  try {const address=await server.listen({host:'127.0.0.1',port:0});const post=(path:string,body:unknown)=>fetch(address+path,{method:'POST',headers:{authorization:'Bearer owner-fixture','content-type':'application/json'},body:JSON.stringify(body)});
    const result=await post('/api/craft/example/create',{entryRef:example.entryRef,version:1,name:'不能留下半成品',idempotencyKey:'broken'});assert.equal(result.status,400);assert.match(await result.text(),/new:missing/);
    assert.equal((await (await post('/api/projects/list',{})).json() as {projects:unknown[]}).projects.length,0);
    const pack=records.find(r=>r.kind==='asset-pack')!;if(pack.kind!=='asset-pack')throw new Error();const image=pack.assets[0]!;await writeFile(join(craft,'media',image.image.sha256+'.png'),'corrupt');await assert.rejects(loadCraftCatalog(craft).readImage(image),/校验失败/);
  }finally{await server.close();await rm(dir,{recursive:true,force:true});}
});

test('小说改编示例跨入口保留原文、映射与段落，选新拍法只修摄影并冻结来源',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'narrativeos-craft-adaptation-'));const server=bootstrap(options(dir));
  const client=new Client({name:'adaptation-owner',version:'1'});
  try {
    const address=await server.listen({host:'127.0.0.1',port:0});
    await client.connect(new StreamableHTTPClientTransport(new URL(address+'/mcp'),{requestInit:{headers:{authorization:'Bearer owner-fixture','x-narrativeos-read-format':'compact-v3'}}}) as unknown as Transport);
    async function call<T extends TSchema>(name:string,args:Record<string,unknown>,schema:T):Promise<Static<T>>{const result=await client.callTool({name,arguments:args});assert.equal(result.isError,undefined,JSON.stringify(result));assert.ok(Value.Check(schema,result.structuredContent),JSON.stringify(result));return result.structuredContent as Static<T>;}
    async function http(path:string,body:unknown){const result=await fetch(address+path,{method:'POST',headers:{authorization:'Bearer owner-fixture','content-type':'application/json'},body:JSON.stringify(body)});assert.equal(result.status,200);return result.json();}
    const catalog=loadCraftCatalog(resolve('craft')).list();
    for(const entryRef of ['craft:shot:side-follow','craft:shot:sound-arrival','craft:shot:eyeline-target','craft:shot:background-handoff','craft:example:saturday-class']){
      const expected=catalog.find(row=>row.entryRef===entryRef)!;
      const input={entryRef,version:expected.version};
      const read=await call('craft_read',input,CraftReadOutputSchema);assert.deepEqual(read.entry,expected);
      assert.deepEqual(await http('/api/craft/read',input),read);
    }
    const entry=catalog.find(row=>row.entryRef==='craft:example:saturday-class')!;assert.equal(entry.kind,'example');if(entry.kind!=='example')throw new Error();
    const request={entryRef:entry.entryRef,version:entry.version,name:'隔离改编示例',idempotencyKey:'adaptation-example'};
    const created=await call('example_project_create',request,ExampleCreateOutputSchema);assert.equal(created.assetCount,0);assert.equal(created.shotCount,entry.shots.length);
    assert.deepEqual(await http('/api/craft/example/create',request),{...created,replayed:true});
    const scopeRef=created.scope.scopeRef;
    const content=await call('context_read',{scopeRef,limit:20},ContentReadOutputSchema);
    const original=content.entities.find(row=>row.payload.entityType==='Source'&&row.entityRef!==created.sourceRef)!;
    const plan=content.entities.find(row=>row.payload.entityType==='AdaptationPlan')!;
    const scene=content.entities.find(row=>row.payload.entityType==='Scene')!;
    assert.ok(original.payload.entityType==='Source'&&plan.payload.entityType==='AdaptationPlan'&&scene.payload.entityType==='Scene');
    const rawOriginal=entry.content.find(row=>row.payload.entityType==='Source')!.payload;
    const rawScene=entry.content.find(row=>row.payload.entityType==='Scene')!.payload;
    assert.ok(rawOriginal.entityType==='Source'&&rawScene.entityType==='Scene');
    assert.equal(original.payload.data.kind,'document');assert.equal(original.payload.data.excerpt,rawOriginal.data.excerpt);
    assert.deepEqual(plan.payload.data.sourceRefs,[original.entityRef]);
    assert.deepEqual(plan.payload.data.mappings?.map(row=>({sourceRef:row.sourceRef,targetRefs:row.targetRefs})),[{sourceRef:original.entityRef,targetRefs:[scene.entityRef]}]);
    assert.equal(plan.contextVersions?.find(row=>row.entityRef===original.entityRef)?.recordRevision,original.recordRevision);
    assert.deepEqual(scene.payload.data.blocks?.map(row=>({kind:row.kind,text:row.text})),rawScene.data.blocks?.map(row=>({kind:row.kind,text:row.text})));
    const graph=await call('graph_query',{scopeRef,limit:100},GraphReadOutputSchema);
    for(const [predicate,target] of [['adapted_from',original.entityRef],['adapted_into',scene.entityRef]])assert.ok(graph.claims.some(row=>row.claim.subjectRef===plan.entityRef&&row.claim.predicate===predicate&&row.claim.object.kind==='reference'&&row.claim.object.entityRef===target));
    const production=await call('production_read',{scopeRef},ProductionReadOutputSchema);
    assert.equal(production.shots.length,entry.shots.length);assert.equal(production.prompts.length,entry.shots.length);assert.equal(production.spatialLayouts?.length,1);
    assert.deepEqual([...new Set(production.shots.flatMap(row=>row.blockRefs))].sort(),scene.payload.data.blocks!.map(row=>row.blockRef).sort());
    assert.ok(production.shots.every(row=>row.sceneRef===scene.entityRef&&row.spatialLayoutRef&&!row.blockRefs.some(ref=>ref.startsWith('new:'))));
    assert.equal(production.jobs.length,0);assert.equal(production.workflows.length,0);
    const shot=production.shots[1]!;
    const applied=await call('shot_recipe_apply',{entryRef:'craft:shot:eyeline-target',version:1,scopeRef,expectedNarrativeRevision:content.revision,expectedProductionRevision:production.revision,shotRef:shot.shotRef,
      camera:'同侧保留林乔、何姐与工单，让伸手、收手与接话在同框发生，工单小字不承担必读信息。',note:'采用同框替代方案，保留原句与工作交接。',idempotencyKey:'adaptation-recipe'},CraftApplyOutputSchema);
    const after=await call('production_read',{scopeRef},ProductionReadOutputSchema);
    assert.deepEqual(after.prompts,production.prompts);assert.equal(after.jobs.length,0);
    assert.equal(after.shots.filter(row=>row.shotRef===shot.shotRef).at(-1)?.action,shot.action);
    const sceneAfter=await call('context_read',{scopeRef,entityRef:scene.entityRef},ContentReadOutputSchema);assert.deepEqual(sceneAfter.entities[0]!.payload,scene.payload);
    const frozen=await call('context_read',{scopeRef,entityRef:applied.sourceRef},ContentReadOutputSchema);const source=frozen.entities[0]!.payload;assert.ok(source.entityType==='Source');
    const snapshot=JSON.parse(source.data.excerpt);assert.equal(snapshot.recipe.entryRef,'craft:shot:eyeline-target');assert.equal(snapshot.recipe.version,1);assert.equal(snapshot.shotRef,shot.shotRef);
  } finally {await client.close();await server.close();await rm(dir,{recursive:true,force:true});}
});
