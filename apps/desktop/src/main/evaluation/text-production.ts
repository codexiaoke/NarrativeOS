import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import {
  createProjectCreateRequest,
  projectDetailsSchema,
  createCreativeDocumentWriteStoryRequest,
  storyDocumentWriteContentSchema,
  createCreativeDocumentWriteCharactersRequest,
  mainAgentCharacterDesignContentSchema,
  createCreativeDocumentWriteStorylineRequest,
  mainAgentStorylineDesignContentSchema,
  createNarrativeCommitMainAgentScreenplayEpisodeRequest,
  mainAgentScreenplaySceneBaseSchema,
  episodeScreenplayDocumentContentSchema,
  createCreativeDocumentGetSeriesContextRequest,
  seriesCreativeDocumentContextSchema,
  createProductionGetDirectingWorkspaceRequest,
  directingWorkspaceSchema,
  createProductionGetAutonomousSceneCreationRequest,
  autonomousSceneCreationRunSchema,
  createProductionGetShotWorkspaceRequest,
  shotWorkspaceSchema,
  createProductionGetStoryboardWorkspaceRequest,
  storyboardWorkspaceSchema,
  createProductionGetStoryboardReleaseWorkspaceRequest,
  storyboardReleaseWorkspaceSchema,
  createProductionGetSceneMediaHandoffRequest,
  sceneMediaGenerationWorkspaceSchema,
  type TextModelSettings,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

type Runtime = Pick<DshRuntimeAdapter, 'startSession' | 'sendMessage' | 'cancel'>;
type Invoke = (request: Parameters<KernelClient['request']>[0]) => Promise<unknown>;

/** Real main-Agent conversation, child text models and Kernel persistence; no media executor.
 * The archived screenplay is a replay fixture, not newly generated text acceptance. */
export async function evaluateTextProduction(options: {
  replayProjectId?: string | undefined;
  creationMessage?: string | undefined;
  directorChange?: 'preserve' | 'revise';
  runtime: Runtime;
  events: readonly RuntimeEvent[];
  kernel: KernelClient;
  settings: TextModelSettings;
  projectRoot: string;
  evidenceRoot: string;
  assertAvailable: () => void;
}) {
  const invoke: Invoke = async (request) => {
    const response = await options.kernel.request(request);
    if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
    return response.result;
  };
  const projectId =
    options.replayProjectId ?? (await seedTide(invoke, options.projectRoot, options.settings));
  const context = async () =>
    seriesCreativeDocumentContextSchema.parse(
      await invoke(createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId })),
    );
  const before = await context();
  const source = directingWorkspaceSchema.parse(
    await invoke(
      createProductionGetDirectingWorkspaceRequest(randomUUID(), {
        projectId,
        scriptSceneId: null,
      }),
    ),
  );
  const scene = source.scenes.find(
    (item) => item.scene.episodeNumber === 1 && item.scene.sceneNumber === 6,
  )?.scene;
  if (!scene) throw new Error('Tide replay has no sixth formal scene.');
  const scriptSceneId = scene.scriptSceneId;
  const sessionId = options.runtime.startSession(`eval-production-${randomUUID()}`, projectId);
  const runIds: string[] = [];
  const messages: string[] = [];
  const phases: Record<string, unknown>[] = [];
  let failure: string | undefined;
  let production: Awaited<ReturnType<typeof snapshot>> | undefined;
  let readback: Awaited<ReturnType<typeof snapshot>> | undefined;
  let initialProduction: Awaited<ReturnType<typeof snapshot>> | undefined;
  const checkpoint = async () =>
    writeFile(
      path.join(options.evidenceRoot, 'text-production-checkpoint.json'),
      JSON.stringify(
        {
          projectId,
          sessionId,
          runIds,
          messages,
          expectedDirectorChange: options.directorChange ?? 'preserve',
          phases,
          failure,
          before,
          initialProduction,
          production,
          readback,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  const snapshot = async () => {
    const [directing, shots, board, release, handoff] = await Promise.all([
      invoke(
        createProductionGetDirectingWorkspaceRequest(randomUUID(), { projectId, scriptSceneId }),
      ),
      invoke(createProductionGetShotWorkspaceRequest(randomUUID(), { projectId, scriptSceneId })),
      invoke(
        createProductionGetStoryboardWorkspaceRequest(randomUUID(), { projectId, scriptSceneId }),
      ),
      invoke(
        createProductionGetStoryboardReleaseWorkspaceRequest(randomUUID(), {
          projectId,
          scriptSceneId,
          storyboardReleaseId: null,
        }),
      ),
      invoke(
        createProductionGetSceneMediaHandoffRequest(randomUUID(), { projectId, scriptSceneId }),
      ),
    ]);
    return {
      directing: directingWorkspaceSchema.parse(directing),
      shots: shotWorkspaceSchema.parse(shots),
      board: storyboardWorkspaceSchema.parse(board),
      release: storyboardReleaseWorkspaceSchema.parse(release),
      handoff: sceneMediaGenerationWorkspaceSchema.parse(handoff),
    };
  };
  const say = async (message: string) => {
    options.assertAvailable();
    messages.push(message);
    const { runId } = await options.runtime.sendMessage(sessionId, message);
    runIds.push(runId);
    await checkpoint();
    // A real revision can include two complete, independently partitioned semantic
    // reviews. Match text-workflow's repair window; the overall eval budget still applies.
    const deadline = Date.now() + 35 * 60_000;
    while (
      !options.events.some(
        (event) =>
          'runId' in event &&
          event.runId === runId &&
          ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
      )
    ) {
      options.assertAvailable();
      if (Date.now() >= deadline) {
        await options.runtime.cancel(sessionId);
        throw new Error('Visible Agent turn timed out.');
      }
      await delay(100);
    }
    const terminal = options.events.find(
      (event) =>
        'runId' in event &&
        event.runId === runId &&
        ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
    );
    if (terminal?.type !== 'run.completed')
      throw new Error(
        terminal?.type === 'run.failed' ? terminal.message : 'Visible Agent turn cancelled.',
      );
  };
  try {
    initialProduction = await snapshot();
    await say(
      options.creationMessage ??
        '请读取当前正式剧本第1集第6场（旧教室主动错过潮窗），自动完成这场的导演方案、镜头、纯文字关键画面和文字时间轴，检查后直接采用，不需要我逐层确认。保留海生主动摘表放在窗台、清禾没有走向门口以及“那就把话说完”的选择，不能改成意外被困。克制表演，动作和对白按原文顺序，不要为了整部10分钟强拉本场时长。不要改故事、人物或剧本，不生成图片、视频。',
    );
    let previousVersion: number | undefined;
    const deadline = Date.now() + 35 * 60_000;
    while (true) {
      options.assertAvailable();
      const run = autonomousSceneCreationRunSchema.parse(
        await invoke(
          createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
            projectId,
            scriptSceneId,
            runId: null,
          }),
        ),
      );
      if (run.version !== previousVersion) {
        previousVersion = run.version;
        phases.push({ observedAt: new Date().toISOString(), run });
        console.log(
          `[production] ${run.activeStageId ?? 'final'} ${run.status} ${run.progress.completed}/3`,
        );
        await checkpoint();
      }
      if (run.status === 'completed') break;
      if (['failed', 'blocked', 'cancelled'].includes(run.status))
        throw new Error(run.failure?.message ?? run.blocked?.message ?? `Production ${run.status}`);
      if (Date.now() >= deadline) throw new Error('Text production task timed out.');
      await delay(1000);
    }
    production = await snapshot();
    await checkpoint();
    await say(
      '现在读取刚才这场已保存的正式文字分镜和任务结果，并编译本场的文字生成规格，说明海生摘下手表到放在窗台如何拍、清禾的反应怎样接，以及已有的文字参考设计和缺少的实际图片。只总结实际保存和编译的内容，不修改镜头与分镜，不生成任何媒体，也不要把计划帧数说成实际视频时长。',
    );
    readback = await snapshot();
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    // Keep partially saved plans for diagnosis rather than losing all work after a failed stage.
    production ??= await snapshot().catch(() => undefined);
  }
  await checkpoint();
  const after = await context();
  const caseEvents = options.events.filter(
    (event) => 'runId' in event && runIds.includes(event.runId),
  );
  const tools = caseEvents.filter(
    (event) => event.type === 'tool.started' || event.type === 'tool.completed',
  );
  const panelIds = new Set(
    production?.board.currentTimingPlan?.items.flatMap((item) => item.panelVersionIds) ?? [],
  );
  const checks = {
    noException: failure === undefined,
    visibleTurnsCompleted:
      runIds.length === 2 &&
      runIds.every((id) =>
        caseEvents.some((event) => event.type === 'run.completed' && event.runId === id),
      ),
    formalSource: production?.directing.upstream?.creativeSource !== undefined,
    scriptPreserved: JSON.stringify(before.screenplays) === JSON.stringify(after.screenplays),
    storyPreserved: before.story?.current.versionId === after.story?.current.versionId,
    castPreserved: before.characters?.current.versionId === after.characters?.current.versionId,
    directingSaved: production?.directing.scenes[0]?.freshness.freshness === 'fresh',
    shotsSaved: (production?.shots.currentSequence?.items.length ?? 0) > 0,
    textPanelsSaved:
      panelIds.size > 0 &&
      production?.board.state === 'ready' &&
      production.board.currentTimingPlan?.shotSequenceVersionId ===
        production.shots.currentSequence?.shotSequenceVersionId &&
      production?.board.panelVersions.filter((panel) => panelIds.has(panel.panelVersionId))
        .length === panelIds.size,
    textOnly:
      panelIds.size > 0 &&
      production?.board.panelVersions
        .filter((panel) => panelIds.has(panel.panelVersionId))
        .every((panel) => panel.artifact === null) === true,
    textTimelineSaved:
      production?.release.state === 'released' &&
      production.release.currentAnimaticTimelineVersionId != null &&
      production.release.animaticTimelineVersions.some(
        (timeline) =>
          timeline.animaticTimelineVersionId ===
            production?.release.currentAnimaticTimelineVersionId &&
          timeline.timingPlanVersionId === production.board.currentTimingPlan?.timingPlanVersionId,
      ),
    textSpecificationCompiled:
      readback?.handoff.currentHandoff?.compilerVersion === 'nos.scene-media-handoff.compiler:v2' &&
      readback.handoff.currentHandoff.units.length > 0 &&
      readback.handoff.currentHandoff.units.every(
        (unit) => unit.textSpecification?.durationEvidence === 'planned',
      ),
    revisionSaved:
      options.replayProjectId === undefined ||
      initialProduction?.shots.currentSequence?.shotSequenceVersionId !==
        production?.shots.currentSequence?.shotSequenceVersionId,
    directingChangeMatchesRequestedScope:
      options.replayProjectId === undefined ||
      (initialProduction?.directing.scenes[0]?.stagingPlan != null &&
        production?.directing.scenes[0]?.stagingPlan != null &&
        (options.directorChange === 'revise'
          ? initialProduction.directing.scenes[0].stagingPlan.stagingPlanVersionId !==
            production.directing.scenes[0].stagingPlan.stagingPlanVersionId
          : initialProduction.directing.scenes[0].stagingPlan.stagingPlanVersionId ===
            production.directing.scenes[0].stagingPlan.stagingPlanVersionId)),
    readbackDidNotModify:
      production !== undefined &&
      readback !== undefined &&
      production.shots.currentSequence?.shotSequenceVersionId ===
        readback.shots.currentSequence?.shotSequenceVersionId &&
      production.board.currentTimingPlan?.timingPlanVersionId ===
        readback.board.currentTimingPlan?.timingPlanVersionId,
    noMediaToolCalls: !tools.some(
      (event) =>
        event.type === 'tool.started' &&
        /media_generation_(?:create|retry|adopt)/u.test(event.toolName),
    ),
  };
  return {
    projectId,
    sessionId,
    fixture: 'tide-archived-screenplay',
    evidenceScope: 'real-main-agent-and-production-text-models; upstream-is-replayed-fixture',
    messages,
    runIds,
    phases,
    failure,
    checks,
    passed: Object.values(checks).every(Boolean),
    before,
    initialProduction,
    after,
    production,
    readback,
    tools,
    finalText: caseEvents
      .filter((event) => event.type === 'message.completed')
      .map((event) => event.text)
      .join('\n'),
  };
}

async function seedTide(invoke: Invoke, projectRoot: string, settings: TextModelSettings) {
  const archive = path.join(projectRoot, 'docs/evaluations/2026-09-06/tide-project');
  const baseline = z
    .object({ documents: z.array(z.object({ document_type: z.string(), content: z.unknown() })) })
    .parse(JSON.parse(await readFile(path.join(archive, 'baseline.json'), 'utf8')));
  const getContent = (type: string) =>
    baseline.documents.find((document) => document.document_type === type)?.content;
  const script = episodeScreenplayDocumentContentSchema.parse(
    z
      .object({ content: z.unknown() })
      .parse(JSON.parse(await readFile(path.join(archive, 'screenplay-v1.json'), 'utf8'))).content,
  );
  const project = projectDetailsSchema.parse(
    await invoke(
      createProjectCreateRequest(randomUUID(), {
        name: '潮水把路还回来 · 文字制作验收',
        creationSource: 'blank',
        idempotencyKey: randomUUID(),
        deliveryClassification: {
          aspectRatio: '9:16',
          contentFormTermId: 'nos.delivery.form.short_drama',
          language: 'zh-CN',
          primaryPlatform: 'douyin',
          privacy: 'cloud-allowed',
          quality: 'premium',
          rights: 'original',
          structure: { kind: 'single', targetDurationSeconds: 600 },
        },
      }),
    ),
  );
  const projectId = project.projectId;
  const provenance = {
    projectId,
    changeSummary: '隔离回放已有潮水正式文档；不是本次模型生成。',
    modelId: settings.selection.modelId,
    providerId: settings.selection.providerId,
    skillVersion: '1',
  };
  await invoke(
    createCreativeDocumentWriteStoryRequest(randomUUID(), {
      ...provenance,
      content: storyDocumentWriteContentSchema.parse(getContent('story_design')),
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      skillName: 'original-series-development',
    }),
  );
  const characters = z
    .object({ characters: z.array(z.unknown()), summary: z.string() })
    .parse(getContent('character_design'));
  const relationships = z
    .object({ relationships: z.array(z.unknown()) })
    .parse(getContent('character_relationships'));
  await invoke(
    createCreativeDocumentWriteCharactersRequest(randomUUID(), {
      ...provenance,
      content: mainAgentCharacterDesignContentSchema.parse({ ...characters, ...relationships }),
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      idempotencyKey: randomUUID(),
      skillName: 'original-series-development',
    }),
  );
  const storyline = z
    .object({ events: z.array(z.unknown()), summary: z.string() })
    .parse(getContent('episode_storyline'));
  await invoke(
    createCreativeDocumentWriteStorylineRequest(randomUUID(), {
      ...provenance,
      content: mainAgentStorylineDesignContentSchema.parse(storyline),
      episodeNumbers: [1],
      expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
      mode: 'replace_all',
      idempotencyKey: randomUUID(),
      skillName: 'episode-storyline',
    }),
  );
  const sceneFields = new Set(Object.keys(mainAgentScreenplaySceneBaseSchema.shape));
  await invoke(
    createNarrativeCommitMainAgentScreenplayEpisodeRequest(randomUUID(), {
      projectId,
      modelId: settings.selection.modelId,
      providerId: settings.selection.providerId,
      skillName: 'screenplay-writing',
      skillVersion: '1',
      instruction: '隔离回放已有正式剧本，原文保持。',
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      content: {
        episodeNumber: 1,
        scenes: script.scenes.map((scene) =>
          mainAgentScreenplaySceneBaseSchema.parse(
            Object.fromEntries(Object.entries(scene).filter(([key]) => sceneFields.has(key))),
          ),
        ),
      },
    }),
  );
  return projectId;
}
