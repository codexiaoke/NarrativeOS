import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  storyDocumentContentSchema,
  mainAgentCharacterDesignContentSchema,
  mainAgentStorylineDesignContentSchema,
  mainAgentScreenplayEpisodeDraftSchema,
  mainAgentScreenplayElementSchema,
  MAX_SCREENPLAY_SCENE_ELEMENTS,
  estimateScreenplayDuration,
} from '@narrativeos/contracts';
import { DEFAULT_DIALOGUE_INTENT, parseSceneText } from './screenplay-scene-text';
import { ProjectAgentToolError } from './project-agent-query-service';

type Data = Record<string, unknown>;
export type DraftDomain = 'story' | 'cast' | 'storyline' | 'screenplay';
type Shape = Record<string, z.ZodType>;
const key = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);
const position = z
  .number()
  .int()
  .min(1)
  .max(1000)
  .describe('从 1 开始的位置；新增只能追加到当前长度加一，修改使用已有位置。');
const draftId = z.uuid().describe('begin_draft 返回的草稿标识。');
const episodeNumber = z.number().int().min(1).max(1000);
const roots = {
  story: storyDocumentContentSchema,
  cast: mainAgentCharacterDesignContentSchema,
  storyline: mainAgentStorylineDesignContentSchema,
  screenplay: mainAgentScreenplayEpisodeDraftSchema,
};

interface Selector {
  path: string[];
  field: string;
  key?: string;
}
interface Section {
  name: string;
  label: string;
  schema: z.ZodObject;
  selectors: Selector[];
  fixed?: Data;
}
const section = (
  name: string,
  label: string,
  schema: z.ZodObject,
  selectors: Selector[],
  fixed?: Data,
): Section => ({ name, label, schema, selectors, ...(fixed ? { fixed } : {}) });
const select = (path: string, field: string, key?: string): Selector => ({
  path: path.split('.'),
  field,
  ...(key ? { key } : {}),
});
const story = roots.story.shape;
const cast = roots.cast.shape;
const event = roots.storyline.shape.events.element;
const scene = roots.screenplay.shape.scenes.element;
const castCharacter = select('characters', 'characterKey', 'characterKey');
const castRelationship = select('relationships', 'relationshipKey', 'relationshipKey');
const storylineEvent = select('events', 'eventKey', 'eventKey');
const screenplayScene = select('scenes', 'sceneKey', 'sceneKey');
const sections: Record<DraftDomain, Section[]> = {
  story: [
    section('set_fields', '故事核心、世界、梗概与结局', roots.story, []),
    section('set_episode', '逐集故事大纲', story.completeStory.shape.episodes.element, [
      select('completeStory.episodes', 'episodeNumber', 'episodeNumber'),
    ]),
    section('set_season', '分季蓝图', story.completeStory.shape.seasons.unwrap().element, [
      select('completeStory.seasons', 'seasonNumber', 'seasonNumber'),
    ]),
    section(
      'set_cause',
      '一条因果链',
      story.completeStory.shape.causalSpine.shape.causalChain.element,
      [select('completeStory.causalSpine.causalChain', 'position')],
    ),
    section(
      'set_payoff',
      '一条伏笔与回收',
      story.completeStory.shape.causalSpine.shape.setupPayoffs.element,
      [select('completeStory.causalSpine.setupPayoffs', 'position')],
    ),
  ],
  cast: [
    section('set_fields', '人物设计总纲', roots.cast, []),
    section('set_character', '人物档案与稳定外貌', cast.characters.element, [castCharacter]),
    section('set_state', '人物单集状态', cast.characters.element.shape.episodeStates.element, [
      castCharacter,
      select('episodeStates', 'episodeNumber', 'episodeNumber'),
    ]),
    section('set_relationship', '人物关系', cast.relationships.element, [castRelationship]),
    section('set_change', '关系的单集变化', cast.relationships.element.shape.changes.element, [
      castRelationship,
      select('changes', 'episodeNumber', 'episodeNumber'),
    ]),
  ],
  storyline: [
    section('set_fields', '故事线总纲', roots.storyline, []),
    section('set_event', '事件行动、因果和观众新知', event, [storylineEvent]),
    section('set_participant', '事件参与人物与作用', event.shape.participants.element, [
      storylineEvent,
      select('participants', 'characterKey', 'characterKey'),
    ]),
    section('set_state_change', '事件的一种状态变化', event.shape.stateChanges.element, [
      storylineEvent,
      select('stateChanges', 'kind', 'kind'),
    ]),
    section(
      'set_knowledge',
      '一位人物在事件中学到或放弃的信息',
      event.shape.knowledgeChange.shape.characterUpdates.element,
      [storylineEvent, select('knowledgeChange.characterUpdates', 'characterKey', 'characterKey')],
    ),
    section(
      'set_withheld',
      '一条尚未向指定人物披露的信息',
      event.shape.knowledgeChange.shape.withheld.element,
      [storylineEvent, select('knowledgeChange.withheld', 'position')],
    ),
  ],
  screenplay: [
    section('set_scene', '场景标题、地点、状态和事件关联', scene, [screenplayScene]),
    ...mainAgentScreenplayElementSchema.options.map((schema) =>
      section(
        `set_${schema.shape.kind.value}`,
        schema.shape.kind.value === 'action'
          ? '一个可见动作段'
          : schema.shape.kind.value === 'dialogue'
            ? '一句可表演对白'
            : '一个表演节拍',
        schema,
        [screenplayScene, select('elements', 'position')],
        { kind: schema.shape.kind.value },
      ),
    ),
  ],
};

function unwrap(schema: z.ZodType): z.ZodType {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodDefault ||
    schema instanceof z.ZodNullable
  )
    return unwrap(schema.unwrap() as z.ZodType);
  return schema;
}
function optionalPatchField(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodDefault)
    return optionalPatchField(schema.unwrap() as z.ZodType);
  if (schema instanceof z.ZodNullable)
    return optionalPatchField(schema.unwrap() as z.ZodType)
      .nullable()
      .optional();
  return schema.optional();
}

/** Arrays of records get their own domain operation. Only scalar leaves and primitive lists survive. */
function flatFields(
  schema: z.ZodObject,
  path: string[] = [],
): { shape: Shape; paths: Record<string, string[]> } {
  const shape: Shape = {};
  const paths: Record<string, string[]> = {};
  for (const [name, field] of Object.entries(schema.shape) as [string, z.ZodType][]) {
    const child = unwrap(field);
    const childPath = [...path, name];
    if (child instanceof z.ZodObject) {
      const nested = flatFields(child, childPath);
      Object.assign(shape, nested.shape);
      Object.assign(paths, nested.paths);
    } else if (
      !(child instanceof z.ZodArray) ||
      (!(unwrap(child.element as z.ZodType) instanceof z.ZodObject) &&
        !(unwrap(child.element as z.ZodType) instanceof z.ZodDiscriminatedUnion))
    ) {
      const flatName = childPath
        .map((part, index) => (index === 0 ? part : part[0]!.toUpperCase() + part.slice(1)))
        .join('');
      if (shape[flatName]) throw new Error(`Duplicate flat field: ${flatName}`);
      shape[flatName] = optionalPatchField(field).describe(
        field.description ?? childPath.join(' / '),
      );
      paths[flatName] = childPath;
    }
  }
  return { shape, paths };
}

function setAt(data: Data, path: string[], value: unknown) {
  let parent = data;
  for (const part of path.slice(0, -1)) {
    if (!parent[part] || typeof parent[part] !== 'object' || Array.isArray(parent[part]))
      parent[part] = {};
    parent = parent[part] as Data;
  }
  parent[path.at(-1)!] = value;
}
function initializeCollections(data: Data, schema: z.ZodObject) {
  for (const [name, field] of Object.entries(schema.shape) as [string, z.ZodType][]) {
    if (
      field instanceof z.ZodOptional ||
      field instanceof z.ZodNullable ||
      field instanceof z.ZodDefault
    )
      continue;
    const child = unwrap(field);
    if (
      child instanceof z.ZodArray &&
      (unwrap(child.element as z.ZodType) instanceof z.ZodObject ||
        unwrap(child.element as z.ZodType) instanceof z.ZodDiscriminatedUnion)
    )
      data[name] ??= [];
    if (child instanceof z.ZodObject) {
      data[name] ??= {};
      initializeCollections(data[name] as Data, child);
    }
  }
}
function arrayAt(data: Data, path: string[]): Data[] {
  let parent = data;
  for (const part of path.slice(0, -1)) {
    if (!parent[part] || typeof parent[part] !== 'object') parent[part] = {};
    parent = parent[part] as Data;
  }
  const last = path.at(-1)!;
  if (parent[last] === undefined) parent[last] = [];
  if (!Array.isArray(parent[last])) throw new Error('Invalid draft collection');
  return parent[last] as Data[];
}
function target(data: Data, selectors: Selector[], input: Data, create: boolean): Data {
  let current = data;
  selectors.forEach((selector, index) => {
    const array = arrayAt(current, selector.path);
    const last = index === selectors.length - 1;
    let offset = selector.key
      ? array.findIndex((item) => item[selector.key!] === input[selector.field])
      : Number(input[selector.field]) - 1;
    if (offset < 0 && selector.key && create && last) offset = array.length;
    if (offset < 0 || offset > array.length || (offset === array.length && (!create || !last)))
      throw new ProjectAgentToolError(
        'DRAFT_TARGET_NOT_FOUND',
        `找不到 ${selector.field}=${String(input[selector.field])}，请先填写上级条目或核对位置。`,
      );
    if (offset === array.length)
      array.push(selector.key ? { [selector.key]: input[selector.field] } : {});
    current = array[offset]!;
  });
  return current;
}

function checkSceneElementCount(sceneKey: unknown, count: number) {
  if (count > MAX_SCREENPLAY_SCENE_ELEMENTS)
    throw new ProjectAgentToolError(
      'DRAFT_SCENE_TOO_LARGE',
      `场景 ${String(sceneKey)} 本次写入将达到 ${count} 段，超过每场 ${MAX_SCREENPLAY_SCENE_ELEMENTS} 段上限。请精简已有段落，或按情节变化拆成多个场景；本次编辑未写入，原草稿保留。`,
    );
}

export interface DocumentDraft {
  id: string;
  domain: DraftDomain;
  content: Data;
  base: unknown;
  changeKey: string;
  instruction: string;
  request: Data;
  revision: number;
  touchedAt: number;
  busy: boolean;
  result?: Data;
}

/** Session-owned working copies; formal data is only changed by commit. */
export class DocumentDraftStore {
  readonly drafts = new Map<string, DocumentDraft>();
  #file: string | undefined;
  #loaded = false;
  #pending: Promise<void> = Promise.resolve();
  constructor(file?: string) {
    this.#file = file;
  }

  /** Serialize a session's commands and acknowledge only after its snapshot is durable. */
  transaction<T>(operation: () => T | Promise<T>): Promise<T> {
    const pending = this.#pending.then(async () => {
      await this.#load();
      const previous = structuredClone([...this.drafts]);
      try {
        const result = await operation();
        await this.#persist();
        return result;
      } catch (error) {
        this.drafts.clear();
        for (const [key, draft] of previous) this.drafts.set(key, draft);
        throw error;
      }
    });
    this.#pending = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  }
  async relocate(file: string | undefined) {
    if (!file || file === this.#file) return;
    await this.transaction(() => {
      this.#file = file;
    });
  }
  flush() {
    return this.#pending;
  }
  async #load() {
    if (this.#loaded || !this.#file) return;
    try {
      const envelope = z
        .object({
          version: z.literal(1),
          drafts: z
            .array(
              z
                .object({
                  id: z.uuid(),
                  domain: z.enum(['story', 'cast', 'storyline', 'screenplay']),
                  content: z.record(z.string(), z.unknown()),
                  base: z.unknown(),
                  changeKey: z.string(),
                  instruction: z.string(),
                  request: z.record(z.string(), z.unknown()),
                  revision: z.number().int().nonnegative(),
                  touchedAt: z.number(),
                  busy: z.boolean(),
                  result: z.record(z.string(), z.unknown()).optional(),
                })
                .strict(),
            )
            .max(12),
        })
        .strict()
        .parse(JSON.parse(await readFile(this.#file, 'utf8')));
      for (const draft of envelope.drafts)
        this.drafts.set(draft.id, { ...draft, busy: false } as DocumentDraft);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw new ProjectAgentToolError(
          'DRAFT_STORAGE_UNREADABLE',
          '无法读取已保存的工作草稿，原文件已保留。请检查磁盘状态后重试。',
        );
    }
    this.#loaded = true;
  }
  async #persist() {
    if (!this.#file) return;
    await mkdir(dirname(this.#file), { recursive: true, mode: 0o700 });
    const temporary = `${this.#file}.${randomUUID()}.tmp`;
    try {
      await writeFile(
        temporary,
        JSON.stringify({ version: 1, drafts: [...this.drafts.values()] }),
        { flag: 'wx', mode: 0o600 },
      );
      await rename(temporary, this.#file);
    } finally {
      await unlink(temporary).catch((error) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      });
    }
  }
  begin(domain: DraftDomain, content: Data, base: unknown, input: Data) {
    const previous = [...this.drafts.values()].find(
      (draft) => draft.domain === domain && draft.changeKey === input.changeKey,
    );
    if (previous) {
      if (JSON.stringify(previous.request) !== JSON.stringify(input))
        throw new ProjectAgentToolError(
          'DRAFT_CHANGE_KEY_CONFLICT',
          '同一 changeKey 已用于另一项修改，请给新操作使用新键。',
        );
      return previous;
    }
    if (this.drafts.size >= 12) {
      const completed = [...this.drafts.values()]
        .filter((draft) => draft.result && !draft.busy)
        .sort((a, b) => a.touchedAt - b.touchedAt)[0];
      if (completed) this.drafts.delete(completed.id);
    }
    if (this.drafts.size >= 12)
      throw new ProjectAgentToolError(
        'DRAFT_LIMIT',
        '本会话草稿已达到上限，请先完成或丢弃旧草稿。',
      );
    const draft: DocumentDraft = {
      id: randomUUID(),
      domain,
      content: structuredClone(content),
      base: structuredClone(base),
      request: structuredClone(input),
      changeKey: String(input.changeKey),
      instruction: String(input.instruction),
      revision: 0,
      touchedAt: Date.now(),
      busy: false,
    };
    initializeCollections(draft.content, roots[domain]);
    this.drafts.set(draft.id, draft);
    return draft;
  }
  get(id: unknown, domain: DraftDomain, editing = false): DocumentDraft {
    const draft = this.drafts.get(String(id));
    if (!draft || draft.domain !== domain)
      throw new ProjectAgentToolError(
        'DRAFT_NOT_FOUND',
        '本会话中找不到该草稿；请先列出当前草稿，或读取正式版本后开始新草稿。',
      );
    if (editing && (draft.busy || draft.result))
      throw new ProjectAgentToolError(
        'DRAFT_CLOSED',
        '该草稿正在提交或已经提交；修改正式版本请开始新的草稿。',
      );
    draft.touchedAt = Date.now();
    return draft;
  }
}

export interface DraftTool {
  name: string;
  description: string;
  schema: z.ZodObject;
  domain: DraftDomain;
  action: 'begin' | 'read' | 'discard' | 'edit' | 'commit';
  edit?: (content: Data, input: Data, draft: DocumentDraft) => void;
}
const commonBegin = {
  changeKey: key.describe('本次修改的稳定英文短键；失败重试沿用，同一键不会重复创建草稿。'),
  instruction: z.string().trim().min(1).max(4000).describe('用户授权的本次创作目标。'),
};
export const FLAT_DOCUMENT_TOOLS: DraftTool[] = Object.entries(sections).flatMap(
  ([domainValue, domainSections]) => {
    const domain = domainValue as DraftDomain;
    const lifecycle = (
      action: 'begin' | 'read' | 'discard' | 'commit',
      shape: Shape,
      description: string,
    ): DraftTool => ({
      name: `${domain}.${action}_draft`,
      domain,
      action,
      schema: z.object(shape).strict(),
      description,
    });
    return [
      lifecycle(
        'begin',
        {
          ...commonBegin,
          ...(domain === 'screenplay' ? { episodeNumber } : {}),
          ...(domain === 'storyline'
            ? { episodeNumbers: z.array(episodeNumber).min(1).max(8) }
            : {}),
        },
        '开始本次工作草稿，自动复制目标正式内容和版本标识，保留未修改字段。尚未保存正式版本。只填写字段工具，最后必须 commit_draft。' +
          (domain === 'screenplay'
            ? '尚未读取目标集时，自动加载并返回 writingContext（正式故事、人物、事件与可用信息）；先阅读这份上下文再写正文，无需预先调用 get_context。'
            : '调用领域上下文工具后使用。') +
          (domain === 'screenplay'
            ? '同一轮同一集已有未提交草稿时继续原稿，即使 changeKey 不同也不丢失已写内容；确实从正式底稿重新开始时先 discard_draft。'
            : ''),
      ),
      lifecycle(
        'read',
        { draftId: draftId.optional() },
        '查看本会话该领域草稿。省略 draftId 列出草稿；工作草稿会保存到本机并可在重启后继续，返回内容仅作参考，不能把整份对象传回工具。提交时仍核对原正式版本，版本冲突不可覆盖。',
      ),
      lifecycle('discard', { draftId }, '丢弃一个工作草稿，不修改正式版本。'),
      ...(domain === 'screenplay'
        ? [
            {
              name: 'screenplay.write_scene',
              domain,
              action: 'edit' as const,
              description:
                '一次写入或替换一场完整文学剧本。首次写作、扩写整场优先使用，逐句工具只用于局部精修。body 是按空行分段的可读剧本文字：动作直接写；对白使用「对白 人物名（表演提示）：台词」；反应或停顿使用「表演：人物的具体反应」。人物名必须来自正式人物。保留动作与对白顺序，写出目标、阻力、行动、反作用和转折，不能只写摘要。不会修改其他场景。内部对象由程序解析，禁止 JSON。',
              schema: z
                .object({
                  draftId,
                  sceneKey: key,
                  heading: z
                    .string()
                    .min(1)
                    .max(200)
                    .describe('完整场景标题，例如：内景 钟表铺 夜'),
                  interiorExterior: z.enum(['exterior', 'interior', 'mixed']),
                  location: z.string().min(1).max(160),
                  timeOfDay: z.string().min(1).max(80),
                  summary: z.string().min(1).max(2000).describe('本场实际发生的核心变化'),
                  entryText: z.string().max(4000),
                  exitText: z.string().max(4000),
                  storylineEventKeys: z.array(key).min(1).max(12),
                  body: z
                    .string()
                    .trim()
                    .min(1)
                    .max(24000)
                    .describe(
                      `完整可表演正文，段落之间空一行。对白段写「对白 正式人物名（表演提示）：台词」，动作直接写，停顿与反应写「表演：具体反应」。只能让正式人物说话。对白、动作和表演交替推进；一场最多${MAX_SCREENPLAY_SCENE_ELEMENTS}段，不要用场景概述代替剧本。`,
                    ),
                })
                .strict(),
              edit: (content: Data, input: Data, draft: DocumentDraft) => {
                const base = draft.base as {
                  characters?: { characterKey: string; name: string }[];
                };
                const { body, ...fields } = input;
                delete fields.draftId;
                const elements = parseSceneText(String(body), base.characters ?? []);
                checkSceneElementCount(input.sceneKey, elements.length);
                const parsed = scene.parse({
                  ...fields,
                  elements,
                });
                const scenes = content.scenes as Data[];
                const index = scenes.findIndex((item) => item.sceneKey === input.sceneKey);
                if (index < 0) scenes.push(parsed);
                else scenes[index] = { ...scenes[index], ...parsed };
              },
            },
          ]
        : []),
      ...domainSections.flatMap((part): DraftTool[] => {
        const fields = flatFields(part.schema);
        const selectors: Shape = {};
        for (const selector of part.selectors) {
          selectors[selector.field] =
            selector.field === 'position'
              ? position
              : selector.field.endsWith('Number')
                ? episodeNumber
                : selector.field === 'kind'
                  ? event.shape.stateChanges.element.shape.kind
                  : key;
        }
        const shape: Shape = { ...fields.shape, ...selectors, draftId };
        if (part.fixed) {
          shape.position = position.optional();
          shape.currentText = z
            .string()
            .min(1)
            .max(8000)
            .optional()
            .describe(
              '修改已有元素时逐字复制原文，程序优先定位唯一匹配，不需要数序号。相同原文出现多次时才使用 position 消歧。新增元素使用 position。',
            );
        }
        for (const field of Object.keys(part.fixed ?? {})) delete shape[field];
        const edit: DraftTool = {
          name: `${domain}.${part.name}`,
          domain,
          action: 'edit',
          schema: z.object(shape).strict(),
          description:
            `在草稿中填写${part.label}。只传声明的顶层字段及基本类型列表；省略字段保留原值，允许的空列表明确清空。尚未保存正式版本，完成所有条目后调用 ${domain}.commit_draft。` +
            (part.fixed
              ? `每场最多 ${MAX_SCREENPLAY_SCENE_ELEMENTS} 段；达到上限后只能修改已有段落或拆场。`
              : '') +
            (part.fixed?.kind === 'dialogue'
              ? `新增对白未指定 deliveryIntent 或 emotionalIntent 时默认「${DEFAULT_DIALOGUE_INTENT}」，修改已有对白时省略这些字段保持原值。`
              : ''),
          edit: (content, input) => {
            let located = input;
            if (part.fixed) {
              const current = target(content, [screenplayScene], input, false);
              const elements = arrayAt(current, ['elements']);
              const kind = part.fixed.kind;
              const candidates = elements
                .map((element, index) => ({ element, position: index + 1 }))
                .filter(({ element }) => element.kind === kind);
              if (typeof input.currentText === 'string') {
                const textMatches = candidates.filter(
                  ({ element }) => (element.text ?? element.note) === input.currentText,
                );
                const matching =
                  textMatches.length === 1
                    ? textMatches
                    : textMatches.filter(({ position }) => position === input.position);
                if (matching.length !== 1)
                  throw new ProjectAgentToolError(
                    'DRAFT_TARGET_NOT_FOUND',
                    `原文没有对应唯一的 ${kind} 元素，请从以下位置核对原文：${JSON.stringify(candidates.map(({ element, position }) => ({ position, currentText: element.text ?? element.note })))}`,
                  );
                located = { ...input, position: matching[0]!.position };
              } else if (input.position === undefined) {
                throw new ProjectAgentToolError(
                  'DRAFT_TARGET_REQUIRED',
                  '修改请提供 currentText 原文；新增请提供 position。',
                );
              }
              const existing = elements[Number(located.position) - 1];
              if (Number(located.position) === elements.length + 1)
                checkSceneElementCount(input.sceneKey, elements.length + 1);
              if (existing && existing.kind !== kind)
                throw new ProjectAgentToolError(
                  'DRAFT_ELEMENT_KIND_MISMATCH',
                  `不能用另一种元素工具覆盖当前位置。position=${located.position} 实际是 ${existing.kind}；本场 ${kind} 的准确位置与原文：${JSON.stringify(candidates.map(({ element, position }) => ({ position, currentText: element.text ?? element.note })))}`,
                );
            }
            const record = target(content, part.selectors, located, true);
            initializeCollections(record, part.schema);
            if (part.fixed && record.kind !== undefined && record.kind !== part.fixed.kind)
              throw new ProjectAgentToolError(
                'DRAFT_ELEMENT_KIND_MISMATCH',
                '不能用另一种元素工具覆盖当前元素，请使用对应的动作、对白或表演工具。',
              );
            Object.assign(record, part.fixed);
            for (const [field, path] of Object.entries(fields.paths))
              if (input[field] !== undefined) setAt(record, path, input[field]);
            if (part.fixed?.kind === 'dialogue') {
              record.deliveryIntent ??= DEFAULT_DIALOGUE_INTENT;
              record.emotionalIntent ??= DEFAULT_DIALOGUE_INTENT;
            }
          },
        };
        if (part.selectors.length === 0 || part.fixed) return [edit];
        return [
          edit,
          {
            name: `${domain}.${part.name.replace('set_', 'remove_')}`,
            domain,
            action: 'edit',
            schema: z.object({ draftId, ...selectors }).strict(),
            description: `从草稿删除指定${part.label}。仅用于用户授权的删除或重构，正式内容在最终提交前保持不变。`,
            edit: (content, input) => {
              const parent = target(content, part.selectors.slice(0, -1), input, false);
              const last = part.selectors.at(-1)!;
              const array = arrayAt(parent, last.path);
              const index = last.key
                ? array.findIndex((item) => item[last.key!] === input[last.field])
                : Number(input[last.field]) - 1;
              if (index < 0 || index >= array.length)
                throw new ProjectAgentToolError('DRAFT_TARGET_NOT_FOUND', '要删除的条目不存在。');
              array.splice(index, 1);
            },
          },
        ];
      }),
      ...(domain === 'screenplay'
        ? [
            {
              name: 'screenplay.remove_element',
              domain,
              action: 'edit' as const,
              schema: z.object({ draftId, sceneKey: key, position }).strict(),
              description: '删除草稿场景中的一个元素，后续元素位置前移；正式版本在最终提交前不变。',
              edit: (content: Data, input: Data) => {
                const current = target(content, [screenplayScene], input, false);
                const elements = arrayAt(current, ['elements']);
                const index = Number(input.position) - 1;
                if (index >= elements.length)
                  throw new ProjectAgentToolError('DRAFT_TARGET_NOT_FOUND', '元素位置不存在。');
                elements.splice(index, 1);
              },
            },
          ]
        : []),
      ...(domain === 'screenplay'
        ? ['scene', 'element'].map((kind): DraftTool => ({
            name: `screenplay.move_${kind}`,
            domain,
            action: 'edit',
            schema: z
              .object({
                draftId,
                sceneKey: key,
                ...(kind === 'element' ? { position } : {}),
                toPosition: position,
              })
              .strict(),
            description: `把草稿中的${kind === 'scene' ? '场景' : '元素'}移动到指定位置，保留其内容；位置以最近的 read_draft 返回为准。`,
            edit: (content, input) => {
              const items =
                kind === 'scene'
                  ? arrayAt(content, ['scenes'])
                  : arrayAt(target(content, [screenplayScene], input, false), ['elements']);
              const from =
                kind === 'scene'
                  ? items.findIndex((item) => item.sceneKey === input.sceneKey)
                  : Number(input.position) - 1;
              const to = Number(input.toPosition) - 1;
              if (from < 0 || from >= items.length || to < 0 || to >= items.length)
                throw new ProjectAgentToolError('DRAFT_TARGET_NOT_FOUND', '移动位置不存在。');
              items.splice(to, 0, items.splice(from, 1)[0]!);
            },
          }))
        : []),
      lifecycle(
        'commit',
        { draftId },
        '校验并原子保存这份工作草稿为正式版本。只传 draftId，由程序组装全部对象和版本参数。失败时修正草稿字段后重试；成功后同一草稿重复提交只返回原结果，不生成重复版本。',
      ),
    ];
  },
);

export function editDocumentDraft(store: DocumentDraftStore, tool: DraftTool, input: Data) {
  const draft = store.get(input.draftId, tool.domain, true);
  const next = structuredClone(draft.content);
  tool.edit!(next, input, draft);
  if (isDeepStrictEqual(next, draft.content))
    return {
      ...draftReceipt(draft),
      changed: false,
      message: '本次编辑与草稿现有内容相同，正文和修订号均未改变。',
      nextRequiredAction:
        '先核对本次需要解决的问题，再提交实际不同的内容。重复提交相同文字不会完成扩写或修复，也无需为此重新保存或评审。',
    };
  draft.content = next;
  draft.revision++;
  return { ...draftReceipt(draft), changed: true };
}
export function draftReceipt(draft: DocumentDraft) {
  const duration =
    draft.domain === 'screenplay'
      ? estimateScreenplayDuration({
          scenes: ((draft.content.scenes ?? []) as Data[]).map((scene) => ({
            elements: ((scene.elements ?? []) as Data[]).flatMap((element) => {
              const parsed = mainAgentScreenplayElementSchema.safeParse(element);
              return parsed.success ? [parsed.data] : [];
            }),
          })),
        })
      : undefined;
  const base = draft.base as { targetDurationSeconds?: number; requiredEventKeys?: string[] };
  const target = base.targetDurationSeconds;
  const representedEvents = new Set(
    ((draft.content.scenes ?? []) as Data[])
      .filter((scene) => Array.isArray(scene.elements) && scene.elements.length > 0)
      .flatMap((scene) => (scene.storylineEventKeys ?? []) as string[]),
  );
  const remainingEventKeys = base.requiredEventKeys?.filter((key) => !representedEvents.has(key));
  const durationStatus =
    duration === undefined || target === undefined
      ? undefined
      : duration * 100 < target * 85
        ? 'below_target'
        : duration * 100 > target * 115
          ? 'above_target'
          : 'in_range';
  const nextAction = remainingEventKeys?.length
    ? `尚有 ${remainingEventKeys.length} 个正式事件未写：${remainingEventKeys.join('、')}。继续用 screenplay.write_scene 完成后续场景，按全片目标分配篇幅；当前时长缺口属于整篇未完成草稿，不要把缺口全部填进刚写的场景。完成全部事件后再统筹时长并提交。`
    : durationStatus === 'below_target'
      ? `当前全篇估时 ${duration} 秒，目标 ${target} 秒，还差约 ${target! - duration!} 秒。先确保完整情节和结局已经写出，再统筹各场的完整缺口，用 screenplay.write_scene 扩写有行动、阻力和反作用的整场戏；不要逐句试探或灌水。完成后调用 screenplay.commit_draft。`
      : durationStatus === 'above_target'
        ? `当前估时 ${duration} 秒，目标 ${target} 秒，超出约 ${duration! - target!} 秒。合并重复行动与说明对白，保留关键因果，再调用 screenplay.commit_draft。`
        : durationStatus === 'in_range'
          ? `当前估时 ${duration} 秒，已在目标 ${target} 秒的合理范围内。完整情节和结局已写出后，现在调用 screenplay.commit_draft 保存，再调用 screenplay.check_quality 审读实际正文。无需为凑整时长追加同义对白。`
          : `继续填写缺少的条目，最后调用 ${draft.domain}.commit_draft。草稿不是正式版本。`;
  return {
    draftId: draft.id,
    changeKey: draft.changeKey,
    instruction: draft.instruction,
    draftRevision: draft.revision,
    status: draft.result ? 'committed' : 'draft',
    formalSaved: Boolean(draft.result),
    ...(draft.domain === 'screenplay'
      ? {
          estimatedDurationSeconds: duration,
          durationEstimateScope: 'entire_draft',
          targetDurationSeconds: target,
          durationStatus,
          ...(remainingEventKeys ? { remainingEventKeys } : {}),
          remainingDurationSeconds:
            duration === undefined || target === undefined
              ? undefined
              : durationStatus === 'below_target'
                ? target - duration
                : 0,
        }
      : {}),
    ...(draft.result
      ? {}
      : {
          nextRequiredAction: nextAction,
        }),
  };
}
export function draftPositions(draft: DocumentDraft) {
  if (draft.domain !== 'screenplay') return {};
  const scenes = (draft.content.scenes ?? []) as Data[];
  return {
    scenePositions: scenes.map((scene, index) => ({
      sceneKey: scene.sceneKey,
      position: index + 1,
      heading: scene.heading,
      storylineEventKeys: scene.storylineEventKeys,
    })),
    elementPositions: scenes.flatMap((scene) =>
      ((scene.elements ?? []) as Data[]).map((element, index) => ({
        sceneKey: scene.sceneKey,
        position: index + 1,
        kind: element.kind,
        currentText: element.text ?? element.note,
      })),
    ),
  };
}
export function validateDocumentDraft(draft: DocumentDraft) {
  const next = structuredClone(draft.content);
  if (draft.domain === 'story') {
    const complete = next.completeStory as Data | undefined;
    for (const [field, key] of [
      ['episodes', 'episodeNumber'],
      ['seasons', 'seasonNumber'],
    ] as const) {
      if (Array.isArray(complete?.[field]))
        (complete[field] as Data[]).sort((a, b) => Number(a[key]) - Number(b[key]));
    }
  }
  if (draft.domain === 'cast') {
    for (const character of (next.characters ?? []) as Data[])
      if (Array.isArray(character.episodeStates))
        character.episodeStates.sort((a, b) => a.episodeNumber - b.episodeNumber);
    for (const relationship of (next.relationships ?? []) as Data[])
      if (Array.isArray(relationship.changes))
        relationship.changes.sort((a, b) => a.episodeNumber - b.episodeNumber);
  }
  if (draft.domain === 'storyline' && Array.isArray(next.events))
    next.events.sort(
      (a, b) => a.episodeNumber - b.episodeNumber || a.sequenceInEpisode - b.sequenceInEpisode,
    );
  // Preserve canonical validation, including all mandatory fields and enum values.
  return roots[draft.domain].parse(next);
}
