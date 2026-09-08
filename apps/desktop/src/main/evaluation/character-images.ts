import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  characterImageRoleMatches,
  createCreativeDocumentGetSeriesContextRequest,
  creativeDocumentGetSeriesContextResponseSchema,
} from '@narrativeos/contracts';
import type { evaluateImageFollowup } from './image-followup';
import { ProjectMediaGenerationToolService } from '../project-media-generation-tool-service';

// Run only against an isolated replay containing formal characters and real pending images.
export async function evaluateCharacterImages(
  options: Parameters<typeof evaluateImageFollowup>[0],
) {
  const context = creativeDocumentGetSeriesContextResponseSchema.parse(
    await options.kernel.request(
      createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId: options.projectId }),
    ),
  );
  if (!context.ok || !context.result.characterVisual)
    throw new Error('Formal character visual fixture required.');
  const visual = context.result.characterVisual;
  const service = new ProjectMediaGenerationToolService(
    options.kernel,
    options.projectId,
    options.executor,
  );
  const before = await service.getWorkspace({ waitSeconds: 0 });
  const characterJobs = before.jobs.filter(
    (job) =>
      job.targetType === 'character' &&
      job.candidates.some((candidate) => candidate.status === 'pending'),
  );
  if (characterJobs.length < 2)
    throw new Error('At least two real pending character image jobs required.');
  const sessionId = options.runtime.startSession(
    `character-images-${randomUUID()}`,
    options.projectId,
  );
  const message =
    '请读取当前正式人物视觉资料和图片工作区，核对每个人物的正面全身图片槽位。实际查看小林和梅姨已经生成的正面全身候选图片，说明可见问题，然后将这两张候选分别采用为各自的正式人物素材。本次明确要求采用这两张，不生成新图，不改文字设定。';
  const { runId } = await options.runtime.sendMessage(sessionId, message);
  const deadline = Date.now() + 600_000;
  while (
    !options.events.some(
      (event) =>
        'runId' in event &&
        event.runId === runId &&
        ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
    )
  ) {
    options.assertAvailable();
    if (Date.now() > deadline) {
      await options.runtime.cancel(sessionId);
      break;
    }
    await delay(200);
  }
  const after = await service.getWorkspace({ waitSeconds: 0 });
  const runEvents = options.events.filter((event) => 'runId' in event && event.runId === runId);
  const checks = {
    completed: runEvents.some((event) => event.type === 'run.completed'),
    readFormalContext: runEvents.some(
      (event) =>
        event.type === 'tool.started' &&
        event.toolName.includes('character_visual') &&
        event.toolName.includes('get_context'),
    ),
    inspectedBoth:
      runEvents.filter(
        (event) => event.type === 'tool.started' && event.toolName.includes('inspect_image'),
      ).length >= 2,
    noGeneration: after.jobs.length === before.jobs.length,
    adoptedAndBoundToSlots: characterJobs.every((job) => {
      const character = visual.current.content.characters.find(
        (entry) => entry.characterKey === job.targetId,
      );
      return (
        character !== undefined &&
        job.candidates
          .filter((candidate) => candidate.status === 'pending')
          .every((candidate) => {
            const asset = after.assets.find((entry) => entry.current.candidateId === candidate.id);
            return (
              asset !== undefined &&
              after.bindings.some(
                (binding) =>
                  binding.assetId === asset.id &&
                  binding.isPrimary &&
                  binding.targetId === character.characterKey &&
                  binding.targetType === 'character' &&
                  character.prompts.some((prompt) =>
                    characterImageRoleMatches(binding.role, prompt, character.name),
                  ),
              )
            );
          })
      );
    }),
    sceneStillPending: before.jobs
      .filter((job) => job.targetType === 'scene')
      .every((job) =>
        job.candidates
          .filter((candidate) => candidate.status === 'pending')
          .every((candidate) =>
            after.jobs.some((entry) =>
              entry.candidates.some(
                (result) => result.id === candidate.id && result.status === 'pending',
              ),
            ),
          ),
      ),
  };
  const result = {
    projectId: options.projectId,
    sessionId,
    runId,
    message,
    checks,
    passed: Object.values(checks).every(Boolean),
  };
  await writeFile(
    path.join(options.evidenceRoot, 'character-images.json'),
    JSON.stringify(
      {
        ...result,
        before,
        after,
        events: runEvents.filter(
          (event) => !['reasoning.delta', 'message.delta', 'message.updated'].includes(event.type),
        ),
      },
      null,
      2,
    ),
  );
  return result;
}
