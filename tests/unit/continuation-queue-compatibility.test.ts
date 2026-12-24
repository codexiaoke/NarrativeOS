import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Type, Value, type TSchema } from '@narrativeos/contracts/common';
import { ProductionReadOutputSchema, VideoJobRecordSchema } from '@narrativeos/contracts/production';
import { TaskReadOutputSchema } from '@narrativeos/contracts/tasks';
import type { Capability } from '@narrativeos/core/capabilities';
import { continuationQueueCompatibility } from '../../apps/server/src/mcp/continuation-queue-compatibility.js';

test('旧MCP桥的严格制作与任务输出保持可读，真实队列依赖和绑定来源不被展示兼容修改',async()=>{
  const dependency={sourceJobRef:'source',draftPlanVersion:1,sourceEnd:'artifact_end',slotId:'av',artifactFilename:'latent.safetensors',contextSeconds:22/24,newContentStartSeconds:22/24,newContentDurationSeconds:170/24,note:'用户已安排续接'};
  const job=Object.freeze({jobRef:'next',planRef:'plan',planVersion:1,status:'queued',providerUrl:'https://comfy.example.test',stage:'等待指定上段AV',createdAt:'now',updatedAt:'now',continuationDependency:dependency});
  const original={jobs:[job],plans:[{continuation:{sourceJobRef:'source',sha256:'a'.repeat(64)}}]};
  const make=(name:string,outputSchema:Capability['outputSchema'],data:Record<string,unknown>):Capability=>({name,path:'/api/test',description:'test',inputSchema:Type.Object({}),outputSchema,permission:'read',readOnly:true,idempotent:true,external:false,async invoke(){return data;}});
  const [read]=continuationQueueCompatibility([make('production_read',ProductionReadOutputSchema,original)]);
  const result=await read!.invoke({}, {clientId:'test',permissions:['read'],allowedProjectRefs:null});
  assert.ok(Value.Check(VideoJobRecordSchema,job));
  const legacyJob=read!.outputSchema.properties.jobs!.items as TSchema;
  assert.equal(Value.Check(legacyJob,job),false,'旧严格Schema确实不能接受新增依赖字段');
  assert.equal(Value.Check(legacyJob,(result.jobs as unknown[])[0]),true);
  assert.deepEqual(result.plans,original.plans,'准确绑定来源继续可读');
  assert.equal(job.continuationDependency,dependency,'兼容层不能删除正式调度数据');
  const {providerUrl:_url,...publicJob}=job;
  const [tasks]=continuationQueueCompatibility([make('task_read',TaskReadOutputSchema,{tasks:[{kind:'video',job:publicJob},{kind:'film',export:{ref:'film'}}]})]);
  const taskResult=await tasks!.invoke({}, {clientId:'test',permissions:['read'],allowedProjectRefs:null});
  assert.equal('continuationDependency' in (taskResult.tasks as {job:object}[])[0]!.job,false);
  assert.deepEqual((taskResult.tasks as unknown[])[1],{kind:'film',export:{ref:'film'}});
  const plain=make('global_workflow_read',Type.Object({}),{});assert.equal(continuationQueueCompatibility([plain])[0],plain,'工具清单与其它动作保持稳定');
});
