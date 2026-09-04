import { createHash } from 'node:crypto';

import {
  characterVisualCreativeDocumentSchema,
  characterVisualDocumentContentSchema,
  characterDocumentContentSchema,
  type CharacterVisualCreativeDocument,
  type CharacterVisualDirection,
  type CharacterVisualDocumentContent,
  type CharacterVisualMedium,
  type CreativeDocumentRestoreCharacterVisualVersionRequest,
  type CreativeDocumentReviseCharacterVisualPromptRequest,
  type CreativeDocumentWriteCharacterVisualsRequest,
  type MainAgentCharacterDesignItem,
} from '@narrativeos/contracts';

import type { PromptAssetService, PromptTemplate } from '../../prompt-asset';
import {
  CreativeDocumentError,
  canonicalJson,
  type CreativeDocument,
  type JsonObject,
} from '../domain/creative-document';
import type { CreativeDocumentService } from './creative-document-service';

const SYSTEM_USER_ID = 'default';
const CANONICAL_TARGET_MODEL = 'canonical.zh';

const VARIABLE_SCHEMA = {
  variables: [
    { path: 'profile.name', required: true, type: 'string' },
    { path: 'profile.description', required: true, type: 'string' },
    { path: 'profile.identity', required: true, type: 'string' },
    { path: 'look.wardrobe', required: true, type: 'array' },
    { path: 'look.hair', required: true, type: 'string' },
    { path: 'look.makeup', required: true, type: 'string' },
    { path: 'look.accessories', required: true, type: 'array' },
    { path: 'look.condition', required: true, type: 'string' },
    { path: 'generation.visualMedium', required: true, type: 'string' },
    { path: 'generation.styleFamily', required: true, type: 'string' },
    { path: 'generation.renderTechnique', required: true, type: 'string' },
    { path: 'generation.realismLevel', required: true, type: 'string' },
    { path: 'generation.motionStyle', required: true, type: 'string' },
    { path: 'generation.paletteMood', required: true, type: 'string' },
    { path: 'generation.worldContext', required: true, type: 'string' },
    { path: 'generation.assetInstruction', required: true, type: 'string' },
    { path: 'generation.negativeConstraints', required: true, type: 'array' },
  ],
} as const;

const POSITIVE_TEMPLATE_BODIES = {
  two_d_animation:
    '二维动漫角色设定图。人物：{{profile.name}}。人物简介：{{profile.description}}。固定身份：{{profile.identity}}。项目风格：{{generation.styleFamily}}，{{generation.renderTechnique}}，{{generation.realismLevel}}，{{generation.motionStyle}}，{{generation.paletteMood}}。世界背景：{{generation.worldContext}}。当前装造：{% for item in look.wardrobe %}{{item}}；{% endfor %}发型：{{look.hair}}；妆容：{{look.makeup}}；{% for item in look.accessories %}配饰：{{item}}；{% endfor %}状态：{{look.condition}}。画面任务：{{generation.assetInstruction}}。纯角色设计用途，背景简洁，造型结构清楚，比例稳定，身份特征在不同视角中完全一致。',
  three_d_animation:
    '三维动画角色设定渲染。人物：{{profile.name}}。人物简介：{{profile.description}}。固定身份：{{profile.identity}}。项目风格：{{generation.styleFamily}}，{{generation.renderTechnique}}，{{generation.realismLevel}}，{{generation.motionStyle}}，{{generation.paletteMood}}。世界背景：{{generation.worldContext}}。当前装造：{% for item in look.wardrobe %}{{item}}；{% endfor %}发型：{{look.hair}}；妆容：{{look.makeup}}；{% for item in look.accessories %}配饰：{{item}}；{% endfor %}状态：{{look.condition}}。画面任务：{{generation.assetInstruction}}。纯角色设计用途，材质与结构可供后续建模参考，背景简洁，比例稳定，身份特征在不同视角中完全一致。',
  live_action:
    '真人写实角色定妆参考图。人物：{{profile.name}}。人物简介：{{profile.description}}。固定身份：{{profile.identity}}。项目风格：{{generation.styleFamily}}，{{generation.renderTechnique}}，{{generation.realismLevel}}，{{generation.motionStyle}}，{{generation.paletteMood}}。世界背景：{{generation.worldContext}}。当前装造：{% for item in look.wardrobe %}{{item}}；{% endfor %}发型：{{look.hair}}；妆容：{{look.makeup}}；{% for item in look.accessories %}配饰：{{item}}；{% endfor %}状态：{{look.condition}}。画面任务：{{generation.assetInstruction}}。纯角色定妆用途，人物自然可信，服装与地域时代相符，背景简洁，身份特征在不同视角中完全一致。',
} as const;

const NEGATIVE_TEMPLATE_BODIES = {
  two_d_animation:
    '避免三维塑料感、真人摄影感、写实皮肤毛孔、视角间脸型漂移、发色变化、服装结构变化、左右饰品错位、多余肢体、缺失肢体、手指错误、文字、水印、复杂背景。{% for item in generation.negativeConstraints %}不要出现：{{item}}。{% endfor %}',
  three_d_animation:
    '避免二维平涂、真人摄影噪点、低模穿插、材质拉伸、视角间脸型漂移、发色变化、服装结构变化、左右饰品错位、多余肢体、缺失肢体、手指错误、文字、水印、复杂背景。{% for item in generation.negativeConstraints %}不要出现：{{item}}。{% endfor %}',
  live_action:
    '避免动漫脸、三维塑料皮肤、过度磨皮、夸张妆容、时代或地域错置、视角间身份漂移、发色变化、服装结构变化、左右饰品错位、多余肢体、缺失肢体、手指错误、文字、水印、复杂背景。{% for item in generation.negativeConstraints %}不要出现：{{item}}。{% endfor %}',
} as const;

const ASSET_VIEWS = {
  turnaround: ['front_full_body', 'side_full_body', 'back_full_body'],
  face_closeup: ['face_closeup'],
  expression_sheet: ['expression_sheet'],
  pose_sheet: ['pose_sheet'],
  costume_reference: ['costume_reference'],
} as const;

type AssetKind = keyof typeof ASSET_VIEWS;
type AssetView = (typeof ASSET_VIEWS)[AssetKind][number];

interface CharacterDocumentReader {
  getCurrentByKey(
    projectId: string,
    documentType: 'character_design' | 'character_visual' | 'story_design',
    documentKey: 'main',
  ): Promise<CreativeDocument | undefined>;
}

export class CharacterVisualDocumentService {
  public constructor(
    private readonly documents: CreativeDocumentService & CharacterDocumentReader,
    private readonly prompts: PromptAssetService,
  ) {}

  public async write(input: CreativeDocumentWriteCharacterVisualsRequest['payload']) {
    const [story, characters, current] = await Promise.all([
      this.documents.getCurrentByKey(input.projectId, 'story_design', 'main'),
      this.documents.getCurrentByKey(input.projectId, 'character_design', 'main'),
      this.documents.getCurrentByKey(input.projectId, 'character_visual', 'main'),
    ]);
    if (story === undefined || characters === undefined) {
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        '请先完成正式故事和人物，再设计人物图片提示词。',
      );
    }
    assertExpectedVersion(current, input.expectedCurrentVersionId);
    const characterContent = parseCharacterDocument(characters);
    const directions = directionMap(input.characterDirections, characterContent.characters);
    const templates = await this.ensureTemplates(
      input.projectId,
      input.projectProfile.visualMedium,
    );
    const oldContent =
      current === undefined ? null : parseCharacterVisualDocument(current).current.content;
    const pending = characterContent.characters.flatMap((character) => {
      const direction = directions.get(character.characterKey);
      const identity = buildIdentity(character, direction);
      const look = buildLook(input.projectId, character, direction);
      return [...new Set(input.assetKinds)].flatMap((assetKind) =>
        ASSET_VIEWS[assetKind].map((view) => ({
          assetKind,
          character,
          identity,
          look,
          variables: promptVariables(input.projectProfile, character, identity, look, view),
          view,
        })),
      );
    });
    const compilationInput = pending.map((item) => ({
      modelParameters: {
        assetKind: item.assetKind,
        language: 'zh-CN',
        purpose: 'character-image',
        view: item.view,
      },
      variables: item.variables,
    }));
    const [positiveCompilations, negativeCompilations] = await Promise.all([
      this.prompts.compileMany({
        items: compilationInput,
        projectId: input.projectId,
        targetModelId: CANONICAL_TARGET_MODEL,
        templateVersionId: templates.positive.current.templateVersionId,
        userId: SYSTEM_USER_ID,
      }),
      this.prompts.compileMany({
        items: compilationInput,
        projectId: input.projectId,
        targetModelId: CANONICAL_TARGET_MODEL,
        templateVersionId: templates.negative.current.templateVersionId,
        userId: SYSTEM_USER_ID,
      }),
    ]);
    const promptIndex = new Map<
      string,
      CharacterVisualDocumentContent['characters'][number]['prompts'][number][]
    >();
    pending.forEach((item, index) => {
      const positive = positiveCompilations[index];
      const negative = negativeCompilations[index];
      if (positive === undefined || negative === undefined) {
        throw new CreativeDocumentError('INTERNAL_ERROR', '人物图片提示词编译结果不完整。');
      }
      const oldPrompt = oldContent?.characters
        .find((candidate) => candidate.characterKey === item.character.characterKey)
        ?.prompts.find(
          (candidate) => candidate.assetKind === item.assetKind && candidate.view === item.view,
        );
      const manuallyEditedPositive =
        oldPrompt !== undefined &&
        oldPrompt.effectivePositivePrompt !== oldPrompt.basePositivePrompt;
      const manuallyEditedNegative =
        oldPrompt !== undefined &&
        oldPrompt.effectiveNegativePrompt !== oldPrompt.baseNegativePrompt;
      const prompts = promptIndex.get(item.character.characterKey) ?? [];
      prompts.push({
        assetKind: item.assetKind,
        baseNegativePrompt: negative.finalPrompt,
        basePositivePrompt: positive.finalPrompt,
        editNote: oldPrompt?.editNote ?? null,
        editScope: oldPrompt?.editScope ?? 'one_image',
        effectiveNegativePrompt: manuallyEditedNegative
          ? oldPrompt.effectiveNegativePrompt
          : negative.finalPrompt,
        effectivePositivePrompt: manuallyEditedPositive
          ? oldPrompt.effectivePositivePrompt
          : positive.finalPrompt,
        negativeCompilationId: negative.compilationId,
        negativeTemplateVersionId: negative.templateVersionId,
        positiveCompilationId: positive.compilationId,
        positiveTemplateVersionId: positive.templateVersionId,
        promptId: stableUuid(
          `${input.projectId}:${item.character.characterKey}:${item.look.lookId}:${item.assetKind}:${item.view}`,
        ),
        revision: oldPrompt?.revision ?? 1,
        status:
          (manuallyEditedPositive && oldPrompt.basePositivePrompt !== positive.finalPrompt) ||
          (manuallyEditedNegative && oldPrompt.baseNegativePrompt !== negative.finalPrompt)
            ? 'review_required'
            : 'confirmed',
        view: item.view,
      });
      promptIndex.set(item.character.characterKey, prompts);
    });
    const content = characterVisualDocumentContentSchema.parse({
      characters: characterContent.characters.map((character) => {
        const direction = directions.get(character.characterKey);
        return {
          characterId: stableUuid(`${input.projectId}:character:${character.characterKey}`),
          characterKey: character.characterKey,
          identity: buildIdentity(character, direction),
          look: buildLook(input.projectId, character, direction),
          name: character.name,
          prompts: promptIndex.get(character.characterKey) ?? [],
          sourceFingerprint: hash(character),
        };
      }),
      projectProfile: input.projectProfile,
      summary: `已为 ${String(characterContent.characters.length)} 位人物建立稳定视觉身份、基础装造与可编辑图片提示词。`,
    });
    const result = await this.documents.commit({
      authorType: 'agent',
      changeSet: { kind: 'replace' },
      changeSummary: input.changeSummary,
      content,
      dependencies: [
        {
          dependencyKind: 'derived_from_story',
          targetDocumentId: story.documentId,
          targetVersionId: story.current.versionId,
        },
        {
          dependencyKind: 'uses_characters',
          targetDocumentId: characters.documentId,
          targetVersionId: characters.current.versionId,
        },
      ],
      ...(current === undefined ? {} : { documentId: current.documentId }),
      documentKey: 'main',
      documentType: 'character_visual',
      expectedCurrentVersionId: input.expectedCurrentVersionId,
      idempotencyKey: input.idempotencyKey,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    });
    return commitResult(
      characterVisualCreativeDocumentSchema.parse(result.document),
      result.replayed,
    );
  }

  public async revisePrompt(input: CreativeDocumentReviseCharacterVisualPromptRequest['payload']) {
    const current = await this.documents.getCurrentByKey(
      input.projectId,
      'character_visual',
      'main',
    );
    if (current === undefined) {
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        '当前项目还没有人物图片提示词，请先完成整套人物视觉设计。',
      );
    }
    assertExpectedVersion(current, input.expectedCurrentVersionId);
    const typed = parseCharacterVisualDocument(current);
    let found = false;
    const content = characterVisualDocumentContentSchema.parse({
      ...typed.current.content,
      characters: typed.current.content.characters.map((character) => {
        if (character.characterKey !== input.characterKey) return character;
        return {
          ...character,
          prompts: character.prompts.map((prompt) => {
            if (prompt.assetKind !== input.assetKind || prompt.view !== input.view) return prompt;
            found = true;
            return {
              ...prompt,
              editNote: input.editNote,
              editScope: input.editScope,
              effectiveNegativePrompt: input.negativePrompt ?? prompt.effectiveNegativePrompt,
              effectivePositivePrompt: input.positivePrompt ?? prompt.effectivePositivePrompt,
              revision: prompt.revision + 1,
              status: 'confirmed',
            };
          }),
        };
      }),
    });
    if (!found) {
      throw new CreativeDocumentError('NOT_FOUND', '没有找到要修改的人物图片提示词。');
    }
    const result = await this.documents.commit({
      authorType: 'agent',
      changeSet: {
        assetKind: input.assetKind,
        characterKey: input.characterKey,
        editScope: input.editScope,
        kind: 'prompt-edit',
        view: input.view,
      },
      changeSummary: input.changeSummary,
      content,
      dependencies: typed.current.dependencies,
      documentId: typed.documentId,
      documentKey: 'main',
      documentType: 'character_visual',
      expectedCurrentVersionId: input.expectedCurrentVersionId,
      idempotencyKey: input.idempotencyKey,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    });
    return commitResult(
      characterVisualCreativeDocumentSchema.parse(result.document),
      result.replayed,
    );
  }

  public async restoreVersion(
    input: CreativeDocumentRestoreCharacterVisualVersionRequest['payload'],
  ) {
    const current = await this.documents.getCurrentByKey(
      input.projectId,
      'character_visual',
      'main',
    );
    if (current === undefined) {
      throw new CreativeDocumentError('DEPENDENCY_ERROR', '当前项目还没有可恢复的人物视觉版本。');
    }
    assertExpectedVersion(current, input.expectedCurrentVersionId);
    const versions = await this.documents.listVersions(input.projectId, current.documentId);
    const source = versions.find((version) => version.versionNumber === input.sourceVersionNumber);
    if (source === undefined) {
      throw new CreativeDocumentError('NOT_FOUND', '没有找到要恢复的人物视觉历史版本。');
    }
    if (source.versionId === current.current.versionId) {
      throw new CreativeDocumentError('VALIDATION_ERROR', '当前已经是指定的人物视觉版本。');
    }
    const content = characterVisualDocumentContentSchema.parse(source.content);
    const result = await this.documents.commit({
      authorType: 'agent',
      changeSet: { kind: 'restore-version', sourceVersionId: source.versionId },
      changeSummary: input.changeSummary,
      content,
      dependencies: source.dependencies,
      documentId: current.documentId,
      documentKey: 'main',
      documentType: 'character_visual',
      expectedCurrentVersionId: input.expectedCurrentVersionId,
      idempotencyKey: input.idempotencyKey,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    });
    return commitResult(
      characterVisualCreativeDocumentSchema.parse(result.document),
      result.replayed,
    );
  }

  private async ensureTemplates(
    projectId: string,
    medium: CharacterVisualMedium,
  ): Promise<{ readonly negative: PromptTemplate; readonly positive: PromptTemplate }> {
    const suffix = {
      live_action: 'live-action',
      three_d_animation: '3d-animation',
      two_d_animation: '2d-animation',
    }[medium];
    const positiveKey = `character-image.${suffix}.positive`;
    const negativeKey = `character-image.${suffix}.negative`;
    const [positive, negative] = await Promise.all([
      this.ensureTemplate(projectId, positiveKey, POSITIVE_TEMPLATE_BODIES[medium]),
      this.ensureTemplate(projectId, negativeKey, NEGATIVE_TEMPLATE_BODIES[medium]),
    ]);
    await Promise.all([
      this.prompts.bind({
        projectId,
        purpose: 'character-image-positive',
        templateId: positive.templateId,
        templateVersionId: positive.current.templateVersionId,
        userId: SYSTEM_USER_ID,
      }),
      this.prompts.bind({
        projectId,
        purpose: 'character-image-negative',
        templateId: negative.templateId,
        templateVersionId: negative.current.templateVersionId,
        userId: SYSTEM_USER_ID,
      }),
    ]);
    return { negative, positive };
  }

  private async ensureTemplate(projectId: string, templateKey: string, body: string) {
    const existing = await this.prompts.getTemplateByKey({
      projectId,
      templateKey,
      userId: SYSTEM_USER_ID,
    });
    if (existing !== undefined) return existing;
    return this.prompts.putTemplate({
      body,
      changeSummary: '内置人物图片提示词模板。',
      expectedCurrentVersionId: null,
      maxOutputCharacters: 20_000,
      scope: 'system',
      scopeOwnerId: 'system',
      templateKey,
      variableSchema: VARIABLE_SCHEMA,
    });
  }
}

function parseCharacterDocument(document: CreativeDocument): {
  readonly characters: readonly MainAgentCharacterDesignItem[];
  readonly summary: string;
} {
  const result = characterDocumentContentSchema.safeParse(document.current.content);
  if (!result.success) {
    throw new CreativeDocumentError('VALIDATION_ERROR', '正式人物档案无法读取。');
  }
  return result.data;
}

function parseCharacterVisualDocument(document: CreativeDocument): CharacterVisualCreativeDocument {
  return characterVisualCreativeDocumentSchema.parse(document);
}

function directionMap(
  directions: readonly CharacterVisualDirection[],
  characters: readonly MainAgentCharacterDesignItem[],
) {
  const keys = new Set(characters.map((character) => character.characterKey));
  const result = new Map<string, CharacterVisualDirection>();
  for (const direction of directions) {
    if (!keys.has(direction.characterKey)) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `正式人物中不存在 ${direction.characterKey}，不能建立视觉设定。`,
      );
    }
    if (result.has(direction.characterKey)) {
      throw new CreativeDocumentError('VALIDATION_ERROR', '人物视觉补充不能重复。');
    }
    result.set(direction.characterKey, direction);
  }
  return result;
}

function buildIdentity(
  character: MainAgentCharacterDesignItem,
  direction: CharacterVisualDirection | undefined,
) {
  const stableTraits = character.appearance.stablePhysicalTraits;
  return {
    ageAppearance: direction?.ageAppearance ?? '保持人物既有年龄感，不擅自改变年龄阶段',
    bodyProportions: direction?.bodyProportions ?? stableTraits.join('；'),
    complexion: direction?.complexion ?? '保持人物既有肤色与皮肤质感',
    facialStructure: direction?.facialStructure ?? '保持人物既有面部骨相与五官比例',
    identityMarkers: character.appearance.identityMarkers,
    immutableConstraints: direction?.immutableConstraints ?? [
      '不同图片中保持为同一人物',
      ...stableTraits,
      ...character.appearance.identityMarkers,
    ],
    stableHair: direction?.stableHair ?? character.appearance.hairAndMakeup,
  };
}

function buildLook(
  projectId: string,
  character: MainAgentCharacterDesignItem,
  direction: CharacterVisualDirection | undefined,
) {
  return {
    accessories: direction?.accessories ?? [],
    condition: direction?.condition ?? '基础状态，整洁，符合人物日常生活阶段',
    hair: direction?.stableHair ?? character.appearance.hairAndMakeup,
    label: '基础日常装造',
    lookId: stableUuid(`${projectId}:character:${character.characterKey}:look:base`),
    makeup: direction?.makeup ?? character.appearance.hairAndMakeup,
    wardrobe: direction?.wardrobe ?? [character.appearance.everydayStyle],
  };
}

function promptVariables(
  profile: CreativeDocumentWriteCharacterVisualsRequest['payload']['projectProfile'],
  character: MainAgentCharacterDesignItem,
  identity: ReturnType<typeof buildIdentity>,
  look: ReturnType<typeof buildLook>,
  view: AssetView,
): JsonObject {
  return {
    generation: {
      assetInstruction: assetInstruction(view),
      motionStyle: profile.motionStyle,
      negativeConstraints: [
        ...identity.immutableConstraints.map((item) => `违背身份约束：${item}`),
        '与项目视觉媒介、地域文化或时代背景不一致',
      ],
      paletteMood: profile.paletteMood,
      realismLevel: profile.realismLevel,
      renderTechnique: profile.renderTechnique,
      styleFamily: profile.styleFamily,
      visualMedium: visualMediumLabel(profile.visualMedium),
      worldContext: worldContext(profile.storyWorld),
    },
    look: {
      accessories: look.accessories,
      condition: look.condition,
      hair: look.hair,
      makeup: look.makeup,
      wardrobe: look.wardrobe,
    },
    profile: {
      description: character.description,
      identity: [
        `年龄感：${identity.ageAppearance}`,
        `体型比例：${identity.bodyProportions}`,
        `面部结构：${identity.facialStructure}`,
        `肤色质感：${identity.complexion}`,
        `固定发型：${identity.stableHair}`,
        `身份标记：${identity.identityMarkers.join('、')}`,
      ].join('；'),
      name: character.name,
    },
  };
}

function assetInstruction(view: AssetView): string {
  return {
    back_full_body: '全身背面正交视图，自然站姿，完整展示后背发型、服装结构与鞋履',
    costume_reference: '服装拆解参考，展示主要服装层次、材质、配饰与鞋履细节',
    expression_sheet: '表情表，正脸展示平静、喜悦、愤怒、悲伤、恐惧与怀疑六种表情',
    face_closeup: '正面面部近景，表情自然，清楚展示骨相、五官、发际线与身份标记',
    front_full_body: '全身正面正交视图，自然站姿，从头到脚完整入画',
    pose_sheet: '动作姿态表，展示站立、行走、警觉与情绪爆发四种全身姿态',
    side_full_body: '全身标准左侧面正交视图，自然站姿，完整展示轮廓与服装结构',
    three_quarter: '全身四分之三视图，自然站姿，兼顾面部识别与服装体积',
  }[view];
}

function visualMediumLabel(
  value: CreativeDocumentWriteCharacterVisualsRequest['payload']['projectProfile']['visualMedium'],
) {
  return {
    live_action: '真人写实',
    three_d_animation: '三维动画',
    two_d_animation: '二维动漫',
  }[value];
}

function worldContext(
  world: CreativeDocumentWriteCharacterVisualsRequest['payload']['projectProfile']['storyWorld'],
) {
  return [
    world.mode === 'real'
      ? '现实世界'
      : world.mode === 'hybrid'
        ? '现实与虚构混合世界'
        : '虚构世界',
    world.country,
    world.region,
    world.city,
    world.locality,
    world.era,
    world.climate,
    ...world.seasons,
    ...world.culturalNotes,
  ]
    .filter((item): item is string => item !== null && item !== '')
    .join('；');
}

function assertExpectedVersion(
  document: CreativeDocument | undefined,
  expectedVersionId: string | null,
) {
  if ((document?.current.versionId ?? null) !== expectedVersionId) {
    throw new CreativeDocumentError('CONFLICT', '人物视觉设定已在读取后发生变化。');
  }
}

function hash(value: unknown): string {
  return createHash('sha256')
    .update(canonicalJson(value as JsonObject))
    .digest('hex');
}

function stableUuid(seed: string): string {
  const bytes = Buffer.from(createHash('sha256').update(seed).digest('hex').slice(0, 32), 'hex');
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function commitResult(document: CharacterVisualCreativeDocument, replayed: boolean) {
  return {
    characterCount: document.current.content.characters.length,
    document,
    promptCount: document.current.content.characters.reduce(
      (total, character) => total + character.prompts.length,
      0,
    ),
    replayed,
  };
}
