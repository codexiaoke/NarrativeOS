import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import { BusinessError } from '@narrativeos/contracts/common';

const ctx: ExecutionContext = { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null };
const other: ExecutionContext = { ...ctx, clientId: 'workbuddy' };
const errorCode = (code: string) => (e: unknown) => e instanceof BusinessError && e.detail.code === code;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
const source = { kind: 'user' as const, note: '测试用户要求机器人穿蓝色礼服参加婚礼。' };
test('人物造型、用途提示词、真实候选、采用和上游改动复核贯通两个客户端', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'narrativeos-media-'));
  const db = createSqlitePersistence({ databasePath: join(dir, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const app = createApplication({ persistence: db, system, mediaFiles: createMediaFiles(join(dir, 'media')),
    ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const media = app.media!;
  const project = app.projectCreate({ name: '机器人婚礼图片验收', idempotencyKey: 'project' }, ctx);
  const scopeRef = project.scope.scopeRef;
  const created = await app.changesCommit({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'character', summary: '保存人物',
    operations: [{ action: 'entity_create', localRef: 'new:robot', payload: { entityType: 'Character', data: { name: '小礼', description: '受邀参加婚礼的服务机器人。' } } }] }, ctx);
  const characterRef = created.created[0]!.ref;
  const read = () => media.mediaRead({ scopeRef, characterRef, detail: 'full' }, other);
  const look = media.lookSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'look', characterRef,
    name: '婚礼宾客', description: '银白色机身、蓝色短礼服，胸前别一朵小花。', source }, ctx);
  assert.equal(look.version, 1);
  const face = media.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'face', lookRef: look.ref,
    purpose: 'face_closeup', brief: '核对眼部、脸部材质和胸花上缘。', source }, ctx);
  const body = media.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'body', lookRef: look.ref,
    purpose: 'full_body', brief: '看到头顶至脚底、礼服轮廓和鞋。', source }, ctx);
  const facePrompt = media.imagePromptSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'face-prompt', requirementRef: face.ref,
    framing: 'head_and_shoulders', focus: '眼部识别形态与脸部材质', text: '小礼银白色机器人，头肩近景，正面，眼部结构清楚；蓝色短礼服只露领口与胸花。', source: { kind: 'ai', note: '按脸部近景用途编写。' } }, ctx);
  await assert.rejects(Promise.resolve().then(() => media.imagePromptSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'duplicate-prompt', requirementRef: body.ref,
    framing: 'head_to_toe', focus: '全身装造', text: '小礼银白色机器人，头肩近景，正面，眼部结构清楚；蓝色短礼服只露领口与胸花。', source: { kind: 'ai', note: '错误复用。' } }, ctx)), errorCode('INVALID_INPUT'));
  const bodyPrompt = media.imagePromptSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'body-prompt', requirementRef: body.ref,
    framing: 'head_to_toe', focus: '身高比例、礼服下摆和鞋', text: '小礼银白色机器人，头顶到脚底完整全身正面站姿，蓝色短礼服轮廓、胸花和鞋清楚。', source: { kind: 'ai', note: '按全身参考用途编写。' } }, ctx);
  assert.notEqual(read().prompts.find(row => row.promptRef === facePrompt.ref)!.text, read().prompts.find(row => row.promptRef === bodyPrompt.ref)!.text);
  const profile = media.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'profile', lookRef: look.ref,
    purpose: 'side_profile', brief: '核对侧脸眼睛和头部轮廓。', source }, ctx);
  assert.throws(() => media.imagePromptSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'wrong-profile', requirementRef: profile.ref,
    framing: 'head_to_toe', focus: '侧脸', text: '小礼侧脸轮廓。', source }, ctx), errorCode('INVALID_INPUT'));
  const profilePrompt = media.imagePromptSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'profile-prompt', requirementRef: profile.ref,
    framing: 'head_and_shoulders', focus: '侧脸轮廓', text: '小礼从左侧拍摄的头肩近景，核对侧脸眼睛和头部轮廓。', source }, ctx);
  const outfit = media.requirementSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'outfit', lookRef: look.ref,
    purpose: 'outfit', brief: '核对胸花和礼服接缝。', source }, ctx);
  const outfitPrompt = media.imagePromptSave({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'outfit-prompt', requirementRef: outfit.ref,
    framing: 'detail_crop', focus: '胸花和接缝', text: '小礼蓝色短礼服领口和胸花的局部细节，接缝清楚。', source }, ctx);
  assert.equal(read().prompts.find(row => row.promptRef === profilePrompt.ref)?.purpose, 'side_profile');
  assert.equal(read().prompts.find(row => row.promptRef === outfitPrompt.ref)?.framing, 'detail_crop');
  const imported = await media.assetImport({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'image-1', requirementRef: face.ref,
    promptRef: facePrompt.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'client_generated', client: 'Codex', note: '内置图片工具生成的测试候选。' } }, ctx);
  assert.equal(read().candidates.length, 1);
  const asset = read().assets[0]!;
  assert.equal(asset.mimeType, 'image/png'); assert.equal(asset.width, 1); assert.equal(asset.height, 1);
  assert.deepEqual((await media.mediaFileRead(scopeRef, asset.assetRef, other)).bytes, png);
  const adopted = media.assetAdopt({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'this-one', requirementRef: face.ref, candidateRef: imported.ref }, other);
  assert.equal(read().adoptions.at(-1)!.adoptionRef, adopted.ref);
  assert.equal(read().adoptions.at(-1)!.clientId, 'workbuddy');
  const alternative = await media.assetImport({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'image-2', requirementRef: face.ref,
    promptRef: facePrompt.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'client_generated', client: 'Codex', note: '另一张备选。' } }, ctx);
  media.assetAdopt({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'second-one', requirementRef: face.ref, candidateRef: alternative.ref }, ctx);
  const current = app.projectOpen({ projectRef: project.project.projectRef }, ctx).scope.revision;
  await app.changesCommit({ scopeRef, expectedRevision: current, idempotencyKey: 'character-change', summary: '改变人物外形',
    operations: [{ action: 'entity_update', entityRef: characterRef, changes: { entityType: 'Character', data: { description: '受邀参加婚礼、脸部改为深蓝色的服务机器人。' } } }] }, ctx);
  const after = read();
  assert.deepEqual(after.candidateReviews.find(row => row.ref === imported.ref)?.reasons, ['character_changed']);
  assert.deepEqual(after.promptReviews.find(row => row.ref === facePrompt.ref)?.reasons, ['character_changed']);
  await assert.rejects(Promise.resolve().then(() => media.assetAdopt({ scopeRef, expectedMediaRevision: after.revision, idempotencyKey: 'stale-adoption',
    requirementRef: face.ref, candidateRef: imported.ref }, ctx)), errorCode('SEMANTIC_REVIEW_REQUIRED'));
  assert.equal(read().adoptions.length, 2);
  const review = media.assetReview({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'review-first', candidateRef: imported.ref,
    note: '对照新的深蓝色脸部设定，确认这张仍可用于临时构图参考。' }, ctx);
  assert.equal(read().reviews?.at(-1)?.reviewRef, review.ref);
  assert.equal(read().candidateReviews.some(row => row.ref === imported.ref), false);
  assert.equal(read().candidateReviews.some(row => row.ref === alternative.ref), true);
  const focused = media.mediaRead({ scopeRef, characterRef, candidateRef: imported.ref }, ctx);
  assert.equal(focused.historyIncluded, false); assert.equal(focused.promptsIncluded, false);
  assert.equal(focused.promptCount, 1); assert.deepEqual(focused.prompts, []);
  assert.deepEqual(focused.candidates.map(row => row.candidateRef), [imported.ref]);
  assert.deepEqual(focused.requirements.map(row => row.requirementRef), [face.ref]);
  assert.equal(focused.candidateReviews.length, 0);
  assert.deepEqual(media.mediaRead({ scopeRef, characterRef, candidateRef: alternative.ref }, ctx).candidateReviews[0]?.reasons, ['character_changed']);
  assert.equal(media.mediaRead({ scopeRef, characterRef, requirementRef: face.ref, includePrompts: true }, ctx).prompts[0]?.text, read().prompts[0]?.text);
  assert.throws(() => media.mediaRead({ scopeRef, characterRef, candidateRef: imported.ref, requirementRef: body.ref }, ctx), errorCode('NOT_FOUND'));
  assert.equal(media.mediaRead({ scopeRef, characterRef }, ctx).adoptions.length, 1);
  assert.ok(JSON.stringify(focused).length < JSON.stringify(read()).length / 2);

  media.assetAdopt({ scopeRef, expectedMediaRevision: read().revision, idempotencyKey: 'readopt-first', requirementRef: face.ref, candidateRef: imported.ref }, ctx);
  assert.equal(read().adoptions.at(-1)?.candidateRef, imported.ref);
  const changedAgain = app.projectOpen({ projectRef: project.project.projectRef }, ctx).scope.revision;
  await app.changesCommit({ scopeRef, expectedRevision: changedAgain, idempotencyKey: 'character-change-again', summary: '再次修改人物',
    operations: [{ action: 'entity_update', entityRef: characterRef, changes: { entityType: 'Character', data: { description: '受邀参加婚礼、脸部改为深蓝色，眼睛为绿色的服务机器人。' } } }] }, ctx);
  assert.deepEqual(read().candidateReviews.find(row => row.ref === imported.ref)?.reasons, ['character_changed']);
  const replay = await media.assetImport({ scopeRef, expectedMediaRevision: after.revision, idempotencyKey: 'image-1', requirementRef: face.ref,
    promptRef: facePrompt.ref, declaredMimeType: 'image/png', dataBase64: png.toString('base64'), source: { kind: 'client_generated', client: 'Codex', note: '内置图片工具生成的测试候选。' } }, ctx).catch(e => e);
  assert.ok(replay instanceof BusinessError && replay.detail.code === 'IDEMPOTENCY_CONFLICT');
});
