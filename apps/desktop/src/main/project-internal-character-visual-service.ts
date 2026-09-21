import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  characterVisualDirectionSchema,
  characterVisualMediumSchema,
  projectVisualProfileSchema,
  createCreativeDocumentWriteCharacterVisualsRequest,
  creativeDocumentWriteCharacterVisualsResponseSchema,
  type CharacterVisualDirection,
  type CharacterVisualDocumentContent,
  type CreativeDocumentWriteCharacterVisualsRequest,
  type SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import { ProjectAgentToolError } from './project-agent-query-service';
import { writingSourceVersions } from './project-internal-writing-service';
import { CREATION_GROUNDING_REVIEW } from './internal-creation-review';
import {
  creationFingerprint,
  type InternalCreationTask,
  type InternalCreationTaskService,
} from './internal-creation-task';

const directionSchema = characterVisualDirectionSchema
  .omit({ characterKey: true })
  .required()
  .extend({
    wardrobe: characterVisualDirectionSchema.shape.wardrobe.unwrap().min(1),
  });
const fields = Object.keys(directionSchema.shape) as [string, ...string[]];
export const developCharacterVisualSchema = z
  .object({
    character: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .describe('指定要创建或修改的正式人物名称；省略表示整套人物。首次可只建立一个人物。'),
    fields: z
      .array(z.enum(fields))
      .min(1)
      .max(fields.length)
      .optional()
      .describe('局部修改只选择用户要求的身份或装造字段。'),
    rewriteWhole: z
      .boolean()
      .default(false)
      .describe('明确完整复核该人物或整套视觉时使用，与 fields 互斥。'),
    visualMedium: characterVisualMediumSchema
      .optional()
      .describe('仅首次设计且项目尚未记录媒介时，按用户明确选择填写；已有媒介由宿主保留。'),
    regenerate: z.boolean().default(false),
  })
  .strict();
type Input = z.infer<typeof developCharacterVisualSchema>;
type Sources = {
  load(task: InternalCreationTask): Promise<SeriesCreativeDocumentContext>;
  save(
    input: CreativeDocumentWriteCharacterVisualsRequest['payload'],
  ): Promise<z.infer<typeof creativeDocumentWriteCharacterVisualsResponseSchema> & { ok: true }>;
};
function currentDirection(character: CharacterVisualDocumentContent['characters'][number]) {
  return {
    ...character.identity,
    accessories: character.look.accessories,
    condition: character.look.condition,
    makeup: character.look.makeup,
    wardrobe: character.look.wardrobe,
  };
}
function assertEnglish(value: unknown) {
  if (/\p{Script=Han}/u.test(JSON.stringify(value)))
    throw new ProjectAgentToolError('VALIDATION_ERROR', '用于出图的视觉字段须使用英文；未保存。');
}

const creativeVisualFields = new Set([
  'accessories',
  'ageAppearance',
  'bodyProportions',
  'complexion',
  'condition',
  'facialStructure',
  'identityMarkers',
  'immutableConstraints',
  'makeup',
  'stableHair',
  'wardrobe',
]);

function isNonBlockingVisualDesignIssue(issue: {
  readonly candidateQuote: string;
  readonly kind: 'unsupported_fact' | 'contradiction' | 'continuity' | 'user_constraint';
  readonly path: readonly (string | number)[];
  readonly reason: string;
  readonly sourceQuote?: string | undefined;
}) {
  const characterField = issue.path[0] === 'characters' ? issue.path[2] : undefined;
  if (typeof characterField === 'string' && creativeVisualFields.has(characterField)) {
    // First-pass visual design must make concrete, visible choices where the story
    // only supplied a broad direction. Those choices remain reviewable image design,
    // not new narrative facts.
    if (issue.kind === 'unsupported_fact') return true;

    // A blocking comparison must quote the text that actually carries the alleged
    // conflict. Some compatible reviewers select a trailing text chunk while their
    // reason discusses a different phrase; that is not usable repair evidence.
    const quotedClaims = [...issue.reason.matchAll(/「([^」]{3,})」/gu)].map((match) =>
      match[1]!.toLocaleLowerCase(),
    );
    if (
      quotedClaims.length > 0 &&
      !quotedClaims.some(
        (claim) =>
          issue.candidateQuote.toLocaleLowerCase().includes(claim) ||
          issue.sourceQuote?.toLocaleLowerCase().includes(claim),
      )
    )
      return true;
  }
  return false;
}

export class ProjectInternalCharacterVisualService {
  constructor(
    private readonly runner: InternalCreationTaskService,
    private readonly sources: Sources,
  ) {}
  private async load(task: InternalCreationTask, input: Input, validateScope = true) {
    const series = await this.sources.load(task);
    if (!series.story || !series.characters?.current.content.characters.length)
      throw new ProjectAgentToolError('DEPENDENCY_ERROR', '请先完成正式故事和人物；未调用模型。');
    const visual = series.characterVisual;
    const current = visual?.current.content;
    const selected = series.characters.current.content.characters.filter(
      (c) => !input.character || c.name === input.character || c.characterKey === input.character,
    );
    if (!selected.length || (input.character && selected.length !== 1))
      throw new ProjectAgentToolError(
        'NOT_FOUND',
        '未找到唯一正式人物，请核对准确名称；未调用模型。',
      );
    if (
      input.fields &&
      (!input.character || input.rewriteWhole || new Set(input.fields).size !== input.fields.length)
    )
      throw new ProjectAgentToolError(
        'VALIDATION_ERROR',
        '局部字段修改需指定一个人物，与完整复核互斥；未调用模型。',
      );
    const hasSelectedVisual = current?.characters.some((c) =>
      selected.some((selectedCharacter) => selectedCharacter.characterKey === c.characterKey),
    );
    if (validateScope && hasSelectedVisual && !input.fields && !input.rewriteWhole)
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        '已有视觉须指定修改字段或明确完整复核；未调用模型。',
      );
    if (validateScope && !hasSelectedVisual && input.fields)
      throw new ProjectAgentToolError(
        'VALIDATION_ERROR',
        '该人物尚无视觉设计，请省略 fields 创建完整人物视觉；未调用模型。',
      );
    if (validateScope && current && input.character) {
      if (
        [series.story, series.characters].some(
          (source) =>
            !visual!.current.dependencies.some(
              (d) =>
                d.targetDocumentId === source.documentId &&
                d.targetVersionId === source.current.versionId,
            ),
        )
      )
        throw new ProjectAgentToolError(
          'SOURCE_REVIEW_REQUIRED',
          '故事或人物来源已变化，须先完整复核来源；局部修改不能刷新其他人物的依据。',
        );
    }
    const presentation = series.project.creativeBrief?.content.presentation;
    const configured =
      presentation === 'live-action'
        ? 'live_action'
        : presentation === '2d'
          ? 'two_d_animation'
          : presentation === '3d'
            ? 'three_d_animation'
            : undefined;
    const inferred = ['nos.delivery.form.film', 'nos.delivery.form.short_drama'].includes(
      series.project.contentFormTermId,
    )
      ? 'live_action'
      : undefined;
    const medium =
      current?.projectProfile.visualMedium ?? configured ?? input.visualMedium ?? inferred;
    if (!medium)
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        '首次人物视觉需要明确真人、二维或三维媒介，请补充选择；未调用模型。',
      );
    if (input.visualMedium && input.visualMedium !== medium)
      throw new ProjectAgentToolError('SCOPE_REQUIRED', '本次人物设计不能改变已记录的视觉媒介。');
    const before =
      current?.characters.filter((c) => selected.some((s) => s.characterKey === c.characterKey)) ??
      [];
    const directionsSchema = z
      .object(
        Object.fromEntries(
          selected.map((c) => [
            c.characterKey,
            input.fields
              ? z
                  .object(
                    Object.fromEntries(
                      input.fields.map((field) => [
                        field,
                        (directionSchema.shape as Record<string, z.ZodType>)[field]!,
                      ]),
                    ),
                  )
                  .strict()
              : directionSchema,
          ]),
        ),
      )
      .strict();
    const fullSchema = z
      .object({
        characters: directionsSchema,
        ...(!current
          ? {
              projectProfile: projectVisualProfileSchema.extend({
                visualMedium: z.literal(medium),
              }),
            }
          : {}),
      })
      .strict();
    const singleDirection = Boolean(input.character && current);
    const schema: z.ZodType<Record<string, unknown>> = singleDirection
      ? directionsSchema.shape[selected[0]!.characterKey]!
      : fullSchema;
    const relevantScenes = series.screenplays.flatMap((doc) =>
      doc.current.content.scenes
        .filter((s) =>
          selected.some(
            (c) => JSON.stringify(s).includes(c.name) || JSON.stringify(s).includes(c.characterKey),
          ),
        )
        .map((s) => ({ episodeNumber: doc.current.content.episodeNumber, scene: s })),
    );
    const context = {
      project: series.project,
      storyWorld: series.story.current.content.world,
      characters: selected,
      relevantScenes,
      visualMedium: medium,
      projectProfile: current?.projectProfile ?? null,
      currentVisuals: before.map((c) => ({
        characterKey: c.characterKey,
        name: c.name,
        ...currentDirection(c),
      })),
      editableFields: input.fields ?? fields,
    };
    return {
      series,
      visual,
      current,
      selected,
      before,
      context,
      schema,
      sourceKey: creationFingerprint({ context, sources: writingSourceVersions(series) }),
      merge: (output: z.infer<typeof schema>) => {
        const directions: CharacterVisualDirection[] = selected.map((c) => ({
          ...(before.find((v) => v.characterKey === c.characterKey)
            ? currentDirection(before.find((v) => v.characterKey === c.characterKey)!)
            : {}),
          ...(singleDirection
            ? output
            : (output.characters as Record<string, Record<string, unknown>>)[c.characterKey]),
          characterKey: c.characterKey,
        }));
        for (const direction of directions) {
          const values = Object.fromEntries(
            Object.entries(direction).filter(([key]) => key !== 'characterKey'),
          );
          directionSchema.parse(values);
          assertEnglish(values);
        }
        const profile =
          current?.projectProfile ??
          (output as { projectProfile?: z.infer<typeof projectVisualProfileSchema> })
            .projectProfile!;
        assertEnglish(profile);
        return { directions, profile };
      },
    };
  }
  async develop(task: InternalCreationTask, input: Input) {
    const loaded = await this.load(task, input);
    return this.runner.run(task, {
      kind: 'character_visual.develop',
      scope: {
        character: input.character ?? null,
        fields: input.fields ?? null,
        rewriteWhole: input.rewriteWhole,
      },
      context: loaded.context,
      sourceKey: loaded.sourceKey,
      readSourceKey: async () => (await this.load(task, input, false)).sourceKey,
      schema: loaded.schema,
      review: {
        ...CREATION_GROUNDING_REVIEW,
        policy: 'character-visual-facts-v3',
        isNonBlockingIssue: isNonBlockingVisualDesignIssue,
        systemPrompt: `${CREATION_GROUNDING_REVIEW.systemPrompt} 已有项目视觉配置时单人候选直接包含所选字段；首次候选包含 projectProfile 与 characters，characters 键是正式人物键；当前视觉在 currentVisuals。只审读提交字段；其余字段由宿主保留。首次人物视觉必须把宽泛方向落成可见设计：在不冲突前提下补全肤色倾向、发质、面部细节、布料与材质是允许的美术设计，不是未授权剧情事实；合理的英文翻译、同义表达或材质选择不得因未逐字重复中文而拒绝。只在候选真正改变用户或正式资料已锁定的年龄、性别、脸型、发型、服装品类或颜色时列 issues。检查服装、头发、面部与身份标记是否存在这类实质冲突，不把抽象背景转成可见道具。`,
      },
      systemPrompt:
        '你是人物视觉设计师。严格按输出工具结构提交：首次建立项目视觉（包括只创建一个人物）须提交 projectProfile 和 characters；已有项目视觉配置时单个人物任务只输出指定字段（如 wardrobe 字符串数组），不套人物键、characters 或 item 对象；整套任务按工具定义提交。依据真实用户要求和正式故事、人物外观、相关剧本与已有视觉，输出完整英文可视化字段。只修改 editableFields；其他字段由宿主保留。保留已锁定媒介及未要求变化的年龄感、脸型、发型、体型、肤色、服装和配饰；稳定身份与当前装造分开。不把姓名、关系、经历、用途说明或物件来历写进出图字段。不能把角色职业自动变成随身道具，不能把一次剧情动作固化为永久外观。没有正式依据的文化、城市、年份不要编为确定设定。首次设计可提出与用户方向兼容的具体美术选择，既有视觉只在用户要求范围内修改。宿主将编译各图片用途，保留其他人物、图片视角和手工提示词。本工具不生成图片视频，也不确认任何图片。',
      validate: (output) => {
        loaded.merge(output);
      },
      canReuse: async (receipt) => receipt.versionId === loaded.visual?.current.versionId,
      save: async (output, runId) => {
        const { directions, profile } = loaded.merge(output);
        const changes = directions.map((d) => {
          const previous = loaded.before.find((c) => c.characterKey === d.characterKey);
          const before: Record<string, unknown> = previous ? currentDirection(previous) : {};
          return {
            character: loaded.selected.find((c) => c.characterKey === d.characterKey)!.name,
            fields: Object.entries(d)
              .filter(
                ([field, value]) =>
                  field !== 'characterKey' &&
                  creationFingerprint(value) !== creationFingerprint(before[field]),
              )
              .map(([field, after]) => ({ field, before: before[field] ?? null, after })),
          };
        });
        if (
          loaded.visual &&
          changes.every((change) => change.fields.length === 0) &&
          creationFingerprint(profile) === creationFingerprint(loaded.current?.projectProfile)
        )
          return {
            status: 'reused',
            versionId: loaded.visual.current.versionId,
            version: loaded.visual.current.versionNumber,
            changes,
            promptsRequiringReview: [],
            reportingInstruction: '人物视觉没有实际变化，没有保存空版本，也没有生成图片。',
            mediaGenerated: false,
          };
        const response = await this.sources.save({
          projectId: task.projectId,
          expectedCurrentVersionId: loaded.visual?.current.versionId ?? null,
          expectedSourceVersions: writingSourceVersions(loaded.series),
          idempotencyKey: runId,
          modelId: task.selection.modelId,
          providerId: task.selection.provider,
          skillName: 'character-visual-development',
          skillVersion: '2',
          changeSummary: '按用户要求完成指定人物视觉设计',
          assetKinds: [
            'turnaround',
            'face_closeup',
            'expression_sheet',
            'pose_sheet',
            'costume_reference',
          ],
          characterDirections: directions,
          projectProfile: profile,
          ...(input.character
            ? { targetCharacterKeys: loaded.selected.map((c) => c.characterKey) }
            : {}),
        });
        const doc = response.result.document;
        return {
          status: 'saved',
          versionId: doc.current.versionId,
          version: doc.current.versionNumber,
          changes,
          promptsRequiringReview: doc.current.content.characters
            .filter((c) => loaded.selected.some((s) => s.characterKey === c.characterKey))
            .flatMap((c) =>
              c.prompts
                .filter((p) => p.status === 'review_required')
                .map((p) => ({ character: c.name, view: p.view })),
            ),
          reportingInstruction:
            '根据 changes 简短说明实际修改，用中文称呼业务字段，不展示 UUID 或内部字段名。提示词待复核不等于图片已检查；没有生成图片。',
          mediaGenerated: false,
        };
      },
    });
  }
}
export function createProjectInternalCharacterVisualService(
  kernel: KernelClient,
  runner: InternalCreationTaskService,
) {
  return new ProjectInternalCharacterVisualService(runner, {
    load: (task) =>
      new ProjectCreativeDocumentToolService(
        kernel,
        task.projectId,
        task.selection,
      ).readSeriesContext(),
    save: async (input) => {
      const response = creativeDocumentWriteCharacterVisualsResponseSchema.parse(
        await kernel.request(
          createCreativeDocumentWriteCharacterVisualsRequest(randomUUID(), input),
        ),
      );
      if (!response.ok)
        throw new ProjectAgentToolError(response.error.code, response.error.message);
      return response;
    },
  });
}
