import { createHash, randomUUID } from 'node:crypto';

import {
  createNarrativeCommitMainAgentScreenplayEpisodeRequest,
  mainAgentScreenplayEpisodeContentSchema,
  mainAgentScreenplaySceneSchema,
  narrativeCommitMainAgentScreenplayEpisodeResponseSchema,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const screenplayChangeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

export const screenplaySaveEpisodeArgumentsSchema = z
  .object({
    changeKey: screenplayChangeKeySchema,
    episodeNumber: mainAgentScreenplayEpisodeContentSchema.shape.episodeNumber,
    instruction: z.string().trim().min(1).max(4_000),
    scenes: z.preprocess(
      parseSerializedJson,
      z.array(mainAgentScreenplaySceneSchema).min(1).max(100),
    ),
    title: mainAgentScreenplayEpisodeContentSchema.shape.title,
  })
  .strict();

export class ProjectMainAgentScreenplayToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
  ) {}

  public async saveEpisode(input: z.infer<typeof screenplaySaveEpisodeArgumentsSchema>) {
    const projectId = this.#requireProject();
    const content = mainAgentScreenplayEpisodeContentSchema.parse({
      episodeNumber: input.episodeNumber,
      scenes: input.scenes,
      title: input.title,
    });
    const response = narrativeCommitMainAgentScreenplayEpisodeResponseSchema.parse(
      await this.kernel.request(
        createNarrativeCommitMainAgentScreenplayEpisodeRequest(randomUUID(), {
          content,
          idempotencyKey: stableUuid(
            `${projectId}:screenplay-writing:${String(input.episodeNumber)}:${input.changeKey}`,
          ),
          instruction: input.instruction,
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'screenplay-writing',
          skillVersion: '1',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: `第 ${String(input.episodeNumber)} 集完整文学剧本已经正式保存。`,
      ...response.result,
    };
  }

  #requireProject(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.projectId;
  }
}

function parseSerializedJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
