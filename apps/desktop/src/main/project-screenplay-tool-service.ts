import { randomUUID } from 'node:crypto';

import {
  createNarrativeAdoptScreenplayAgentCandidateRequest,
  createNarrativeGetScreenplayAgentWorkspaceRequest,
  createNarrativeRejectScreenplayAgentCandidateRequest,
  createNarrativeStartScreenplayAgentRunRequest,
  createNarrativeStartScreenplayGenerationBatchRequest,
  narrativeAdoptScreenplayAgentCandidateResponseSchema,
  narrativeGetScreenplayAgentWorkspaceResponseSchema,
  narrativeRejectScreenplayAgentCandidateResponseSchema,
  narrativeStartScreenplayAgentRunResponseSchema,
  narrativeStartScreenplayGenerationBatchResponseSchema,
  type ScreenplayAgentWorkspace,
  type StoryAgentProvider,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import { ProjectAgentToolError } from './project-agent-query-service';
import { AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS } from './tool-kernel-timeouts';

type ReviewDecision = 'adopt' | 'reject';

/**
 * Resolves ordinary episode numbers to Kernel-owned screenplay commands.
 * It does not persist screenplay state or expose internal identifiers to DSH.
 */
export class ProjectScreenplayToolService {
  readonly #kernel: KernelClient;
  readonly #projectId: string | null;

  public constructor(kernel: KernelClient, projectId: string | null) {
    this.#kernel = kernel;
    this.#projectId = projectId;
  }

  public async startEpisode(
    episodeNumber: number,
    instruction: string,
    provider: StoryAgentProvider,
  ) {
    const projectId = this.#requireProjectId();
    const episode = this.#findEpisode(await this.#loadWorkspace(null), episodeNumber);
    const response = narrativeStartScreenplayAgentRunResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeStartScreenplayAgentRunRequest(randomUUID(), {
          episodeContractId: episode.episodeContractId,
          idempotencyKey: randomUUID(),
          instruction,
          projectId,
          provider,
        }),
        { timeoutMilliseconds: AGENT_GENERATION_KERNEL_TIMEOUT_MILLISECONDS },
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const current = response.result.episodes.find(
      (candidate) => candidate.episodeNumber === episodeNumber,
    );
    return {
      contractVersion: 1,
      episode: {
        episodeNumber,
        state: current?.state ?? episode.state,
        title: current?.title ?? episode.title,
      },
      message: `第 ${String(episodeNumber)} 集“${episode.title}”已经开始写作，完成后会出现在右侧待确认。`,
      status: response.result.activeRun?.status ?? 'prepared',
    };
  }

  public async startRemaining(instruction: string, provider: StoryAgentProvider) {
    const projectId = this.#requireProjectId();
    const response = narrativeStartScreenplayGenerationBatchResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeStartScreenplayGenerationBatchRequest(randomUUID(), {
          episodeContractIds: [],
          idempotencyKey: randomUUID(),
          instruction,
          projectId,
          provider,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const batch = response.result.generationBatch;
    const entries = batch?.entries ?? [];
    return {
      contractVersion: 1,
      episodeCount: entries.length,
      message:
        entries.length === 0
          ? '没有需要继续生成的已规划分集。'
          : `已安排 ${String(entries.length)} 集继续写作，每集完成后都会单独进入待确认。`,
      progress: {
        failed: entries.filter(({ status }) => status === 'failed').length,
        queued: entries.filter(({ status }) => status === 'queued').length,
        reviewable: entries.filter(({ status }) => status === 'reviewable').length,
        running: entries.filter(({ status }) => status === 'running').length,
      },
      status: batch?.status ?? 'completed',
    };
  }

  public async reviewEpisode(episodeNumber: number, decision: ReviewDecision) {
    const projectId = this.#requireProjectId();
    const episode = this.#findEpisode(await this.#loadWorkspace(null), episodeNumber);
    const workspace = await this.#loadWorkspace(episode.episodeContractId);
    const candidate = workspace.latestCandidate;
    if (candidate === null || candidate.status !== 'pending') {
      throw new ProjectAgentToolError(
        'SCREENPLAY_CANDIDATE_NOT_FOUND',
        `第 ${String(episodeNumber)} 集当前没有待确认版本。`,
      );
    }
    if (decision === 'adopt' && workspace.reviewReadiness.state !== 'actionable') {
      throw new ProjectAgentToolError(
        workspace.reviewReadiness.state === 'stale'
          ? 'SCREENPLAY_CANDIDATE_STALE'
          : 'SCREENPLAY_CANDIDATE_NOT_READY',
        workspace.reviewReadiness.state === 'stale'
          ? `第 ${String(episodeNumber)} 集候选所依据的故事或剧情已经变化，请重新生成后再采用。`
          : `第 ${String(episodeNumber)} 集当前还不能采用，请等待生成完成。`,
      );
    }

    if (decision === 'adopt') {
      const response = narrativeAdoptScreenplayAgentCandidateResponseSchema.parse(
        await this.#kernel.request(
          createNarrativeAdoptScreenplayAgentCandidateRequest(randomUUID(), {
            candidateId: candidate.candidateId,
            idempotencyKey: randomUUID(),
            projectId,
          }),
        ),
      );
      if (!response.ok) throw kernelFailure(response.error);
      return {
        contractVersion: 1,
        episode: {
          episodeNumber,
          state: 'draft',
          title: episode.title,
          version: response.result.script.version,
        },
        message: `第 ${String(episodeNumber)} 集“${episode.title}”已经采用并成为正式剧本草稿。`,
        status: 'adopted',
      };
    }

    const response = narrativeRejectScreenplayAgentCandidateResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeRejectScreenplayAgentCandidateRequest(randomUUID(), {
          candidateId: candidate.candidateId,
          idempotencyKey: randomUUID(),
          projectId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    const current = response.result.episodes.find(
      (candidateEpisode) => candidateEpisode.episodeNumber === episodeNumber,
    );
    return {
      contractVersion: 1,
      episode: {
        episodeNumber,
        state: current?.state ?? episode.state,
        title: episode.title,
      },
      message: `已放弃第 ${String(episodeNumber)} 集“${episode.title}”的这个候选版本。`,
      status: 'rejected',
    };
  }

  async #loadWorkspace(episodeContractId: string | null): Promise<ScreenplayAgentWorkspace> {
    const response = narrativeGetScreenplayAgentWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetScreenplayAgentWorkspaceRequest(randomUUID(), {
          episodeContractId,
          projectId: this.#requireProjectId(),
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  #findEpisode(workspace: ScreenplayAgentWorkspace, episodeNumber: number) {
    const episode = workspace.episodes.find(
      (candidate) => candidate.episodeNumber === episodeNumber,
    );
    if (episode === undefined) {
      throw new ProjectAgentToolError(
        'EPISODE_NOT_FOUND',
        `当前剧情规划里没有第 ${String(episodeNumber)} 集，请先完成或调整分集规划。`,
      );
    }
    if (episode.state === 'unplanned') {
      throw new ProjectAgentToolError(
        'EPISODE_NOT_PLANNED',
        `第 ${String(episodeNumber)} 集还没有剧情规划，请先把这一集规划完整。`,
      );
    }
    return episode;
  }

  #requireProjectId(): string {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.#projectId;
  }
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  return new ProjectAgentToolError(error.code, error.message);
}
