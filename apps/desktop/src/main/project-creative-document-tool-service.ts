import { createHash, randomUUID } from 'node:crypto';

import {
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
const characterToolEpisodeStateSchema =
  creativeDocumentWriteCharactersRequestSchema.shape.payload.shape.content.shape.characters.element.shape.episodeStates.element
    .extend({ episodeNumber: z.number().int().min(1).max(1_000).optional() })
    .strict();
const characterToolItemSchema =
  creativeDocumentWriteCharactersRequestSchema.shape.payload.shape.content.shape.characters.element
    .extend({
      episodeStates: z.array(characterToolEpisodeStateSchema).min(1).max(1_000),
    })
    .strict();
const charactersWriteContentSchema =
  creativeDocumentWriteCharactersRequestSchema.shape.payload.shape.content
    .extend({ characters: z.array(characterToolItemSchema).min(2).max(12) })
    .strict();

export const storyWriteArgumentsSchema = creativeDocumentWriteStoryRequestSchema.shape.payload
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

  public async writeStory(input: z.infer<typeof storyWriteArgumentsSchema>) {
    const projectId = this.#requiredProjectId();
    const { changeKey, expectedCurrentVersionId, ...story } = input;
    const response = creativeDocumentWriteStoryResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentWriteStoryRequest(randomUUID(), {
          ...story,
          expectedCurrentVersionId:
            expectedCurrentVersionId === 'null' ? null : expectedCurrentVersionId,
          idempotencyKey: stableUuid(`${projectId}:story.write:${changeKey}`),
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'original-series-development',
          skillVersion: '1',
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
          skillVersion: '1',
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
    input: z.infer<typeof charactersWriteArgumentsSchema>,
    skillName: 'character-refinement' | 'original-series-development',
  ) {
    const projectId = this.#requiredProjectId();
    const { changeKey, expectedCharacterVersionId, expectedRelationshipVersionId, ...characters } =
      input;
    const response = creativeDocumentWriteCharactersResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentWriteCharactersRequest(randomUUID(), {
          ...characters,
          content: {
            ...characters.content,
            characters: characters.content.characters.map((character) => ({
              ...character,
              episodeStates: character.episodeStates.map((state, index) => ({
                ...state,
                episodeNumber: index + 1,
              })),
            })),
          },
          expectedCharacterVersionId:
            expectedCharacterVersionId === 'null' ? null : expectedCharacterVersionId,
          expectedRelationshipVersionId:
            expectedRelationshipVersionId === 'null' ? null : expectedRelationshipVersionId,
          idempotencyKey: stableUuid(`${projectId}:characters.write:${changeKey}`),
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName,
          skillVersion: '1',
        }),
      ),
    );
    return unwrap(response);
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
