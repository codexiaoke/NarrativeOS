import { createHash } from 'node:crypto';

import {
  CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION,
  CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION,
  type CreativeDocumentReviewCharacterVisualSourcesRequest,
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
const CANONICAL_TARGET_MODEL = 'canonical.en';
const HAN_SCRIPT_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;

const VARIABLE_SCHEMA = {
  variables: [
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
    'Production-ready 2D animation character design reference. Fixed visual identity: {{profile.identity}}. Wardrobe: {% for item in look.wardrobe %}{{item}}; {% endfor %}Hair: {{look.hair}}. Makeup: {{look.makeup}}.{% if look.accessories %} Accessories: {% for item in look.accessories %}{{item}}; {% endfor %}{% endif %} Current condition: {{look.condition}}. Art direction: {{generation.styleFamily}}; {{generation.renderTechnique}}; {{generation.realismLevel}}; {{generation.paletteMood}}. Period and region: {{generation.worldContext}}. Composition: {{generation.assetInstruction}}. Clean controlled line art, grounded anatomy, precise garment construction, stable facial proportions, restrained detail, and a plain neutral studio background.',
  three_d_animation:
    'Production-ready 3D animation character design render. Fixed visual identity: {{profile.identity}}. Wardrobe: {% for item in look.wardrobe %}{{item}}; {% endfor %}Hair and grooming: {{look.hair}}. Makeup: {{look.makeup}}.{% if look.accessories %} Accessories: {% for item in look.accessories %}{{item}}; {% endfor %}{% endif %} Current condition: {{look.condition}}. Art direction: {{generation.styleFamily}}; {{generation.renderTechnique}}; {{generation.realismLevel}}; {{generation.paletteMood}}. Period and region: {{generation.worldContext}}. Composition: {{generation.assetInstruction}}. Production-feasible geometry, clearly separated garment layers, physically coherent materials, clean topology-friendly forms, stable facial proportions, and a plain neutral studio background.',
  live_action:
    'Live-action casting and costume reference photograph. Fixed visual identity: {{profile.identity}}. Wardrobe: {% for item in look.wardrobe %}{{item}}; {% endfor %}Hair and grooming: {{look.hair}}. Makeup: {{look.makeup}}.{% if look.accessories %} Accessories: {% for item in look.accessories %}{{item}}; {% endfor %}{% endif %} Current condition: {{look.condition}}. Visual direction: {{generation.styleFamily}}; {{generation.renderTechnique}}; {{generation.realismLevel}}; {{generation.paletteMood}}. Period and region: {{generation.worldContext}}. Composition: {{generation.assetInstruction}}. Believable casting, natural skin texture, anatomically natural proportions, precise repeatable costume construction, neutral color management, and a plain studio background.',
} as const;

const NEGATIVE_TEMPLATE_BODIES = {
  two_d_animation:
    'photorealistic skin, live-action photography, glossy 3D plastic rendering, inconsistent facial identity, altered facial proportions, altered hairstyle, altered garment construction, misplaced asymmetric accessories, extra limbs, missing limbs, malformed hands, cropped head, cropped feet, text, watermark, logo, complex background{% for item in generation.negativeConstraints %}, {{item}}{% endfor %}',
  three_d_animation:
    'flat 2D illustration, live-action photography, low-poly geometry, mesh intersections, stretched materials, inconsistent facial identity, altered hairstyle, altered garment construction, misplaced asymmetric accessories, extra limbs, missing limbs, malformed hands, cropped head, cropped feet, text, watermark, logo, complex background{% for item in generation.negativeConstraints %}, {{item}}{% endfor %}',
  live_action:
    'anime face, illustration, CGI, plastic skin, waxy skin, excessive beauty retouching, exaggerated makeup, incorrect period styling, incorrect regional styling, inconsistent facial identity, altered hairstyle, altered garment construction, misplaced asymmetric accessories, extra limbs, missing limbs, malformed hands, cropped head, cropped feet, text, watermark, logo, complex background{% for item in generation.negativeConstraints %}, {{item}}{% endfor %}',
} as const;

const ASSET_VIEWS = {
  turnaround: ['turnaround_sheet'],
  face_closeup: ['face_closeup'],
  expression_sheet: ['expression_sheet'],
  pose_sheet: ['pose_sheet'],
  costume_reference: ['costume_reference'],
} as const;

type AssetView = CharacterVisualDocumentContent['characters'][number]['prompts'][number]['view'];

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
    const oldContent =
      current === undefined ? null : parseCharacterVisualDocument(current).current.content;
    const selectedKeys = input.targetCharacterKeys ? new Set(input.targetCharacterKeys) : null;
    if (selectedKeys) {
      if (
        selectedKeys.size !== input.targetCharacterKeys!.length ||
        [...selectedKeys].some(
          (key) => !characterContent.characters.some((character) => character.characterKey === key),
        ) ||
        input.characterDirections.length !== selectedKeys.size ||
        input.characterDirections.some((direction) => !selectedKeys.has(direction.characterKey))
      ) {
        throw new CreativeDocumentError(
          'VALIDATION_ERROR',
          '人物视觉写入必须准确对应正式目标人物。',
        );
      }
      if (
        oldContent &&
        canonicalJson(oldContent.projectProfile) !== canonicalJson(input.projectProfile)
      ) {
        throw new CreativeDocumentError('VALIDATION_ERROR', '局部人物修改不能改变项目视觉配置。');
      }
      if (
        current &&
        [story, characters].some(
          (source) =>
            !current!.current.dependencies.some(
              (dependency) =>
                dependency.targetDocumentId === source.documentId &&
                dependency.targetVersionId === source.current.versionId,
            ),
        )
      ) {
        throw new CreativeDocumentError(
          'CONFLICT',
          '人物视觉来源已变化，请先完整复核来源；局部修改不能刷新其他人物的依据。',
        );
      }
    }
    const selectedCharacters = characterContent.characters.filter(
      (character) => !selectedKeys || selectedKeys.has(character.characterKey),
    );
    const directions = directionMap(input.characterDirections, characterContent.characters);
    assertPromptReadyDirections(input.projectProfile, selectedCharacters, directions);
    if (
      current !== undefined &&
      parseCharacterVisualDocument(current).current.content.projectProfile.visualMedium !==
        input.projectProfile.visualMedium
    ) {
      throw new CreativeDocumentError(
        'CONFLICT',
        '项目人物视觉媒介已锁定，请先在项目配置中正式修改二维、三维或真人类型。',
      );
    }
    const templates = await this.ensureTemplates(
      input.projectId,
      input.projectProfile.visualMedium,
    );
    const buildCurrentLook = (character: MainAgentCharacterDesignItem) => {
      const look = buildLook(input.projectId, character, directions.get(character.characterKey));
      const oldCharacter = oldContent?.characters.find(
        (item) => item.characterKey === character.characterKey,
      );
      const oldLook = oldCharacter?.look;
      return selectedKeys && oldLook
        ? {
            ...look,
            label: oldLook.label,
            lookId: oldLook.lookId,
            hair:
              directions.get(character.characterKey)?.stableHair ===
              oldCharacter.identity.stableHair
                ? oldLook.hair
                : look.hair,
          }
        : look;
    };
    const pending = selectedCharacters.flatMap((character) => {
      const direction = directions.get(character.characterKey);
      const identity = buildIdentity(character, direction);
      const look = buildCurrentLook(character);
      // Scoped edits retain the exact existing views, including legacy/manual prompts.
      const existingPrompts = selectedKeys
        ? oldContent?.characters.find((item) => item.characterKey === character.characterKey)
            ?.prompts
        : undefined;
      const targets =
        existingPrompts ??
        [...new Set(input.assetKinds)].flatMap((assetKind) =>
          ASSET_VIEWS[assetKind].map((view) => ({ assetKind, view })),
        );
      return targets.map(({ assetKind, view }) => ({
        assetKind,
        character,
        identity,
        look,
        variables: promptVariables(input.projectProfile, identity, look, view),
        view,
      }));
    });
    const compilationInput = pending.map((item) => ({
      modelParameters: {
        assetKind: item.assetKind,
        language: 'en-US',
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
      assertEnglishPrompt(positive.finalPrompt, '正向');
      assertEnglishPrompt(negative.finalPrompt, '反向');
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
        promptId:
          selectedKeys && oldPrompt
            ? oldPrompt.promptId
            : stableUuid(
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
      characters: characterContent.characters
        .filter(
          (character) =>
            !selectedKeys ||
            selectedKeys.has(character.characterKey) ||
            oldContent?.characters.some((item) => item.characterKey === character.characterKey),
        )
        .map((character) => {
          if (selectedKeys && !selectedKeys.has(character.characterKey)) {
            return oldContent!.characters.find(
              (item) => item.characterKey === character.characterKey,
            )!;
          }
          const direction = directions.get(character.characterKey);
          return {
            characterId: stableUuid(`${input.projectId}:character:${character.characterKey}`),
            characterKey: character.characterKey,
            identity: buildIdentity(character, direction),
            look: buildCurrentLook(character),
            name: character.name,
            prompts: promptIndex.get(character.characterKey) ?? [],
            sourceFingerprint: hash(character),
          };
        }),
      projectProfile: input.projectProfile,
      summary:
        selectedKeys &&
        oldContent &&
        selectedCharacters.every((character) =>
          oldContent.characters.some((item) => item.characterKey === character.characterKey),
        )
          ? oldContent.summary
          : `已为 ${String(selectedKeys ? new Set([...(oldContent?.characters.map((c) => c.characterKey) ?? []), ...selectedKeys]).size : characterContent.characters.length)} 位人物建立稳定视觉身份、基础装造与可编辑图片提示词。`,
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
      expectedSourceVersions: input.expectedSourceVersions,
      requireCurrentDependencies: true,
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

  public async reviewSources(
    input: CreativeDocumentReviewCharacterVisualSourcesRequest['payload'],
  ) {
    const commits = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION,
        idempotencyKey: input.idempotencyKey,
        intent: input,
      },
      async () => {
        const [story, characters, current] = await Promise.all([
          this.documents.getCurrentByKey(input.projectId, 'story_design', 'main'),
          this.documents.getCurrentByKey(input.projectId, 'character_design', 'main'),
          this.documents.getCurrentByKey(input.projectId, 'character_visual', 'main'),
        ]);
        if (!story || !characters || !current)
          throw new CreativeDocumentError(
            'DEPENDENCY_ERROR',
            '请先恢复正式故事、人物及人物视觉设定。',
          );
        assertExpectedVersion(current, input.expectedCurrentVersionId);
        if (
          story.current.versionId !== input.expectedStoryVersionId ||
          characters.current.versionId !== input.expectedCharacterVersionId
        )
          throw new CreativeDocumentError(
            'CONFLICT',
            '来源在审读后发生变化，请重新读取人物视觉上下文。',
          );
        const oldStoryRef = current.current.dependencies.find(
          (item) => item.targetDocumentId === story.documentId,
        );
        const oldCastRef = current.current.dependencies.find(
          (item) => item.targetDocumentId === characters.documentId,
        );
        if (!oldStoryRef || !oldCastRef)
          throw new CreativeDocumentError(
            'DEPENDENCY_ERROR',
            '旧视觉设定缺少可核对的故事或人物来源，请重新设计。',
          );
        const [oldStory, oldCast] = await Promise.all([
          this.documents.getVersion(input.projectId, oldStoryRef.targetVersionId),
          this.documents.getVersion(input.projectId, oldCastRef.targetVersionId),
        ]);
        const castVisualFacts = (content: unknown) =>
          characterDocumentContentSchema
            .parse(content)
            .characters.map(({ characterKey, name, appearance }) => ({
              characterKey,
              name,
              appearance,
            }))
            .sort((a, b) => a.characterKey.localeCompare(b.characterKey));
        if (
          canonicalJson(oldStory.content.world ?? null) !==
            canonicalJson(story.current.content.world ?? null) ||
          JSON.stringify(castVisualFacts(oldCast.content)) !==
            JSON.stringify(castVisualFacts(characters.current.content))
        )
          throw new CreativeDocumentError(
            'DEPENDENCY_ERROR',
            '人物外观、名单或故事世界发生变化，不能仅更新来源；请核对并修订实际视觉设计。',
          );
        const content = parseCharacterVisualDocument(current).current.content;
        return [
          {
            ...input,
            authorType: 'agent' as const,
            documentId: current.documentId,
            documentType: 'character_visual' as const,
            documentKey: 'main',
            content,
            changeSet: {
              kind: 'source-review',
              bodyUnchanged: true,
              contentHash: hash(content),
              reviewedStoryVersionId: story.current.versionId,
              reviewedCharacterVersionId: characters.current.versionId,
            },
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
            requireCurrentDependencies: true,
            skipIfUnchanged: true,
          },
        ];
      },
    );
    const result = commits[0]!;
    return commitResult(
      characterVisualCreativeDocumentSchema.parse(result.document),
      result.replayed,
    );
  }

  public async revisePrompt(input: CreativeDocumentReviseCharacterVisualPromptRequest['payload']) {
    const commits = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION,
        idempotencyKey: input.idempotencyKey,
        intent: input,
      },
      async () => {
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
        if (input.positivePrompt !== undefined) assertEnglishPrompt(input.positivePrompt, '正向');
        if (input.negativePrompt !== undefined) assertEnglishPrompt(input.negativePrompt, '反向');
        const typed = parseCharacterVisualDocument(current);
        let found = false;
        const content = characterVisualDocumentContentSchema.parse({
          ...typed.current.content,
          characters: typed.current.content.characters.map((character) => {
            if (character.characterKey !== input.characterKey) return character;
            return {
              ...character,
              prompts: character.prompts.map((prompt) => {
                if (prompt.assetKind !== input.assetKind || prompt.view !== input.view)
                  return prompt;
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
        return [
          {
            authorType: 'agent' as const,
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
            documentType: 'character_visual' as const,
            expectedCurrentVersionId: input.expectedCurrentVersionId,
            idempotencyKey: input.idempotencyKey,
            modelId: input.modelId,
            projectId: input.projectId,
            providerId: input.providerId,
            skillName: input.skillName,
            skillVersion: input.skillVersion,
          },
        ];
      },
    );
    const result = commits[0]!;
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
    const positiveKey = `character-image.${suffix}.positive.en-v2`;
    const negativeKey = `character-image.${suffix}.negative.en-v2`;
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
      changeSummary: '内置英文人物图片提示词模板。',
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
  return {
    ageAppearance: direction?.ageAppearance ?? 'preserve the approved age appearance',
    bodyProportions: direction?.bodyProportions ?? 'preserve the approved body proportions',
    complexion: direction?.complexion ?? 'preserve the approved complexion and skin treatment',
    facialStructure:
      direction?.facialStructure ?? 'preserve the approved facial structure and feature spacing',
    identityMarkers: direction?.identityMarkers ?? [],
    immutableConstraints: direction?.immutableConstraints ?? [
      'different facial identity',
      'different age appearance',
      'different body proportions',
      'different hairstyle',
      'missing or altered identity markers',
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
    condition: direction?.condition ?? 'clean, neutral baseline condition',
    hair: direction?.stableHair ?? character.appearance.hairAndMakeup,
    label: '基础日常装造',
    lookId: stableUuid(`${projectId}:character:${character.characterKey}:look:base`),
    makeup: direction?.makeup ?? 'natural restrained makeup appropriate to the character',
    wardrobe: direction?.wardrobe ?? [character.appearance.everydayStyle],
  };
}

function promptVariables(
  profile: CreativeDocumentWriteCharacterVisualsRequest['payload']['projectProfile'],
  identity: ReturnType<typeof buildIdentity>,
  look: ReturnType<typeof buildLook>,
  view: AssetView,
): JsonObject {
  return {
    generation: {
      assetInstruction: assetInstruction(view),
      motionStyle: profile.motionStyle,
      negativeConstraints: [
        ...identity.immutableConstraints.filter(isNegativeVisualConstraint),
        'visual medium, culture, or period inconsistent with the approved project design',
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
      identity: [
        `age appearance: ${identity.ageAppearance}`,
        `body proportions: ${identity.bodyProportions}`,
        `facial structure: ${identity.facialStructure}`,
        `complexion: ${identity.complexion}`,
        `fixed hairstyle: ${identity.stableHair}`,
        ...(identity.identityMarkers.length === 0
          ? []
          : [`identity markers: ${identity.identityMarkers.join(', ')}`]),
      ].join('; '),
    },
  };
}

function isNegativeVisualConstraint(value: string): boolean {
  return /\b(?:altered|changed|different|incorrect|inconsistent|missing|misplaced|moved|removed|replaced|swapped|wrong)\b/iu.test(
    value,
  );
}

function assetInstruction(view: AssetView): string {
  return {
    turnaround_sheet:
      'one landscape image containing exactly three evenly spaced full-body views of the same person in a single horizontal row: left panel strict front view, center panel strict left-side profile facing left, right panel strict back view facing away. Orthographic turnaround sheet, identical identity, hairstyle, costume, accessories and body proportions in all three views; equal figure scale, aligned heads and feet, neutral standing poses with arms slightly separated from the torso, complete heads and footwear visible, uniform plain neutral background and soft even lighting, no overlap, no extra figures, no text or labels',
    back_full_body:
      'strict back orthographic full-body view, neutral standing pose, complete hairstyle, rear garment construction, and footwear visible',
    costume_reference:
      'costume continuity reference: one complete clothed figure with intact head, body and footwear; separate inset close-ups of the existing fabric, garment layers, closures and accessories; preserve garment lengths and construction; no measurement lines, cutaway anatomy, detached limbs, floating trousers or shoes',
    expression_sheet:
      'front-facing head-and-shoulders expression reference sheet with clearly differentiated, restrained facial expressions; identical framing, head angle, hair, neckline and facial identity in every panel; keep emotion intensity natural',
    face_closeup:
      'strict front facial close-up with a neutral expression, clearly showing bone structure, feature spacing, hairline, skin treatment, and identity markers',
    front_full_body:
      'strict front orthographic full-body view, centered neutral standing pose, arms relaxed at the sides, head and both feet fully visible, no perspective distortion',
    pose_sheet:
      'full-body action reference sheet with clearly different natural body poses; each panel shows one complete person with head, hands and footwear visible; identical facial identity and costume in every panel; neutral facial expression so body movement is the focus',
    side_full_body:
      'strict left-side orthographic full-body view, neutral standing pose, complete silhouette, garment construction, and footwear visible',
    three_quarter:
      'full-body three-quarter view in a neutral standing pose, preserving facial recognition and garment volume',
  }[view];
}

function visualMediumLabel(
  value: CreativeDocumentWriteCharacterVisualsRequest['payload']['projectProfile']['visualMedium'],
) {
  return {
    live_action: 'live action',
    three_d_animation: '3D animation',
    two_d_animation: '2D animation',
  }[value];
}

function worldContext(
  world: CreativeDocumentWriteCharacterVisualsRequest['payload']['projectProfile']['storyWorld'],
) {
  // Reference sheets need period/region for costume, not the entire story location or climate.
  return [world.country, world.region, world.era]
    .filter((item): item is string => item !== null && item !== '')
    .join('; ');
}

function assertPromptReadyDirections(
  profile: CreativeDocumentWriteCharacterVisualsRequest['payload']['projectProfile'],
  characters: readonly MainAgentCharacterDesignItem[],
  directions: ReadonlyMap<string, CharacterVisualDirection>,
): void {
  assertEnglishValue(profile, '项目视觉配置');
  for (const character of characters) {
    const direction = directions.get(character.characterKey);
    const complete =
      direction?.ageAppearance !== undefined &&
      direction.bodyProportions !== undefined &&
      direction.complexion !== undefined &&
      direction.facialStructure !== undefined &&
      direction.identityMarkers !== undefined &&
      direction.stableHair !== undefined &&
      direction.wardrobe !== undefined &&
      direction.wardrobe.length > 0 &&
      direction.makeup !== undefined;
    if (!complete) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `人物“${character.name}”缺少完整的英文视觉身份与装造，不能生成高质量人物提示词。`,
      );
    }
    assertEnglishValue(direction, `人物“${character.name}”的视觉设计`);
  }
}

function assertEnglishPrompt(prompt: string, side: '反向' | '正向'): void {
  if (HAN_SCRIPT_PATTERN.test(prompt)) {
    throw new CreativeDocumentError(
      'VALIDATION_ERROR',
      `人物图片${side}提示词必须是完整英文，不能混入中文说明。`,
    );
  }
}

function assertEnglishValue(value: unknown, label: string): void {
  if (HAN_SCRIPT_PATTERN.test(JSON.stringify(value))) {
    throw new CreativeDocumentError('VALIDATION_ERROR', `${label}中用于出图的字段必须使用英文。`);
  }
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
