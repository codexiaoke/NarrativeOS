import { createHash, randomUUID } from 'node:crypto';

import {
  MAX_CHARACTER_DESIGN_COUNT,
  mainAgentCharacterDesignContentSchema,
  type CreativeDocumentWriteCharactersRequest,
  createCreativeDocumentCheckStoryContinuityRequest,
  createCreativeDocumentGetSeriesContextRequest,
  createCreativeDocumentPatchStoryRequest,
  createCreativeDocumentWriteCharactersRequest,
  createCreativeDocumentWriteStoryRequest,
  creativeDocumentCheckStoryContinuityResponseSchema,
  creativeDocumentGetSeriesContextResponseSchema,
  creativeDocumentPatchStoryRequestSchema,
  creativeDocumentPatchStoryResponseSchema,
  creativeDocumentWriteCharactersRequestSchema,
  creativeDocumentWriteCharactersResponseSchema,
  creativeDocumentWriteStoryRequestSchema,
  creativeDocumentWriteStoryResponseSchema,
  storyWorldDocumentSchema,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const changeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);
const firstWriteVersionSchema = z.union([z.uuid(), z.null(), z.literal('null')]);
const characterToolItemSchema =
  mainAgentCharacterDesignContentSchema.shape.characters.element.describe(
    '人物档案；episodeStates 只记录状态真正变化的集，其他集沿用最近状态。',
  );
const charactersWriteContentSchema = mainAgentCharacterDesignContentSchema
  .extend({
    characters: z.array(characterToolItemSchema).min(2).max(MAX_CHARACTER_DESIGN_COUNT),
  })
  .strict();

export const storyWriteArgumentsSchema = creativeDocumentWriteStoryRequestSchema.shape.payload
  .omit({
    expectedSourceVersions: true,
    idempotencyKey: true,
    modelId: true,
    projectId: true,
    providerId: true,
    skillName: true,
    skillVersion: true,
  })
  .extend({
    changeKey: changeKeySchema,
    expectedCurrentVersionId: firstWriteVersionSchema,
  })
  .strict();
export const storyPatchArgumentsSchema = creativeDocumentPatchStoryRequestSchema.shape.payload
  .omit({
    idempotencyKey: true,
    modelId: true,
    projectId: true,
    providerId: true,
    skillName: true,
    skillVersion: true,
  })
  .extend({
    changeKey: changeKeySchema,
    changes: z
      .preprocess(
        parseSerializedJson,
        creativeDocumentPatchStoryRequestSchema.shape.payload.shape.changes,
      )
      .describe('直接提交修改对象；如果误传为合法 JSON 文本，服务端会自动归一化。'),
  })
  .strict();
export const worldSaveArgumentsSchema = storyPatchArgumentsSchema
  .omit({ changes: true })
  .extend({
    governingRules: storyWorldDocumentSchema.shape.governingRules,
    timeAndPlace: storyWorldDocumentSchema.shape.timeAndPlace,
    worldPremise: storyWorldDocumentSchema.shape.worldPremise,
  })
  .strict();
export const charactersWriteArgumentsSchema =
  creativeDocumentWriteCharactersRequestSchema.shape.payload
    .omit({
      changes: true,
      expectedSourceVersions: true,
      idempotencyKey: true,
      modelId: true,
      projectId: true,
      providerId: true,
      skillName: true,
      skillVersion: true,
    })
    .extend({
      changeKey: changeKeySchema,
      content: charactersWriteContentSchema,
      expectedCharacterVersionId: firstWriteVersionSchema,
      expectedRelationshipVersionId: firstWriteVersionSchema,
    })
    .strict();

export class ProjectCreativeDocumentToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
  ) {}

  public async readSeriesContext() {
    const projectId = this.#requiredProjectId();
    const response = creativeDocumentGetSeriesContextResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId }),
      ),
    );
    return unwrap(response);
  }

  public async writeStory(
    input: z.infer<typeof storyWriteArgumentsSchema>,
    expectedSourceVersions?: CreativeDocumentWriteCharactersRequest['payload']['expectedSourceVersions'],
  ) {
    const projectId = this.#requiredProjectId();
    const { changeKey, expectedCurrentVersionId, ...story } = input;
    const response = creativeDocumentWriteStoryResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentWriteStoryRequest(randomUUID(), {
          ...story,
          expectedSourceVersions,
          expectedCurrentVersionId:
            expectedCurrentVersionId === 'null' ? null : expectedCurrentVersionId,
          idempotencyKey: stableUuid(`${projectId}:story.write:${changeKey}`),
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'original-series-development',
          skillVersion: '2',
        }),
      ),
    );
    return unwrap(response);
  }

  public async patchStory(input: z.infer<typeof storyPatchArgumentsSchema>) {
    const projectId = this.#requiredProjectId();
    const { changeKey, ...story } = input;
    const response = creativeDocumentPatchStoryResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentPatchStoryRequest(randomUUID(), {
          ...story,
          idempotencyKey: stableUuid(`${projectId}:story.patch:${changeKey}`),
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'original-series-development',
          skillVersion: '2',
        }),
      ),
    );
    return unwrap(response);
  }

  public saveWorld(input: z.infer<typeof worldSaveArgumentsSchema>) {
    const { governingRules, timeAndPlace, worldPremise, ...story } = input;
    return this.patchStory({
      ...story,
      changes: {
        world: { governingRules, timeAndPlace, worldPremise },
      },
    });
  }

  public async writeCharacters(
    input: Pick<
      CreativeDocumentWriteCharactersRequest['payload'],
      'content' | 'changes' | 'changeSummary' | 'expectedSourceVersions'
    > & {
      readonly changeKey: string;
      readonly expectedCharacterVersionId?: string | null;
      readonly expectedRelationshipVersionId?: string | null;
    },
    skillName: 'character-refinement' | 'original-series-development',
  ) {
    const projectId = this.#requiredProjectId();
    const { changeKey, expectedCharacterVersionId, expectedRelationshipVersionId, ...characters } =
      input;
    const response = creativeDocumentWriteCharactersResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentWriteCharactersRequest(randomUUID(), {
          ...characters,
          expectedCharacterVersionId:
            expectedCharacterVersionId === 'null' ? null : expectedCharacterVersionId,
          expectedRelationshipVersionId:
            expectedRelationshipVersionId === 'null' ? null : expectedRelationshipVersionId,
          idempotencyKey: stableUuid(`${projectId}:characters.write:${changeKey}`),
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName,
          skillVersion: '2',
        }),
      ),
    );
    const result = unwrap(response);
    return {
      characterCount: result.characters.document.current.content.characters.length,
      completionLevel: 'full_character_design' as const,
      contractVersion: 2,
      message: '完整人物设计和关系图谱已经保存到当前正式人物文档。',
      relationshipCount: result.relationships.document.current.content.relationships.length,
      versions: {
        characters: {
          version: result.characters.document.current.versionNumber,
          versionId: result.characters.document.current.versionId,
        },
        relationships: {
          version: result.relationships.document.current.versionNumber,
          versionId: result.relationships.document.current.versionId,
        },
      },
    };
  }

  public async checkStoryContinuity() {
    const projectId = this.#requiredProjectId();
    const response = creativeDocumentCheckStoryContinuityResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentCheckStoryContinuityRequest(randomUUID(), { projectId }),
      ),
    );
    return unwrap(response);
  }

  #requiredProjectId(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.projectId;
  }
}

function unwrap<T>(
  response:
    | { readonly ok: true; readonly result: T }
    | {
        readonly error: { readonly code: string; readonly message: string };
        readonly ok: false;
      },
): T {
  if (!response.ok) {
    throw new ProjectAgentToolError(response.error.code, response.error.message);
  }
  return response.result;
}

function stableUuid(seed: string): string {
  const digest = createHash('sha256').update(seed).digest();
  const bytes = Buffer.from(digest.subarray(0, 16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseSerializedJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
