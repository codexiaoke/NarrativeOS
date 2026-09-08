import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  productionLocationFieldsSchema,
  productionPropFieldsSchema,
  productionSceneStateFieldsSchema,
  createCreativeDocumentWriteProductionDesignRequest,
  creativeDocumentWriteProductionDesignResponseSchema,
  type ProductionDesignWriteInput,
  type SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { ProjectProductionDesignToolService } from './project-production-design-tool-service';
import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import { CREATION_GROUNDING_REVIEW } from './internal-creation-review';
import {
  creationFingerprint,
  type InternalCreationTask,
  type InternalCreationTaskService,
} from './internal-creation-task';
import { writingSourceVersions } from './project-internal-writing-service';
import { ProjectAgentToolError } from './project-agent-query-service';

const schemas = {
  location: productionLocationFieldsSchema.omit({ locationName: true }),
  prop: productionPropFieldsSchema.omit({ propName: true }),
  scene_state: productionSceneStateFieldsSchema.omit({ episodeNumber: true, sceneKey: true }),
};
const editable = [
  ...new Set(Object.values(schemas).flatMap((schema) => Object.keys(schema.shape))),
] as [string, ...string[]];
export const developProductionDesignSchema = z
  .object({
    kind: z.enum(['location', 'prop', 'scene_state']),
    name: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('地点或道具的准确名称。场景状态通过集场号定位。'),
    episodeNumber: z.number().int().min(1).max(9999).optional(),
    sceneNumber: z.number().int().min(1).max(9999).optional(),
    subject: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('局部修改本场某个人物或道具状态时必填准确名称；其他主体由宿主保留。'),
    fields: z
      .array(z.enum(editable))
      .min(1)
      .max(editable.length)
      .optional()
      .describe('已有设计局部修改必填，只选择用户要求改变的字段。'),
    rewriteWhole: z
      .boolean()
      .default(false)
      .describe('用户明确要求完整设计或复核该对象时使用；不代表重写其他对象。'),
    regenerate: z.boolean().default(false),
  })
  .strict();
type Input = z.infer<typeof developProductionDesignSchema>;
type Production = Awaited<ReturnType<ProjectProductionDesignToolService['getContext']>>;
type Sources = {
  production(task: InternalCreationTask): Promise<Production>;
  series(task: InternalCreationTask): Promise<SeriesCreativeDocumentContext>;
  save(input: ProductionDesignWriteInput): Promise<{
    document: NonNullable<Production['document']>;
    replayed: boolean;
    changed: boolean;
  }>;
};

export class ProjectInternalProductionDesignService {
  constructor(
    private readonly runner: InternalCreationTaskService,
    private readonly sources: Sources,
  ) {}

  private async load(task: InternalCreationTask, input: Input, validateScope = true) {
    if (
      (input.kind === 'scene_state' && (!input.episodeNumber || !input.sceneNumber)) ||
      (input.kind !== 'scene_state' && !input.name)
    )
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        '地点/道具需名称，单场状态需集号和场号。未调用模型。',
      );
    if (input.kind !== 'scene_state' && (input.episodeNumber || input.sceneNumber))
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        '地点和道具是跨场共享设计；单场变化请使用 scene_state。',
      );
    if (input.rewriteWhole && input.fields)
      throw new ProjectAgentToolError('SCOPE_REQUIRED', '完整复核和字段局部修改不能同时指定。');
    const base = schemas[input.kind];
    const fieldNames = Object.keys(base.shape);
    if (
      input.fields?.some((field) => !fieldNames.includes(field)) ||
      (input.fields && new Set(input.fields).size !== input.fields.length)
    )
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        `本类设计支持的字段：${fieldNames.join('、')}。`,
      );
    const [production, series] = await Promise.all([
      this.sources.production(task),
      this.sources.series(task),
    ]);
    const document = production.document;
    const allScenes = series.screenplays.flatMap((d) =>
      d.current.content.scenes.map((scene, i) => ({
        episodeNumber: d.current.content.episodeNumber,
        sceneNumber: i + 1,
        scene,
        sourceVersionId: d.current.versionId,
      })),
    );
    let current: Record<string, unknown> | undefined;
    let identity: Record<string, unknown>;
    let relevant = allScenes;
    if (input.kind === 'location') {
      relevant = allScenes.filter((s) => s.scene.location === input.name);
      if (!relevant.length)
        throw new ProjectAgentToolError(
          'NOT_FOUND',
          '正式剧本中没有该地点，请核对准确地点名称。未调用模型。',
        );
      current = document?.current.content.locations.find((l) => l.locationName === input.name);
      identity = { locationName: input.name };
    } else if (input.kind === 'prop') {
      // Screenplay prose may use an abbreviated prop name; substring matching
      // must not silently omit later appearances and state transitions.
      relevant = allScenes;
      current = document?.current.content.props.find((p) => p.propName === input.name);
      identity = { propName: input.name };
    } else {
      const selected = allScenes.find(
        (s) => s.episodeNumber === input.episodeNumber && s.sceneNumber === input.sceneNumber,
      );
      if (!selected)
        throw new ProjectAgentToolError('NOT_FOUND', '未找到指定正式剧本场景。未调用模型。');
      const location = document?.current.content.locations.find(
        (l) => l.locationName === selected.scene.location,
      );
      if (!location)
        throw new ProjectAgentToolError(
          'DEPENDENCY_ERROR',
          `请先完成地点“${selected.scene.location}”的独立制作设计。未调用模型。`,
        );
      current = document?.current.content.sceneStates.find(
        (s) => s.episodeNumber === input.episodeNumber && s.sceneKey === selected.scene.sceneKey,
      );
      if (
        validateScope &&
        current &&
        current.sourceVersionId !== selected.sourceVersionId &&
        !input.rewriteWhole
      )
        throw new ProjectAgentToolError(
          'SOURCE_REVIEW_REQUIRED',
          '本场状态依据的剧本版本已变化，需要完整复核本场状态；不能用单字段修改刷新整场来源。未调用模型。',
        );
      identity = { episodeNumber: input.episodeNumber, sceneKey: selected.scene.sceneKey };
      relevant = allScenes.filter(
        (s) =>
          s.episodeNumber === input.episodeNumber &&
          Math.abs(s.sceneNumber - input.sceneNumber!) <= 1,
      );
    }
    if (validateScope && current && !input.rewriteWhole && !input.fields)
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        '修改已有设计请指定字段；用户要求完整复核该对象时才使用 rewriteWhole。未调用模型。',
      );
    if (validateScope && !current && input.fields)
      throw new ProjectAgentToolError('SCOPE_REQUIRED', '首次设计需要完整字段，不能提交局部补丁。');
    const currentFields = current
      ? Object.fromEntries(fieldNames.map((key) => [key, current![key]]))
      : undefined;
    let outputSchema = input.fields
      ? z
          .object(
            Object.fromEntries(
              input.fields.map((key) => [key, (base.shape as Record<string, z.ZodType>)[key]!]),
            ),
          )
          .strict()
      : base;
    const arrayFields =
      input.fields?.filter((field) => ['characterStates', 'propStates'].includes(field)) ?? [];
    let selectedSubject: { field: string; key: string; value: string } | undefined;
    if (arrayFields.length) {
      if (input.kind !== 'scene_state' || arrayFields.length !== 1 || !input.subject)
        throw new ProjectAgentToolError(
          'SCOPE_REQUIRED',
          '局部人物/道具状态修改需指定 subject，一次只改一种主体；整场完整复核使用 rewriteWhole。',
        );
      const field = arrayFields[0]!;
      const key = field === 'characterStates' ? 'characterKey' : 'propName';
      const value =
        field === 'characterStates'
          ? series.characters?.current.content.characters.find(
              (c) => c.name === input.subject || c.characterKey === input.subject,
            )?.characterKey
          : input.subject;
      const rows = currentFields?.[field] as Record<string, unknown>[] | undefined;
      if (!value || !rows?.some((row) => row[key] === value))
        throw new ProjectAgentToolError(
          'NOT_FOUND',
          '本场没有该主体的既有状态；请核对名称。新增主体状态需要完整复核本场。',
        );
      selectedSubject = { field, key, value };
      const rowSchema =
        field === 'characterStates'
          ? productionSceneStateFieldsSchema.shape.characterStates.element.extend({
              characterKey: z.literal(value),
            })
          : productionSceneStateFieldsSchema.shape.propStates.element.extend({
              propName: z.literal(value),
            });
      outputSchema = z
        .object({ ...outputSchema.shape, [field]: z.array(rowSchema).length(1) })
        .strict();
    } else if (input.subject) {
      throw new ProjectAgentToolError(
        'SCOPE_REQUIRED',
        'subject 只用于本场人物或道具状态的局部修改。',
      );
    }
    const merge = (output: Record<string, unknown>) => {
      const merged = { ...currentFields, ...output };
      if (selectedSubject) {
        const { field, key, value } = selectedSubject;
        const rows = currentFields![field] as Record<string, unknown>[];
        const replacement = (output[field] as Record<string, unknown>[])[0]!;
        merged[field] = rows.map((row) => (row[key] === value ? replacement : row));
      }
      const fields = base.parse(merged);
      if (input.kind === 'scene_state') {
        const state = productionSceneStateFieldsSchema.parse({ ...fields, ...identity });
        const knownCharacters = new Set(production.characters.map((c) => c.characterKey));
        const knownProps = new Set(document?.current.content.props.map((p) => p.propName));
        const characterKeys = state.characterStates.map((c) => c.characterKey);
        const propNames = state.propStates.map((p) => p.propName);
        const holders = state.propStates
          .flatMap((p) => [p.entryHolderCharacterKey, p.exitHolderCharacterKey])
          .filter((key) => key !== null);
        if (
          [...characterKeys, ...holders].some((key) => !knownCharacters.has(key)) ||
          propNames.some((key) => !knownProps.has(key))
        )
          throw new ProjectAgentToolError(
            'VALIDATION_ERROR',
            '本场状态引用了未知正式人物或道具，未保存。',
          );
        if (
          new Set(characterKeys).size !== characterKeys.length ||
          new Set(propNames).size !== propNames.length
        )
          throw new ProjectAgentToolError(
            'VALIDATION_ERROR',
            '本场同一主体不能有重复状态，未保存。',
          );
      }
      return fields;
    };
    const relevantText = JSON.stringify(relevant);
    const story = series.story?.current.content;
    const context = {
      project: series.project,
      story: story
        ? { logline: story.logline, world: story.world, themeDirection: story.themeDirection }
        : null,
      characters:
        series.characters?.current.content.characters.filter(
          (c) => relevantText.includes(c.characterKey) || relevantText.includes(c.name),
        ) ?? [],
      relatedScenes: relevant,
      relatedDesigns:
        input.kind === 'scene_state'
          ? {
              locations: document?.current.content.locations.filter((l) =>
                relevant.some((s) => s.scene.location === l.locationName),
              ),
              props: document?.current.content.props,
              sceneStates: document?.current.content.sceneStates.filter((state) =>
                relevant.some(
                  (s) =>
                    s.episodeNumber === state.episodeNumber && s.scene.sceneKey === state.sceneKey,
                ),
              ),
            }
          : undefined,
      target: {
        kind: input.kind,
        ...identity,
        current: currentFields ?? null,
        editableFields: input.fields ?? fieldNames,
        editableSubject: selectedSubject ?? null,
      },
    };
    return {
      production,
      series,
      base,
      identity,
      currentFields,
      outputSchema,
      merge,
      context,
      sourceKey: creationFingerprint({
        context,
        sources: writingSourceVersions(series),
        productionVersion: document?.current.versionId ?? null,
      }),
    };
  }

  async develop(task: InternalCreationTask, input: Input) {
    const loaded = await this.load(task, input);
    return this.runner.run(task, {
      kind: 'production_design.develop',
      scope: {
        kind: input.kind,
        ...loaded.identity,
        fields: input.fields ?? null,
        subject: input.subject ?? null,
      },
      context: loaded.context,
      sourceKey: loaded.sourceKey,
      readSourceKey: async () => (await this.load(task, input, false)).sourceKey,
      schema: loaded.outputSchema,
      review: {
        ...CREATION_GROUNDING_REVIEW,
        policy: 'production-facts-and-continuity-v1',
        systemPrompt: `${CREATION_GROUNDING_REVIEW.systemPrompt} 制作设计允许按用户要求明确美术、材质、布局等设计选择，这些不等同新增剧情事实；检查与正式剧情动作的兼容性。候选为局部字段时结合 target.current 检查，未提交字段由宿主保留。`,
      },
      systemPrompt:
        '你是影视制作设计师，依据当前用户原话与正式剧本建立可复用的中文文字设计。只修改 target 指定对象与 editableFields；存在 editableSubject 时数组只提交该主体的一条记录，其他主体由宿主保留。地点描述固定建筑、空间、出入口和视线，核对所有相关场景的进出动作；道具保留正式外形、标记、功能和状态，未交代的尺寸/来历不得编为既定事实。可以按用户要求补充制作层面的设计选择，但不能改故事事件、人物身份、台词或结局。单场状态严格区分整场第一个动作之前与全部动作结束之后，按正文先后引用完整道具变化链，并核对相邻场，不能提前执行下一场动作。人物键和道具名必须来自正式资料，不重复添加同一主体；不明确的衔接写入 unresolvedFacts。不得因为更新来源而把旧错误状态原样复制，不改其他场、地点或道具。没有生成或采用任何图片视频。',
      validate: (output) => {
        loaded.merge(output);
      },
      canReuse: async (receipt) =>
        receipt.versionId === loaded.production.document?.current.versionId,
      save: async (output, runId) => {
        const fields = loaded.merge(output);
        const result = await this.sources.save({
          ...fields,
          ...loaded.identity,
          kind: input.kind,
          projectId: task.projectId,
          expectedCurrentVersionId: loaded.production.document?.current.versionId ?? null,
          expectedSourceVersions: writingSourceVersions(loaded.series),
          idempotencyKey: runId,
          modelId: task.selection.modelId,
          providerId: task.selection.provider,
          skillName: 'scene-production',
          skillVersion: '3',
          changeSummary: '按用户要求完成指定制作设计',
        } as ProductionDesignWriteInput);
        return {
          status: 'saved',
          kind: input.kind,
          target: loaded.identity,
          versionId: result.document.current.versionId,
          version: result.document.current.versionNumber,
          changed: result.changed,
          preview: output,
          changes: Object.entries(fields)
            .filter(
              ([field, value]) =>
                creationFingerprint(value) !==
                creationFingerprint(loaded.currentFields?.[field] ?? null),
            )
            .map(([field, after]) => ({
              field,
              before: loaded.currentFields?.[field] ?? null,
              after,
            })),
          reportingInstruction:
            '只根据 changes 的真实前后内容简短汇报；不能声称删除其他字段的内容。',
          mediaGenerated: false,
        };
      },
    });
  }
}

export function createProjectInternalProductionDesignService(
  kernel: KernelClient,
  runner: InternalCreationTaskService,
) {
  return new ProjectInternalProductionDesignService(runner, {
    production: (task) =>
      new ProjectProductionDesignToolService(kernel, task.projectId, task.selection).getContext(),
    series: (task) =>
      new ProjectCreativeDocumentToolService(
        kernel,
        task.projectId,
        task.selection,
      ).readSeriesContext(),
    save: async (input) => {
      const response = creativeDocumentWriteProductionDesignResponseSchema.parse(
        await kernel.request(
          createCreativeDocumentWriteProductionDesignRequest(randomUUID(), input),
        ),
      );
      if (!response.ok)
        throw new ProjectAgentToolError(response.error.code, response.error.message);
      return response.result;
    },
  });
}
