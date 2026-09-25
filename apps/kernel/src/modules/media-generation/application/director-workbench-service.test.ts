import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DirectorWorkspace, WorkflowManifest } from '@narrativeos/contracts';
import { DirectorWorkbenchService } from './director-workbench-service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'director-confirm-'));
  roots.push(root);
  const db = new Database(path.join(root, 'project.sqlite'));
  for (const table of [
    'production_shots',
    'production_shot_sequences',
    'production_storyboard_timing_plans',
    'creative_documents',
    'artifacts',
  ])
    db.exec(`CREATE TABLE ${table}(id TEXT)`);
  db.exec(
    'CREATE TABLE director_video_prompt_versions(version_id INTEGER PRIMARY KEY AUTOINCREMENT,project_id TEXT,shot_id TEXT,base_scheme_hash TEXT,snapshot_json TEXT,created_at TEXT); CREATE TABLE director_video_prompts(project_id TEXT,shot_id TEXT,base_scheme_hash TEXT,snapshot_json TEXT,PRIMARY KEY(project_id,shot_id,base_scheme_hash)); CREATE TABLE director_shot_confirmations(confirmation_id TEXT,project_id TEXT,shot_id TEXT,scheme_hash TEXT,snapshot_json TEXT,confirmed_at TEXT,UNIQUE(project_id,shot_id,scheme_hash));',
  );
  db.close();
  const projectId = randomUUID(),
    shotId = randomUUID(),
    schemeHash = 'a'.repeat(64),
    sceneId = randomUUID();
  const service = new DirectorWorkbenchService({
    projectScopes: { resolveProjectScope: vi.fn().mockResolvedValue({ projectRoot: root }) },
    directing: { getWorkspace: vi.fn() },
    shots: { getWorkspace: vi.fn() },
    panels: { getWorkspace: vi.fn() },
    handoffs: { getWorkspace: vi.fn() },
  });
  const start = { artifactId: randomUUID(), sha256: 'b'.repeat(64) },
    end = { artifactId: randomUUID(), sha256: 'c'.repeat(64) };
  const characterLookVersionId = randomUUID();
  const environmentVersionId = randomUUID();
  const workspace = {
    projectId,
    scenes: [
      {
        directing: { scene: { scriptSceneId: sceneId } },
        shots: [
          {
            plan: { shotId, shotPlanVersionId: randomUUID() },
            item: { targetDurationFrames: 120 },
            baseSchemeHash: 'd'.repeat(64),
            schemeHash,
            issues: [],
            confirmation: null,
            confirmationValid: false,
            start: { artifact: start },
            end: { artifact: end },
            videoPrompt: {
              positive: 'A woman slowly turns toward the door.',
              negative: '',
              baseSchemeHash: 'd'.repeat(64),
              updatedAt: new Date().toISOString(),
            },
            units: [
              {
                kind: 'shot_video',
                frameRate: { numerator: 24, denominator: 1 },
                textSpecification: {
                  referenceSlots: [
                    {
                      role: 'character_look',
                      sourceVersionId: characterLookVersionId,
                      label: '人物当前装造',
                      required: true,
                      artifact: start,
                      status: 'available',
                    },
                    {
                      role: 'environment',
                      sourceVersionId: environmentVersionId,
                      label: '场景空间参考',
                      required: true,
                      artifact: end,
                      status: 'available',
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  } as unknown as DirectorWorkspace;
  vi.spyOn(service, 'getWorkspace').mockResolvedValue(workspace);
  const shot = workspace.scenes[0]!.shots[0]!;
  const confirmInput = {
    projectId,
    shotId,
    expectedSchemeHash: schemeHash,
    source: 'user_click' as const,
    evidence: 'User clicked confirm current shot',
  };
  const manifest = {
    inputSlots: [
      {
        slotId: 'custom.reference_image_1',
        valueType: 'artifact',
        nodeId: '10',
        inputName: 'image',
        required: true,
        runtimeSource: { kind: 'artifact' },
      },
      {
        slotId: 'custom.reference_image_2',
        valueType: 'artifact',
        nodeId: '11',
        inputName: 'image',
        required: true,
        runtimeSource: { kind: 'artifact' },
      },
      {
        slotId: 'duration_frames',
        valueType: 'number',
        nodeId: '12',
        inputName: 'length',
        required: true,
        runtimeSource: { kind: 'parameter', parameterKey: 'durationFrames' },
      },
      {
        slotId: 'frame_rate',
        valueType: 'number',
        nodeId: '13',
        inputName: 'fps',
        required: true,
        runtimeSource: { kind: 'parameter', parameterKey: 'frameRate' },
      },
    ],
  } as Pick<WorkflowManifest, 'inputSlots'>;
  const input: {
    targetId: string;
    targetType: string;
    effectivePositivePrompt: string;
    effectiveNegativePrompt: string;
    parametersSnapshot: Record<string, unknown>;
    contextSnapshot: Record<string, unknown>;
  } = {
    targetType: 'scene',
    targetId: sceneId,
    effectivePositivePrompt: shot.videoPrompt!.positive,
    effectiveNegativePrompt: '',
    parametersSnapshot: { durationFrames: 120, frameRate: 24 },
    contextSnapshot: {
      directorConfirmation: { shotId, schemeHash, id: randomUUID() },
      workflowInputArtifacts: [
        {
          nodeId: '10',
          inputName: 'image',
          artifactId: start.artifactId,
          expectedSha256: start.sha256,
        },
        {
          nodeId: '11',
          inputName: 'image',
          artifactId: end.artifactId,
          expectedSha256: end.sha256,
        },
      ],
    },
  };
  const approve = async () => {
    const receipt = await service.confirm(confirmInput);
    shot.confirmation = receipt;
    shot.confirmationValid = true;
    input.contextSnapshot!.directorConfirmation = { shotId, schemeHash, id: receipt.id };
    return receipt;
  };
  return { service, root, workspace, shot, projectId, confirmInput, manifest, input, approve };
}
describe('director workspace loading', () => {
  it('keeps all undesigned formal scenes visible without resolving per-scene downstream work', async () => {
    const f = await fixture();
    const scenes = Array.from({ length: 12 }, (_, index) => ({
      coveragePlan: null,
      dramaticAnalysis: null,
      stagingPlan: null,
      freshness: {
        assessedAt: new Date().toISOString(),
        freshness: 'blocked',
        reasons: ['尚未设计'],
      },
      scene: {
        scriptSceneId: randomUUID(),
        version: 1,
        heading: `第${index + 1}场`,
        order: index,
        actionBlockIds: [],
        dialogueLineIds: [],
        propositionIds: [],
        scriptBeatIds: [],
        storyEntityIds: [],
      },
    }));
    const shots = { getWorkspace: vi.fn().mockResolvedValue({ currentSequences: [] }) };
    const panels = { getWorkspace: vi.fn() },
      handoffs = { getWorkspace: vi.fn() };
    const service = new DirectorWorkbenchService({
      projectScopes: { resolveProjectScope: vi.fn().mockResolvedValue({ projectRoot: f.root }) },
      directing: { getWorkspace: vi.fn().mockResolvedValue({ scenes }) },
      shots,
      panels,
      handoffs,
    });
    const result = await service.getWorkspace(f.projectId);
    expect(result.scenes).toHaveLength(12);
    expect(
      result.scenes.every(
        (scene) => scene.shots.length === 0 && scene.generationHandoffVersionId === null,
      ),
    ).toBe(true);
    expect(shots.getWorkspace).toHaveBeenCalledExactlyOnceWith({
      projectId: f.projectId,
      scriptSceneId: null,
    });
    expect(panels.getWorkspace).not.toHaveBeenCalled();
    expect(handoffs.getWorkspace).not.toHaveBeenCalled();
  });
});

describe('director confirmation boundary', () => {
  it('pins prompt edits and workflow provenance, while preserving exact save retries', async () => {
    const f = await fixture();
    const preparedFor = { presetVersionId: randomUUID(), workflowProfileVersionId: randomUUID() };
    const input = {
      projectId: f.projectId,
      shotId: f.shot.plan.shotId,
      expectedBaseSchemeHash: f.shot.baseSchemeHash!,
      expectedPromptHash: null,
      preparedFor,
      positive: 'He puts down the key.',
      negative: '',
    };
    const first = await f.service.saveVideoPrompt(input);
    expect(first.preparedFor).toEqual(preparedFor);
    expect(await f.service.saveVideoPrompt(input)).toEqual(first);
    await expect(
      f.service.saveVideoPrompt({ ...input, positive: 'An outdated replacement.' }),
    ).rejects.toThrow('已被修改');
    const hash = createHash('sha256').update(JSON.stringify(first)).digest('hex');
    const next = await f.service.saveVideoPrompt({
      ...input,
      expectedPromptHash: hash,
      preparedFor: { ...preparedFor, workflowProfileVersionId: randomUUID() },
    });
    expect(next.preparedFor).not.toEqual(first.preparedFor);
    const db = new Database(path.join(f.root, 'project.sqlite'));
    expect(db.prepare('SELECT * FROM director_video_prompt_versions').all()).toHaveLength(2);
    expect(db.prepare('SELECT * FROM director_shot_confirmations').all()).toHaveLength(0);
    db.close();
  });

  it('rejects a different executable workflow even with confirmed references and identical text', async () => {
    const f = await fixture();
    await f.approve();
    const workflowProfileVersionId = randomUUID();
    f.shot.videoPrompt!.preparedFor = { workflowProfileVersionId, presetVersionId: randomUUID() };
    await expect(
      f.service.assertVideo(f.projectId, f.manifest, f.input, workflowProfileVersionId),
    ).resolves.toBeUndefined();
    await expect(
      f.service.assertVideo(f.projectId, f.manifest, f.input, randomUUID()),
    ).rejects.toThrow('另一版工作流');
    await expect(f.service.assertVideo(f.projectId, f.manifest, f.input)).rejects.toThrow(
      '另一版工作流',
    );
  });
  it('persists user receipt idempotently and rejects changed or incomplete schemes', async () => {
    const f = await fixture();
    const receipt = await f.approve();
    expect(await f.service.confirm(f.confirmInput)).toEqual(receipt);
    const db = new Database(path.join(f.root, 'project.sqlite'));
    expect(db.prepare('SELECT * FROM director_shot_confirmations').all()).toHaveLength(1);
    db.close();
    f.shot.schemeHash = 'e'.repeat(64);
    await expect(f.service.confirm(f.confirmInput)).rejects.toThrow('已变化');
    f.shot.schemeHash = f.confirmInput.expectedSchemeHash;
    f.shot.issues = ['missing frame'];
    await expect(f.service.confirm(f.confirmInput)).rejects.toThrow('尚未就绪');
  });
  it('allows exactly the confirmed references, prompt, scene and duration', async () => {
    const f = await fixture();
    await f.approve();
    await expect(f.service.assertVideo(f.projectId, f.manifest, f.input)).resolves.toBeUndefined();
  });
  it('accepts an exported H3 graph with an indirect seconds control', async () => {
    const f = await fixture();
    await f.approve();
    f.manifest.inputSlots[2] = {
      ...f.manifest.inputSlots[2]!,
      slotId: 'duration_seconds',
      nodeId: '132',
      inputName: 'value',
      runtimeSource: { kind: 'parameter', parameterKey: 'durationSeconds' },
    };
    f.input.parametersSnapshot.durationSeconds = 5;
    await expect(f.service.assertVideo(f.projectId, f.manifest, f.input)).resolves.toBeUndefined();
    f.input.parametersSnapshot.durationSeconds = 6;
    await expect(f.service.assertVideo(f.projectId, f.manifest, f.input)).rejects.toThrow(
      '生成秒数',
    );
  });
  it('requires a scene image when a placed prop has spatial anchors', async () => {
    const f = await fixture();
    await f.approve();
    f.shot.plan.spatialAnchorIds = [randomUUID()];
    f.shot.units[0]!.textSpecification!.referenceSlots[1]!.role = 'object';
    await expect(f.service.assertVideo(f.projectId, f.manifest, f.input)).rejects.toThrow(
      '场景参考图',
    );
  });
  it.each([
    'unconfirmed',
    'stale',
    'prompt',
    'duration',
    'frameRate',
    'scene',
    'changed reference',
    'single reference',
    'same port',
    'repeated image to fill extra port',
    'missing execution',
  ] as const)('rejects %s before submission', async (kind) => {
    const f = await fixture();
    if (kind !== 'unconfirmed') await f.approve();
    if (kind === 'stale') f.shot.schemeHash = 'e'.repeat(64);
    if (kind === 'prompt') f.input.effectivePositivePrompt = 'A different action';
    if (kind === 'duration') f.input.parametersSnapshot.durationFrames = 240;
    if (kind === 'frameRate') f.input.parametersSnapshot.frameRate = 30;
    if (kind === 'scene') f.input.targetId = randomUUID();
    if (kind === 'changed reference')
      (f.input.contextSnapshot!.workflowInputArtifacts as { artifactId: string }[])[1]!.artifactId =
        randomUUID();
    if (kind === 'single reference') f.manifest.inputSlots.splice(1, 1);
    if (kind === 'same port') {
      f.manifest.inputSlots[1]!.nodeId = '10';
      f.manifest.inputSlots[1]!.inputName = 'image';
    }
    if (kind === 'repeated image to fill extra port') {
      f.manifest.inputSlots.push({ ...f.manifest.inputSlots[0]!, nodeId: '14' });
      (f.input.contextSnapshot!.workflowInputArtifacts as Record<string, unknown>[]).push({
        ...(f.input.contextSnapshot!.workflowInputArtifacts as Record<string, unknown>[])[0]!,
        nodeId: '14',
      });
    }
    if (kind === 'missing execution') f.shot.videoPrompt = null;
    await expect(f.service.assertVideo(f.projectId, f.manifest, f.input)).rejects.toThrow();
  });
  it('saves executable prompt without creating a user confirmation', async () => {
    const f = await fixture();
    const result = await f.service.saveVideoPrompt({
      projectId: f.projectId,
      shotId: f.shot.plan.shotId,
      expectedBaseSchemeHash: f.shot.baseSchemeHash!,
      positive: 'A woman slowly turns toward the door.',
      negative: '',
    });
    expect(result.positive).toContain('slowly turns');
    const revised = {
      projectId: f.projectId,
      shotId: f.shot.plan.shotId,
      expectedBaseSchemeHash: f.shot.baseSchemeHash!,
      positive: 'A woman pauses before turning toward the door.',
      negative: '',
    };
    const next = await f.service.saveVideoPrompt(revised);
    expect(await f.service.saveVideoPrompt(revised)).toEqual(next);
    const db = new Database(path.join(f.root, 'project.sqlite'));
    expect(db.prepare('SELECT * FROM director_shot_confirmations').all()).toHaveLength(0);
    expect(db.prepare('SELECT * FROM director_video_prompts').all()).toHaveLength(1);
    expect(db.prepare('SELECT * FROM director_video_prompt_versions').all()).toHaveLength(2);
    db.close();
  });
});
