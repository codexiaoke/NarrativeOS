import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import type {
  ProjectVisualProfile,
  CreativeDocumentReviseCharacterVisualPromptRequest,
} from '@narrativeos/contracts';

import { PromptAssetService } from '../prompt-asset';
import { createWorkspaceProjectService } from '../workspace-project';
import {
  createCharacterVisualDocumentService,
  createCreativeDocumentService,
  createStoryDocumentService,
} from '.';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined };

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('character visual documents', () => {
  it('creates one character first and adds another while preserving the first visual and profile', async () => {
    const f = await createFixture();
    const input = {
      assetKinds: ['turnaround'] as const,
      changeSummary: '建立指定人物视觉',
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'test',
      projectId: f.projectId,
      providerId: 'xiaomi' as const,
      skillName: 'character-visual-development' as const,
      skillVersion: '2',
      projectProfile: projectVisualProfile(),
      targetCharacterKeys: ['lin'],
      characterDirections: [characterVisualDirection('lin')],
    };
    const first = await f.visuals.write({ ...input, assetKinds: ['turnaround'] });
    expect(first.document.current.content.characters.map((c) => c.characterKey)).toEqual(['lin']);
    expect(first.document.current.content.characters[0]!.prompts.length).toBeGreaterThan(0);
    const second = await f.visuals.write({
      ...input,
      assetKinds: ['turnaround'],
      idempotencyKey: randomUUID(),
      expectedCurrentVersionId: first.document.current.versionId,
      targetCharacterKeys: ['zhou'],
      characterDirections: [characterVisualDirection('zhou')],
    });
    expect(second.document.current.content.characters.map((c) => c.characterKey)).toEqual([
      'lin',
      'zhou',
    ]);
    expect(second.document.current.content.characters[0]).toEqual(
      first.document.current.content.characters[0],
    );
    expect(second.document.current.content.projectProfile).toEqual(
      first.document.current.content.projectProfile,
    );
    expect(second.document.current.content.characters[1]!.prompts.length).toBeGreaterThan(0);
    await expect(
      f.visuals.write({
        ...input,
        assetKinds: ['turnaround'],
        idempotencyKey: randomUUID(),
        expectedCurrentVersionId: second.document.current.versionId,
        targetCharacterKeys: ['unknown'],
      }),
    ).rejects.toThrow('准确对应');
  });

  it('reviews narrative-only source changes without regenerating visuals, preserves replay, and rejects stale or visual changes', async () => {
    const fixture = await createFixture();
    const metadata = {
      changeSummary: '核对剧情变更后外貌世界均未改变，保留视觉全文。',
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi' as const,
      skillName: 'character-visual-development' as const,
      skillVersion: '1',
    };
    const initial = await fixture.visuals.write({
      ...metadata,
      expectedCurrentVersionId: null,
      assetKinds: ['turnaround'],
      characterDirections: [characterVisualDirection('lin'), characterVisualDirection('zhou')],
      projectProfile: projectVisualProfile(),
    });
    const story = (await fixture.documents.getCurrentByKey(
      fixture.projectId,
      'story_design',
      'main',
    ))!;
    const cast = (await fixture.documents.getCurrentByKey(
      fixture.projectId,
      'character_design',
      'main',
    ))!;
    const updatedStory = await fixture.documents.write({
      ...metadata,
      authorType: 'agent',
      documentKey: 'main',
      documentType: 'story_design',
      changeSet: { kind: 'fact-revision' },
      content: { ...story.current.content, synopsis: '把交接动作改为剧本实际已发生的事实。' },
      expectedCurrentVersionId: story.current.versionId,
      idempotencyKey: randomUUID(),
    });
    const input = {
      ...metadata,
      idempotencyKey: randomUUID(),
      expectedCurrentVersionId: initial.document.current.versionId,
      expectedStoryVersionId: updatedStory.current.versionId,
      expectedCharacterVersionId: cast.current.versionId,
    };
    await expect(
      fixture.visuals.reviewSources({ ...input, expectedStoryVersionId: story.current.versionId }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const reviewed = await fixture.visuals.reviewSources(input);
    expect(reviewed.document.current.content).toEqual(initial.document.current.content);
    expect(reviewed.document.current).toMatchObject({
      versionNumber: 2,
      parentVersionId: initial.document.current.versionId,
      changeSet: {
        kind: 'source-review',
        bodyUnchanged: true,
        reviewedStoryVersionId: updatedStory.current.versionId,
      },
    });
    expect(reviewed.document.current.dependencies).toContainEqual({
      dependencyKind: 'derived_from_story',
      targetDocumentId: story.documentId,
      targetVersionId: updatedStory.current.versionId,
    });
    await expect(fixture.visuals.reviewSources(input)).resolves.toMatchObject({
      replayed: true,
      document: reviewed.document,
    });
    const visualWorldChange = await fixture.documents.write({
      ...metadata,
      authorType: 'agent',
      documentKey: 'main',
      documentType: 'story_design',
      changeSet: { kind: 'world-revision' },
      content: { ...updatedStory.current.content, world: { era: '古代' } },
      expectedCurrentVersionId: updatedStory.current.versionId,
      idempotencyKey: randomUUID(),
    });
    await expect(
      fixture.visuals.reviewSources({
        ...input,
        idempotencyKey: randomUUID(),
        expectedCurrentVersionId: reviewed.document.current.versionId,
        expectedStoryVersionId: visualWorldChange.current.versionId,
      }),
    ).rejects.toThrow('不能仅更新来源');
    // Repository atomic guard: the old target version still exists, but is no longer the reviewed head.
    await expect(
      fixture.documents.commit({
        ...metadata,
        idempotencyKey: randomUUID(),
        authorType: 'agent',
        documentKey: 'main',
        documentType: 'character_visual',
        expectedCurrentVersionId: reviewed.document.current.versionId,
        changeSet: { kind: 'source-review' },
        content: reviewed.document.current.content,
        dependencies: reviewed.document.current.dependencies,
        requireCurrentDependencies: true,
      }),
    ).rejects.toThrow('复核过的来源在保存前发生变化');
    expect(
      (await fixture.documents.getCurrentByKey(fixture.projectId, 'character_visual', 'main'))!
        .current.versionId,
    ).toBe(reviewed.document.current.versionId);
    await fixture.projects.close();
  });

  it('scopes design changes to one character, preserves exact views and custom prompts, and pins source versions', async () => {
    const f = await createFixture();
    const input = {
      assetKinds: ['turnaround', 'face_closeup'] as ('turnaround' | 'face_closeup')[],
      changeSummary: '调整小林服装',
      characterDirections: [characterVisualDirection('lin'), characterVisualDirection('zhou')],
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'test',
      projectId: f.projectId,
      projectProfile: projectVisualProfile(),
      providerId: 'xiaomi' as const,
      skillName: 'character-visual-development' as const,
      skillVersion: '2',
    };
    const initial = await f.visuals.write(input);
    const content = structuredClone(initial.document.current.content);
    content.characters[0]!.look.label = '已采用的工作装';
    content.characters[0]!.look.hair = 'the approved hair tied back for this look';
    content.characters[0]!.look.lookId = randomUUID();
    content.characters[0]!.prompts[0]!.view = 'front_full_body';
    content.characters[0]!.prompts[0]!.effectivePositivePrompt =
      'Approved manually edited portrait.';
    const custom = await f.documents.commit({
      ...input,
      authorType: 'agent',
      documentKey: 'main',
      documentType: 'character_visual',
      content,
      changeSet: { kind: 'fixture' },
      dependencies: initial.document.current.dependencies,
      expectedCurrentVersionId: initial.document.current.versionId,
      idempotencyKey: randomUUID(),
    });
    const sourceVersions = initial.document.current.dependencies.map((d) => ({
      documentId: d.targetDocumentId,
      versionId: d.targetVersionId,
    }));
    const scoped = {
      ...input,
      idempotencyKey: randomUUID(),
      expectedCurrentVersionId: custom.document.current.versionId,
      expectedSourceVersions: sourceVersions,
      targetCharacterKeys: ['lin'],
      characterDirections: [
        { ...characterVisualDirection('lin'), wardrobe: ['plain dark gray cotton work jacket'] },
      ],
    };
    await expect(
      f.visuals.write({
        ...scoped,
        projectProfile: { ...scoped.projectProfile, paletteMood: 'red' },
      }),
    ).rejects.toThrow('不能改变项目视觉配置');
    await expect(
      f.visuals.write({ ...scoped, targetCharacterKeys: ['lin', 'lin'] }),
    ).rejects.toThrow('准确对应');
    const result = await f.visuals.write(scoped);
    const changed = result.document.current.content.characters[0]!;
    expect(result.document.current.content.characters[1]).toEqual(content.characters[1]);
    expect(result.document.current.content.summary).toEqual(content.summary);
    expect(changed.identity).toEqual(content.characters[0]!.identity);
    expect(changed.look).toEqual({
      ...content.characters[0]!.look,
      wardrobe: ['plain dark gray cotton work jacket'],
    });
    expect(changed.prompts.map((p) => [p.promptId, p.view])).toEqual(
      content.characters[0]!.prompts.map((p) => [p.promptId, p.view]),
    );
    expect(changed.prompts[0]).toMatchObject({
      effectivePositivePrompt: 'Approved manually edited portrait.',
      status: 'review_required',
    });
    expect(changed.prompts[1]!.effectivePositivePrompt).toContain(
      'plain dark gray cotton work jacket',
    );
    const story = (await f.documents.getCurrentByKey(f.projectId, 'story_design', 'main'))!;
    await f.documents.write({
      ...input,
      idempotencyKey: randomUUID(),
      authorType: 'agent',
      documentKey: 'main',
      documentType: 'story_design',
      changeSet: { kind: 'fixture' },
      content: { ...story.current.content, title: 'changed' },
      expectedCurrentVersionId: story.current.versionId,
    });
    await expect(
      f.visuals.write({
        ...scoped,
        idempotencyKey: randomUUID(),
        expectedCurrentVersionId: result.document.current.versionId,
      }),
    ).rejects.toThrow('来源已变化');
    await expect(
      f.visuals.write({
        ...input,
        idempotencyKey: randomUUID(),
        expectedCurrentVersionId: result.document.current.versionId,
        expectedSourceVersions: sourceVersions,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (await f.documents.getCurrentByKey(f.projectId, 'character_visual', 'main'))!.current
        .versionId,
    ).toBe(result.document.current.versionId);
    await f.projects.close();
  });

  it('upgrades legacy separate views to a sheet while preserving identity, other prompts and restorable history', async () => {
    const fixture = await createFixture();
    const input = {
      assetKinds: ['turnaround', 'face_closeup'] as ('turnaround' | 'face_closeup')[],
      changeSummary: '合并三视图',
      characterDirections: [characterVisualDirection('lin'), characterVisualDirection('zhou')],
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'test',
      projectId: fixture.projectId,
      projectProfile: projectVisualProfile(),
      providerId: 'xiaomi' as const,
      skillName: 'character-visual-development' as const,
      skillVersion: '1',
    };
    const initial = await fixture.visuals.write(input);
    const legacyContent = {
      ...initial.document.current.content,
      characters: initial.document.current.content.characters.map((character) => ({
        ...character,
        prompts: character.prompts.flatMap((prompt) =>
          prompt.assetKind === 'turnaround'
            ? (['front_full_body', 'side_full_body', 'back_full_body'] as const).map((view) => ({
                ...prompt,
                view,
                promptId: randomUUID(),
              }))
            : [
                {
                  ...prompt,
                  effectivePositivePrompt: 'Approved custom face close-up with soft light.',
                  revision: 2,
                },
              ],
        ),
      })),
    };
    const legacy = await fixture.documents.commit({
      ...input,
      authorType: 'agent',
      documentKey: 'main',
      documentType: 'character_visual',
      content: legacyContent,
      changeSet: { kind: 'legacy-fixture' },
      dependencies: initial.document.current.dependencies,
      expectedCurrentVersionId: initial.document.current.versionId,
      idempotencyKey: randomUUID(),
    });
    const combined = await fixture.visuals.write({
      ...input,
      expectedCurrentVersionId: legacy.document.current.versionId,
      idempotencyKey: randomUUID(),
    });
    expect(combined.promptCount).toBe(4);
    for (const [index, character] of combined.document.current.content.characters.entries()) {
      expect(character.identity).toEqual(legacyContent.characters[index]!.identity);
      expect(character.look).toEqual(legacyContent.characters[index]!.look);
      expect(character.prompts.map((prompt) => prompt.view)).toEqual([
        'turnaround_sheet',
        'face_closeup',
      ]);
      expect(character.prompts[1]).toEqual({
        ...legacyContent.characters[index]!.prompts[3],
        positiveCompilationId: expect.any(String),
        negativeCompilationId: expect.any(String),
      });
    }
    const restored = await fixture.visuals.restoreVersion({
      ...input,
      expectedCurrentVersionId: combined.document.current.versionId,
      idempotencyKey: randomUUID(),
      sourceVersionNumber: legacy.document.current.versionNumber,
    });
    expect(restored.document.current.content).toEqual(legacyContent);
    await fixture.projects.close();
  });

  it('builds medium-locked identities and editable English prompt pairs', async () => {
    const fixture = await createFixture();
    const written = await fixture.visuals.write({
      assetKinds: ['turnaround', 'face_closeup'],
      changeSummary: '建立全人物视觉设定和图片提示词。',
      characterDirections: [characterVisualDirection('lin'), characterVisualDirection('zhou')],
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      projectProfile: projectVisualProfile(),
      providerId: 'xiaomi',
      skillName: 'character-visual-development',
      skillVersion: '1',
    });

    expect(written).toMatchObject({ characterCount: 2, promptCount: 4, replayed: false });
    const lin = written.document.current.content.characters.find(
      (character) => character.characterKey === 'lin',
    );
    expect(lin).toMatchObject({
      identity: { ageAppearance: 'late twenties, alert despite visible sleep deprivation' },
      look: {
        wardrobe: ['worn dark-gray watchmaker work jacket with elbow-length rolled sleeves'],
      },
    });
    expect(lin?.prompts.map((prompt) => prompt.view)).toEqual(['turnaround_sheet', 'face_closeup']);
    expect(lin?.prompts[0]).toMatchObject({
      editScope: 'one_image',
      revision: 1,
      status: 'confirmed',
    });
    expect(lin?.prompts[0]?.effectivePositivePrompt).toContain(
      'Production-ready 2D animation character design reference',
    );
    expect(lin?.prompts[0]?.effectivePositivePrompt).toContain('contemporary China');
    expect(lin?.prompts[0]?.effectivePositivePrompt).toContain('one landscape image');
    expect(lin?.prompts[0]?.effectivePositivePrompt).toContain(
      'center panel strict left-side profile',
    );
    expect(lin?.prompts[0]?.effectivePositivePrompt).toContain('right panel strict back view');
    expect(lin?.prompts[0]?.effectivePositivePrompt).not.toMatch(/\p{Script=Han}/u);
    expect(lin?.prompts[0]?.effectiveNegativePrompt).toContain('inconsistent facial identity');

    const revisionInput: CreativeDocumentReviseCharacterVisualPromptRequest['payload'] = {
      assetKind: 'turnaround',
      changeSummary: '把林钟三视图合图调整得更克制。',
      characterKey: 'lin',
      editNote: '只修改这张三视图合图，不影响人物身份。',
      editScope: 'one_image',
      expectedCurrentVersionId: written.document.current.versionId,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      positivePrompt:
        'Production-ready 2D animation character reference, one landscape turnaround sheet, front, left-side profile and back full-body views of the same person, restrained neutral stance, fixed approved facial identity, worn dark-gray watchmaker work jacket, plain neutral studio background.',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'character-visual-development',
      skillVersion: '1',
      view: 'turnaround_sheet',
    };
    const revised = await fixture.visuals.revisePrompt(revisionInput);
    const replay = await fixture.visuals.revisePrompt(revisionInput);
    expect(replay).toMatchObject({ replayed: true, document: revised.document });
    await expect(
      fixture.visuals.revisePrompt({
        ...revisionInput,
        positivePrompt: 'A different portrait with a changed instruction.',
      }),
    ).rejects.toThrow();
    await expect(
      fixture.visuals.revisePrompt({
        ...revisionInput,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toThrow();
    const revisedPrompt = revised.document.current.content.characters
      .find((character) => character.characterKey === 'lin')
      ?.prompts.find((prompt) => prompt.view === 'turnaround_sheet');
    expect(revisedPrompt).toMatchObject({
      effectivePositivePrompt:
        'Production-ready 2D animation character reference, one landscape turnaround sheet, front, left-side profile and back full-body views of the same person, restrained neutral stance, fixed approved facial identity, worn dark-gray watchmaker work jacket, plain neutral studio background.',
      revision: 2,
    });
    expect(revisedPrompt?.basePositivePrompt).toContain(
      'Production-ready 2D animation character design reference',
    );

    const restored = await fixture.visuals.restoreVersion({
      changeSummary: '恢复误修改前的人物视觉版本。',
      expectedCurrentVersionId: revised.document.current.versionId,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'character-visual-development',
      skillVersion: '1',
      sourceVersionNumber: 1,
    });
    expect(restored.document.current).toMatchObject({
      changeSet: {
        kind: 'restore-version',
        sourceVersionId: written.document.current.versionId,
      },
      content: written.document.current.content,
      parentVersionId: revised.document.current.versionId,
      versionNumber: 3,
    });

    // A delayed retry returns its original receipt without restoring an old current version.
    expect(await fixture.visuals.revisePrompt(revisionInput)).toMatchObject({
      replayed: true,
      document: revised.document,
    });
    await expect(fixture.stories.readContext(fixture.projectId)).resolves.toMatchObject({
      characterVisual: { current: { versionNumber: 3 } },
    });
    await fixture.projects.close();
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-character-visual-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification: {
      aspectRatio: '9:16',
      contentFormTermId: 'nos.delivery.form.dynamic_comic',
      language: 'zh-CN',
      primaryPlatform: 'douyin',
      privacy: 'cloud-allowed',
      quality: 'standard',
      rights: 'original',
      structure: { kind: 'series', targetEpisodeCount: 80, targetEpisodeDurationSeconds: 180 },
    },
    idempotencyKey: randomUUID(),
    name: '午夜回响',
  });
  const documents = createCreativeDocumentService({ projectScopes: projects });
  await documents.write({
    authorType: 'agent',
    changeSet: { kind: 'replace' },
    changeSummary: '建立正式故事。',
    content: { title: '午夜回响' },
    documentKey: 'main',
    documentType: 'story_design',
    expectedCurrentVersionId: null,
    idempotencyKey: randomUUID(),
    modelId: 'mimo-v2.5-pro',
    projectId: project.projectId,
    providerId: 'xiaomi',
    skillName: 'original-series-development',
    skillVersion: '1',
  });
  await documents.write({
    authorType: 'agent',
    changeSet: { kind: 'replace' },
    changeSummary: '建立正式人物。',
    content: characterDocumentContent(),
    documentKey: 'main',
    documentType: 'character_design',
    expectedCurrentVersionId: null,
    idempotencyKey: randomUUID(),
    modelId: 'mimo-v2.5-pro',
    projectId: project.projectId,
    providerId: 'xiaomi',
    skillName: 'character-refinement',
    skillVersion: '1',
  });
  const prompts = new PromptAssetService({ projectScopes: projects, workspaceRoot });
  return {
    documents,
    projectId: project.projectId,
    projects,
    stories: createStoryDocumentService({ documents, projects }),
    visuals: createCharacterVisualDocumentService({ documents, prompts }),
  };
}

function characterVisualDirection(characterKey: 'lin' | 'zhou') {
  return {
    accessories: ['one aged brass pocket watch carried at the left waist'],
    ageAppearance: 'late twenties, alert despite visible sleep deprivation',
    bodyProportions: 'lean medium-height build with realistic adult proportions',
    characterKey,
    complexion: 'light warm complexion with subtle under-eye fatigue',
    condition: 'clean but visibly worn work clothes after a long night shift',
    facialStructure:
      'narrow oval face, straight brows, deep-set almond eyes, straight nose, defined jawline',
    identityMarkers: ['thin diagonal repair scar across the back of the right hand'],
    immutableConstraints: [
      'different facial identity',
      'different age appearance',
      'missing right-hand repair scar',
      'pocket watch moved away from the left waist',
    ],
    makeup: 'minimal matte makeup with natural lips and visible under-eye fatigue',
    stableHair: 'short natural black hair with a slightly uneven practical cut',
    wardrobe: ['worn dark-gray watchmaker work jacket with elbow-length rolled sleeves'],
  };
}

function characterDocumentContent() {
  const shared = {
    aliases: [],
    appearance: {
      everydayStyle: '磨旧的深色工装。',
      hairAndMakeup: '自然短发，不刻意修饰。',
      identityMarkers: ['随身携带铜制怀表。'],
      stablePhysicalTraits: ['右手有一道修表留下的旧伤。'],
    },
    arcDirection: '从逃避失去转为主动承担。',
    blindSpot: '把沉默误认为保护。',
    bottomLine: '不让无辜者继续承担代价。',
    centralConflict: '私人记忆与公共时间无法同时保全。',
    description: '守着旧钟表铺、对时间异常格外敏感的修表师。',
    desire: '保住与父亲有关的最后记忆。',
    episodeStates: [
      {
        action: '进入中央钟室追查真相。',
        consequence: '被迫面对记忆的代价。',
        episodeNumber: 1,
        knownFacts: ['全城的钟会在午夜同时停摆。'],
        mistakenBeliefs: [],
        relationshipPosition: '彼此隐瞒核心动机。',
        resistance: '不愿相信对方会承担代价。',
        resources: ['中央钟室钥匙。'],
        trigger: '午夜钟声突然消失。',
      },
    ],
    externalGoal: '恢复全城正常流动的时间。',
    fear: '彻底忘记已经离世的父亲。',
    internalNeed: '接受爱不依赖永久占有记忆。',
    limitations: ['无法独自停止中央钟。'],
    personalityTraits: ['克制', '执拗'],
    prohibitedBehaviors: ['不会主动牺牲无辜者。'],
    resources: ['修表技术', '父亲留下的钥匙'],
    secrets: ['早已知道停摆与父亲有关。'],
    speechStyle: '句子短，常用钟表作比喻。',
    storyFunction: '推动真相调查并做出最终选择。',
  };
  return {
    characters: [
      { ...shared, characterKey: 'lin', name: '林钟', role: 'protagonist' },
      { ...shared, characterKey: 'zhou', name: '周岚', role: 'opponent' },
    ],
    summary: '两位主要人物。',
  };
}

function projectVisualProfile(): ProjectVisualProfile {
  return {
    motionStyle: 'limited animation with emphasized key poses',
    paletteMood: 'cool blue-gray night palette with restrained warm amber accents',
    realismLevel: 'grounded stylized realism',
    renderTechnique: 'layered cel shading with restrained cinematic lighting',
    storyWorld: {
      city: 'fictional coastal city',
      climate: 'humid and rainy',
      country: 'China',
      culturalNotes: [
        'contemporary Chinese urban life',
        'subway public spaces beside an aging historic district',
      ],
      era: 'contemporary China',
      locality: 'a soon-to-close subway station and its surrounding old neighborhood',
      mode: 'hybrid',
      region: 'eastern coast',
      seasons: ['autumn'],
    },
    styleFamily: 'grounded urban mystery 2D animation',
    visualMedium: 'two_d_animation',
  };
}
