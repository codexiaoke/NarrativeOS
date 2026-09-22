import type { KernelClient } from '@narrativeos/kernel-client';
import { ProjectMediaGenerationToolService } from './project-media-generation-tool-service';
import type { MediaGenerationJobExecutor } from './media-generation-executor';
import type { ComfyUiWorkflowValidator } from './workflow-validation';
import { ProjectAgentToolError } from './project-agent-query-service';
import {
  ensureBundledCharacterReferencePreset,
  ensureRemoteCharacterTextPreset,
  ensureRemoteCharacterReferencePreset,
} from './project-image-tools';
import {
  persistTurnaroundExpressionCrop,
  persistTurnaroundFaceCrop,
  persistTurnaroundFullBodyCrop,
  persistTurnaroundVideoReferences,
} from './reference-image-crop';
import { ensureBundledMultiReferenceVideoPreset } from './project-video-tools';

/** UI actions and Agent tools use the same reference binding and workflow preparation. */
export function createProjectMediaService(
  kernel: KernelClient,
  projectId: string | null,
  executor: MediaGenerationJobExecutor | undefined,
  validateWorkflow: ComfyUiWorkflowValidator | undefined,
) {
  return new ProjectMediaGenerationToolService(
    kernel,
    projectId,
    executor,
    undefined,
    (input) => {
      if (input.workflow === 'storyboard-character-frame')
        return ensureBundledCharacterReferencePreset(kernel, validateWorkflow, input);
      if (!input.connection)
        throw new ProjectAgentToolError(
          'DEPENDENCY_ERROR',
          '当前没有可读取工作流库的 ComfyUI 连接。',
        );
      return ensureRemoteCharacterReferencePreset(kernel, validateWorkflow, {
        ...input,
        connection: input.connection,
      });
    },
    async (input) =>
      (
        await (
          input.view === 'expression_sheet'
            ? persistTurnaroundExpressionCrop
            : input.view === 'face_closeup'
              ? persistTurnaroundFaceCrop
              : persistTurnaroundFullBodyCrop
        )(kernel, input.projectId, input.artifactId, input.expectedSha256)
      ).crop,
    async (input) =>
      (
        await persistTurnaroundFullBodyCrop(
          kernel,
          input.projectId,
          input.artifactId,
          input.expectedSha256,
        )
      ).crop,
    (input) => ensureRemoteCharacterTextPreset(kernel, validateWorkflow, input),
    (input) => ensureBundledMultiReferenceVideoPreset(kernel, validateWorkflow, input),
    (input) =>
      persistTurnaroundVideoReferences(
        kernel,
        input.projectId,
        input.artifactId,
        input.expectedSha256,
      ),
  );
}
