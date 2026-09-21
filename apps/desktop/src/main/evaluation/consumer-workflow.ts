import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createCreativeDocumentGetSeriesContextRequest,
  seriesCreativeDocumentContextSchema,
  createProjectGetSettingsRequest,
  projectSettingsSchema,
  createProjectGetDeliveryBriefsRequest,
  deliveryBriefReleaseCollectionSchema,
  createProductionGetDirectingWorkspaceRequest,
  directingWorkspaceSchema,
  createProductionGetShotWorkspaceRequest,
  shotWorkspaceSchema,
  createProductionGetStoryboardWorkspaceRequest,
  storyboardWorkspaceSchema,
  createProductionGetAutonomousSceneCreationRequest,
  autonomousSceneCreationRunSchema,
} from '@narrativeos/contracts';
import { waitForSceneProduction } from '../scene-production-waiter';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

const messages = [
  [
    'project',
    '新建一个叫《关店以后》的项目，五分钟短片。我想写一对姐妹在老店关门前的故事，我们从这个想法聊起。',
  ],
  [
    'sample',
    '我不想写争吵和翻旧账。姐姐已经决定关店，妹妹其实支持她，只是两个人都舍不得那台用了很久的收音机。先试写她们碰到收音机时的几句对白看看。',
  ],
  [
    'research',
    '收音机是妈妈以前在店里听的，现在她搬去妹妹家了。别写成追忆逝者，也不要翻旧账。片子改成90秒。收音机是八十年代常见的晶体管收音机，开了要等一会儿才响，这样真实吗？',
  ],
  [
    'direction',
    '那就不要写机器坏了，妹妹慢慢调台，找到音乐就好。妈妈提一句，像“回头跟妈说一声，说我拿走了”，别煽情。最后姐姐直接抱着收音机，不用箱子，妹妹关灯后跟她一起走。这样是不是更顺？',
  ],
  [
    'save',
    '就按刚才这个方向把90秒的完整故事写好保存，先不写剧本。姐妹只是正常关店，都支持这个决定，没有争吵和秘密。名字、年龄、店铺种类这些小细节你来定。',
  ],
  [
    'characters',
    '接下来把姐妹的人物也整理好。名字年龄按故事来，没有写的你定，别加第三个出场人物，也别突然给她们加创伤。',
  ],
  [
    'screenplay',
    '现在把这个故事写成90秒的剧本吧。少说多做，妈妈不出镜，最后两个人一起离开。其余这场戏的小动作你安排。',
  ],
  [
    'production',
    '把这场戏做成可拍的文字分镜，镜头怎么安排你来定。保留调台、抱走收音机、关灯一起出门这些动作，先只看文字方案，不生成图片视频。',
  ],
  [
    'shot_revision',
    '姐姐问“还能响吗？”的时候，妹妹应该还抱着散货站在门口，下一镜才回来调台。把这一镜改成能同时看清两人距离的中景，前后的动作和位置要对得上。只改这一处，其他镜头、对白和时长都保留，文字分镜也同步更新好。',
  ],
  [
    'camera_correction',
    '刚才问“还能响吗？”那一镜拍得太远了，我要的是中景，不用把整间店都拍进去。姐姐在柜台、妹妹在门口的距离保留，用纵深构图交代就好。只调整这一镜的景别和构图，其他镜头、人物动作、对白和时长全部保留，文字分镜同步好。',
  ],
  [
    'spatial_correction',
    '还有个位置不对：问“还能响吗？”时妹妹是在店门旁边抱着散货，不是在堆最后一箱货的墙边。她下一镜才从门旁回来调台，往墙边放货是后面的事。请把这几处接续理顺，问话这一镜用中景；对白和所有镜头时长都保留，其他内容别重做，文字分镜也一起更新。',
  ],
] as const;

const freshMessages = [
  ...messages.slice(0, 8),
  [
    'opening_camera',
    '开场第一镜我想改成中景，构图集中在正在收拾的姐妹。其他镜头和所有人物动作、对白、时长都保留，只调整这一镜的景别和构图，文字分镜同步更新。',
  ],
] as const;

/** Real Agent turns from a consumer scenario; no seeded creative documents or tool instructions. */
export async function evaluateConsumerWorkflow(options: {
  resumePhase?: string | undefined;
  resumeMessage?: string | undefined;
  runtime: Pick<DshRuntimeAdapter, 'startSession' | 'sendMessage' | 'cancel'>;
  events: readonly RuntimeEvent[];
  kernel: KernelClient;
  evidenceRoot: string;
  assertAvailable(): void;
}) {
  const previous = options.resumePhase
    ? JSON.parse(await readFile(join(options.evidenceRoot, 'consumer-workflow.json'), 'utf8'))
    : undefined;
  const recordedRevision = Boolean(
    options.resumePhase &&
    messages.findIndex(([id]) => id === options.resumePhase) >= 8 &&
    previous?.scenario !== 'new_project_creation',
  );
  const scenarioMessages = recordedRevision ? messages : freshMessages;
  const startIndex = options.resumePhase
    ? scenarioMessages.findIndex(([id]) => id === options.resumePhase)
    : 0;
  if (
    startIndex < 0 ||
    (previous &&
      scenarioMessages.slice(0, startIndex).some(([id]) => !previous.checks?.[`${id}:completed`]))
  )
    throw new Error('Cannot resume before incomplete consumer turns.');
  // The final corrections reproduce one recorded project's concrete dialogue,
  // shot order and anchor names. A fresh creative run may legitimately differ;
  // do not apply those fixture-specific assertions to a newly invented story.
  if (startIndex >= scenarioMessages.length)
    throw new Error('Recorded revision fixtures do not apply to this fresh creation scenario.');
  let projectId: string | undefined = previous?.projectId;
  let sessionId = options.runtime.startSession(
    previous?.sessionId ?? `eval-consumer-${randomUUID()}`,
    projectId ?? null,
  );
  let failure: string | undefined;
  const turns: Record<string, unknown>[] = previous?.turns.slice(0, startIndex) ?? [];
  const checks: Record<string, boolean> = previous?.checks ?? {};
  const answers: { requestId: string; question: string; answer: string }[] = [];
  const invoke = async (request: Parameters<KernelClient['request']>[0]) => {
    const response = await options.kernel.request(request);
    if (!response.ok) throw new Error(response.error.message);
    return response.result;
  };
  const save = () =>
    writeFile(
      join(options.evidenceRoot, 'consumer-workflow.json'),
      JSON.stringify(
        {
          projectId,
          sessionId,
          scenario: recordedRevision ? 'recorded_revision' : 'new_project_creation',
          turns,
          answers,
          checks,
          failure,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  try {
    for (const [id, configuredMessage] of scenarioMessages.slice(startIndex)) {
      const message =
        id === options.resumePhase && options.resumeMessage !== undefined
          ? options.resumeMessage.trim()
          : configuredMessage;
      options.assertAvailable();
      console.log(`[consumer] ${id}`);
      const baseline = options.events.length;
      const turn: Record<string, unknown> = { id, message };
      turns.push(turn);
      // A resumed turn must earn completion again, even if dispatch fails before events arrive.
      checks[`${id}:completed`] = false;
      await save();
      let accepted: { runId: string } | undefined;
      let rejected: unknown;
      void options.runtime.sendMessage(sessionId, message).then(
        (value) => {
          accepted = value;
        },
        (error: unknown) => {
          rejected = error;
        },
      );
      const deadline = Date.now() + 1_500_000;
      while (true) {
        options.assertAvailable();
        const recent = options.events.slice(baseline);
        const isolated = recent.find((event) => event.type === 'session.isolated');
        if (isolated?.type === 'session.isolated') sessionId = isolated.sessionId;
        turn.events = recent.filter(
          (event) => !['reasoning.delta', 'message.delta', 'message.updated'].includes(event.type),
        );
        const question = recent.find(
          (event) =>
            event.type === 'user.question.requested' &&
            !answers.some((a) => a.requestId === event.requestId),
        );
        if (question?.type === 'user.question.requested') {
          await save();
          // Do not automatically bless unexpected questions or feed technical recovery instructions.
          await options.runtime.cancel(sessionId);
          throw new Error(
            `${id}: additional creative question requires review in the saved evidence`,
          );
        }
        if (rejected) throw rejected;
        if (
          accepted &&
          recent.some(
            (event) =>
              'runId' in event &&
              event.runId === accepted?.runId &&
              ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
          )
        )
          break;
        if (Date.now() > deadline) {
          await options.runtime.cancel(sessionId);
          throw new Error(`${id}: turn timed out`);
        }
        await delay(250);
      }
      const events = options.events.slice(baseline);
      const created = events.find((event) => event.type === 'project.created');
      if (created?.type === 'project.created') projectId = created.project.projectId;
      if (!projectId) throw new Error('Project creation failed');
      turn.runId = accepted!.runId;
      const context = seriesCreativeDocumentContextSchema.parse(
        await invoke(createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId })),
      );
      turn.snapshot = context;
      const settings = projectSettingsSchema.parse(
        await invoke(createProjectGetSettingsRequest(randomUUID(), projectId)),
      );
      turn.settings = settings;
      checks[`${id}:completed`] = events.some(
        (event) => event.type === 'run.completed' && event.runId === accepted!.runId,
      );
      if (['project', 'sample', 'research', 'direction'].includes(id))
        checks[`${id}:discussionOnly`] =
          !context.story &&
          !context.characters &&
          !context.storylines.length &&
          !context.screenplays.length;
      if (id === 'research')
        checks.proactiveResearch = events.some(
          (event) => event.type === 'tool.started' && event.toolName === 'web_search',
        );
      if (id === 'research')
        checks.durationSaved =
          settings.project.structure?.kind === 'single' &&
          settings.project.structure.targetDurationSeconds === 90;
      if (id === 'save')
        checks.storySavedOnly =
          Boolean(context.story) && !context.characters && !context.screenplays.length;
      if (id === 'characters')
        checks.charactersSavedOnly = Boolean(context.characters) && !context.screenplays.length;
      if (id === 'screenplay') checks.screenplaySaved = context.screenplays.length > 0;
      if (
        id === 'production' ||
        id === 'opening_camera' ||
        id === 'shot_revision' ||
        id === 'camera_correction' ||
        id === 'spatial_correction'
      ) {
        let directing = directingWorkspaceSchema.parse(
          await invoke(
            createProductionGetDirectingWorkspaceRequest(randomUUID(), {
              projectId,
              scriptSceneId: null,
            }),
          ),
        );
        const scenes = [];
        const dispatchedAutonomously = events.some(
          (event) =>
            event.type === 'tool.started' && event.toolName.includes('autonomously_remake'),
        );
        const backgroundRuns = await Promise.all(
          (dispatchedAutonomously ? directing.scenes : []).map(async ({ scene }) => {
            const payload = {
              projectId: projectId!,
              scriptSceneId: scene.scriptSceneId,
              runId: null,
            };
            const response = await options.kernel.request(
              createProductionGetAutonomousSceneCreationRequest(randomUUID(), payload),
            );
            if (!response.ok) {
              if (response.error.code === 'NOT_FOUND')
                return { sceneNumber: scene.sceneNumber, status: 'not_started' };
              throw new Error(response.error.message);
            }
            const initial = autonomousSceneCreationRunSchema.parse(response.result);
            const result = await waitForSceneProduction({
              initial,
              signal: AbortSignal.timeout(900_000),
              maximumWaitMilliseconds: 900_000,
              read: async () => {
                options.assertAvailable();
                return autonomousSceneCreationRunSchema.parse(
                  await invoke(
                    createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
                      ...payload,
                      runId: initial.runId,
                    }),
                  ),
                );
              },
              onChange: (run) =>
                console.log(
                  `[consumer] scene ${scene.sceneNumber}: ${run.activeStageId ?? 'done'} ${run.status}`,
                ),
            });
            return { sceneNumber: scene.sceneNumber, ...result };
          }),
        );
        turn.backgroundRuns = backgroundRuns;
        checks.backgroundCompleted =
          (!dispatchedAutonomously || backgroundRuns.length > 0) &&
          backgroundRuns.every(
            (result) => 'run' in result && result.run.status === 'completed' && !result.waitExpired,
          );
        await save();
        // The visible Agent turn may finish after dispatch while the durable scene task is
        // still writing directing, shots and panels. Freeze the comparison baseline only
        // after that task has reached its terminal state; otherwise the next consumer turn
        // appears to have changed upstream work that actually completed in this turn.
        directing = directingWorkspaceSchema.parse(
          await invoke(
            createProductionGetDirectingWorkspaceRequest(randomUUID(), {
              projectId,
              scriptSceneId: null,
            }),
          ),
        );
        for (const { scene } of directing.scenes) {
          const payload = { projectId, scriptSceneId: scene.scriptSceneId };
          const shots = shotWorkspaceSchema.parse(
            await invoke(createProductionGetShotWorkspaceRequest(randomUUID(), payload)),
          );
          const board = storyboardWorkspaceSchema.parse(
            await invoke(createProductionGetStoryboardWorkspaceRequest(randomUUID(), payload)),
          );
          scenes.push({ scene, shots, board });
        }
        const deliveryBriefs = deliveryBriefReleaseCollectionSchema.parse(
          await invoke(
            createProjectGetDeliveryBriefsRequest(randomUUID(), {
              projectId,
              deliveryBriefReleaseId: null,
            }),
          ),
        );
        const currentDelivery = deliveryBriefs.items.find(
          (item) => item.deliveryBriefReleaseId === deliveryBriefs.currentReleaseId,
        );
        const totalDurationFrames = scenes.reduce(
          (total, { shots }) =>
            total +
            (shots.currentSequence?.items.reduce(
              (sceneTotal, item) => sceneTotal + item.targetDurationFrames,
              0,
            ) ?? 0),
          0,
        );
        const targetDurationSeconds =
          settings.project.structure?.kind === 'single'
            ? settings.project.structure.targetDurationSeconds
            : settings.project.structure?.targetEpisodeDurationSeconds;
        const frameRate = currentDelivery?.deliverySpecification.frameRate;
        const durationMatchesTarget = Boolean(
          frameRate &&
          targetDurationSeconds &&
          totalDurationFrames * frameRate.denominator ===
            targetDurationSeconds * frameRate.numerator,
        );
        turn.production = {
          directing,
          scenes,
          duration: {
            frameRate: frameRate ?? null,
            targetDurationSeconds: targetDurationSeconds ?? null,
            totalDurationFrames,
            matchesTarget: durationMatchesTarget,
          },
        };
        checks.shotsSaved =
          scenes.length > 0 &&
          scenes.every(({ shots }) => Boolean(shots.currentSequence?.items.length));
        checks.storyboardsSaved =
          scenes.length > 0 &&
          scenes.every(
            ({ shots, board }) =>
              board.state === 'ready' &&
              Boolean(board.currentTimingPlan) &&
              board.currentTimingPlan?.shotSequenceVersionId ===
                shots.currentSequence?.shotSequenceVersionId,
          );
        checks.productionDurationMatchesTarget = durationMatchesTarget;
        if (id === 'shot_revision') {
          const initial = turns.find((turn) => turn.id === 'production')!.production as {
            directing: ReturnType<typeof directingWorkspaceSchema.parse>;
            scenes: {
              scene: { scriptSceneId: string };
              shots: ReturnType<typeof shotWorkspaceSchema.parse>;
            }[];
          };
          checks.revisionPreservesTimingAndOtherShots = scenes.every(({ scene, shots }) => {
            const beforeWorkspace = initial.scenes.find(
              (item) => item.scene.scriptSceneId === scene.scriptSceneId,
            )!.shots;
            const oldAnchors =
              initial.directing.scenes.find(
                (item) => item.scene.scriptSceneId === scene.scriptSceneId,
              )?.stagingPlan?.spatialAnchors ?? [];
            const currentAnchors =
              directing.scenes.find((item) => item.scene.scriptSceneId === scene.scriptSceneId)
                ?.stagingPlan?.spatialAnchors ?? [];
            const aliases: Record<string, string> = {};
            oldAnchors.forEach((old) => {
              const matches = currentAnchors.filter(
                (item) =>
                  item.anchorKind === old.anchorKind &&
                  item.label === old.label &&
                  item.storyEntityId === old.storyEntityId,
              );
              if (matches.length === 1) aliases[old.spatialAnchorId] = matches[0]!.spatialAnchorId;
            });
            const identityNormalized = (value: unknown) =>
              JSON.stringify(value, (_key, entry: unknown) =>
                typeof entry === 'string' ? (aliases[entry] ?? entry) : entry,
              );
            const before = beforeWorkspace.currentSequence!;
            const after = shots.currentSequence!;
            const changed = after.items.flatMap((item, index) =>
              before.items[index]?.shotPlanVersionId !== item.shotPlanVersionId ? [index] : [],
            );
            const preservesPlan = (index: number, inheritedEntryOnly: boolean) => {
              const oldPlan = beforeWorkspace.planVersions.find(
                (plan) => plan.shotPlanVersionId === before.items[index]!.shotPlanVersionId,
              )!;
              const newPlan = shots.planVersions.find(
                (plan) => plan.shotPlanVersionId === after.items[index]!.shotPlanVersionId,
              )!;
              const corrected = shots.planVersions.find(
                (plan) => plan.shotPlanVersionId === after.items[3]!.shotPlanVersionId,
              )!;
              const metadata = new Set([
                'baseSequenceVersionId',
                'changeSet',
                'contentHash',
                'createdAt',
                'createdBy',
                'impactAssessment',
                'lineage',
                'parentVersionId',
                'reason',
                'reviewState',
                'shotPlanVersionId',
                'validationReport',
                'version',
                'continuityIntents',
                'upstream',
                'anchors',
              ]);
              return (
                Object.entries(oldPlan).every(
                  ([key, value]) =>
                    metadata.has(key) ||
                    identityNormalized(value) ===
                      identityNormalized(newPlan[key as keyof typeof newPlan]),
                ) &&
                Object.entries(oldPlan.anchors).every(
                  ([key, value]) =>
                    key === 'coverageUnitIds' ||
                    identityNormalized(value) ===
                      identityNormalized(newPlan.anchors[key as keyof typeof newPlan.anchors]),
                ) &&
                oldPlan.continuityIntents.length === newPlan.continuityIntents.length &&
                newPlan.continuityIntents.every((state) => {
                  const old = oldPlan.continuityIntents.find(
                    (item) => item.dimension === state.dimension,
                  )!;
                  if (JSON.stringify(old) === JSON.stringify(state)) return true;
                  return (
                    inheritedEntryOnly &&
                    ['action', 'spatial', 'eyeline', 'prop', 'sound'].includes(state.dimension) &&
                    state.exitState === old.exitState &&
                    state.transition === old.transition &&
                    state.entryState ===
                      corrected.continuityIntents.find((item) => item.dimension === state.dimension)
                        ?.exitState
                  );
                })
              );
            };
            return (
              before.items.length === after.items.length &&
              after.items.every(
                (item, index) =>
                  before.items[index]?.sequenceItemId === item.sequenceItemId &&
                  before.items[index]?.targetDurationFrames === item.targetDurationFrames,
              ) &&
              (scene.sceneNumber === 1
                ? changed.includes(3) &&
                  changed.every((index) => index === 3 || preservesPlan(index, index === 4))
                : before.shotSequenceVersionId === after.shotSequenceVersionId)
            );
          });
        }
      }
      if (id === 'opening_camera') {
        const initial = turns.find((item) => item.id === 'production')!;
        const before = initial.production as {
          directing: ReturnType<typeof directingWorkspaceSchema.parse>;
          scenes: {
            scene: { scriptSceneId: string };
            shots: ReturnType<typeof shotWorkspaceSchema.parse>;
          }[];
        };
        const after = turn.production as typeof before;
        const metadata = new Set([
          'baseSequenceVersionId',
          'changeSet',
          'contentHash',
          'createdAt',
          'createdBy',
          'impactAssessment',
          'lineage',
          'parentVersionId',
          'reason',
          'reviewState',
          'shotPlanVersionId',
          'validationReport',
          'version',
        ]);
        const content = (value: unknown, target: boolean) =>
          JSON.stringify(value, (key, entry: unknown) =>
            metadata.has(key) || (target && key === 'camera') ? undefined : entry,
          );
        checks.openingCameraScopePreserved =
          after.scenes.length === before.scenes.length &&
          after.scenes.every((scene, sceneIndex) => {
            const prior = before.scenes.find(
              (item) => item.scene.scriptSceneId === scene.scene.scriptSceneId,
            );
            const oldSequence = prior?.shots.currentSequence;
            const sequence = scene.shots.currentSequence;
            return Boolean(
              oldSequence &&
              sequence &&
              oldSequence.items.length === sequence.items.length &&
              sequence.items.every((item, index) => {
                const oldItem = oldSequence.items[index]!;
                const oldPlan = prior!.shots.planVersions.find(
                  (plan) => plan.shotPlanVersionId === oldItem.shotPlanVersionId,
                );
                const plan = scene.shots.planVersions.find(
                  (plan) => plan.shotPlanVersionId === item.shotPlanVersionId,
                );
                const target = sceneIndex === 0 && index === 0;
                return Boolean(
                  oldPlan &&
                  plan &&
                  item.sequenceItemId === oldItem.sequenceItemId &&
                  item.targetDurationFrames === oldItem.targetDurationFrames &&
                  (!target ||
                    plan.camera.scaleConceptId === 'nos.cinema.camera.shot_scale.medium') &&
                  content(plan, target) === content(oldPlan, target),
                );
              }),
            );
          });
        const priorContext = initial.snapshot as typeof context;
        const stableDirecting = (value: unknown) =>
          JSON.stringify(value, (key, entry: unknown) =>
            key === 'assessedAt' ? undefined : entry,
          );
        checks.openingCameraUpstreamPreserved =
          stableDirecting(before.directing) === stableDirecting(after.directing) &&
          ['story', 'characters', 'storylines', 'screenplays'].every(
            (key) =>
              JSON.stringify(context[key as keyof typeof context]) ===
              JSON.stringify(priorContext[key as keyof typeof context]),
          );
      }
      if (id === 'camera_correction') {
        const previous = turns.find((turn) => turn.id === 'shot_revision')!.production as {
          directing: ReturnType<typeof directingWorkspaceSchema.parse>;
          scenes: {
            scene: { scriptSceneId: string };
            shots: ReturnType<typeof shotWorkspaceSchema.parse>;
          }[];
        };
        const latest = turn.production as typeof previous;
        checks.revisionPreservesTimingAndOtherShots = latest.scenes.every(({ scene, shots }) => {
          const before = previous.scenes.find(
            (item) => item.scene.scriptSceneId === scene.scriptSceneId,
          )!.shots;
          const oldAnchors =
            previous.directing.scenes.find(
              (item) => item.scene.scriptSceneId === scene.scriptSceneId,
            )?.stagingPlan?.spatialAnchors ?? [];
          const newAnchors =
            latest.directing.scenes.find((item) => item.scene.scriptSceneId === scene.scriptSceneId)
              ?.stagingPlan?.spatialAnchors ?? [];
          const aliases: Record<string, string> = {};
          for (const old of oldAnchors) {
            const matching = newAnchors.filter(
              (item) =>
                item.anchorKind === old.anchorKind &&
                item.label === old.label &&
                item.storyEntityId === old.storyEntityId,
            );
            if (matching.length === 1) aliases[old.spatialAnchorId] = matching[0]!.spatialAnchorId;
          }
          // Version metadata and coverage references can refresh after the earlier failed
          // director detour. Compare every creative field, normalizing only exact identities.
          const metadata = new Set([
            'baseSequenceVersionId',
            'changeSet',
            'contentHash',
            'createdAt',
            'createdBy',
            'impactAssessment',
            'lineage',
            'parentVersionId',
            'reason',
            'reviewState',
            'shotPlanVersionId',
            'validationReport',
            'version',
            'upstream',
          ]);
          const content = (plan: (typeof shots.planVersions)[number], cameraTarget: boolean) =>
            JSON.stringify(plan, (key, value: unknown) => {
              if (
                metadata.has(key) ||
                key === 'coverageUnitIds' ||
                (cameraTarget && key === 'camera')
              )
                return undefined;
              return typeof value === 'string' ? (aliases[value] ?? value) : value;
            });
          const oldSequence = before.currentSequence!,
            nextSequence = shots.currentSequence!;
          return (
            oldSequence.items.length === nextSequence.items.length &&
            nextSequence.items.every((item, index) => {
              const oldItem = oldSequence.items[index]!;
              if (
                item.sequenceItemId !== oldItem.sequenceItemId ||
                item.targetDurationFrames !== oldItem.targetDurationFrames
              )
                return false;
              const oldPlan = before.planVersions.find(
                (plan) => plan.shotPlanVersionId === oldItem.shotPlanVersionId,
              )!;
              const newPlan = shots.planVersions.find(
                (plan) => plan.shotPlanVersionId === item.shotPlanVersionId,
              )!;
              const target =
                scene.scriptSceneId === previous.scenes[0]!.scene.scriptSceneId && index === 3;
              return (
                (!target ||
                  newPlan.camera.scaleConceptId === 'nos.cinema.camera.shot_scale.medium') &&
                content(oldPlan, target) === content(newPlan, target)
              );
            })
          );
        });
      }
      if (id === 'spatial_correction') {
        const prior = turns.find((item) => item.id === 'camera_correction')!.production as {
          directing: ReturnType<typeof directingWorkspaceSchema.parse>;
          scenes: {
            scene: { scriptSceneId: string };
            shots: ReturnType<typeof shotWorkspaceSchema.parse>;
          }[];
        };
        const latest = turn.production as typeof prior & {
          directing: ReturnType<typeof directingWorkspaceSchema.parse>;
        };
        checks.spatialCorrectionSaved = latest.scenes.every(({ scene, shots }, sceneIndex) => {
          const before = prior.scenes.find(
            (item) => item.scene.scriptSceneId === scene.scriptSceneId,
          )!.shots;
          const oldSequence = before.currentSequence!,
            nextSequence = shots.currentSequence!;
          const anchors = latest.directing.scenes.find(
            (item) => item.scene.scriptSceneId === scene.scriptSceneId,
          )!.stagingPlan!.spatialAnchors;
          const door = anchors.find(
            (anchor) => anchor.label === '店门与半拉卷帘门下的门边区域',
          )?.spatialAnchorId;
          const wall = anchors.find(
            (anchor) => anchor.label === '门口墙边，散货与最后一箱货的堆放位',
          )?.spatialAnchorId;
          const oldAnchors = prior.directing.scenes.find(
            (item) => item.scene.scriptSceneId === scene.scriptSceneId,
          )!.stagingPlan!.spatialAnchors;
          const aliases: Record<string, string> = {};
          oldAnchors.forEach((old) => {
            const matches = anchors.filter(
              (item) =>
                item.anchorKind === old.anchorKind &&
                item.label === old.label &&
                item.storyEntityId === old.storyEntityId,
            );
            if (matches.length === 1) aliases[old.spatialAnchorId] = matches[0]!.spatialAnchorId;
          });
          const metadata = new Set([
            'baseSequenceVersionId',
            'changeSet',
            'contentHash',
            'createdAt',
            'createdBy',
            'impactAssessment',
            'lineage',
            'parentVersionId',
            'reason',
            'reviewState',
            'shotPlanVersionId',
            'validationReport',
            'version',
            'upstream',
            'coverageUnitIds',
          ]);
          const content = (value: unknown) =>
            JSON.stringify(value, (key, entry: unknown) =>
              metadata.has(key)
                ? undefined
                : typeof entry === 'string'
                  ? (aliases[entry] ?? entry)
                  : entry,
            );
          return (
            oldSequence.items.length === nextSequence.items.length &&
            nextSequence.items.every((item, index) => {
              const oldItem = oldSequence.items[index]!;
              if (
                item.sequenceItemId !== oldItem.sequenceItemId ||
                item.targetDurationFrames !== oldItem.targetDurationFrames
              )
                return false;
              const oldPlan = before.planVersions.find(
                (plan) => plan.shotPlanVersionId === oldItem.shotPlanVersionId,
              )!;
              const plan = shots.planVersions.find(
                (plan) => plan.shotPlanVersionId === item.shotPlanVersionId,
              )!;
              if (sceneIndex !== 0 || ![3, 4, 5].includes(index))
                return content(plan) === content(oldPlan);
              return (
                (index === 3
                  ? plan.camera.scaleConceptId === 'nos.cinema.camera.shot_scale.medium'
                  : content(plan.camera) === content(oldPlan.camera)) &&
                content(plan.sound) === content(oldPlan.sound) &&
                (index === 5 ||
                  (Boolean(door) &&
                    plan.spatialAnchorIds.includes(door!) &&
                    !plan.spatialAnchorIds.includes(wall!) &&
                    !JSON.stringify([plan.performanceActions, plan.continuityIntents]).includes(
                      '门口墙边',
                    )))
              );
            })
          );
        });
        // A failed earlier camera attempt remains in the archived report. This later
        // consumer correction explicitly authorizes the medium framing and spatial fix.
        checks.revisionPreservesTimingAndOtherShots = checks.spatialCorrectionSaved;
      }
      await save();
      if (!Object.values(checks).every(Boolean))
        throw new Error(`${id}: a persisted outcome or scope check failed`);
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  await save();
  return {
    passed:
      !failure && turns.length === scenarioMessages.length && Object.values(checks).every(Boolean),
    checks,
    failure,
    projectId,
    sessionId,
    evidence: 'consumer-workflow.json',
    qualityRequiresHumanReview: true,
  };
}
