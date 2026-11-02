import { ConnectedContentReadOutputSchema } from '@narrativeos/contracts/changes';
import { ConnectedStudioReadOutputSchema } from '@narrativeos/contracts/studio';
import { ConnectedMediaReadOutputSchema, ImagePrepareOutputSchema } from '@narrativeos/contracts/media';
import { CreativeReviewWriteOutputSchema } from '@narrativeos/contracts/reviews';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema, WorkflowCheckOutputSchema, LatentInspectInputSchema, LatentInspectOutputSchema, ContinuationSourceReviewSaveInputSchema } from '@narrativeos/contracts/production';
import { GlobalWorkflowReadOutputSchema, GlobalWorkflowRegisterInputSchema, GlobalWorkflowWriteOutputSchema } from '@narrativeos/contracts/production/workflows';
import { VersionsListOutputSchema, VersionsCompareOutputSchema } from '@narrativeos/contracts/versions';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { Value } from '@narrativeos/contracts/common';
import { ProjectCreateOutputSchema, ProjectOpenSchema, ProjectCoverImportInputSchema, ProjectCoverWriteOutputSchema, ProjectCoverStateSchema } from '@narrativeos/contracts/projects';
import { ChangesCommitOutputSchema, ContentReadOutputSchema, ImpactOutputSchema } from '@narrativeos/contracts/changes';
import { ImagePreviewOutputSchema } from '@narrativeos/contracts/media';
import { StudioReadOutputSchema, StudioWriteOutputSchema } from '@narrativeos/contracts/studio';
import { SeriesContextOutputSchema } from '@narrativeos/contracts/series/read';
import { ScriptOutlineOutputSchema } from '@narrativeos/contracts/script';
import { ContinuityReportOutputSchema } from '@narrativeos/contracts/continuity';
import { AssetLibraryReadOutputSchema } from '@narrativeos/contracts/library';
import { VoiceIdentityReadOutputSchema } from '@narrativeos/contracts/production';
import { TaskReadOutputSchema } from '@narrativeos/contracts/tasks';
import { GenerationServerCatalogSchema } from '@narrativeos/contracts/configuration';
import { OntologyUpgradePreviewOutputSchema } from '@narrativeos/contracts/ontology';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');

test('真实 HTTP MCP 初始化、工具发现、重连、跨身份读取与权限防护', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'narrativeos-mcp-'));
  const options = { databasePath: join(directory, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'), ontologyPath: resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'), instanceId: 'probe', credentials: [
    { token: 'writer-token', context: { clientId: 'writer', permissions: ['read', 'write'] as const, allowedProjectRefs: null } },
    { token: 'reader-token', context: { clientId: 'reader', permissions: ['read'] as const, allowedProjectRefs: null } },
  ] };
  const server = bootstrap(options); const address = await server.listen({ host: '127.0.0.1', port: 0 });
  t.after(async () => { await server.close(); await rm(directory, { recursive: true, force: true }); });
  async function connect(token: string) {
    const client = new Client({ name: 'acceptance-probe', version: '1' });
    const transport = new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${token}`, 'x-narrativeos-read-format': 'compact-v1' } } });
    await client.connect(transport as unknown as Transport); t.after(async () => { await client.close(); }); return client;
  }
  const writer = await connect('writer-token');
  const initial = await writer.listTools();
  assert.deepEqual(initial.tools.map(t => t.name), ['asset_adopt', 'asset_context_read', 'asset_import', 'asset_library_read', 'asset_library_reuse', 'asset_library_search', 'asset_requirement_save', 'asset_review', 'asset_semantics_read', 'asset_semantics_save', 'changes_commit', 'character_look_save', 'content_catalog_read', 'content_delete', 'content_delete_preview', 'context_read', 'continuation_source_review_save', 'continuity_report_read', 'craft_library_read', 'craft_preview', 'craft_read', 'creative_recheck_save', 'creative_review_decision_save', 'creative_review_read', 'creative_review_save', 'creative_revision_save', 'decision_read', 'example_project_create', 'film_export_cancel', 'film_export_read', 'film_export_retry', 'film_export_submit', 'film_preview_read', 'film_preview_submit', 'film_readiness', 'generation_server_read', 'global_workflow_check', 'global_workflow_default_set', 'global_workflow_publish', 'global_workflow_read', 'global_workflow_register', 'graph_query', 'image_prepare', 'image_preview', 'image_prompt_save', 'impact_assess', 'latent_inspect', 'life_asset_apply', 'narrativeos_guide', 'novel_source_import', 'ontology_upgrade_preview', 'production_read', 'project_cover_import', 'project_cover_read', 'project_cover_set', 'project_create', 'project_list', 'project_open', 'project_overview', 'recommended_workflow_file_read', 'recommended_workflow_read', 'recommended_workflow_select', 'recycle_bin_read', 'recycle_bin_restore', 'reference_media_import', 'reference_media_reuse', 'script_outline_read', 'sequence_save', 'series_context_read', 'shot_recipe_apply', 'shot_save', 'spatial_layout_save', 'studio_read', 'style_apply', 'style_archive_set', 'style_favorite_set', 'style_library_read', 'style_preview', 'style_project_read', 'style_read', 'style_save', 'task_read', 'versions_compare', 'versions_list', 'video_adopt', 'video_api_read', 'video_batch_cancel', 'video_batch_submit', 'video_feedback_save', 'video_inputs_compare', 'video_inspect', 'video_job_cancel', 'video_job_close', 'video_job_reconcile', 'video_job_retry', 'video_job_submit', 'video_plan_read', 'video_plan_save', 'video_prompt_delete', 'video_prompt_save', 'video_revision_review_save', 'video_revision_save', 'visual_adopt', 'visual_import', 'visual_prompt_save', 'visual_review', 'visual_subject_save', 'voice_identity_read', 'voice_identity_save', 'workflow_check', 'workflow_register']);
  assert.equal(initial.tools.length, 111, '未配置 AutoDL 仍稳定提供111个工具，包括外部视频API目录与任务核对');
  assert.equal(initial.tools.find(tool => tool.name === 'video_prompt_delete')!.annotations?.destructiveHint, true);
  for (const [name, inputSchema, outputSchema] of [
    ['project_cover_import', ProjectCoverImportInputSchema, ProjectCoverWriteOutputSchema],
    ['global_workflow_register', GlobalWorkflowRegisterInputSchema, GlobalWorkflowWriteOutputSchema],
    ['latent_inspect', LatentInspectInputSchema, LatentInspectOutputSchema],
    ['continuation_source_review_save', ContinuationSourceReviewSaveInputSchema, ProductionWriteOutputSchema],
  ] as const) {
    const tool = initial.tools.find(item => item.name === name)!;
    assert.deepEqual(tool.inputSchema, JSON.parse(JSON.stringify(inputSchema)));
    assert.deepEqual(tool.outputSchema, JSON.parse(JSON.stringify(outputSchema)));
  }
  for (const tool of initial.tools) { assert.equal(tool.inputSchema.type, 'object'); assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.outputSchema?.type, 'object'); }
  const created = await writer.callTool({ name: 'project_create', arguments: { name: 'MCP 共创', idempotencyKey: 'one' } });
  assert.ok(Value.Check(ProjectCreateOutputSchema, created.structuredContent));
  const record = created.structuredContent;
  const invalid = await writer.callTool({ name: 'project_create', arguments: { name: '拒绝任意参数', idempotencyKey: 'two', autoWriteEverything: true } });
  assert.equal(invalid.isError, true);
  await writer.close();
  const reconnected = await connect('writer-token');
  const replay = await reconnected.callTool({ name: 'project_create', arguments: { name: 'MCP 共创', idempotencyKey: 'one' } });
  assert.ok(Value.Check(ProjectCreateOutputSchema, replay.structuredContent));
  assert.equal(replay.structuredContent.replayed, true);
  assert.deepEqual((await reconnected.listTools()).tools, initial.tools);
  const reader = await connect('reader-token');
  assert.deepEqual((await reader.listTools()).tools.map(t => t.name), ['asset_context_read', 'asset_library_read', 'asset_library_search', 'asset_semantics_read', 'content_catalog_read', 'content_delete_preview', 'context_read', 'continuity_report_read', 'craft_library_read', 'craft_preview', 'craft_read', 'creative_review_read', 'decision_read', 'film_export_read', 'film_preview_read', 'film_readiness', 'generation_server_read', 'global_workflow_check', 'global_workflow_read', 'graph_query', 'image_preview', 'impact_assess', 'latent_inspect', 'narrativeos_guide', 'ontology_upgrade_preview', 'production_read', 'project_cover_read', 'project_list', 'project_open', 'project_overview', 'recommended_workflow_file_read', 'recommended_workflow_read', 'recycle_bin_read', 'script_outline_read', 'series_context_read', 'studio_read', 'style_library_read', 'style_preview', 'style_project_read', 'style_read', 'task_read', 'versions_compare', 'versions_list', 'video_api_read', 'video_inputs_compare', 'video_inspect', 'video_plan_read', 'voice_identity_read', 'workflow_check']);
  await assert.rejects(reader.callTool({ name: 'project_create', arguments: { name: '越权', idempotencyKey: 'three' } }));
  const opened = await reader.callTool({ name: 'project_open', arguments: { projectRef: record.project.projectRef } });
  assert.ok(Value.Check(ProjectOpenSchema, opened.structuredContent)); assert.equal(opened.structuredContent.scope.revision, record.scope.revision);
  const http = await fetch(address + '/api/projects/open', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify({ projectRef: record.project.projectRef }) });
  assert.deepEqual(await http.json(), opened.structuredContent);
  const coverArgs = { projectRef: record.project.projectRef, expectedCoverRevision: 'cover:empty', idempotencyKey: 'mcp-cover', declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' } };
  const coverSaved = await reconnected.callTool({ name: 'project_cover_import', arguments: coverArgs });
  assert.equal(coverSaved.isError, undefined); assert.ok(Value.Check(ProjectCoverWriteOutputSchema, coverSaved.structuredContent));
  const coverReplay = await fetch(address + '/api/projects/cover/import', { method: 'POST', headers: { authorization: 'Bearer writer-token', 'content-type': 'application/json' }, body: JSON.stringify(coverArgs) });
  assert.deepEqual(await coverReplay.json(), { ...coverSaved.structuredContent, replayed: true });
  const coverRead = await reader.callTool({ name: 'project_cover_read', arguments: { projectRef: record.project.projectRef } });
  assert.ok(Value.Check(ProjectCoverStateSchema, coverRead.structuredContent)); assert.deepEqual(coverRead.structuredContent.cover, coverSaved.structuredContent.cover);
  const committed = await reconnected.callTool({ name: 'changes_commit', arguments: { scopeRef: record.scope.scopeRef, expectedRevision: record.scope.revision, idempotencyKey: 'draft-round', summary: '本轮只保存场次种子', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '关掉最后一盏灯', blocks: [{ blockRef: 'new:action', kind: 'action', text: '她伸手去按开关。' }] } } },
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '钥匙交给谁？', status: 'open' } } },
  ] } });
  assert.ok(Value.Check(ChangesCommitOutputSchema, committed.structuredContent));
  const context = await reader.callTool({ name: 'context_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(ContentReadOutputSchema, context.structuredContent));
  assert.equal(context.structuredContent.total, 2);
  assert.equal(context.structuredContent.revision, committed.structuredContent.revision);
  const sameContent = await fetch(address + '/api/context/read', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify({ scopeRef: record.scope.scopeRef }) });
  assert.deepEqual(await sameContent.json(), context.structuredContent);
  const reviewedScene = context.structuredContent.entities.find(row => row.payload.entityType === 'Scene')!;
  const reviewArgs = { scopeRef: record.scope.scopeRef, expectedReviewRevision: 'review:empty', idempotencyKey: 'mcp-review', target: { kind: 'entity', ref: reviewedScene.entityRef, contentRevision: context.structuredContent.revision }, goal: '协议测试', coverage: '隔离场次', issues: [{ observation: '测试观察', basis: '测试依据' }], source: { kind: 'ai', note: '协议用例，不是实际质量意见' } };
  const reviewSaved = await reconnected.callTool({ name: 'creative_review_save', arguments: reviewArgs }); assert.equal(reviewSaved.isError, undefined); assert.ok(Value.Check(CreativeReviewWriteOutputSchema, reviewSaved.structuredContent));
  const reviewHttp = await fetch(address + '/api/reviews/save', { method: 'POST', headers: { authorization: 'Bearer writer-token', 'content-type': 'application/json' }, body: JSON.stringify(reviewArgs) });
  const reviewBody = await reviewHttp.json() as Record<string, unknown>; assert.equal(reviewBody.replayed, true); assert.equal(reviewBody.ref, reviewSaved.structuredContent?.ref);

  for (const [name, path, args] of [['video_api_read', '/api/production/video-api/read', {}], ['global_workflow_read', '/api/workflows/global/read', {}], ['creative_review_read', '/api/reviews/read', { scopeRef: record.scope.scopeRef }], ['film_readiness', '/api/films/readiness', {}], ['film_export_read', '/api/films/read', { scopeRef: record.scope.scopeRef }]] as const) {
    const mcp = await reader.callTool({ name, arguments: args }); assert.equal(mcp.isError, undefined);
    if (name === 'global_workflow_read') assert.ok(Value.Check(GlobalWorkflowReadOutputSchema, mcp.structuredContent));
    const response = await fetch(address + path, { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify(args) });
    assert.deepEqual(await response.json(), mcp.structuredContent);
  }
  const outline = await reader.callTool({ name: 'script_outline_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(ScriptOutlineOutputSchema, outline.structuredContent));
  assert.equal(outline.structuredContent.unassignedSceneCount, 1);
  const outlineHttp = await fetch(address + '/api/script/outline', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify({ scopeRef: record.scope.scopeRef }) });
  assert.deepEqual(await outlineHttp.json(), outline.structuredContent);
  const continuity = await reader.callTool({ name: 'continuity_report_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(ContinuityReportOutputSchema, continuity.structuredContent));
  assert.equal(continuity.structuredContent.coverage.scenesWithoutAssertions, 1);
  const continuityHttp = await fetch(address + '/api/script/continuity/read', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify({ scopeRef: record.scope.scopeRef }) });
  assert.deepEqual(await continuityHttp.json(), continuity.structuredContent);
  const tasks = await reader.callTool({ name: 'task_read', arguments: {} });
  assert.ok(Value.Check(TaskReadOutputSchema, tasks.structuredContent));
  const tasksHttp = await fetch(address + '/api/tasks/read', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: '{}' });
  const taskResult = await tasksHttp.json(); assert.ok(Value.Check(TaskReadOutputSchema, taskResult));
  assert.deepEqual({ ...taskResult, observedAt: tasks.structuredContent.observedAt }, tasks.structuredContent);
  const servers = await reader.callTool({ name: 'generation_server_read', arguments: {} });
  assert.ok(Value.Check(GenerationServerCatalogSchema, servers.structuredContent));
  const serversHttp = await fetch(address + '/api/production/servers/read', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: '{}' });
  assert.deepEqual(await serversHttp.json(), servers.structuredContent);
  const library = await reader.callTool({ name: 'asset_library_read', arguments: {} });
  assert.ok(Value.Check(AssetLibraryReadOutputSchema, library.structuredContent));
  const libraryHttp = await fetch(address + '/api/assets/library/read', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: '{}' });
  assert.deepEqual(await libraryHttp.json(), library.structuredContent);
  const voices = await reader.callTool({ name: 'voice_identity_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(VoiceIdentityReadOutputSchema, voices.structuredContent));
  const voicesHttp = await fetch(address + '/api/production/voices/read', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify({ scopeRef: record.scope.scopeRef }) });
  assert.deepEqual(await voicesHttp.json(), voices.structuredContent);
  const upgradeInput = { scopeRef: record.scope.scopeRef, expectedRevision: context.structuredContent.revision };
  const upgrade = await reader.callTool({ name: 'ontology_upgrade_preview', arguments: upgradeInput });
  assert.ok(Value.Check(OntologyUpgradePreviewOutputSchema, upgrade.structuredContent));
  assert.equal(upgrade.structuredContent.canUpgrade, false);
  const upgradeHttp = await fetch(address + '/api/ontology/upgrade/preview', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify(upgradeInput) });
  assert.deepEqual(await upgradeHttp.json(), upgrade.structuredContent);
  const serial = await reader.callTool({ name: 'series_context_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(SeriesContextOutputSchema, serial.structuredContent));
  const serialHttp = await fetch(address + '/api/series/context', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify({ scopeRef: record.scope.scopeRef }) });
  assert.deepEqual(await serialHttp.json(), serial.structuredContent);
  const scene = context.structuredContent.entities.find(e => e.payload.entityType === 'Scene')!;
  assert.ok(scene.payload.entityType === 'Scene');
  const impactInput = { scopeRef: record.scope.scopeRef, entityRef: scene.entityRef };
  const impact = await reader.callTool({ name: 'impact_assess', arguments: impactInput });
  assert.ok(Value.Check(ImpactOutputSchema, impact.structuredContent));
  const sameImpact = await fetch(address + '/api/impact/assess', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify(impactInput) });
  assert.deepEqual(await sameImpact.json(), impact.structuredContent);
  assert.deepEqual(impact.structuredContent.evidenceAffected, []);
  assert.equal(impact.structuredContent.evidenceTruncated, false);
  const production = await reconnected.callTool({ name: 'production_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(ProductionReadOutputSchema, production.structuredContent));
  const workflow = await reconnected.callTool({ name: 'workflow_register', arguments: { scopeRef: record.scope.scopeRef,
    expectedProductionRevision: production.structuredContent.revision, idempotencyKey: 'workflow-parity', name: '用户 API', fileName: 'user-api.json',
    apiJson: JSON.stringify({ '1': { class_type: 'Text', inputs: { text: '' } }, '2': { class_type: 'SaveVideo', inputs: {} } }),
    promptPort: { nodeId: '1', inputName: 'text' }, imageSlots: [], outputNodeId: '2', source: { kind: 'user', note: '用户提供 API 文件' } } });
  assert.ok(Value.Check(ProductionWriteOutputSchema, workflow.structuredContent));
  const checkInput = { scopeRef: record.scope.scopeRef, workflowRef: workflow.structuredContent.ref, expectedWorkflowVersion: 1 };
  const workflowCheck = await reader.callTool({ name: 'workflow_check', arguments: checkInput });
  assert.ok(Value.Check(WorkflowCheckOutputSchema, workflowCheck.structuredContent));
  const checkHttp = await fetch(address + '/api/production/workflow/check', { method: 'POST', headers: { authorization: 'Bearer reader-token', 'content-type': 'application/json' }, body: JSON.stringify(checkInput) });
  const httpCheck = await checkHttp.json(); assert.ok(Value.Check(WorkflowCheckOutputSchema, httpCheck));
  assert.equal(httpCheck.status, 'unavailable'); assert.equal(httpCheck.message, workflowCheck.structuredContent.message);
  assert.equal(httpCheck.checkedWorkflowVersion, workflowCheck.structuredContent.checkedWorkflowVersion);
  const blockRef = scene.payload.data.blocks![0]!.blockRef;
  const studioBefore = await reconnected.callTool({ name: 'studio_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(StudioReadOutputSchema, studioBefore.structuredContent));
  const subject = await reconnected.callTool({ name: 'visual_subject_save', arguments: {
    scopeRef: record.scope.scopeRef, expectedStudioRevision: studioBefore.structuredContent.revision,
    idempotencyKey: 'preview-subject', kind: 'storyboard', anchorRef: scene.entityRef, blockRef,
    name: '开场参考', description: '女儿伸手去按开关。', source: { kind: 'ai', note: '预览协议验收。' },
  } });
  assert.ok(Value.Check(StudioWriteOutputSchema, subject.structuredContent));
  const studioNext = await reconnected.callTool({ name: 'studio_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(StudioReadOutputSchema, studioNext.structuredContent));
  const imported = await reconnected.callTool({ name: 'visual_import', arguments: {
    scopeRef: record.scope.scopeRef, expectedStudioRevision: studioNext.structuredContent.revision,
    idempotencyKey: 'preview-image', subjectRef: subject.structuredContent.ref,
    declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'user_import' },
  } });
  assert.equal(imported.isError, undefined);
  const studioAfter = await reconnected.callTool({ name: 'studio_read', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(StudioReadOutputSchema, studioAfter.structuredContent));
  const assetRef = studioAfter.structuredContent.assets[0]!.assetRef;
  const preview = await reader.callTool({ name: 'image_preview', arguments: { scopeRef: record.scope.scopeRef, kind: 'studio', assetRef } });
  assert.ok(Value.Check(ImagePreviewOutputSchema, preview.structuredContent));
  assert.deepEqual(preview.structuredContent, { assetRef, kind: 'studio', mimeType: 'image/png', width: 1, height: 1, sizeBytes: png.length });
  const image = (preview.content as { type: string; data?: string; mimeType?: string }[]).find(item => item.type === 'image');
  assert.ok(image && image.type === 'image');
  assert.deepEqual(Buffer.from(image.data!, 'base64'), png);
  assert.equal(image.mimeType, 'image/png');
  const wrongKind = await reader.callTool({ name: 'image_preview', arguments: { scopeRef: record.scope.scopeRef, kind: 'character', assetRef } });
  assert.equal(wrongKind.isError, true);
  assert.ok(!(wrongKind.content as { type: string }[]).some(item => item.type === 'image'));
  const localEdit = await reconnected.callTool({ name: 'changes_commit', arguments: { scopeRef: record.scope.scopeRef, expectedRevision: context.structuredContent.revision, idempotencyKey: 'local-edit', summary: '仅改一个动作', operations: [{ action: 'scene_edit', sceneRef: scene.entityRef, edits: [{ action: 'update', blockRef, changes: { kind: 'action', text: '她收回手，灯还亮着。' } }] }] } });
  assert.ok(Value.Check(ChangesCommitOutputSchema, localEdit.structuredContent));
  const sceneRead = await reader.callTool({ name: 'context_read', arguments: { scopeRef: record.scope.scopeRef, entityRef: scene.entityRef } });
  assert.ok(Value.Check(ContentReadOutputSchema, sceneRead.structuredContent));
  const payload = sceneRead.structuredContent.entities[0]!.payload;
  assert.ok(payload.entityType === 'Scene');
  assert.deepEqual(payload.data.blocks, [{ blockRef, kind: 'action', text: '她收回手，灯还亮着。' }]);
  const history = await reader.callTool({ name: 'versions_list', arguments: { scopeRef: record.scope.scopeRef } });
  assert.ok(Value.Check(VersionsListOutputSchema, history.structuredContent));
  assert.equal(history.structuredContent.versions[0]!.revision, localEdit.structuredContent.revision);
  const diff = await reader.callTool({ name: 'versions_compare', arguments: { scopeRef: record.scope.scopeRef, fromRevision: committed.structuredContent.revision, toRevision: localEdit.structuredContent.revision } });
  assert.ok(Value.Check(VersionsCompareOutputSchema, diff.structuredContent)); assert.equal(diff.structuredContent.total, 1);
  const restored = await reconnected.callTool({ name: 'changes_commit', arguments: { scopeRef: record.scope.scopeRef, expectedRevision: localEdit.structuredContent.revision, idempotencyKey: 'restore-draft', summary: '恢复原动作', operations: [{ action: 'restore_revision', revision: committed.structuredContent.revision }] } });
  assert.ok(Value.Check(ChangesCommitOutputSchema, restored.structuredContent));
  assert.notEqual(restored.structuredContent.revision, committed.structuredContent.revision);
  assert.deepEqual((await reconnected.listTools()).tools, initial.tools);
  const personSaved = await reconnected.callTool({ name: 'changes_commit', arguments: { scopeRef: record.scope.scopeRef,
    expectedRevision: restored.structuredContent.revision, idempotencyKey: 'prepare-person', summary: '图片协议人物', operations: [
      { action: 'entity_create', localRef: 'new:person', payload: { entityType: 'Character', data: { name: '林宁' } } },
    ] } });
  assert.ok(Value.Check(ChangesCommitOutputSchema, personSaved.structuredContent));
  const preparation = { scopeRef: record.scope.scopeRef, characterRef: personSaved.structuredContent.created[0]!.ref,
    expectedMediaRevision: 'media:empty', idempotencyKey: 'prepare-image', look: { mode: 'save', name: '校服', description: '蓝灰校服' },
    requirement: { purpose: 'full_body', brief: '全身三视图' }, prompt: { framing: 'head_to_toe', focus: '装造', text: '蓝灰校服的正侧背三视图' },
    source: { kind: 'ai', note: '协议测试' } };
  const prepared = await reconnected.callTool({ name: 'image_prepare', arguments: preparation });
  assert.ok(Value.Check(ImagePrepareOutputSchema, prepared.structuredContent));
  const prepareHttp = await fetch(address + '/api/assets/prepare', { method: 'POST', headers: { authorization: 'Bearer writer-token', 'content-type': 'application/json' }, body: JSON.stringify(preparation) });
  assert.deepEqual(await prepareHttp.json(), { ...prepared.structuredContent, replayed: true });
  // Model a bridge that is still running with pre-upgrade output validators.
  const connected = new Client({ name: 'already-connected', version: '0.1.0' });
  await connected.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), { requestInit: { headers: { authorization: 'Bearer reader-token' } } }) as unknown as Transport);
  try {
    await connected.listTools();
    for (const name of ['context_read', 'series_context_read']) {
      const result = await connected.callTool({ name, arguments: { scopeRef: record.scope.scopeRef } });
      assert.ok(Value.Check(ConnectedContentReadOutputSchema, result.structuredContent));
      assert.equal('claimsTotal' in result.structuredContent, false);
      assert.ok(result.structuredContent.ontology.predicates.length > 0);
    }
    const legacyMedia = await connected.callTool({ name: 'asset_context_read', arguments: { scopeRef: record.scope.scopeRef, characterRef: preparation.characterRef } });
    assert.ok(Value.Check(ConnectedMediaReadOutputSchema, legacyMedia.structuredContent));
    assert.equal(legacyMedia.structuredContent.prompts.length, 1);
    const legacyStudio = await connected.callTool({ name: 'studio_read', arguments: { scopeRef: record.scope.scopeRef } });
    assert.ok(Value.Check(ConnectedStudioReadOutputSchema, legacyStudio.structuredContent));
  } finally { await connected.close(); }
  const unauthenticated = await fetch(address + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(unauthenticated.status, 401);
});
