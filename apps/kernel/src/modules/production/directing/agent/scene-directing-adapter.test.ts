import {
  reviewSpatialCandidate,
  prepareReviewedSpatialCandidate,
  spatialCandidateMaterial,
  spatialCandidateHash,
} from './spatial-candidate-review';
import { randomUUID } from 'node:crypto';

import { Ajv } from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';

import type { SceneDirectingAgentContextSource } from '../application/directing-plans-service';
import { compileSceneDirectingContext } from './scene-directing-context-compiler';
import {
  compileSceneDirectingModelOutput,
  createSceneDirectingOutputParameters,
  sceneDirectingModelOutputSchema,
  sceneDirectingOutputSchema,
} from './scene-directing-model-output';

describe('Scene directing structured adapter', () => {
  it.each([false, true])(
    'uses the same profile freshness policy for instructions and output tools (stale: %s)',
    (stale) => {
      const fixture = sourceFixture();
      const source = {
        ...fixture.source,
        currentProfile: {
          ...modelOutput().profile,
          allowedTechniqueConceptIds: [],
          forbiddenTechniqueConceptIds: [],
          upstream: {
            ...fixture.source.upstream,
            ...(stale ? { visualBibleReleaseId: randomUUID() } : {}),
          },
        } as unknown as NonNullable<SceneDirectingAgentContextSource['currentProfile']>,
      };
      const compiled = compileSceneDirectingContext({
        instruction: '按当前正式视觉复核导演设计。',
        source,
      });
      expect(compiled.profileRequired).toBe(stale);
      expect(JSON.parse(compiled.contextJson).profilePolicy.required).toBe(stale);
      const types = findSchemaTypes(
        findPropertySchema(
          createSceneDirectingOutputParameters(compiled.references, {
            profileRequired: compiled.profileRequired,
          }),
          'profile',
        ),
      );
      expect(types.includes('null')).toBe(!stale);
      expect(types.includes('object')).toBe(stale);
      if (stale) expect(compiled.contextJson).toContain('来源已过期');
    },
  );

  it.each(['auto', 'full'] as const)(
    'offers minimal movement repairs within scope %s when existing plans are fresh',
    (scope) => {
      const fixture = sourceFixture();
      const initial = compileSceneDirectingContext({
        instruction: '建立导演方案。',
        source: fixture.source,
      });
      const proposal = compileSceneDirectingModelOutput(
        sceneDirectingModelOutputSchema.parse(modelOutput()),
        initial.references,
      );
      const currentSource = {
        ...fixture.source,
        currentProfile: { ...proposal.profile, upstream: fixture.source.upstream },
        scene: {
          ...fixture.source.scene,
          dramaticAnalysis: proposal.analysis,
          stagingPlan: proposal.staging,
          coveragePlan: proposal.coverage,
          freshness: { freshness: 'fresh' },
        },
      } as unknown as SceneDirectingAgentContextSource;
      const compiled = compileSceneDirectingContext({
        instruction: '只改第一条调度描述。',
        source: currentSource,
        directingScope: scope,
      });
      expect(compiled.references.currentPlans).toEqual({
        analysis: proposal.analysis,
        staging: proposal.staging,
        coverage: proposal.coverage,
      });
      const context = JSON.parse(compiled.contextJson);
      expect(context.currentDirection.staging).toMatchObject({ revisionAvailable: true });
      expect(context.currentDirection.staging.movements[0]).toMatchObject({
        index: 0,
        description: proposal.staging.movements[0]!.description,
        fromAnchor: expect.any(String),
        toAnchor: expect.any(String),
      });
      expect(compiled.contextJson).not.toContain(
        proposal.staging.spatialAnchors[0]!.spatialAnchorId,
      );
      expect(JSON.stringify(createSceneDirectingOutputParameters(compiled.references))).toContain(
        'staging_revision',
      );
      const parameters = createSceneDirectingOutputParameters(compiled.references);
      expect(parameters).toMatchObject({
        properties: {
          proposalKind: { enum: ['full', 'staging_revision', 'staging_spatial_revision'] },
          movementChanges: { type: 'array', items: { type: 'object' } },
          openQuestions: { type: 'array' },
        },
      });
      const validate = new Ajv({ strict: false }).compile(parameters);
      const patch = {
        proposalKind: 'staging_revision',
        approach: '用走位衔接窗边与门口。',
        summary: '海生在窗边看表。',
        openQuestions: [],
        movementChanges: [{ movementIndex: 0, description: '海生在窗边看表。' }],
      };
      expect(validate(patch)).toBe(true);
      expect(validate({ ...patch, movementChanges: JSON.stringify(patch.movementChanges) })).toBe(
        false,
      );
      expect(validate({ ...patch, analysis: {} })).toBe(false);
      expect(validate({ ...patch, proposalKind: 'full' })).toBe(false);
      expect(validate({ ...modelOutput(), proposalKind: 'full', profile: null })).toBe(true);
      expect(validate({ ...modelOutput(), proposalKind: 'full' })).toBe(false);
      const minimal = compileSceneDirectingModelOutput(
        { ...patch, proposalKind: 'staging_revision' },
        compiled.references,
      );
      expect(minimal.staging.spatialAnchors).toEqual(proposal.staging.spatialAnchors);
      expect(minimal.staging.participants).toEqual(proposal.staging.participants);
      expect(minimal.coverage).toEqual(proposal.coverage);
      expect(minimal.analysis).toEqual(proposal.analysis);
      expect(minimal.staging.movements[0]).toEqual({
        ...proposal.staging.movements[0],
        description: patch.movementChanges[0]!.description,
      });
      const scoped = { ...compiled.references, directingScope: 'staging_descriptions' as const };
      const narrowValidate = new Ajv2020({ strict: false }).compile(
        createSceneDirectingOutputParameters(scoped),
      );
      expect(narrowValidate(patch)).toBe(true);
      expect(narrowValidate({ ...modelOutput(), proposalKind: 'full' })).toBe(false);
      expect(() =>
        compileSceneDirectingModelOutput(
          sceneDirectingModelOutputSchema.parse(modelOutput()),
          scoped,
        ),
      ).toThrow('outside its scope');
      const revised = compileSceneDirectingModelOutput(
        { ...patch, proposalKind: 'staging_revision' },
        scoped,
      );
      expect(revised.analysis).toEqual(proposal.analysis);
      expect(revised.coverage).toEqual(proposal.coverage);
      expect(revised.staging.spatialAnchors).toEqual(proposal.staging.spatialAnchors);
      expect(revised.staging.participants).toEqual(proposal.staging.participants);
      expect(revised.staging.movements).toEqual(
        proposal.staging.movements.map((movement, index) =>
          index === 0
            ? { ...movement, description: patch.movementChanges[0]!.description }
            : movement,
        ),
      );
      expect(() => createSceneDirectingOutputParameters(scoped, { profileRequired: true })).toThrow(
        'cannot escalate',
      );
      expect(() =>
        createSceneDirectingOutputParameters({
          ...initial.references,
          directingScope: 'staging_descriptions',
        }),
      ).toThrow('cannot escalate');

      for (const source of [
        {
          ...currentSource,
          scene: {
            ...currentSource.scene,
            freshness: { ...currentSource.scene.freshness, freshness: 'stale' as const },
          },
        },
        {
          ...currentSource,
          currentProfile: {
            ...currentSource.currentProfile!,
            upstream: { ...currentSource.upstream, visualBibleReleaseId: randomUUID() },
          },
        },
      ]) {
        const stale = compileSceneDirectingContext({ instruction: '复核后继续。', source });
        expect(stale.references.currentPlans).toBeUndefined();
        expect(
          JSON.stringify(createSceneDirectingOutputParameters(stale.references)),
        ).not.toContain('staging_revision');
      }
    },
  );

  it('compiles a bounded ID-free context from a natural creator request', () => {
    const fixture = sourceFixture();
    const compiled = compileSceneDirectingContext({
      instruction: '第一场我想拍得再克制一点，先别解释海上的船影。',
      source: fixture.source,
    });

    expect(compiled.userPrompt).toContain('第一场我想拍得再克制一点');
    expect(compiled.systemPrompt).toContain('所有 index 都从 0 开始');
    expect(compiled.systemPrompt).toContain('引用它的数组必须为 []');
    expect(compiled.systemPrompt).toContain('只能逐字引用已声明的 anchorKey');
    expect(compiled.systemPrompt).toContain('required 为 true 时 profile 必须是完整对象');
    expect(compiled.systemPrompt).toContain('只有视线、朝向或手部动作变化而身体不移位时');
    expect(compiled.systemPrompt).toContain('不得提及上一版、重生成、修正过程');
    expect(compiled.systemPrompt).toContain('提交前逐字段校对错别字、病句');
    expect(compiled.systemPrompt).toContain('不得把后续场景才揭示');
    expect(compiled.systemPrompt).toContain('不得自行添加“全片唯一”“全片禁止”等跨场景约束');
    expect(compiled.systemPrompt).toContain('不得捏造 scene_context 未提供的人物外观');
    expect(compiled.systemPrompt).toContain('表示剧本场景开场时主体已经所在的位置');
    expect(compiled.systemPrompt).toContain('每条 description 只能描述自己负责的连续区段');
    expect(compiled.systemPrompt).toContain('不得擅自增加从门口进入的 movement');
    expect(compiled.systemPrompt).toContain('不得把它们倒灌成本场潜台词');
    expect(compiled.systemPrompt).toContain('不得把尚未出现的完整话语写成已知或预期目标');
    expect(compiled.systemPrompt).toContain('已确认来源时不得又写成毫无方向');
    expect(compiled.systemPrompt).toContain('不得暗示某人物知道却尚未说出');
    expect(compiled.systemPrompt).toContain('同一声音或动作的次数、时点、是否成句');
    expect(compiled.systemPrompt).toContain('不得在一处写“成句”而另一处写“不成句”');
    expect(compiled.systemPrompt).toContain('不得写成反复发生');
    expect(compiled.systemPrompt).toContain('不得把单场覆盖写成“全片”');
    expect(compiled.systemPrompt).toContain('不得用斜杠或括号并列未决替代物');
    expect(compiled.systemPrompt).toContain('不得擅自补成从衣袋、工具箱');
    expect(compiled.systemPrompt).toContain('不得把多件道具或人物站位与道具位置合成一个锚点');
    expect(compiled.systemPrompt).toContain('远方视线落点使用 zone');
    expect(compiled.systemPrompt).toContain('participant.initialFacing 和 finalFacing 必须相同');
    expect(compiled.systemPrompt).toContain(
      '不得把被对白或其他动作分隔的早先入场与场末道具操作合并',
    );
    expect(compiled.systemPrompt).toContain('后一个 movement 的 fromAnchorKey 和 toAnchorKey 相同');
    expect(compiled.systemPrompt).toContain('不得把场末动作排到场中信息确认之前');
    expect(compiled.systemPrompt).toContain('不得用人物中景代替证据画面');
    expect(compiled.systemPrompt).toContain('音频碎片只能写“听清、可辨”');
    expect(compiled.contextJson).toContain('顾鸣');
    expect(compiled.contextJson).toContain('他把被改写的档案推到灯下。');
    expect(compiled.contextJson).toContain('"indexPolicy":{"base":0');
    expect(compiled.contextJson).toContain('"profilePolicy":{"required":true');
    expect(compiled.contextJson).toContain('"propositionIndex":0');
    expect(compiled.references).toMatchObject({
      actionBlockBeatIds: [fixture.beatId],
      actionBlockIds: [fixture.actionId],
      dialogueLineIds: [fixture.dialogueId],
      scriptBeatIds: [fixture.beatId],
      storyEntityIds: [fixture.characterId],
    });
    expect(compiled.contextJson).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/iu,
    );
  });

  it('binds a staged source action to its authoritative script beat', () => {
    const fixture = sourceFixture();
    const compiled = compileSceneDirectingContext({
      instruction: '让顾鸣按原剧本动作走位。',
      source: fixture.source,
    });
    const unrelatedBeatId = randomUUID();
    const output = modelOutput();
    output.staging.movements[0]!.beatIndex = 1;

    const proposal = compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(output),
      {
        ...compiled.references,
        scriptBeatIds: [...compiled.references.scriptBeatIds, unrelatedBeatId],
      },
    );

    expect(proposal.staging.movements[0]).toMatchObject({
      scriptActionBlockId: fixture.actionId,
      scriptBeatId: fixture.beatId,
    });
  });

  it('resolves controlled indices while the model schema exposes no UUID fields', () => {
    const fixture = sourceFixture();
    const compiled = compileSceneDirectingContext({
      instruction: '让顾鸣别急着说话，先看看沈叔的反应。',
      source: fixture.source,
    });
    const output = modelOutput();
    const proposal = compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(output),
      compiled.references,
    );

    expect(proposal).toMatchObject({
      analysis: {
        beatAnalyses: [{ scriptBeatId: fixture.beatId }],
        pointOfViewCharacterIds: [fixture.characterId],
        requiredDialogueLineIds: [fixture.dialogueId],
      },
      coverage: {
        coverageUnits: [
          {
            coveredActionBlockIds: [fixture.actionId],
            coveredDialogueLineIds: [fixture.dialogueId],
            coveredScriptBeatIds: [fixture.beatId],
          },
        ],
      },
    });
    const parameters = createSceneDirectingOutputParameters(compiled.references);
    const parameterKeys = collectObjectKeys(parameters);
    expect(JSON.stringify(parameters).toLowerCase()).not.toContain('uuid');
    expect(parameterKeys.filter((key) => /ids?$/u.test(key))).toEqual([]);
    expect(() =>
      compileSceneDirectingModelOutput(
        sceneDirectingModelOutputSchema.parse({
          ...output,
          analysis: { ...output.analysis, requiredDialogueLineIndices: [9] },
          coverage: {
            ...output.coverage,
            coverageUnits: output.coverage.coverageUnits.map((unit) => ({
              ...unit,
              dialogueLineIndices: [9],
            })),
          },
        }),
        compiled.references,
      ),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('tells the model not to reference an empty scene collection', () => {
    const fixture = sourceFixture();
    const source: SceneDirectingAgentContextSource = {
      ...fixture.source,
      scene: {
        ...fixture.source.scene,
        scene: { ...fixture.source.scene.scene, propositionIds: [] },
      },
      script: {
        ...fixture.source.script,
        dialogueLines: fixture.source.script.dialogueLines.map((line) => ({
          ...line,
          communicatedPropositionIds: [],
        })),
      },
    };

    const compiled = compileSceneDirectingContext({ instruction: '先别说透。', source });

    expect(compiled.references.propositionIds).toEqual([]);
    expect(compiled.contextJson).toContain('"propositionIndex":null');
    expect(compiled.contextJson).toContain('"nullMaximumMeansNoReference":true');
  });

  it('binds output reference indices to the current scene context', () => {
    const references = {
      actionBlockIds: ['action-0'],
      cinematicConceptIds: ['technique-0'],
      dialogueLineIds: ['dialogue-0', 'dialogue-1'],
      propositionIds: [],
      scriptBeatIds: ['beat-0'],
      storyEntityIds: ['entity-0'],
    };
    const parameters = createSceneDirectingOutputParameters(references, {
      profileRequired: true,
    });

    expect(findPropertySchema(parameters, 'audienceInformation')).toMatchObject({ maxItems: 0 });
    expect(
      findPropertySchema(parameters, 'prohibitedEarlyDisclosurePropositionIndices'),
    ).toMatchObject({ maxItems: 0 });
    expect(findIntegerMaximum(findPropertySchema(parameters, 'propositionIndex'))).not.toContain(
      -1,
    );
    expect(findPropertySchema(parameters, 'requiredDialogueLineIndices')).toMatchObject({
      maxItems: 2,
    });
    expect(
      findIntegerMaximum(findPropertySchema(parameters, 'requiredDialogueLineIndices')),
    ).toContain(1);
    expect(findIntegerMaximum(findPropertySchema(parameters, 'beatIndex'))).toContain(0);
    expect(findSchemaTypes(findPropertySchema(parameters, 'profile'))).not.toContain('null');
    expect(
      findSchemaTypes(
        findPropertySchema(
          createSceneDirectingOutputParameters(references, { profileRequired: false }),
          'profile',
        ),
      ),
    ).toContain('null');
  });

  it('defaults an omitted interaction target and maps dialogue continuity to sound', () => {
    const input = structuredClone(modelOutput());
    Reflect.deleteProperty(input.staging.movements[0]!, 'interactionEntityIndex');
    Reflect.set(input.coverage.coverageUnits[0]!, 'continuityProtections', ['dialogue', 'sound']);

    const parsed = sceneDirectingModelOutputSchema.parse(input);
    expect(parsed.staging.movements[0]!.interactionEntityIndex).toBeNull();
    const proposal = compileSceneDirectingModelOutput(parsed, {
      actionBlockIds: [randomUUID()],
      cinematicConceptIds: ['nos.cinema.camera.angle.eye_level'],
      dialogueLineIds: [randomUUID()],
      propositionIds: [randomUUID()],
      scriptBeatIds: [randomUUID()],
      storyEntityIds: [randomUUID()],
    });
    expect(proposal.staging.movements[0]!.interactionEntityId).toBeNull();
    expect(proposal.coverage.coverageUnits[0]!.continuityProtections).toEqual(['sound']);
  });

  it('rejects a staging chain whose participant endpoint contradicts its movements', () => {
    const output = modelOutput();
    const result = sceneDirectingModelOutputSchema.safeParse({
      ...output,
      staging: {
        ...output.staging,
        participants: output.staging.participants.map((participant) => ({
          ...participant,
          exitAnchorKey: 'window',
        })),
      },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message: 'The last movement must end at the participant exit anchor.',
            path: ['staging', 'participants', 0, 'exitAnchorKey'],
          }),
        ]),
      );
    }
  });

  it('rejects a single-character profile that contradicts the analysis POV', () => {
    const output = modelOutput();
    const result = sceneDirectingModelOutputSchema.safeParse({
      ...output,
      analysis: { ...output.analysis, pointOfViewEntityIndices: [0, 1] },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message:
              'Single-character profile requires analysis to use the same exactly-one POV entity.',
            path: ['analysis', 'pointOfViewEntityIndices'],
          }),
        ]),
      );
    }
  });

  it('rejects revision-process language from the final directing document', () => {
    const output = modelOutput();
    const result = sceneDirectingModelOutputSchema.safeParse({
      ...output,
      summary: '按用户反馈重生成上一版候选供审阅。',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            message:
              'Final directing content must not mention candidate-generation or revision process.',
            path: ['summary'],
          }),
        ]),
      );
    }
  });
});

function collectObjectKeys(value: unknown): readonly string[] {
  if (Array.isArray(value)) {
    return value.flatMap(collectObjectKeys);
  }
  if (value === null || typeof value !== 'object') {
    return [];
  }
  return Object.entries(value).flatMap(([key, nested]) => [key, ...collectObjectKeys(nested)]);
}

function findPropertySchema(value: unknown, propertyName: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    throw new Error(`Missing JSON Schema property: ${propertyName}`);
  }
  if (!Array.isArray(value)) {
    const record = value as Readonly<Record<string, unknown>>;
    const properties = record.properties;
    if (properties !== null && typeof properties === 'object' && !Array.isArray(properties)) {
      const property = (properties as Readonly<Record<string, unknown>>)[propertyName];
      if (property !== null && typeof property === 'object' && !Array.isArray(property)) {
        return property as Record<string, unknown>;
      }
    }
  }
  for (const nested of Array.isArray(value) ? value : Object.values(value)) {
    try {
      return findPropertySchema(nested, propertyName);
    } catch {
      // Continue searching the next JSON Schema branch.
    }
  }
  throw new Error(`Missing JSON Schema property: ${propertyName}`);
}

function findIntegerMaximum(value: unknown): readonly number[] {
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(findIntegerMaximum);
  const record = value as Readonly<Record<string, unknown>>;
  return [
    ...(record.type === 'integer' && typeof record.maximum === 'number' ? [record.maximum] : []),
    ...Object.values(record).flatMap(findIntegerMaximum),
  ];
}

function findSchemaTypes(value: unknown): readonly string[] {
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(findSchemaTypes);
  const record = value as Readonly<Record<string, unknown>>;
  return [
    ...(typeof record.type === 'string' ? [record.type] : []),
    ...Object.values(record).flatMap(findSchemaTypes),
  ];
}

function sourceFixture() {
  const actionId = randomUUID();
  const beatId = randomUUID();
  const characterId = randomUUID();
  const dialogueId = randomUUID();
  const propositionId = randomUUID();
  const sceneId = randomUUID();
  const upstream = {
    cinematicVocabularyReleaseId: 'nos.cinematic:v1',
    deliveryBriefReleaseId: randomUUID(),
    directingKnowledgeBindingVersionId: randomUUID(),
    directingRulePackReleaseId: 'nos.directing-rules:v1',
    scriptReleaseId: randomUUID(),
    visualBibleReleaseId: randomUUID(),
  };
  const source = {
    catalog: {
      rulePackReleases: [
        {
          releaseId: upstream.directingRulePackReleaseId,
          rules: [
            {
              finding: {
                explanation: '角色关系发生转折时，应保护反应与视线连续性。',
                severity: 'warning',
                suggestion: '至少保留一个反应覆盖单元。',
              },
              title: '保护转折反应',
            },
          ],
        },
      ],
      vocabularyRelease: {
        concepts: [
          {
            conceptId: 'nos.cinema.camera.static_observer',
            definition: '通过稳定机位让观众主动观察人物关系。',
            deprecated: false,
            prefLabels: [{ locale: 'zh-CN', value: '静观机位' }],
            schemeId: 'nos.cinema.scheme.camera',
          },
        ],
      },
    },
    currentProfile: null,
    scene: {
      coveragePlan: null,
      dramaticAnalysis: null,
      freshness: { assessedAt: new Date().toISOString(), freshness: 'unknown', reasons: [] },
      scene: {
        actionBlockIds: [actionId],
        dialogueLineIds: [dialogueId],
        heading: '内景 灯塔档案室 夜',
        order: 0,
        propositionIds: [propositionId],
        scriptBeatIds: [beatId],
        scriptSceneId: sceneId,
        storyEntityIds: [characterId],
        version: 1,
      },
      stagingPlan: null,
    },
    script: {
      actionBlocks: [
        {
          order: 0,
          scriptActionBlockId: actionId,
          scriptBeatId: beatId,
          text: '他把被改写的档案推到灯下。',
        },
      ],
      dialogueLines: [
        {
          communicatedPropositionIds: [propositionId],
          deliveryIntent: '压低声音，不把判断说满。',
          dialogueLineId: dialogueId,
          emotionalIntent: '试探沈叔是否害怕。',
          order: 1,
          scriptBeatId: beatId,
          speakerCharacterId: characterId,
          text: '这一页是谁重新写过？',
        },
      ],
      scenes: [
        {
          entryText: '海风从破窗灌进来。',
          exitText: '沈叔移开了手。',
          heading: '内景 灯塔档案室 夜',
          order: 0,
          productionNotes: '不要使用解释性闪回。',
          scriptSceneId: sceneId,
          summary: '顾鸣用一页被改写的档案试探沈叔。',
        },
      ],
      scriptBeats: [
        {
          order: 0,
          realizationSummary: '顾鸣拿出证据，沈叔下意识遮挡日期。',
          scriptBeatId: beatId,
          scriptSceneId: sceneId,
        },
      ],
    },
    upstream,
    visualBible: {
      lookBindings: [],
      looks: [
        {
          designIntent: '衣料被海风和盐雾磨旧。',
          kind: 'character',
          label: '顾鸣·调查状态',
          negativeConstraints: ['不要穿现代潮牌。'],
          silhouette: '瘦长风衣和微微前倾的肩线。',
          storyEntityId: characterId,
        },
      ],
      styleBible: {
        compositionPrinciples: ['人物与档案桌之间保留负空间。'],
        lightingPrinciples: ['只用旧灯塔暖光与窗外冷光。'],
        negativeConstraints: ['不要高饱和霓虹。'],
        palette: [{ hex: '#263746', name: '海雾蓝', usage: '夜景环境' }],
      },
    },
    world: {
      entities: [
        {
          description: '追查父亲旧事故的年轻灯塔守望员。',
          displayName: '顾鸣',
          entityTypeId: 'nos.core.character',
          narrativeProfile: null,
          storyEntityId: characterId,
        },
      ],
    },
  } as unknown as SceneDirectingAgentContextSource;
  return { actionId, beatId, characterId, dialogueId, source };
}

function modelOutput() {
  return {
    analysis: {
      audienceInformation: [
        { intent: 'hide' as const, note: '只确认有人改过。', propositionIndex: 0 },
      ],
      beatAnalyses: [
        {
          audienceIntent: 'anticipate' as const,
          beatIndex: 0,
          conflict: '顾鸣逼近，沈叔回避。',
          objective: '让遮挡动作暴露沈叔的恐惧。',
          performanceActions: ['看一眼日期再看沈叔'],
          strategy: '先动作，后对白。',
          subtext: '两个人都知道这一页不正常。',
          turningPoint: '沈叔伸手挡住日期。',
        },
      ],
      conflict: '求真与沉默冲突。',
      exitState: '顾鸣确认沈叔知情。',
      mustPreserve: ['先看到遮挡，再听到回答。'],
      objective: '确认档案被改过。',
      pointOfViewEntityIndices: [0],
      prohibitedEarlyDisclosurePropositionIndices: [0],
      requiredDialogueLineIndices: [0],
      valueShift: { from: '怀疑', to: '确认隐瞒' },
    },
    approach: '稳定观察顾鸣的动作，用沈叔迟到的反应制造压力。',
    coverage: {
      coverageUnits: [
        {
          actionBlockIndices: [0],
          alternativeStrategy: null,
          continuityProtections: ['axis', 'eyeline'] as const,
          coverageType: 'master' as const,
          dialogueLineIndices: [0],
          performanceActions: ['保留遮挡前的迟疑'],
          purpose: '保护证据、遮挡和回答的完整顺序。',
          required: true,
          scriptBeatIndices: [0],
        },
      ],
      editorialRiskNotes: ['过早切特写会泄露转折。'],
    },
    openQuestions: ['海风是否在遮挡时停一下？'],
    profile: {
      allowedTechniqueIndices: [0],
      audienceRelationship: 'intimate' as const,
      continuityStrategy: 'classical' as const,
      forbiddenTechniqueIndices: [],
      narrativePov: 'single_character' as const,
      performancePrinciples: ['情绪先从回避动作出现。'],
      pointOfViewEntityIndices: [0],
      rhythmStrategy: '前慢后紧。',
      soundPrinciples: ['海风维持压力。'],
      visualPrinciples: ['保留负空间。'],
    },
    staging: {
      movements: [
        {
          actionBlockIndex: 0,
          beatIndex: 0,
          description: '顾鸣从窗边走到档案桌。',
          fromAnchorKey: 'window',
          interactionEntityIndex: null,
          order: 0,
          storyEntityIndex: 0,
          toAnchorKey: 'archive_table',
        },
      ],
      participants: [
        {
          entryAnchorKey: 'window',
          exitAnchorKey: 'archive_table',
          finalFacing: 'camera_left' as const,
          initialEyelineTargetEntityIndex: null,
          initialFacing: 'scene_front' as const,
          storyEntityIndex: 0,
        },
      ],
      spatialAnchors: [
        {
          anchorKey: 'window',
          anchorKind: 'entry' as const,
          label: '旧窗边',
          storyEntityIndex: null,
        },
        {
          anchorKey: 'archive_table',
          anchorKind: 'prop_position' as const,
          label: '档案桌',
          storyEntityIndex: null,
        },
      ],
      spatialAxis: '旧窗到档案桌形成主轴。',
    },
    summary: '用遮挡动作和海风停顿压住真相。',
  };
}

it('merges spatial patches without changing source action, participant, analysis or coverage identities', () => {
  const fixture = sourceFixture();
  const first = compileSceneDirectingContext({
    instruction: '创建导演方案',
    source: fixture.source,
  });
  const current = compileSceneDirectingModelOutput(
    sceneDirectingModelOutputSchema.parse(modelOutput()),
    first.references,
  );
  const source = {
    ...fixture.source,
    currentProfile: { ...current.profile, upstream: fixture.source.upstream },
    scene: {
      ...fixture.source.scene,
      dramaticAnalysis: current.analysis,
      stagingPlan: current.staging,
      coveragePlan: current.coverage,
      freshness: { freshness: 'fresh' },
    },
  } as unknown as SceneDirectingAgentContextSource;
  const compiled = compileSceneDirectingContext({
    instruction: '只修正空间位置，保留剧情分析和覆盖。',
    source,
  });
  const context = JSON.parse(compiled.contextJson).currentDirection.staging;
  expect(context.spatialAnchors[0]).toMatchObject({ index: 0, anchorKey: 'a0', label: '旧窗边' });
  expect(context.participants[0]).toMatchObject({ entryAnchorKey: 'a0', exitAnchorKey: 'a1' });
  expect(context.movements[0]).toMatchObject({
    index: 0,
    actionBlockIndex: 0,
    beatIndex: 0,
    order: 0,
    fromAnchorKey: 'a0',
    toAnchorKey: 'a1',
  });
  const patch = {
    proposalKind: 'staging_spatial_revision',
    approach: '人物从窗内一侧走到档案桌。',
    summary: '人物在档案桌前停下。',
    openQuestions: [],
    anchorChanges: [{ anchorIndex: 0, label: '窗框位置' }],
    addedAnchors: [
      {
        anchorKey: 'window_inside',
        anchorKind: 'zone',
        label: '窗内人物站位',
        storyEntityIndex: null,
      },
    ],
    participantChanges: [{ participantIndex: 0, entryAnchorKey: 'window_inside' }],
    movementChanges: [
      {
        movementIndex: 0,
        fromAnchorKey: 'window_inside',
        description: '人物从窗内站位走到档案桌前。',
      },
    ],
  };
  const validate = new Ajv({ strict: false }).compile(
    createSceneDirectingOutputParameters(compiled.references),
  );
  expect(validate(patch), JSON.stringify(validate.errors)).toBe(true);
  const spatialOnly = { ...compiled.references, directingScope: 'staging_spatial' as const };
  const spatialValidator = new Ajv2020({ strict: false }).compile(
    createSceneDirectingOutputParameters(spatialOnly),
  );
  const minimalPatch = Object.fromEntries(
    Object.entries(patch).filter(
      ([key]) => !['approach', 'summary', 'openQuestions'].includes(key),
    ),
  );
  expect(spatialValidator(minimalPatch), JSON.stringify(spatialValidator.errors)).toBe(true);
  expect(spatialValidator(patch)).toBe(false);
  expect(sceneDirectingOutputSchema.safeParse(patch).success).toBe(true);
  expect(spatialValidator({ ...patch, proposalKind: 'staging_revision' })).toBe(false);
  expect(() =>
    compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(modelOutput()),
      spatialOnly,
    ),
  ).toThrow(/requires a spatial patch/);
  expect(() =>
    createSceneDirectingOutputParameters({
      ...first.references,
      directingScope: 'staging_spatial',
    }),
  ).toThrow(/requires fresh/);
  const original = JSON.stringify(compiled.references.currentPlans);
  const result = compileSceneDirectingModelOutput(
    sceneDirectingOutputSchema.parse(patch),
    compiled.references,
  );
  expect(JSON.stringify(compiled.references.currentPlans)).toBe(original);
  expect(result.analysis).toEqual(current.analysis);
  expect(result.coverage).toEqual(current.coverage);
  expect(result.profile).toBeNull();
  expect(result.staging.spatialAxis).toBe(current.staging.spatialAxis);
  expect(result.staging.spatialAnchors.slice(0, 2)).toEqual(
    current.staging.spatialAnchors.map((anchor, index) =>
      index ? anchor : { ...anchor, label: '窗框位置' },
    ),
  );
  const added = result.staging.spatialAnchors[2]!;
  expect(result.staging.participants[0]).toEqual({
    ...current.staging.participants[0],
    entryAnchorId: added.spatialAnchorId,
  });
  expect(result.staging.movements[0]).toEqual({
    ...current.staging.movements[0],
    fromAnchorId: added.spatialAnchorId,
    description: patch.movementChanges[0]!.description,
  });
  const compile = (change: Record<string, unknown>, refs = compiled.references) =>
    compileSceneDirectingModelOutput(
      sceneDirectingOutputSchema.parse({ ...patch, ...change }),
      refs,
    );
  const inferred = compile({ participantChanges: [] });
  expect(inferred.staging.participants[0]!.entryAnchorId).toBe(
    inferred.staging.movements[0]!.fromAnchorId,
  );
  expect(inferred.staging.participants[0]!.initialFacing).toBe(
    current.staging.participants[0]!.initialFacing,
  );
  expect(() =>
    compile({ participantChanges: [{ participantIndex: 0, entryAnchorKey: 'a0' }] }),
  ).toThrow(/first movement must start/);
  expect(result.summary).not.toMatch(/a0|window_inside|修改|修正/);
  expect(result.summary).toContain('窗内人物站位');
  expect(() =>
    compile({ movementChanges: [{ movementIndex: 0, fromAnchorKey: 'missing' }] }),
  ).toThrow(/Unknown spatial anchor/);
  expect(() => compile({ anchorChanges: [{ anchorIndex: 99, label: '未知位置' }] })).toThrow(
    /Unknown existing anchor/,
  );
  expect(() => compile({ anchorChanges: [{ anchorIndex: 0, storyEntityIndex: 99 }] })).toThrow(
    /Unknown existing story entity/,
  );
  expect(() => compile({ addedAnchors: [{ ...patch.addedAnchors[0], anchorKey: 'a0' }] })).toThrow(
    /collides/,
  );
  expect(() => compile({ participantChanges: [], movementChanges: [] })).toThrow(/must be used/);
  expect(() => compile({ movementChanges: [{ movementIndex: 0, order: 1 }] })).toThrow();
  expect(() =>
    compile({ participantChanges: [{ participantIndex: 0, storyEntityIndex: 1 }] }),
  ).toThrow();
  expect(() =>
    compile({ anchorChanges: [patch.anchorChanges[0], patch.anchorChanges[0]] }),
  ).toThrow();
  expect(() =>
    compile({
      addedAnchors: [],
      participantChanges: [],
      movementChanges: [],
      anchorChanges: [{ anchorIndex: 0, label: '旧窗边' }],
    }),
  ).toThrow(/no actual change/);
  expect(() =>
    compile({}, { ...compiled.references, directingScope: 'staging_descriptions' }),
  ).toThrow(/only permits/);
  expect(() => compile({}, first.references)).toThrow(/requires fresh/);
  expect(JSON.stringify(createSceneDirectingOutputParameters(first.references))).not.toContain(
    'staging_spatial_revision',
  );
});

it('keeps stale staging out of patch references so removed source actions do not block full redesign', () => {
  const fixture = sourceFixture();
  const initial = compileSceneDirectingContext({ instruction: '建立方案', source: fixture.source });
  const proposal = compileSceneDirectingModelOutput(
    sceneDirectingModelOutputSchema.parse(modelOutput()),
    initial.references,
  );
  const source = {
    ...fixture.source,
    currentProfile: { ...proposal.profile, upstream: fixture.source.upstream },
    scene: {
      ...fixture.source.scene,
      dramaticAnalysis: proposal.analysis,
      coveragePlan: proposal.coverage,
      stagingPlan: {
        ...proposal.staging,
        movements: proposal.staging.movements.map((m) => ({
          ...m,
          scriptActionBlockId: randomUUID(),
        })),
      },
      freshness: { freshness: 'stale' },
    },
  } as unknown as SceneDirectingAgentContextSource;
  const compiled = compileSceneDirectingContext({ instruction: '按新版剧本重建导演', source });
  expect(compiled.references.currentPlans).toBeUndefined();
  const staging = JSON.parse(compiled.contextJson).currentDirection.staging;
  expect(staging.revisionAvailable).toBe(false);
  expect(staging.movements[0]).not.toHaveProperty('actionBlockIndex');
  expect(JSON.stringify(createSceneDirectingOutputParameters(compiled.references))).not.toContain(
    'staging_spatial_revision',
  );
});

it.each([true, false])(
  'checks the exact merged spatial candidate and bounds repairs (repair succeeds: %s)',
  async (success) => {
    const fixture = sourceFixture();
    const initial = compileSceneDirectingContext({
      instruction: '核对空间',
      source: fixture.source,
    });
    const content = compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(modelOutput()),
      initial.references,
    );
    const material = spatialCandidateMaterial(content, initial.references);
    expect(material.staging.movements[0]!.sourceAction).toBe(
      fixture.source.script.actionBlocks[0]!.text,
    );
    const blocked = {
      verdict: 'blocked',
      findings: [
        {
          kind: 'anchor_meaning_mismatch',
          anchorIndices: [0],
          movementIndices: [],
          participantIndices: [],
          explanation: '窗边站位名称含混。',
        },
      ],
    };
    const phases: string[] = [];
    const operation = reviewSpatialCandidate({
      content,
      references: initial.references,
      signal: new AbortController().signal,
      execute: async (phase, request) => {
        phases.push(phase);
        if (phase === 'verify')
          return {
            checks: [
              {
                findingIndex: 0,
                sourceRelation: 'contradiction',
                evidence: '原文与锚点归属相反。',
              },
            ],
          };
        if (phase === 'repair') {
          expect(request.userPrompt).toContain('窗边站位名称含混');
          expect(JSON.parse(request.userPrompt).allowedChanges.anchorIndices).toEqual([0]);
          const parameters = request.parameters as {
            properties: {
              anchorChanges: { items: { properties: { anchorIndex: { enum: number[] } } } };
            };
          };
          expect(parameters.properties.anchorChanges.items.properties.anchorIndex.enum).toEqual([
            0,
          ]);
          return {
            proposalKind: 'staging_spatial_revision',
            approach: '人物从窗内一侧走到档案桌。',
            summary: '人物在档案桌停下。',
            openQuestions: [],
            anchorChanges: [{ anchorIndex: 0, label: '窗内人物站位' }],
            addedAnchors: [],
            participantChanges: [],
            movementChanges: [],
          };
        }
        expect(request.userPrompt).not.toContain('visualLook');
        if (phases.length === 4) expect(request.userPrompt).toContain('窗内人物站位');
        return phases.length === 4 && success ? { verdict: 'consistent', findings: [] } : blocked;
      },
    });
    if (success) {
      const result = await operation;
      expect(result.content.analysis).toEqual(content.analysis);
      expect(result.proof.reviews).toHaveLength(2);
      expect(result.proof.candidateHash).toBe(spatialCandidateHash(result.content));
      expect(result.proof.reviews[0]!.candidateHash).not.toBe(result.proof.candidateHash);
    } else await expect(operation).rejects.toThrow('返修后仍有来源矛盾');
    expect(phases).toEqual(
      success
        ? ['review', 'verify', 'repair', 'review']
        : ['review', 'verify', 'repair', 'review', 'verify'],
    );
  },
);

it('refuses malformed review evidence, unrelated repairs and results arriving after cancellation', async () => {
  const fixture = sourceFixture();
  const initial = compileSceneDirectingContext({ instruction: '核对空间', source: fixture.source });
  const content = compileSceneDirectingModelOutput(
    sceneDirectingModelOutputSchema.parse(modelOutput()),
    initial.references,
  );
  const blocked = {
    verdict: 'blocked',
    findings: [
      {
        kind: 'anchor_meaning_mismatch',
        anchorIndices: [0],
        movementIndices: [],
        participantIndices: [],
        explanation: '窗边归属错误。',
      },
    ],
  };
  const base = { content, references: initial.references, signal: new AbortController().signal };
  await expect(
    reviewSpatialCandidate({
      ...base,
      execute: async () => ({ verdict: 'consistent', findings: blocked.findings }),
    }),
  ).rejects.toThrow();
  await expect(
    reviewSpatialCandidate({
      ...base,
      execute: async (phase) =>
        phase === 'review'
          ? blocked
          : phase === 'verify'
            ? {
                checks: [
                  {
                    findingIndex: 0,
                    sourceRelation: 'contradiction',
                    evidence: '原文与锚点归属相反。',
                  },
                ],
              }
            : {
                proposalKind: 'staging_spatial_revision',
                approach: '人物在窗边。',
                summary: '人物观察档案。',
                openQuestions: [],
                anchorChanges: [{ anchorIndex: 1, label: '无关位置' }],
                addedAnchors: [],
                participantChanges: [],
                movementChanges: [],
              },
    }),
  ).rejects.toThrow('exceeds');
  const controller = new AbortController();
  let calls = 0;
  await expect(
    reviewSpatialCandidate({
      ...base,
      signal: controller.signal,
      execute: async () => {
        calls++;
        controller.abort();
        return { verdict: 'consistent', findings: [] };
      },
    }),
  ).rejects.toThrow();
  expect(calls).toBe(1);
  const large = {
    ...initial.references,
    spatialReviewSource: {
      ...initial.references.spatialReviewSource!,
      actions: [
        { ...initial.references.spatialReviewSource!.actions[0]!, text: '原文'.repeat(30000) },
      ],
    },
  };
  await expect(
    reviewSpatialCandidate({
      ...base,
      references: large,
      execute: async () => {
        throw Error('must not call');
      },
    }),
  ).rejects.toThrow('not truncated');
});

it.each(['consistent', 'blocked', 'invalid', 'cancelled'] as const)(
  'shares the structural and semantic repair allowance (%s)',
  async (outcome) => {
    const fixture = sourceFixture();
    const initial = compileSceneDirectingContext({
      instruction: '只修复窗内站位。保留其他设计。',
      source: fixture.source,
    });
    const content = compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(modelOutput()),
      initial.references,
    );
    const patch = {
      proposalKind: 'staging_spatial_revision',
      approach: '人物在窗内观察。',
      summary: '人物走向档案桌。',
      openQuestions: [],
      anchorChanges: [{ anchorIndex: 0, label: '窗内人物站位' }],
      addedAnchors: [
        { anchorKey: 'unused', anchorKind: 'zone', label: '无用站位', storyEntityIndex: null },
      ],
      participantChanges: [],
      movementChanges: [],
    };
    const controller = new AbortController();
    const phases: string[] = [];
    const operation = prepareReviewedSpatialCandidate({
      output: patch,
      references: {
        ...initial.references,
        currentPlans: content,
        directingScope: 'staging_spatial',
      },
      signal: controller.signal,
      execute: async (phase, request) => {
        phases.push(phase);
        if (phase === 'verify')
          return {
            checks: [
              {
                findingIndex: 0,
                sourceRelation: 'contradiction',
                evidence: '原文与锚点归属相反。',
              },
            ],
          };
        if (phase === 'repair') {
          const data = JSON.parse(request.userPrompt);
          expect(data.creatorRequest).toBe('只修复窗内站位。保留其他设计。');
          expect(data.validationError).toContain('Every added spatial anchor must be used');
          expect(data.material.spatialAnchors).toHaveLength(content.staging.spatialAnchors.length);
          if (outcome === 'cancelled') controller.abort();
          return { ...patch, addedAnchors: outcome === 'invalid' ? patch.addedAnchors : [] };
        }
        expect(request.userPrompt).toContain('窗内人物站位');
        return outcome === 'blocked'
          ? {
              verdict: 'blocked',
              findings: [
                {
                  kind: 'anchor_meaning_mismatch',
                  anchorIndices: [0],
                  movementIndices: [],
                  participantIndices: [],
                  explanation: '归属仍有矛盾。',
                },
              ],
            }
          : { verdict: 'consistent', findings: [] };
      },
    });
    if (outcome === 'consistent') {
      const result = await operation;
      expect(result.proof.structuralRepairUsed).toBe(true);
      expect(result.proof.reviews).toHaveLength(1);
      expect(result.content.analysis).toEqual(content.analysis);
      expect(result.content.coverage).toEqual(content.coverage);
      expect(result.content.staging.movements).toEqual(content.staging.movements);
      expect(result.proof.candidateHash).toBe(spatialCandidateHash(result.content));
    } else
      await expect(operation).rejects.toThrow(
        outcome === 'blocked'
          ? '返修后仍有来源矛盾'
          : outcome === 'invalid'
            ? 'Every added spatial anchor must be used'
            : /abort/i,
      );
    expect(phases).toEqual(
      outcome === 'invalid' || outcome === 'cancelled'
        ? ['repair']
        : outcome === 'blocked'
          ? ['repair', 'review', 'verify']
          : ['repair', 'review'],
    );
  },
);

it('uses compact spatial context without losing exact source text and chronology', () => {
  const fixture = sourceFixture();
  const actionText = '原动作。'.repeat(350);
  const dialogueText = '原对白。'.repeat(350);
  const source = {
    ...fixture.source,
    script: {
      ...fixture.source.script,
      actionBlocks: fixture.source.script.actionBlocks.map((a) => ({ ...a, text: actionText })),
      dialogueLines: fixture.source.script.dialogueLines.map((d) => ({ ...d, text: dialogueText })),
    },
  };
  const initial = compileSceneDirectingContext({ instruction: '建立方案', source });
  const content = compileSceneDirectingModelOutput(
    sceneDirectingModelOutputSchema.parse(modelOutput()),
    initial.references,
  );
  const current = {
    ...source,
    currentProfile: { ...content.profile, upstream: source.upstream },
    scene: {
      ...source.scene,
      dramaticAnalysis: content.analysis,
      stagingPlan: content.staging,
      coveragePlan: content.coverage,
      freshness: { freshness: 'fresh' },
    },
  } as unknown as SceneDirectingAgentContextSource;
  const compiled = compileSceneDirectingContext({
    instruction: '只改空间',
    source: current,
    directingScope: 'staging_spatial',
  });
  const data = JSON.parse(compiled.contextJson);
  expect(data).not.toHaveProperty('visualLook');
  expect(data).not.toHaveProperty('directingRules');
  expect(data).not.toHaveProperty('profilePolicy');
  expect(data.currentDirection).not.toHaveProperty('coverage');
  expect(data.scene.actionBlocks[0].text).toBe(actionText);
  expect(data.scene.dialogueLines[0].text).toBe(dialogueText);
  const material = spatialCandidateMaterial(content, compiled.references);
  expect(material.scene.scriptElements).toMatchObject([
    { index: 0, kind: 'action', text: actionText, beatIndex: 0, order: 0 },
    { index: 1, kind: 'dialogue', text: dialogueText, beatIndex: 0, order: 1 },
  ]);
  expect(compiled.systemPrompt.length).toBeLessThan(initial.systemPrompt.length);
  const large = {
    ...current,
    script: {
      ...current.script,
      actionBlocks: current.script.actionBlocks.map((a) => ({ ...a, text: '原文'.repeat(30000) })),
    },
  };
  expect(() =>
    compileSceneDirectingContext({
      instruction: '只改空间',
      source: large,
      directingScope: 'staging_spatial',
    }),
  ).toThrow('too large');
});

it('keeps entity references stable across source ordering and runtime locale', () => {
  const fixture = sourceFixture();
  const extra = [
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
  ].map((storyEntityId, i) => ({
    ...fixture.source.world.entities[0]!,
    storyEntityId,
    displayName: i === 0 ? '雨棚' : '修伞铺',
  }));
  const source = {
    ...fixture.source,
    world: { ...fixture.source.world, entities: [...fixture.source.world.entities, ...extra] },
  };
  const compile = (entities: typeof source.world.entities) =>
    compileSceneDirectingContext({
      instruction: '建立方案',
      source: { ...source, world: { ...source.world, entities } },
    });
  const first = compile(source.world.entities);
  const second = compile([...source.world.entities].reverse());
  expect(first.references.storyEntityIds).toEqual(second.references.storyEntityIds);
  expect(first.references.storyEntityIds.slice(-2)).toEqual(extra.map((e) => e.storyEntityId));
});

it('derives only changed route boundaries and never echoes legacy spatial narration', () => {
  const fixture = sourceFixture();
  const initial = compileSceneDirectingContext({ instruction: '修正空间', source: fixture.source });
  const content = compileSceneDirectingModelOutput(
    sceneDirectingModelOutputSchema.parse(modelOutput()),
    initial.references,
  );
  const refs = {
    ...initial.references,
    currentPlans: content,
    directingScope: 'staging_spatial' as const,
  };
  const patch = {
    proposalKind: 'staging_spatial_revision',
    anchorChanges: [],
    addedAnchors: [
      {
        anchorKey: 'new_exit',
        anchorKind: 'exit',
        label: '档案桌外侧站位',
        storyEntityIndex: null,
      },
    ],
    participantChanges: [],
    movementChanges: [{ movementIndex: 0, toAnchorKey: 'new_exit' }],
  };
  const compile = (output: unknown) =>
    compileSceneDirectingModelOutput(sceneDirectingOutputSchema.parse(output), refs);
  const result = compile(patch);
  expect(result.staging.participants[0]).toEqual({
    ...content.staging.participants[0],
    exitAnchorId: result.staging.movements[0]!.toAnchorId,
  });
  expect(result.staging.movements[0]!.description).toBe(content.staging.movements[0]!.description);
  const legacy = compile({
    ...patch,
    approach: '仅修正 a0。',
    summary: '按用户反馈重新生成。',
    openQuestions: ['要不要新增镜头？'],
  });
  expect(legacy.summary).toBe(result.summary);
  expect(legacy.approach).toBe(result.approach);
  expect(legacy.openQuestions).toEqual([]);
  expect(() =>
    compile({ ...patch, participantChanges: [{ participantIndex: 0, exitAnchorKey: 'a1' }] }),
  ).toThrow(/last movement must end/);
  const staleBoundary = {
    ...refs,
    currentPlans: {
      ...content,
      staging: {
        ...content.staging,
        participants: content.staging.participants.map((p) => ({
          ...p,
          entryAnchorId: content.staging.spatialAnchors[1]!.spatialAnchorId,
        })),
      },
    },
  };
  expect(() =>
    compileSceneDirectingModelOutput(
      sceneDirectingOutputSchema.parse({
        proposalKind: 'staging_spatial_revision',
        anchorChanges: [{ anchorIndex: 0, label: '窗内侧位置' }],
        addedAnchors: [],
        participantChanges: [],
        movementChanges: [],
      }),
      staleBoundary,
    ),
  ).toThrow(/first movement must start/);
});

it.each(['compatible', 'uncertain'] as const)(
  'verifies spatial allegations before authorizing a repair (%s)',
  async (verdict) => {
    const fixture = sourceFixture();
    const initial = compileSceneDirectingContext({
      instruction: '局部调整位置',
      source: fixture.source,
    });
    const content = compileSceneDirectingModelOutput(
      sceneDirectingModelOutputSchema.parse(modelOutput()),
      initial.references,
    );
    const phases: string[] = [];
    const operation = reviewSpatialCandidate({
      content,
      repairAlreadyUsed: true,
      references: initial.references,
      signal: new AbortController().signal,
      execute: async (phase, request) => {
        phases.push(phase);
        expect(phase).not.toBe('repair');
        if (phase === 'verify') {
          const material = JSON.parse(request.userPrompt).formalMaterial;
          expect(material.scene.entryText).toBe(initial.references.spatialReviewSource!.entryText);
          expect(material.scene.exitText).toBe(initial.references.spatialReviewSource!.exitText);
          return {
            checks: [
              { findingIndex: 0, sourceRelation: verdict, evidence: '核对原文与动作起止位置。' },
            ],
          };
        }
        return {
          verdict: 'blocked',
          findings: [
            {
              kind: 'movement_sequence_mismatch',
              movementIndices: [0],
              anchorIndices: [],
              participantIndices: [],
              explanation: '误将动作起点视为已完成位移。',
            },
          ],
        };
      },
    });
    if (verdict === 'compatible') {
      const result = await operation;
      expect(result.content).toEqual(content);
      expect(result.proof.reviews[0]?.report).toEqual({ verdict: 'consistent', findings: [] });
      expect(result.proof.reviews[0]?.verification?.originalReview.verdict).toBe('blocked');
    } else await expect(operation).rejects.toThrow('返修后仍有来源矛盾');
    expect(phases).toEqual(['review', 'verify']);
  },
);
