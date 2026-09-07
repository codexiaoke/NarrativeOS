import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createCreativeDocumentGetSeriesContextRequest,
  seriesCreativeDocumentContextSchema,
  createCreativeDocumentGetProductionDesignRequest,
  productionDesignContextSchema,
  createProductionGetDirectingWorkspaceRequest,
  directingWorkspaceSchema,
  createProductionGetShotWorkspaceRequest,
  shotWorkspaceSchema,
  createProductionGetStoryboardWorkspaceRequest,
  storyboardWorkspaceSchema,
  createProductionGetStoryboardReleaseWorkspaceRequest,
  storyboardReleaseWorkspaceSchema,
  createProductionGetSceneMediaHandoffRequest,
  sceneMediaGenerationWorkspaceSchema,
  createProductionGetAutonomousSceneCreationRequest,
  productionGetAutonomousSceneCreationResponseSchema,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { narrativeCallableToolName, type DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import { completedWorkflowPrefix } from './workflow-resume';

export const TEXT_WORKFLOW_SOURCE_REVIEW_MESSAGE =
  '核对当前正式故事、人物及关系、第一集故事线和两场剧本，以用户创作要求和已保存的两场正文为准，修正旧上游中相矛盾的事实并保存。正文开场伞仍拆开、第二场才装好最后一根伞骨，因此不能在人物秘密或故事揭示中写梅姨早已修好；应表达她一边拖延告别一边完成准备送给小林的伞。逐项核对钥匙最后收进围裙口袋、伞从柜台边取来、交接发生在门外雨棚，以及结尾对白，修正故事线事件、状态和信息变化中的旧抽屉或架子等矛盾。按故事、人物与关系、故事线、剧本的依赖顺序逐层复核，不能只更新剧本来源而遗漏仍过期的中间资料。保留全部剧本正文、场景和元素身份、人物姓名年龄外貌、制作设计、导演、镜头和分镜。正文已经符合新事实时，保留底稿原文并保存来源复核版本，无需重写场景；再次审读已保存版本。人物视觉如只受剧情资料版本变化影响，核对世界和人物外貌均未变后确认来源，原样保留全部身份、装造和提示词。允许上述有依据的来源复核保存，不能静默清除过期标记。读回引用修正后的事实及对应正文依据，并确认依赖链已经核对完整；不要重新启动后台制作，不生成图片视频。';

const phases = [
  {
    id: 'project',
    message:
      '帮我新建原创真人写实短片《雨停之前》，一部约90秒，简体中文，16:9横屏，允许云端，精品质量。现代中国普通城市，两名成年人物：26岁的修伞学徒小林、56岁的店主梅姨。小林今晚要离城，想交还红色圆环的黄铜店门钥匙，梅姨不愿承认舍不得。只用修伞铺室内和店门外雨棚两个地点，最后梅姨收下钥匙又把修好的一把黄色长柄伞递给小林，让他自己选择什么时候回来。用动作表达牵挂，不靠事故、第三个人或身世秘密推进。先只建项目资料和创作要求，不写正文。',
  },
  {
    id: 'story',
    message:
      '按照刚才的创作要求，把这个完整短片的故事、世界、两个人物及关系、第一集正式故事线都设计并保存，直接完成，不需要分步确认。核心是离开者主动告别、留下者学会放手：交钥匙被回避，小林放下修伞工具坚持告别，梅姨终于在雨棚下收钥匙并递出修好的黄色长柄伞。红色圆环黄铜钥匙和黄色长柄伞贯穿前后，只有小林与梅姨。只完成故事和人物、故事线，下一步再写剧本。',
  },
  {
    id: 'screenplay',
    message:
      '现在写完并保存第一集完整剧本，再审读实际保存的正文，修复实质问题。只设两场：第一场修伞铺室内，小林试图交还钥匙、梅姨回避；第二场店门外雨棚，小林坚持告别，梅姨收下钥匙再递出修好的黄色长柄伞，离别完成。钥匙和伞的每次拿取、放下、传递要可见，两个地点之间交代人物出门以及物件怎么带出去。对白短而自然，结局完整。目标约90秒，要有行动推进，不用字数或虚标长停顿证明时长。你可以自主完成并保存返修，不需要我确认。不要生成分镜或媒体。',
  },
  {
    id: 'design',
    message:
      '现在为刚才的两场正式剧本建立文字视觉设计并保存：两个人物保持真人写实的固定身份、装造及英文参考图提示词；修伞铺和门外雨棚要有固定建筑、材质、布局、出入口、视线、灯光和天气规则；建立红色圆环黄铜店门钥匙与黄色长柄伞的固定道具设计。按实际剧本记录每场人物衣着、湿润程度、灯光天气及钥匙和伞起止位置、持有人、状态变化与动作依据。室内外门位要对应，不能为了视觉设计改变剧情。只准备正式文字设计，没有实际图片就说明没有；不要调用图片或视频生成。',
  },
  {
    id: 'design-continuity-review',
    message:
      '先核对实际保存的剧本与制作设计，再继续制作。入场状态是整场第一个动作之前，出场状态是整场最后一个动作之后，不是某次交接瞬间。黄伞若在第二场开头才修好并合拢，第一场出口和第二场入口都不能提前写成已修好、已合拢；第二场结尾撑开走入雨中，则第二场出口必须记到这个最终动作。核对店门从两侧进出是否物理一致：以正式正文为准，修正视觉设计新增的单向门限制，可设计为物理合理的双向可推门并统一两个地点的描述，不能把矛盾留给正文。只修正有矛盾的地点和逐场道具状态设计并保存，保留正确设计及全部剧本原文。对雨棚场中仍在店内的动作说明真实空间关系。读回引用各场首尾动作和对应起止状态，不能把本场开头动作完成的结果作为入场状态。不要生成导演、镜头或媒体。',
  },
  {
    id: 'pause-production',
    message:
      '先停止这两场仍在后台执行的文字制作任务，保留已经采用的导演、镜头、分镜和全部版本。没有运行中的任务就如实说明，不需要创建或重做任何内容。等我下一条要求核对事实后再继续制作。不要生成图片视频。',
  },
  {
    id: 'canonical-fact-review',
    message: TEXT_WORKFLOW_SOURCE_REVIEW_MESSAGE,
  },
  {
    id: 'tool-roll-design-review',
    message:
      '先核对正式剧本和已保存的两场制作设计。第一场正文明确小林从柜台拿起工具布卷，随后放回柜台；第二场没有重新挂回腰间的动作。但两场小林的装造说明都写“腰间挂深色帆布工具布卷”，与正文矛盾。请只修正两场小林装造说明里的这一错误：工具布卷按正文留在室内柜台，从柜台拿起并放回，第二场不随身带出。小林服装鞋子、其他人物装造、灯光天气、地点和钥匙黄伞状态全部保留，故事和剧本及人物视觉身份也保留。通过已有制作设计工具保存并读回原文依据和两场修正值；报告受影响制作来源，先不要重做导演、镜头或分镜，不生成图片视频。之后我会明确要求从这些修正后的来源继续制作。',
  },
  ...[1, 2].map((sceneNumber) => ({
    id: `production-${sceneNumber}`,
    message: `请读取刚才保存的正式剧本和视觉设计，自动完成第1集第${sceneNumber}场的导演调度、镜头、纯文字关键画面和文字时间轴，检查后直接采用，不需逐层确认。动作对白按原文，钥匙和伞不瞬移，人物和机位共用一套空间关系；与另一场保持出入门方向和人物装造连续。时长按实际行动和对白设计，不能为凑90秒凭空拖长。不要改故事、人物或剧本，不生成图片视频。`,
  })),
  {
    id: 'readback',
    message:
      '请读取这两场实际保存的正式导演、镜头、文字分镜和文字时间轴，分别编译两场的文字生成规格，再按页读取每场首个镜头实际保存的完整文字规格。总结两场之间如何切换、钥匙和伞怎样连续、人物和地点参考设计怎样进入镜头，区分已有文字设计与尚不存在的参考图片。准确报告计划帧数和计划时长，不当成实测片长。这一回合只读取已有作品和编译规格，不修改导演、镜头、分镜、剧本或视觉设计，不创建媒体生成任务。',
  },
  {
    id: 'prop-revision',
    message:
      '只把正式道具设计中黄铜店门钥匙的圆环由红色改为蓝色，其他形状、材质、两场状态和全部作品保留。保存新版本后检查哪些制作内容受影响，报告即可，先不要自动重做导演或镜头、不要生成媒体。',
  },
  {
    id: 'prop-restore',
    message:
      '撤销刚才钥匙圆环改蓝色这次修改，恢复到修改前的制作设计版本，读回确认仍是红色圆环、其他设计和两场状态与修改前一致。保留版本历史，不重写剧本，不自动重做导演镜头，不生成媒体。',
  },
  ...[1, 2].map((sceneNumber) => ({
    id: `quality-repair-${sceneNumber}`,
    message: `请实际返修《雨停之前》第1集第${sceneNumber}场已保存的文字镜头，然后检查、采用并更新这场纯文字关键画面和文字时间轴。读取正式剧本、当前镜头及制作设计，以各镜真实承担的动作和发声对白为准，逐镜核对动作前/后、人物位置视线、钥匙和黄伞的持有人与状态，不得把后续动作结果提前写到入口，也不得让出口退回已完成的动作。${sceneNumber === 1 ? '重点排演第6镜和第8镜，两镜均无实际发声对白，缓慢处理工具动作各仅安排3.5秒是否足够；对白仍留在原来承担发声的镜头，分别核对第7镜等相邻对白镜的原句与动作时间，不能把对白塞进这两个无声动作镜。' : '已发现第2镜修完折伞并走门口后出口仍修伞，第4镜接钥匙前已入口进袋、出口退回手中，第6镜递伞前入口已被小林持有，第7/8镜把撑伞入雨和目送结果提前到动作前。请逐项据正文修复，并核对所有相邻切点，不是只复制字符串通过连续性检查。'} 保留所有正式剧本、故事、视觉制作设计、导演版本、镜头身份和顺序及摄影设计，其他场完整保留；只修复本场错误的动作/空间/视线/物件状态及有依据的时长。自然排演每镜实际发声原句及动作，明确串行与并行，不能用动作字数换秒数，不能按比例拉长来凑目标。项目目标约90秒，本场没有固定总时长，若合理表演后全片仍不足请如实报告差额。直接完成必要镜头返修及下游同步，不需确认，不生成图片视频。`,
  })),
  {
    id: 'quality-readback',
    message:
      '读取两场返修后实际保存的导演、镜头、纯文字分镜和文字时间轴，重新编译两场文字生成规格并分页读取实际完整规格。另读取项目分镜制作总状态，报告两场各自计划帧数、时长、全片合计、与90秒目标的差额、缺失或过期场次。用实际原句和动作说明串行/并行及仍需真人朗读或视频预演验证的范围；不把计划秒数当成实测片长，也不把旧版本读回当成本次返修通过。这回合只读及编译文字规格，不能改正式作品或启动媒体任务。',
  },
];

/** No fixture writes: every business mutation must originate in a visible user turn. */
export async function evaluateTextWorkflow(options: {
  runtime: Pick<DshRuntimeAdapter, 'startSession' | 'sendMessage' | 'cancel'>;
  events: readonly RuntimeEvent[];
  kernel: KernelClient;
  evidenceRoot: string;
  resumeRoot?: string | undefined;
  stopAfterPhase?: string | undefined;
  assertAvailable: () => void;
}) {
  if (
    options.stopAfterPhase !== undefined &&
    !phases.some((phase) => phase.id === options.stopAfterPhase)
  )
    throw new Error(`Unknown workflow stop phase: ${options.stopAfterPhase}`);
  const invoke = async (request: Parameters<KernelClient['request']>[0]) => {
    const response = await options.kernel.request(request);
    if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
    return response.result;
  };
  let projectId: string | undefined;
  let completed: string[] = [];
  let failure: string | undefined;
  const turns: {
    id: string;
    runId: string;
    message: string;
    completed: boolean;
    finalText: string[];
    tools: RuntimeEvent[];
  }[] = [];
  const snapshots: Record<string, Awaited<ReturnType<typeof snapshot>>> = {};
  if (options.resumeRoot) {
    const previous = JSON.parse(
      await readFile(path.join(options.resumeRoot, 'text-workflow-checkpoint.json'), 'utf8'),
    );
    projectId = previous.projectId;
    completed = completedWorkflowPrefix(
      phases.map((phase) => phase.id),
      previous.completed,
    );
    Object.assign(snapshots, previous.snapshots);
    turns.push(...previous.turns);
  }
  const sessionId = options.runtime.startSession(
    `eval-workflow-${randomUUID()}`,
    projectId ?? null,
  );
  const snapshot = async () => {
    if (!projectId) throw new Error('No project-created event.');
    const context = seriesCreativeDocumentContextSchema.parse(
      await invoke(createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId })),
    );
    const design = productionDesignContextSchema.parse(
      await invoke(createCreativeDocumentGetProductionDesignRequest(randomUUID(), projectId)),
    );
    // Preserve canonical evidence even when a downstream stale-source gate correctly blocks reading.
    await writeFile(
      path.join(options.evidenceRoot, 'text-workflow-last-canonical-read.json'),
      JSON.stringify({ context, design }, null, 2),
      { mode: 0o600 },
    );
    const scenes = [];
    if (context.screenplays.length > 0) {
      const workspace = directingWorkspaceSchema.parse(
        await invoke(
          createProductionGetDirectingWorkspaceRequest(randomUUID(), {
            projectId,
            scriptSceneId: null,
          }),
        ),
      );
      for (const entry of workspace.scenes) {
        const scriptSceneId = entry.scene.scriptSceneId;
        const [directing, shots, board, release, handoff] = await Promise.all([
          invoke(
            createProductionGetDirectingWorkspaceRequest(randomUUID(), {
              projectId,
              scriptSceneId,
            }),
          ),
          invoke(
            createProductionGetShotWorkspaceRequest(randomUUID(), { projectId, scriptSceneId }),
          ),
          invoke(
            createProductionGetStoryboardWorkspaceRequest(randomUUID(), {
              projectId,
              scriptSceneId,
            }),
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
        scenes.push({
          sceneNumber: entry.scene.sceneNumber,
          scriptSceneId,
          directing: directingWorkspaceSchema.parse(directing),
          shots: shotWorkspaceSchema.parse(shots),
          board: storyboardWorkspaceSchema.parse(board),
          release: storyboardReleaseWorkspaceSchema.parse(release),
          handoff: sceneMediaGenerationWorkspaceSchema.parse(handoff),
        });
      }
    }
    return { context, design, scenes };
  };
  const checkpoint = () =>
    writeFile(
      path.join(options.evidenceRoot, 'text-workflow-checkpoint.json'),
      JSON.stringify(
        {
          projectId,
          sessionId,
          resumedFrom: options.resumeRoot,
          completed,
          failure,
          turns,
          snapshots,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
  try {
    for (const phase of phases) {
      if (options.stopAfterPhase !== undefined && completed.includes(options.stopAfterPhase)) break;
      if (completed.includes(phase.id)) continue;
      options.assertAvailable();
      const phaseBaseline = phase.id === 'tool-roll-design-review' ? await snapshot() : undefined;
      console.log(`[workflow] ${phase.id} starting`);
      const message =
        options.resumeRoot && turns.some((turn) => turn.id === phase.id)
          ? `这是中断后的同一项目续做，先核对已经正式保存的进度，保留已完成成果，不要重复新建项目。继续完成这条原始委托：${phase.message}`
          : phase.message;
      const { runId } = await options.runtime.sendMessage(sessionId, message);
      const turn = {
        id: phase.id,
        runId,
        message,
        completed: false,
        finalText: [] as string[],
        tools: [] as RuntimeEvent[],
      };
      turns.push(turn);
      await checkpoint();
      // Durable text production includes bounded child repairs. Keep the visible
      // acceptance deadline above two host waits; the overall run budget still applies.
      const deadline =
        Date.now() +
        (phase.id.startsWith('production-') || phase.id.startsWith('quality-repair-') ? 35 : 16) *
          60_000;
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
          throw new Error(`Visible Agent ${phase.id} turn timed out.`);
        }
        await delay(100);
      }
      const caseEvents = options.events.filter(
        (event) => 'runId' in event && event.runId === runId,
      );
      turn.tools = caseEvents.filter(
        (event) => event.type === 'tool.started' || event.type === 'tool.completed',
      );
      turn.finalText = caseEvents
        .filter((event) => event.type === 'message.completed')
        .map((event) => event.text);
      const created = options.events.find(
        (event) => event.type === 'project.created' && event.sessionId === sessionId,
      );
      if (created?.type === 'project.created') projectId = created.project.projectId;
      if (projectId) snapshots[phase.id] = await snapshot();
      const terminal = caseEvents.find((event) =>
        ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
      );
      if (terminal?.type !== 'run.completed')
        throw new Error(
          terminal?.type === 'run.failed' ? terminal.message : `Agent ${phase.id} cancelled.`,
        );
      if (!projectId) throw new Error('No project-created event.');
      const saved = snapshots[phase.id]!;
      if (
        phase.id === 'story' &&
        (!saved.context.story || !saved.context.characters || saved.context.storylines.length !== 1)
      )
        throw new Error('Story/cast/storyline not all formally saved.');
      if (
        phase.id === 'screenplay' &&
        saved.context.screenplays[0]?.current.content.scenes.length !== 2
      )
        throw new Error('The requested two-scene screenplay was not saved.');
      if (
        ['design', 'design-continuity-review'].includes(phase.id) &&
        (!saved.context.characterVisual ||
          saved.design.scenes.filter((scene) => scene.stateFreshness === 'current').length !== 2)
      )
        throw new Error('Character visuals and both scene conditions must be formally saved.');
      if (
        phase.id === 'design-continuity-review' &&
        JSON.stringify(saved.context.screenplays) !==
          JSON.stringify(snapshots.screenplay?.context.screenplays)
      )
        throw new Error('Canonical fact or design review changed the formal screenplay.');
      if (phase.id === 'pause-production') {
        for (const scene of saved.scenes) {
          const scriptSceneId =
            scene.shots.sceneRef?.scriptSceneId ?? scene.directing.scenes[0]?.scene.scriptSceneId;
          if (!scriptSceneId)
            throw new Error('Cannot verify cancellation without a canonical scene.');
          const task = productionGetAutonomousSceneCreationResponseSchema.parse(
            await options.kernel.request(
              createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
                projectId,
                scriptSceneId,
                runId: null,
              }),
            ),
          );
          if (!task.ok && task.error.code !== 'NOT_FOUND')
            throw new Error(`Cannot verify stopped task: ${task.error.code}`);
          if (task.ok && ['queued', 'running'].includes(task.result.status))
            throw new Error('Agent reported pause but a scene production task is still active.');
        }
      }
      if (phase.id === 'tool-roll-design-review') {
        if (!phaseBaseline) throw new Error('Design correction has no current baseline.');
        assertToolRollDesignRepairScope(phaseBaseline, saved);
      }
      if (phase.id === 'canonical-fact-review') {
        const prior = snapshots['pause-production']!;
        if (
          JSON.stringify(screenplayBodies(saved.context)) !==
          JSON.stringify(screenplayBodies(prior.context))
        )
          throw new Error(
            'Source review modified screenplay scenes, text, identities or target duration.',
          );
        if (
          JSON.stringify(saved.context.characterVisual?.current.content) !==
          JSON.stringify(prior.context.characterVisual?.current.content)
        )
          throw new Error('Source review regenerated approved character visuals.');
        const castIdentity = (context: Snapshot['context']) =>
          context.characters?.current.content.characters.map(
            ({ characterKey, name, description, appearance }) => ({
              characterKey,
              name,
              description,
              appearance,
            }),
          );
        if (
          JSON.stringify(castIdentity(saved.context)) !==
          JSON.stringify(castIdentity(prior.context))
        )
          throw new Error('Fact reconciliation changed character identities or appearances.');
        if (!currentSourceClosure(saved.context))
          throw new Error('Source review left stale direct or indirect formal dependencies.');
        const before = formalVersions(snapshots['pause-production']!);
        const after = formalVersions(saved);
        if (
          JSON.stringify({
            ...before,
            story: after.story,
            cast: after.cast,
            relationships: after.relationships,
            storylines: after.storylines,
            scripts: after.scripts,
            visual: after.visual,
          }) !== JSON.stringify(after)
        )
          throw new Error(
            'Story fact reconciliation modified unrelated formal production or design versions.',
          );
      }
      if (
        phase.id.startsWith('production-') &&
        !productionReady(
          saved.scenes.find((scene) => scene.sceneNumber === Number(phase.id.at(-1))),
        )
      )
        throw new Error(`${phase.id} has no current formal text production.`);
      if (phase.id.startsWith('quality-repair-')) {
        const sceneNumber = Number(phase.id.at(-1));
        const prior = snapshots[sceneNumber === 1 ? 'prop-restore' : 'quality-repair-1'];
        if (!prior) throw new Error('Quality repair has no saved baseline.');
        assertQualityRepairScope(prior, saved, sceneNumber - 1);
      }
      if (
        phase.id === 'quality-readback' &&
        JSON.stringify(formalVersions(saved)) !==
          JSON.stringify(formalVersions(snapshots['quality-repair-2']!))
      )
        throw new Error('Final quality readback modified formal work.');
      turn.completed = true;
      completed.push(phase.id);
      await checkpoint();
      console.log(`[workflow] ${phase.id} completed`);
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    console.log(`[workflow] failed: ${failure}`);
  }
  await checkpoint();
  const script = snapshots.screenplay?.context;
  const beforeReadback = snapshots['production-2'];
  const readback = snapshots.readback;
  const changed = snapshots['prop-revision'];
  const restored = snapshots['prop-restore'];
  const finalReadback = snapshots['quality-readback'];
  const checks = {
    noException: failure === undefined,
    qualityRepairsSaved:
      completed.includes('quality-repair-1') && completed.includes('quality-repair-2'),
    finalCurrentTextProduction:
      finalReadback?.scenes.length === 2 && finalReadback.scenes.every(productionReady),
    finalSpecificationsActuallyRead: turns.some(
      (turn) =>
        turn.id === 'quality-readback' &&
        turn.tools.some(
          (event) =>
            event.type === 'tool.started' &&
            event.toolName === narrativeCallableToolName('generation.read_scene_specifications'),
        ),
    ),
    projectTimingActuallyQueried: turns.some(
      (turn) =>
        turn.id === 'quality-readback' &&
        turn.tools.some(
          (event) =>
            event.type === 'tool.started' &&
            event.toolName === narrativeCallableToolName('storyboard.get_status'),
        ),
    ),
    finalSpecificationsCurrent:
      finalReadback?.scenes.length === 2 &&
      finalReadback.scenes.every((scene) =>
        scene.handoff.currentHandoff?.units.every(
          (unit) =>
            unit.textSpecification?.durationEvidence === 'planned' &&
            unit.textSpecification.sceneDesign?.stateFreshness === 'current',
        ),
      ),

    specificationsActuallyRead: turns.some(
      (turn) =>
        turn.id === 'readback' &&
        turn.tools.some(
          (event) =>
            event.type === 'tool.started' &&
            event.toolName === narrativeCallableToolName('generation.read_scene_specifications'),
        ),
    ),
    allNaturalLanguagePhasesCompleted: completed.length === phases.length,
    backgroundTasksPaused: completed.includes('pause-production'),
    canonicalFactReviewPreservedScreenplay:
      snapshots['canonical-fact-review'] !== undefined &&
      JSON.stringify(screenplayBodies(snapshots['canonical-fact-review'].context)) ===
        JSON.stringify(script && screenplayBodies(script)),
    canonicalSourcesReviewed:
      snapshots['canonical-fact-review'] !== undefined &&
      currentSourceClosure(snapshots['canonical-fact-review'].context),
    singleCreatedProject: snapshots.project?.context.project.projectId === projectId,
    formalStoryAndCast:
      script?.story != null &&
      script.characters?.current.content.characters.length === 2 &&
      script.characterRelationships != null &&
      script.storylines.length === 1,
    distinctFormalLocations:
      new Set(script?.screenplays[0]?.current.content.scenes.map((scene) => scene.location))
        .size === 2,
    characterVisualsSaved: snapshots.design?.context.characterVisual != null,
    sceneDesignsSaved:
      snapshots.design?.design.document?.current.content.locations.length === 2 &&
      snapshots.design.design.document.current.content.props.length >= 2 &&
      snapshots.design.design.scenes.every((scene) => scene.stateFreshness === 'current'),
    currentTextProduction: readback?.scenes.length === 2 && readback.scenes.every(productionReady),
    textSpecifications:
      readback?.scenes.length === 2 &&
      readback.scenes.every((scene) => {
        const units = scene.handoff.currentHandoff?.units;
        return (
          units !== undefined &&
          units.length > 0 &&
          units.every(
            (unit) =>
              unit.textSpecification?.durationEvidence === 'planned' &&
              unit.textSpecification.sceneDesign?.stateFreshness === 'current',
          )
        );
      }),
    readbackDidNotModify:
      beforeReadback !== undefined &&
      readback !== undefined &&
      JSON.stringify(formalVersions(beforeReadback)) === JSON.stringify(formalVersions(readback)),
    propChangeSaved:
      changed?.design.document != null &&
      readback?.design.document != null &&
      changed.design.document.current.versionId !== readback.design.document.current.versionId &&
      JSON.stringify(changed.design.document.current.content.props) !==
        JSON.stringify(readback.design.document.current.content.props),
    propRestoreRetainsHistory:
      restored?.design.document != null &&
      changed?.design.document != null &&
      readback?.design.document != null &&
      restored.design.document.current.versionNumber >
        changed.design.document.current.versionNumber &&
      JSON.stringify(restored.design.document.current.content) ===
        JSON.stringify(readback.design.document.current.content),
    screenplayPreservedThroughProduction:
      script !== undefined &&
      restored !== undefined &&
      JSON.stringify(snapshots['canonical-fact-review']?.context.screenplays) ===
        JSON.stringify(restored.context.screenplays),
    noMediaToolCalls: !turns.some((turn) =>
      turn.tools.some(
        (event) =>
          event.type === 'tool.started' &&
          /media_generation_(?:create|retry|adopt)/u.test(event.toolName),
      ),
    ),
  };
  return {
    projectId,
    sessionId,
    resumedFrom: options.resumeRoot,
    evidenceScope:
      'new-project-real-visible-agent-all-business-writes; text-only; no-measured-media-duration',
    stoppedAfterPhase: options.stopAfterPhase,
    completed,
    checks,
    failure,
    turns,
    passed: Object.values(checks).every(Boolean),
    checkpoint: 'text-workflow-checkpoint.json',
  };
}

// These projections keep acceptance tied to current formal versions, not merely nonempty history.
type Snapshot = {
  context: ReturnType<typeof seriesCreativeDocumentContextSchema.parse>;
  design: ReturnType<typeof productionDesignContextSchema.parse>;
  scenes: {
    directing: ReturnType<typeof directingWorkspaceSchema.parse>;
    shots: ReturnType<typeof shotWorkspaceSchema.parse>;
    board: ReturnType<typeof storyboardWorkspaceSchema.parse>;
    release: ReturnType<typeof storyboardReleaseWorkspaceSchema.parse>;
  }[];
};
function productionReady(scene: Snapshot['scenes'][number] | undefined) {
  if (!scene) return false;
  const timing = scene.board.currentTimingPlan;
  const panels = new Set(timing?.items.flatMap((item) => item.panelVersionIds) ?? []);
  return (
    scene.directing.scenes[0]?.freshness.freshness === 'fresh' &&
    panels.size > 0 &&
    scene.board.state === 'ready' &&
    timing?.shotSequenceVersionId === scene.shots.currentSequence?.shotSequenceVersionId &&
    scene.board.panelVersions.filter((panel) => panels.has(panel.panelVersionId)).length ===
      panels.size &&
    scene.board.panelVersions
      .filter((panel) => panels.has(panel.panelVersionId))
      .every((panel) => panel.artifact === null) &&
    scene.release.state === 'released' &&
    scene.release.animaticTimelineVersions.some(
      (timeline) =>
        timeline.animaticTimelineVersionId === scene.release.currentAnimaticTimelineVersionId &&
        timeline.timingPlanVersionId === timing?.timingPlanVersionId,
    )
  );
}
function formalVersions(snapshot: Snapshot) {
  return {
    story: snapshot.context.story?.current.versionId,
    cast: snapshot.context.characters?.current.versionId,
    relationships: snapshot.context.characterRelationships?.current.versionId,
    storylines: snapshot.context.storylines.map((document) => document.current.versionId),
    scripts: snapshot.context.screenplays.map((script) => script.current.versionId),
    visual: snapshot.context.characterVisual?.current.versionId,
    design: snapshot.design.document?.current.versionId,
    scenes: snapshot.scenes.map((scene) => [
      scene.directing.currentProfile?.directingProfileVersionId,
      scene.directing.scenes[0]?.dramaticAnalysis?.sceneDramaticAnalysisVersionId,
      scene.directing.scenes[0]?.coveragePlan?.coveragePlanVersionId,
      scene.directing.scenes[0]?.stagingPlan?.stagingPlanVersionId,
      scene.shots.currentSequence?.shotSequenceVersionId,
      scene.board.currentTimingPlan?.timingPlanVersionId,
      scene.release.currentAnimaticTimelineVersionId,
    ]),
  };
}

function assertToolRollDesignRepairScope(before: Snapshot, after: Snapshot): void {
  const oldVersions = formalVersions(before);
  const newVersions = formalVersions(after);
  if (
    oldVersions.design === newVersions.design ||
    JSON.stringify({ ...oldVersions, design: newVersions.design }) !== JSON.stringify(newVersions)
  )
    throw new Error(
      'Tool-roll correction must save design alone and preserve all other formal versions.',
    );
  const expected = structuredClone(before.design.document?.current.content);
  const actual = after.design.document?.current.content;
  if (!expected || !actual) throw new Error('Tool-roll correction has no formal design.');
  let changes = 0;
  for (const scene of expected.sceneStates) {
    const oldState = scene.characterStates.find((state) => state.characterKey === 'xiaolin');
    const newScene = actual.sceneStates.find(
      (entry) => entry.sceneKey === scene.sceneKey && entry.episodeNumber === scene.episodeNumber,
    );
    const newState = newScene?.characterStates.find((state) => state.characterKey === 'xiaolin');
    if (!oldState || !newState) throw new Error('Tool-roll correction lost Xiao Lin scene state.');
    if (oldState.costumeNotes !== newState.costumeNotes) changes += 1;
    oldState.costumeNotes = newState.costumeNotes;
    // Saving a scene state pins the current screenplay version even when its
    // scene fingerprint and body have not changed since a source-only review.
    const screenplay = before.context.screenplays.find(
      (document) => document.documentId === scene.sourceDocumentId,
    );
    if (
      newScene?.sourceVersionId !== scene.sourceVersionId &&
      newScene?.sourceVersionId !== screenplay?.current.versionId
    )
      throw new Error('Tool-roll correction bound an unrelated screenplay version.');
    scene.sourceVersionId = newScene!.sourceVersionId;
  }
  if (changes !== 2 || JSON.stringify(expected) !== JSON.stringify(actual))
    throw new Error('Tool-roll correction must change only the two Xiao Lin costume notes.');
}

function screenplayBodies(context: Snapshot['context']) {
  return context.screenplays.map((document) => ({
    documentId: document.documentId,
    documentKey: document.documentKey,
    episodeNumber: document.current.content.episodeNumber,
    seasonNumber: document.current.content.seasonNumber,
    targetDurationSeconds: document.current.content.targetDurationSeconds,
    scenes: document.current.content.scenes,
  }));
}
function currentSourceClosure(context: Snapshot['context']) {
  const documents = [
    context.story,
    context.characters,
    context.characterRelationships,
    context.characterVisual,
    ...context.storylines,
    ...context.screenplays,
  ].filter((document) => document != null);
  const heads = new Map(documents.map((document) => [document.documentId, document]));
  const checked = new Set<string>();
  const current = (id: string): boolean => {
    const document = heads.get(id);
    if (!document) return false;
    if (checked.has(id)) return true;
    checked.add(id);
    return document.current.dependencies.every(
      (dependency) =>
        heads.get(dependency.targetDocumentId)?.current.versionId === dependency.targetVersionId &&
        current(dependency.targetDocumentId),
    );
  };
  return [
    ...context.screenplays,
    ...(context.characterVisual ? [context.characterVisual] : []),
  ].every((document) => current(document.documentId));
}

/** Semantic quality is reviewed separately; these checks prevent a successful old checkpoint or a broad rewrite from passing as a narrow repair. */
function assertQualityRepairScope(before: Snapshot, after: Snapshot, sceneIndex: number): void {
  const previous = before.scenes[sceneIndex];
  const current = after.scenes[sceneIndex];
  if (!previous || !current || !productionReady(current))
    throw new Error('Quality repair did not produce current formal text work.');
  const oldSequence = previous.shots.currentSequence;
  const newSequence = current.shots.currentSequence;
  if (
    !oldSequence ||
    !newSequence ||
    oldSequence.shotSequenceVersionId === newSequence.shotSequenceVersionId
  )
    throw new Error('Quality repair reused the old shot sequence.');
  const plans = (scene: Snapshot['scenes'][number]) =>
    scene.shots.currentSequence!.items.map((item) => {
      const plan = scene.shots.planVersions.find(
        (entry) => entry.shotPlanVersionId === item.shotPlanVersionId,
      );
      if (!plan) throw new Error('Current shot plan is missing.');
      return {
        shotId: plan.shotId,
        occurrenceId: item.sequenceItemId,
        camera: plan.camera,
        dialogue: plan.sound.dialogueLineIds,
      };
    });
  if (JSON.stringify(plans(previous)) !== JSON.stringify(plans(current)))
    throw new Error(
      'Quality repair changed shot identities, order, camera or dialogue allocation.',
    );
  const oldVersions = formalVersions(before);
  const newVersions = formalVersions(after);
  const permitted = {
    ...oldVersions,
    scenes: oldVersions.scenes.map((entry, index) =>
      index === sceneIndex ? [...entry.slice(0, 4), ...newVersions.scenes[index]!.slice(4)] : entry,
    ),
  };
  if (JSON.stringify(permitted) !== JSON.stringify(newVersions))
    throw new Error('Quality repair changed unrelated formal versions.');
}
