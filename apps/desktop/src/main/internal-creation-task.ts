import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { MAX_AGENT_USER_PROMPT_CHARACTERS } from '@narrativeos/contracts/internal';
import type {
  RuntimeConfirmedDecision,
  RuntimeCreativeContext,
  RuntimeModelSelection,
} from '@narrativeos/runtime-contracts';
import type { CharacterPromptModelRequest } from './character-prompt-preparation';
import { ProjectAgentToolError } from './project-agent-query-service';
import {
  reviewCreationCandidate,
  USER_REQUIREMENTS_POLICY,
  type CreationReviewPolicy,
} from './internal-creation-review';

export interface InternalCreationTask {
  projectId: string;
  parentTaskId: string;
  selection: RuntimeModelSelection;
  instruction: string;
  objective?: string;
  constraints?: readonly string[];
  originalRequest?: string;
  confirmedDecisions?: readonly RuntimeConfirmedDecision[];
  creativeContext?: RuntimeCreativeContext | undefined;
  continuesPrevious?: boolean;
  regenerate?: boolean;
  signal: AbortSignal;
}

export interface InternalCreationRecipe<T> {
  kind: string;
  generationTimeoutMs?: number;
  scope: Record<string, unknown>;
  context: unknown;
  sourceKey: string;
  readSourceKey(): Promise<string>;
  schema: z.ZodType<T>;
  systemPrompt: string;
  review?: CreationReviewPolicy;
  validate?(output: T): void;
  canReuse?(receipt: Record<string, unknown>): Promise<boolean>;
  save(output: T, runId: string): Promise<Record<string, unknown>>;
}

const STRUCTURED_PHASE_FAILURE_CODES = new Set([
  'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
  'AGENT_OUTPUT_LIMIT',
  'AGENT_OUTPUT_MISSING',
  'AGENT_OUTPUT_REJECTED',
]);
const MAX_STRUCTURED_PHASE_ATTEMPTS = 2;

const checkpointSchema = z.object({
  runId: z.uuid(),
  parentTaskId: z.string().optional(),
  failureCode: z.string().optional(),
  failedPhase: z.string().optional(),
  reviewPolicy: z.string().optional(),
  reviewAttempt: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  reviewContinuationCount: z.number().int().min(0).max(1).optional(),
  reviewFeedback: z.unknown().optional(),
  originParentTaskId: z.string().optional(),
  sourceKey: z.string(),
  requestFingerprint: z.string().optional(),
  phaseRunIds: z.array(z.uuid()).optional(),
  quality: z
    .object({
      policy: z.string(),
      accepted: z.literal(true),
      scope: z.string(),
      repairAttempts: z.number(),
      uncertainties: z.array(z.string()),
    })
    .optional(),
  state: z.enum(['generating', 'failed', 'cancelled', 'prepared', 'saving', 'saved']),
  output: z.unknown().optional(),
  afterSourceKey: z.string().optional(),
  receipt: z.record(z.string(), z.unknown()).optional(),
});

export const creationFingerprint = (value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(value) ?? 'undefined')
    .digest('hex');

/** Domain recipes own context and writes; this runner owns bounded creation and recovery. */
export class InternalCreationTaskService {
  private readonly active = new Set<string>();
  constructor(
    private readonly options: {
      root: string;
      modelConfigurationKey(task: InternalCreationTask): Promise<string>;
      generate(
        request: CharacterPromptModelRequest,
        task: InternalCreationTask,
        configurationKey: string,
      ): Promise<unknown>;
      timeoutMs?: number;
      reviewedTaskTimeoutMs?: number;
    },
  ) {}

  async run<T>(
    task: InternalCreationTask,
    recipe: InternalCreationRecipe<T>,
  ): Promise<Record<string, unknown>> {
    task.signal.throwIfAborted();
    if (this.active.has(task.projectId))
      throw new ProjectAgentToolError('CONFLICT', '本项目已有内部创作任务正在执行，请等待完成。');
    this.active.add(task.projectId);
    try {
      return await this.execute(task, recipe);
    } finally {
      this.active.delete(task.projectId);
    }
  }

  private async execute<T>(task: InternalCreationTask, recipe: InternalCreationRecipe<T>) {
    const configurationKey = await this.options.modelConfigurationKey(task);
    const authoritativeInstruction = task.originalRequest ?? task.instruction;
    const key = creationFingerprint({
      policy: 1,
      kind: recipe.kind,
      scope: recipe.scope,
      instruction: authoritativeInstruction,
      objective: task.objective,
      constraints: task.constraints ?? [],
      confirmedDecisions: task.confirmedDecisions ?? [],
      creativeContext: task.creativeContext,
      selection: task.selection,
      configurationKey,
    });
    const path = join(this.options.root, task.projectId, `${key}.json`);
    let previous = await readCheckpoint(path);
    // Older cancellations retained a failed checkpoint without a failure code;
    // recognize them only when the matching audit explicitly confirms cancel.
    if (
      previous?.state === 'failed' &&
      !previous.failureCode &&
      [
        'submit_creation_review',
        'submit_creation_repairs',
        'submit_creation_repair_scope',
      ].includes(previous.failedPhase ?? '')
    ) {
      const audit = await readCheckpoint(
        join(
          this.options.root,
          task.projectId,
          `${previous.runId}${previous.reviewContinuationCount ? `.continuation-${previous.reviewContinuationCount}` : ''}.json`,
        ),
      );
      if (
        audit?.state === 'cancelled' &&
        audit.parentTaskId === previous.parentTaskId &&
        audit.sourceKey === previous.sourceKey
      )
        previous = { ...previous, state: 'cancelled' };
    }
    const requestFingerprint = creationFingerprint({
      inputPolicy: 2,
      userRequest: task.originalRequest ?? task.instruction,
      objective: task.objective,
      constraints: task.constraints ?? [],
      confirmedDecisions: task.confirmedDecisions ?? [],
      creativeContext: task.creativeContext,
    });
    task.signal.throwIfAborted();
    if (previous?.state === 'cancelled' && previous.parentTaskId === task.parentTaskId)
      throw new ProjectAgentToolError(
        'INTERNAL_CREATION_STOPPED',
        '本任务已取消；保留候选，等待新的用户任务后再继续。',
      );
    if (
      previous?.state === 'failed' &&
      [
        'AGENT_OUTPUT_REJECTED',
        'AGENT_RUNTIME_FAILED',
        'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
        'INTERNAL_FORMAT_RETRY_EXHAUSTED',
        'AGENT_OUTPUT_LIMIT',
        'TIMEOUT',
        'QUALITY_EVIDENCE_INVALID',
        'QUALITY_NOT_ACCEPTED',
        'SAVE_REJECTED',
      ].includes(previous.failureCode ?? '') &&
      previous.parentTaskId === task.parentTaskId &&
      previous.requestFingerprint === requestFingerprint
    )
      throw new ProjectAgentToolError(
        previous.failureCode!,
        previous.failureCode!.startsWith('QUALITY_')
          ? '本任务尚未通过审读；已保留候选，不在同一任务自动重启。'
          : previous.failureCode === 'SAVE_REJECTED'
            ? '候选未通过正式保存校验；已保留候选，不在同一任务重复提交。请在新的用户任务中重新生成并审读。'
          : '本任务内部输出已达到修正或模型调用上限；已保留候选，不在同一任务重新生成。',
      );
    if (previous?.state === 'saving')
      throw new ProjectAgentToolError(
        'SAVE_UNCONFIRMED',
        '上次创作的保存结果尚未核对，已保留生成内容；请先核对正式版本，不要重复生成。',
      );
    if (previous?.state === 'generating')
      throw new ProjectAgentToolError(
        'GENERATION_UNCONFIRMED',
        `上次内部创作 ${previous.runId} 在生成期间中断，执行结果尚未核对；不会自动再次调用模型。`,
      );
    if ((await recipe.readSourceKey()) !== recipe.sourceKey)
      throw new ProjectAgentToolError('CONFLICT', '正式来源已变化，请重新准备上下文；未调用模型。');
    if (
      !task.regenerate &&
      previous?.state === 'saved' &&
      previous.requestFingerprint === requestFingerprint &&
      (!recipe.review || previous.quality?.policy === recipe.review.policy) &&
      previous.afterSourceKey === recipe.sourceKey &&
      previous.receipt &&
      (await recipe.canReuse?.(previous.receipt))
    )
      return { ...previous.receipt, reused: true };

    const resumableReview =
      !task.regenerate &&
      previous &&
      ((previous.state === 'failed' &&
        [
          'AGENT_OUTPUT_REJECTED',
          'AGENT_RUNTIME_FAILED',
          'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
          'INTERNAL_FORMAT_RETRY_EXHAUSTED',
          'AGENT_OUTPUT_LIMIT',
          'TIMEOUT',
          'QUALITY_EVIDENCE_INVALID',
          'QUALITY_NOT_ACCEPTED',
        ].includes(previous.failureCode ?? '') &&
        ['submit_creation_review', 'submit_creation_repair_scope'].includes(
          previous.failedPhase ?? '',
        )) ||
        (previous.state === 'cancelled' &&
          [
            'submit_creation_review',
            'submit_creation_repairs',
            'submit_creation_repair_scope',
          ].includes(previous.failedPhase ?? ''))) &&
      previous.parentTaskId !== task.parentTaskId &&
      previous.sourceKey === recipe.sourceKey &&
      previous.requestFingerprint === requestFingerprint &&
      recipe.review &&
      previous.reviewPolicy === recipe.review.policy &&
      previous.reviewAttempt !== undefined &&
      previous.output !== undefined;
    const continuingRepair = resumableReview && previous?.failureCode === 'QUALITY_NOT_ACCEPTED';
    if (continuingRepair && (previous?.reviewContinuationCount ?? 0) >= 1)
      throw new ProjectAgentToolError(
        'QUALITY_NOT_ACCEPTED',
        '候选已完成一次续接返修，仍未通过审读；候选和问题已保留，不再重复调用。请调整创作要求后再修改。',
      );
    const resumable =
      Boolean(resumableReview) ||
      (!task.regenerate &&
        previous?.state === 'prepared' &&
        previous.sourceKey === recipe.sourceKey &&
        previous.requestFingerprint === requestFingerprint);
    const runId = resumable ? previous!.runId : randomUUID();
    const reviewContinuationCount =
      (resumable ? (previous!.reviewContinuationCount ?? 0) : 0) + (continuingRepair ? 1 : 0);
    const auditPath = join(
      this.options.root,
      task.projectId,
      `${runId}${reviewContinuationCount ? `.continuation-${reviewContinuationCount}` : ''}.json`,
    );
    const metadata = {
      runId,
      parentTaskId: task.parentTaskId,
      originParentTaskId: resumable
        ? (previous!.originParentTaskId ?? previous!.parentTaskId ?? task.parentTaskId)
        : task.parentTaskId,
      kind: recipe.kind,
      scope: recipe.scope,
      sourceKey: recipe.sourceKey,
      requestFingerprint,
      selection: task.selection,
      reviewContinuationCount,
    };
    const source = {
      userRequest: task.originalRequest ?? task.instruction,
      confirmedDecisions: task.confirmedDecisions ?? [],
      creativeContext: task.creativeContext,
      currentTask: {
        kind: recipe.kind,
        scope: recipe.scope,
        objective: task.objective,
        constraints: task.constraints ?? [],
      },
      context: recipe.context,
    };
    // Preserve full canonical material and current instructions. If optional history
    // exhausts the input budget, drop oldest excerpts with explicit loss counters.
    if (source.creativeContext) {
      source.creativeContext = structuredClone(source.creativeContext);
      while (JSON.stringify(source).length > MAX_AGENT_USER_PROMPT_CHARACTERS) {
        if (source.creativeContext.research.length) {
          source.creativeContext.research.shift();
          source.creativeContext.omittedResearchItems += 1;
        } else if (source.creativeContext.conversation.length) {
          source.creativeContext.conversation.shift();
          source.creativeContext.omittedConversationItems += 1;
        } else break;
      }
    }
    const userPrompt = JSON.stringify(source);
    const generationTimeoutMs = recipe.generationTimeoutMs ?? this.options.timeoutMs ?? 180_000;
    const deadline =
      Date.now() +
      (recipe.review ? (this.options.reviewedTaskTimeoutMs ?? 480_000) : generationTimeoutMs);
    if (userPrompt.length > MAX_AGENT_USER_PROMPT_CHARACTERS)
      throw new ProjectAgentToolError(
        'SCOPE_TOO_LARGE',
        '本次创作资料超过单次预算，请按集、场或人物缩小范围；未截断正式资料，未调用模型。',
      );
    let output: T | undefined;
    let saved: Record<string, unknown> | undefined;
    let saving = false;
    let quality = resumable ? previous!.quality : undefined;
    let reviewFeedback =
      resumable && previous!.state !== 'cancelled' ? previous!.reviewFeedback : undefined;
    let reviewAttempt: 0 | 1 | 2 =
      resumableReview && !continuingRepair ? previous!.reviewAttempt! : continuingRepair ? 1 : 0;
    let failedPhase: string | undefined;
    const phaseRunIds: string[] = resumable ? (previous!.phaseRunIds ?? []) : [];
    const generate = async (request: CharacterPromptModelRequest) => {
      task.signal.throwIfAborted();
      if ((await recipe.readSourceKey()) !== recipe.sourceKey)
        throw new ProjectAgentToolError('CONFLICT', '正式来源已变化，未调用下一阶段模型。');
      if (request.userPrompt.length > MAX_AGENT_USER_PROMPT_CHARACTERS)
        throw new ProjectAgentToolError(
          'SCOPE_TOO_LARGE',
          '审读或返修资料超过单次预算，候选已保留，未继续调用模型。',
        );
      if (Date.now() >= deadline)
        throw new ProjectAgentToolError(
          'TIMEOUT',
          '内部创作与审读已达到总时限，未调用下一阶段模型。',
        );
      failedPhase = request.outputTool.name;
      let correctingStructuredOutput = false;
      for (let attempt = 0; attempt < MAX_STRUCTURED_PHASE_ATTEMPTS; attempt++) {
        const phaseRequest =
          attempt === 0
            ? request
            : {
                ...request,
                runId: randomUUID(),
                systemPrompt: `${request.systemPrompt}\n上一次提交只因结构格式没有通过。重新独立完成本阶段，只调用一次 ${request.outputTool.name}，提交符合当前工具 Schema 的完整 JSON；不要解释失败、不要复述协议、不要省略必填字段。`,
              };
        phaseRunIds.push(phaseRequest.runId);
        await writeCheckpoint(auditPath, { ...metadata, state: 'generating', phaseRunIds });
        await writeCheckpoint(path, { ...metadata, state: 'generating', phaseRunIds, output });
        try {
          return await this.generate(
            phaseRequest,
            task,
            configurationKey,
            Math.min(generationTimeoutMs, deadline - Date.now()),
          );
        } catch (error) {
          const correctable =
            error instanceof ProjectAgentToolError &&
            STRUCTURED_PHASE_FAILURE_CODES.has(error.code);
          if (
            correctingStructuredOutput &&
            error instanceof ProjectAgentToolError &&
            error.code === 'TIMEOUT'
          )
            throw new ProjectAgentToolError(
              'INTERNAL_FORMAT_RETRY_EXHAUSTED',
              `模型首次提交的“${request.outputTool.label}”格式未通过，独立校正又未在本轮时限内完成；系统已停止本阶段，避免主 Agent 重复启动同一创作。`,
            );
          if (!correctable || attempt + 1 < MAX_STRUCTURED_PHASE_ATTEMPTS) {
            if (!correctable) throw error;
            correctingStructuredOutput = true;
            continue;
          }
          throw new ProjectAgentToolError(
            'INTERNAL_FORMAT_RETRY_EXHAUSTED',
            `模型连续 ${String(MAX_STRUCTURED_PHASE_ATTEMPTS)} 次没有按要求提交“${request.outputTool.label}”的数据格式，系统已停止格式校正以避免重复消耗；候选内容已保留。`,
          );
        }
      }
      throw new Error('Unreachable structured phase retry state');
    };
    try {
      await writeCheckpoint(auditPath, {
        ...metadata,
        state: 'generating',
        inputCharacters: userPrompt.length,
      });
      if (resumable) output = recipe.schema.parse(previous!.output);
      else {
        // Persist issuance before contacting the provider, including across process restarts.
        await writeCheckpoint(path, { ...metadata, state: 'generating' });
        const raw = await generate({
          runId,
          systemPrompt: `${USER_REQUIREMENTS_POLICY}\n${recipe.systemPrompt}`,
          userPrompt,
          outputTool: {
            name: 'submit_creation',
            label: '提交创作结果',
            description: '提交本次指定范围的完整创作结果，保留正式事实与用户约束。',
            parameters: z.toJSONSchema(recipe.schema),
          },
        });
        output = recipe.schema.parse(raw);
      }
      recipe.validate?.(output);
      if (recipe.review && quality?.policy !== recipe.review.policy) {
        // A prepared candidate from an earlier policy must still pass this review.
        await writeCheckpoint(path, { ...metadata, state: 'generating', output });
        const reviewed = await reviewCreationCandidate({
          candidate: output,
          source,
          schema: recipe.schema,
          policy: recipe.review,
          initialAttempt: reviewAttempt,
          previousIssues: reviewFeedback,
          ...(recipe.validate ? { validate: recipe.validate } : {}),
          generate,
          record: async (stage, value) => {
            if (stage === 'validated-issues-0' || stage === 'validated-issues-1')
              reviewFeedback = value;
            if (stage === 'candidate-0' || stage === 'candidate-1') {
              output = recipe.schema.parse(value);
              reviewAttempt = stage === 'candidate-1' ? 1 : 0;
            } else if (stage === 'candidate-2') {
              output = recipe.schema.parse(value);
              reviewAttempt = 2;
            }
            const recordedStage = metadata.reviewContinuationCount
              ? `continuation-${metadata.reviewContinuationCount}.${stage}`
              : stage;
            await writeCheckpoint(
              join(this.options.root, task.projectId, `${runId}.${recordedStage}.json`),
              {
                ...metadata,
                stage: recordedStage,
                value,
              },
            );
          },
        });
        output = reviewed.candidate;
        quality = reviewed.quality;
      }
      task.signal.throwIfAborted();
      if ((await recipe.readSourceKey()) !== recipe.sourceKey)
        throw new ProjectAgentToolError(
          'CONFLICT',
          '创作期间正式来源已变化，生成结果未覆盖新版本。',
        );
      await writeCheckpoint(path, { ...metadata, state: 'prepared', output, quality, phaseRunIds });
      task.signal.throwIfAborted();
      await writeCheckpoint(path, { ...metadata, state: 'saving', output, quality, phaseRunIds });
      saving = true;
      saved = await recipe.save(output, runId);
      saving = false;
      const receipt = {
        ...saved,
        runId,
        reused: false,
        ...(resumableReview ? { resumedReview: true } : {}),
        ...(metadata.reviewContinuationCount
          ? { reviewContinuationCount: metadata.reviewContinuationCount }
          : {}),
        ...(quality ? { quality } : {}),
        ...(task.signal.aborted
          ? { cancellationRequested: true, message: '取消请求到达时保存已经开始，正式内容已保存。' }
          : {}),
      };
      await writeCheckpoint(auditPath, { ...metadata, state: 'saved', receipt, phaseRunIds });
      const afterSourceKey = await recipe.readSourceKey();
      await writeCheckpoint(path, {
        ...metadata,
        state: 'saved',
        phaseRunIds,
        output,
        quality,
        receipt,
        afterSourceKey,
      });
      return receipt;
    } catch (error) {
      if (saved)
        return {
          ...saved,
          runId,
          reused: false,
          recoveryWarning: '正式内容已保存，任务回执未完整记录，请以正式版本为准。',
        };
      // A typed domain rejection is definite. Re-submitting the identical prepared
      // candidate cannot repair it and only repeats the same write failure.
      if (saving && error instanceof ProjectAgentToolError && error.code !== 'SAVE_UNCONFIRMED') {
        await writeCheckpoint(path, {
          ...metadata,
          state: 'failed',
          output,
          quality,
          phaseRunIds,
          failedPhase: 'save',
          failureCode: 'SAVE_REJECTED',
          reviewPolicy: recipe.review?.policy,
          reviewAttempt,
          reviewFeedback,
        });
        saving = false;
      }
      if (!saving && (await readCheckpoint(path))?.state === 'generating')
        await writeCheckpoint(path, {
          ...metadata,
          state: task.signal.aborted ? 'cancelled' : 'failed',
          output,
          quality,
          phaseRunIds,
          failedPhase,
          reviewPolicy: recipe.review?.policy,
          reviewAttempt,
          reviewFeedback,
          ...(error instanceof ProjectAgentToolError ? { failureCode: error.code } : {}),
        });
      // Keep the prepared output. Unknown writes must be reconciled, never blindly regenerated.
      await writeCheckpoint(auditPath, {
        ...metadata,
        phaseRunIds,
        state: saving ? 'save_unconfirmed' : task.signal.aborted ? 'cancelled' : 'failed',
        error:
          error instanceof z.ZodError
            ? error.issues.slice(0, 8).map((i) => ({ path: i.path, message: i.message }))
            : error instanceof Error
              ? error.message
              : String(error),
      }).catch(() => undefined);
      if (saving)
        throw new ProjectAgentToolError(
          'SAVE_UNCONFIRMED',
          '创作结果已保留，但正式保存尚未确认；请核对版本，不要自动重新生成。',
        );
      throw error;
    }
  }

  private async generate(
    request: CharacterPromptModelRequest,
    task: InternalCreationTask,
    key: string,
    timeoutMs = this.options.timeoutMs ?? 180_000,
  ) {
    if (timeoutMs <= 0)
      throw new ProjectAgentToolError(
        'TIMEOUT',
        '内部创作与审读已达到总时限，未调用下一阶段模型。',
      );
    const controller = new AbortController();
    const signal = AbortSignal.any([task.signal, controller.signal]);
    const timer = setTimeout(
      () => controller.abort(new ProjectAgentToolError('TIMEOUT', '内部创作超时，未保存。')),
      Math.max(0, timeoutMs),
    );
    timer.unref();
    let abort: (() => void) | undefined;
    try {
      signal.throwIfAborted();
      return await new Promise<unknown>((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        Promise.resolve()
          .then(() => {
            signal.throwIfAborted();
            return this.options.generate(request, { ...task, signal }, key);
          })
          .then(resolve, reject);
      });
    } finally {
      clearTimeout(timer);
      if (abort) signal.removeEventListener('abort', abort);
    }
  }
}

async function readCheckpoint(path: string) {
  try {
    return checkpointSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    // An unreadable checkpoint may represent an already-issued save. Fail closed.
    throw new ProjectAgentToolError(
      'CHECKPOINT_UNAVAILABLE',
      '内部任务记录无法校验，请先恢复记录；不会自动再次调用模型。',
    );
  }
}

async function writeCheckpoint(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}
