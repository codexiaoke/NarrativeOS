import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { createMediaFiles, createVideoFiles, loadOntology } from '@narrativeos/adapters/files';
import { system } from '@narrativeos/adapters/system';
import { createApplication, type ExecutionContext } from '@narrativeos/core/application';
import type { ComfyClient } from '@narrativeos/core/ports';
import type { WorkflowGraph } from '@narrativeos/contracts/production';
import { prepareV8Continuation } from '../../scripts/prepare-v8-continuation.js';

// Synthetic boundary fixture; no user prompt, asset path, real model or cloud endpoint.
function fixture(): WorkflowGraph {
  const graph: WorkflowGraph = {
    '119': { class_type: 'VAELoader', inputs: { vae_name: 'original-video' } },
    '120': { class_type: 'VAELoader', inputs: { vae_name: 'original-audio' } },
    '131': { class_type: 'ComfyMathExpression', inputs: { expression: 'original-17k+5-expression', 'values.a': ['132', 0] } },
    '132': { class_type: 'PrimitiveFloat', inputs: { value: 10 } },
    '136': { class_type: 'MiniMaxH3ReferenceToVideo', inputs: { prompt: ['664', 0], length: ['131', 1], vae: ['119', 0], audio_vae: ['120', 0] } },
    '664': { class_type: 'Text', inputs: { prompt: 'original prompt' } },
    '677': { class_type: 'ModelPreviewOverrideKJ', inputs: { model: ['3871', 0], preview_frames: ['131', 1] } },
    '725': { class_type: 'KSamplerSelect', inputs: { sampler_name: 'er_sde' } },
    '727': { class_type: 'RandomNoise', inputs: { noise_seed: 123456789 } },
    '729': { class_type: 'BasicGuider', inputs: { model: ['677', 0], conditioning: ['136', 0] } },
    '730': { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['727', 0], guider: ['729', 0], sampler: ['725', 0], sigmas: ['3864', 0], latent_image: ['136', 1] } },
    '732': { class_type: 'VHS_VideoCombine', inputs: { images: ['4900', 0], audio: ['4900', 1], frame_rate: 24, crf: 16 } },
    '3864': { class_type: 'ManualSigmas', inputs: { sigmas: 'original-sigma-schedule' } },
    '3871': { class_type: 'LoraLoader', inputs: { model: 'original-int8', lora_name: 'original-lora', strength_model: 1 } },
    '4900': { class_type: 'NarrativeOSOutputPack', inputs: { samples: ['730', 0], fps: 24, save_latent: true } },
  };
  for (const [index, id] of ['137', '139', '144', '151', '4004', '4005', '4006'].entries()) {
    graph[id] = { class_type: 'LoadImage', inputs: { image: `original-${index}.png` } };
    graph['136']!.inputs[`ref_images.ref_image_${index}`] = [id, 0];
  }
  return graph;
}

test('手工V8修复只增加AV桥、改两条连线和显式窗口，完整保留原始采样与素材', () => {
  const original = fixture(), frozen = structuredClone(original);
  const result = prepareV8Continuation(JSON.stringify(original), system.fingerprint(original));
  assert.deepEqual(original, frozen);
  const restored = structuredClone(result.graph);
  delete restored['7000']; delete restored['7001'];
  restored['132']!.inputs.value = frozen['132']!.inputs.value;
  restored['729']!.inputs.conditioning = frozen['729']!.inputs.conditioning;
  restored['730']!.inputs.latent_image = frozen['730']!.inputs.latent_image;
  assert.deepEqual(restored, frozen, 'all other node metadata, input values and links must be unchanged');
  assert.deepEqual(result.graph['729']!.inputs.conditioning, ['7001', 0]);
  assert.deepEqual(result.graph['730']!.inputs.latent_image, ['7001', 1]);
  assert.deepEqual(result.graph['7001']!.inputs.positive, ['136', 0]);
  assert.deepEqual(result.graph['7001']!.inputs.target_latent, ['136', 1]);
  assert.equal(result.graph['132']!.inputs.value, 243 / 24);
  assert.equal(result.mapping.frameRatePort!.nodeId, '732');
  assert.equal(result.mapping.continuationControls!.reportNodeId, '7001');
  assert.equal(result.mapping.setDefault, false);
  assert.match(result.mapping.source.note, /外部客户端Codex/);
});

test('指纹不符或续接编号已占用时拒绝修复，避免改错用户图', () => {
  const graph = fixture();
  assert.throws(() => prepareV8Continuation(JSON.stringify(graph), '0'.repeat(64)), /指纹不匹配/);
  graph['7000'] = { class_type: 'ExistingNode', inputs: {} };
  assert.throws(() => prepareV8Continuation(JSON.stringify(graph), system.fingerprint(graph)), /已占用/);
});

test('修复图和全部声明通过共享导入契约，独立登记且不改原全局默认', t => {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-v8-repair-'));
  const persistence = createSqlitePersistence({ databasePath: join(root, 'data.sqlite'), migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
  t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
  const noCloud = async (): Promise<never> => { throw new Error('repair import must not call Comfy'); };
  const comfy: ComfyClient = { submit: noCloud, inspect: noCloud, reconcile: noCloud, collect: noCloud };
  const app = createApplication({ persistence, system, comfy, mediaFiles: createMediaFiles(join(root, 'media')), videoFiles: createVideoFiles(join(root, 'video')),
    getComfyUrl: noCloud, ontology: loadOntology(resolve('ontologies/filmmaking/versions/0.1.0/manifest.json')) });
  const library = app.production!.globalWorkflows;
  const ctx: ExecutionContext = { clientId: 'repair-test', permissions: ['read', 'write'], allowedProjectRefs: null };
  const graph = fixture(), repair = prepareV8Continuation(JSON.stringify(graph), system.fingerprint(graph));
  const { latentSlots: _slots, continuationControls: _controls, ...originalMapping } = repair.mapping;
  const before = library.register({ ...originalMapping, apiJson: JSON.stringify(graph), name: 'original',
    setDefault: true, expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'original' }, ctx);
  const fixed = library.register({ ...repair.mapping, apiJson: JSON.stringify(repair.graph), expectedLibraryRevision: library.read({}, ctx).revision, idempotencyKey: 'repaired' }, ctx);
  assert.equal(library.read({}, ctx).defaultWorkflowRef, before.ref);
  assert.notEqual(fixed.ref, before.ref);
  const stored = persistence.read.globalWorkflows.read()!.workflows.find(row => row.workflowRef === fixed.ref)!;
  assert.deepEqual(stored.graph, repair.graph);
  assert.equal(stored.graphHash, repair.graphHash);
  assert.deepEqual(stored.latentSlots, repair.mapping.latentSlots);
  assert.deepEqual(stored.continuationControls, repair.mapping.continuationControls);
});
