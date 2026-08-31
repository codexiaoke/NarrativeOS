import { randomUUID } from 'node:crypto';

import {
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeCreateScriptHandoffRequest,
  createNarrativeGetStoryFinalizationWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeRunStoryValidationRequest,
  narrativeActivateStoryWorkflowStageResponseSchema,
  narrativeCompleteStoryWorkflowStageResponseSchema,
  narrativeCreateScriptHandoffResponseSchema,
  narrativeGetStoryFinalizationWorkspaceResponseSchema,
  narrativeGetStoryWorkflowResponseSchema,
  narrativeRunStoryValidationResponseSchema,
  type StoryDevelopmentWorkflow,
  type StoryWorkflowStageId,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import { ProjectAgentQueryService, ProjectAgentToolError } from './project-agent-query-service';

type WorkflowRefKind = 'plot_plan_version' | 'story_baseline' | 'validation_report_version';

/**
 * Translates explicit, project-bound user confirmations into existing Kernel workflow commands.
 * The Kernel remains responsible for every gate, version lock and finalization invariant.
 */
export class ProjectStoryWorkflowToolService {
  readonly #kernel: KernelClient;
  readonly #projectId: string | null;
  readonly #queries: ProjectAgentQueryService;

  public constructor(kernel: KernelClient, projectId: string | null) {
    this.#kernel = kernel;
    this.#projectId = projectId;
    this.#queries = new ProjectAgentQueryService(kernel, projectId);
  }

  public async confirmCurrentStage(reason: string) {
    const { projectName, workflow } = await this.#queries.getWorkflowStatus();
    if (workflow.status === 'complete') {
      return {
        contractVersion: 1,
        message: '故事开发已经完成，可以继续打磨剧本。',
        progress: workflow.progress,
        projectName,
        status: 'already_complete',
      };
    }
    const activeStage = workflow.stages.find((stage) => stage.isActive);
    if (activeStage === undefined) {
      throw new ProjectAgentToolError(
        'WORKFLOW_STATE_INVALID',
        '当前创作步骤不可用，请刷新后重试。',
      );
    }

    const completed = narrativeCompleteStoryWorkflowStageResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
          expectedWorkflowVersion: workflow.version,
          idempotencyKey: randomUUID(),
          projectId: this.#requireProjectId(),
          reason,
          stageId: activeStage.stageId,
        }),
      ),
    );
    if (!completed.ok) throw kernelFailure(completed.error);

    const completedIndex = completed.result.stages.findIndex(
      (stage) => stage.stageId === activeStage.stageId,
    );
    const nextStage = completed.result.stages[completedIndex + 1];
    if (nextStage === undefined) {
      return {
        contractVersion: 1,
        message: '当前故事开发流程已经确认完成。',
        progress: completed.result.progress,
        projectName,
        status: 'complete',
      };
    }

    const activated = narrativeActivateStoryWorkflowStageResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
          expectedWorkflowVersion: completed.result.version,
          idempotencyKey: randomUUID(),
          projectId: this.#requireProjectId(),
          stageId: nextStage.stageId,
        }),
      ),
    );
    if (!activated.ok) throw kernelFailure(activated.error);
    const nextActive = activated.result.stages.find((stage) => stage.isActive);
    return {
      contractVersion: 1,
      confirmed: activeStage.label,
      message: `“${activeStage.label}”已经确认，接下来处理“${nextActive?.label ?? nextStage.label}”。`,
      next: nextActive?.label ?? nextStage.label,
      progress: activated.result.progress,
      projectName,
      status: 'advanced',
    };
  }

  public async validateStory(reason: string) {
    const { projectName } = await this.#queries.getWorkflowStatus();
    const workflow = await this.#loadWorkflow();
    if (workflow.activeStageId !== 'validation') {
      throw new ProjectAgentToolError(
        'STORY_VALIDATION_NOT_READY',
        `当前正在处理“${activeStageLabel(workflow)}”，请先确认前面的内容，再检查整个故事。`,
      );
    }
    const finalization = await this.#loadFinalizationWorkspace();
    const report = narrativeRunStoryValidationResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeRunStoryValidationRequest(randomUUID(), {
          expectedCurrentValidationReportVersionId:
            finalization.currentReport?.validationReportVersionId ?? null,
          expectedPlotPlanVersionId: requireWorkflowRef(workflow, 'plot_plan_version'),
          expectedStoryBaselineId: requireWorkflowRef(workflow, 'story_baseline'),
          idempotencyKey: randomUUID(),
          projectId: this.#requireProjectId(),
          reason,
        }),
      ),
    );
    if (!report.ok) throw kernelFailure(report.error);
    const hardFindings = report.result.findings.filter(({ severity }) => severity === 'hard');
    const softFindings = report.result.findings.filter(({ severity }) => severity === 'soft');
    return {
      contractVersion: 1,
      findings: report.result.findings.map((finding, index) => ({
        code: finding.code,
        findingId: `${report.result.validationReportVersionId}:finding:${String(index + 1)}`,
        message: finding.message,
        ownerId: finding.ownerId,
        ownerKind: finding.ownerKind,
        repair: finding.remediation.instruction,
        repairArea: stageLabel(finding.remediation.stageId),
        severity: finding.severity === 'hard' ? '必须修复' : '建议复核',
      })),
      hardIssueCount: hardFindings.length,
      message:
        report.result.status === 'passing'
          ? softFindings.length === 0
            ? '故事检查通过，没有发现阻止进入剧本的问题。'
            : `故事检查通过，另有 ${String(softFindings.length)} 条建议需要你决定是否接受。`
          : `发现 ${String(hardFindings.length)} 个必须先修复的问题，暂时不能交给剧本。`,
      projectName,
      softIssueCount: softFindings.length,
      status: report.result.status,
      validationReportId: report.result.validationReportId,
      validationReportVersionId: report.result.validationReportVersionId,
    };
  }

  public async prepareScriptHandoff(reason: string) {
    const { projectName } = await this.#queries.getWorkflowStatus();
    const workflow = await this.#loadWorkflow();
    if (workflow.status === 'complete') {
      const completedWorkspace = await this.#loadFinalizationWorkspace();
      if (completedWorkspace.handoffIsCurrent && completedWorkspace.currentHandoff !== null) {
        return {
          contractVersion: 1,
          message: '当前故事版本已经交给剧本，可以继续生成和打磨分集剧本。',
          progress: workflow.progress,
          projectName,
          status: 'already_ready',
        };
      }
      throw new ProjectAgentToolError(
        'SCRIPT_HANDOFF_STALE',
        '故事完成后正式内容又发生了变化，请重新检查并确认故事。',
      );
    }
    if (workflow.activeStageId !== 'script_handoff') {
      throw new ProjectAgentToolError(
        'SCRIPT_HANDOFF_NOT_READY',
        `当前正在处理“${activeStageLabel(workflow)}”。请先完成故事检查并明确确认检查结果。`,
      );
    }

    const before = await this.#loadFinalizationWorkspace();
    const validationReportVersionId = requireWorkflowRef(workflow, 'validation_report_version');
    if (
      !before.reportIsCurrent ||
      before.currentReport?.status !== 'passing' ||
      before.currentReport.validationReportVersionId !== validationReportVersionId
    ) {
      throw new ProjectAgentToolError(
        'PASSING_VALIDATION_REQUIRED',
        '当前故事还没有一份有效且通过的检查报告，请先重新检查故事。',
      );
    }

    let handoff = before.currentHandoff;
    if (!before.handoffIsCurrent || handoff === null) {
      const created = narrativeCreateScriptHandoffResponseSchema.parse(
        await this.#kernel.request(
          createNarrativeCreateScriptHandoffRequest(randomUUID(), {
            expectedCurrentScriptHandoffVersionId:
              before.currentHandoff?.scriptHandoffVersionId ?? null,
            expectedPlotPlanVersionId: requireWorkflowRef(workflow, 'plot_plan_version'),
            expectedStoryBaselineId: requireWorkflowRef(workflow, 'story_baseline'),
            idempotencyKey: randomUUID(),
            projectId: this.#requireProjectId(),
            reason,
            validationReportVersionId,
          }),
        ),
      );
      if (!created.ok) throw kernelFailure(created.error);
      handoff = created.result;
    }

    const completed = narrativeCompleteStoryWorkflowStageResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
          expectedWorkflowVersion: workflow.version,
          idempotencyKey: randomUUID(),
          projectId: this.#requireProjectId(),
          reason,
          stageId: 'script_handoff',
        }),
      ),
    );
    if (!completed.ok) throw kernelFailure(completed.error);
    return {
      contractVersion: 1,
      message: '已锁定当前故事、剧情规划和检查报告，剧本可以从这个版本继续创作。',
      progress: completed.result.progress,
      projectName,
      status: handoff.status,
    };
  }

  async #loadWorkflow(): Promise<StoryDevelopmentWorkflow> {
    const response = narrativeGetStoryWorkflowResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetStoryWorkflowRequest(randomUUID(), this.#requireProjectId()),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadFinalizationWorkspace() {
    const response = narrativeGetStoryFinalizationWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetStoryFinalizationWorkspaceRequest(randomUUID(), this.#requireProjectId()),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  #requireProjectId(): string {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.#projectId;
  }
}

function requireWorkflowRef(workflow: StoryDevelopmentWorkflow, kind: WorkflowRefKind): string {
  for (const stage of workflow.stages.toReversed()) {
    const match = stage.completion?.output.refs.find((ref) => ref.kind === kind);
    if (match !== undefined) return match.refId;
  }
  throw new ProjectAgentToolError(
    'WORKFLOW_INPUT_MISSING',
    '当前创作步骤缺少已经确认的正式输入，请返回前一步检查并确认。',
  );
}

function activeStageLabel(workflow: StoryDevelopmentWorkflow): string {
  return (
    workflow.stages.find((stage) => stage.isActive)?.label ?? stageLabel(workflow.activeStageId)
  );
}

function stageLabel(stageId: StoryWorkflowStageId): string {
  return {
    creative_brief: '创作设定',
    plot_structure: '剧情结构',
    scene_planning: '场景规划',
    script_handoff: '剧本交接',
    storyline: '故事线',
    story_core: '故事核心',
    validation: '故事检查',
    world_building: '人物与世界',
  }[stageId];
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  return new ProjectAgentToolError(error.code, error.message);
}
