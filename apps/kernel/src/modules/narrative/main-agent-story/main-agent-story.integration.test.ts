import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createNarrativeCommitMainAgentStoryCoreRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeInitializeRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
  type MainAgentStoryDesignContent,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from '../../../kernel-service';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.short_drama',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'cloud-allowed',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'series', targetEpisodeCount: 3, targetEpisodeDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('main-agent story commit', () => {
  it('writes one formal story version idempotently without creating an Agent run', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-main-story-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '主 Agent 故事验证',
      }),
    );
    if (created?.ok !== true || created.operation !== 'project.create') {
      throw new Error('Project creation failed.');
    }
    const projectId = created.result.projectId;
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '一个空白故事等待创作。',
        mode: 'original',
        projectId,
        title: '未命名故事',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization failed.');
    }

    const idempotencyKey = randomUUID();
    const content = storyCandidate();
    const commitRequest = createNarrativeCommitMainAgentStoryCoreRequest(randomUUID(), {
      content,
      idempotencyKey,
      instruction: '写一个父女在旧照相馆里追查失踪母亲真相的三集悬疑故事。',
      modelId: 'mimo-v2.5-pro',
      projectId,
      providerId: 'deepseek-official',
      skillName: 'story-design',
      skillVersion: '2',
    });
    const committed = await service.handle(commitRequest);
    expect(committed).toMatchObject({
      ok: true,
      operation: 'narrative.commitMainAgentStoryCore',
      result: {
        completionLevel: 'full_story_design',
        episodeCount: 3,
        title: '最后一张底片',
        version: 2,
      },
    });
    const replayed = await service.handle({ ...commitRequest, requestId: randomUUID() });
    expect(replayed).toMatchObject({
      ok: true,
      operation: 'narrative.commitMainAgentStoryCore',
      result: committed?.ok === true ? committed.result : undefined,
    });

    const overview = await service.handle(
      createNarrativeGetOverviewRequest(randomUUID(), projectId),
    );
    expect(overview).toMatchObject({
      ok: true,
      operation: 'narrative.getOverview',
      result: {
        currentStoryDesign: {
          completeStory: content.completeStory,
          logline: content.logline,
          storyCore: content.storyCore,
          themeDirection: content.themeDirection,
          title: content.title,
          version: 2,
        },
      },
    });

    const database = new Database(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM agent_runs) AS agentRuns,
              (SELECT count(*) FROM narrative_main_agent_story_commits) AS commits,
              (SELECT count(*) FROM story_design_versions) AS designs`,
          )
          .get(),
      ).toEqual({ agentRuns: 0, commits: 1, designs: 2 });
    } finally {
      database.close();
      await service.close();
    }
  });
});

function storyCandidate(): MainAgentStoryDesignContent {
  return {
    completeStory: {
      causalSpine: {
        causalChain: [
          {
            cause: '母亲发现家族长辈长期挪用照相馆公款，并留下底片作为证据。',
            effect: '长辈逼迫父亲隐瞒线索，母亲则带走关键底片离开家庭。',
          },
          {
            cause: '父亲选择沉默，并让旧员工承担盗窃嫌疑。',
            effect: '女儿误以为父亲冷漠无情，离家多年且拒绝再相信他。',
          },
          {
            cause: '拆迁前最后一批底片被重新发现和冲洗。',
            effect: '父女得到完整证据，必须决定公开真相并共同承担后果。',
          },
        ],
        setupPayoffs: [
          {
            introducedInEpisode: 1,
            payoff: '第三集完整冲洗后，划痕与账本编号重合，证明旧员工是被栽赃的。',
            payoffEpisode: 3,
            setup: '第一集底片边缘反复出现三道划痕和半个账本编号。',
          },
        ],
        storyTruth:
          '母亲没有遭遇意外，而是在发现家族长辈挪用公款后主动带证据离开，以保护年幼女儿。父亲因怯懦接受长辈安排，隐瞒真相并让旧员工背负嫌疑；最后一张底片记录了完整账本和母亲留下的说明。',
      },
      ending: {
        centralQuestionAnswer:
          '父女在拆迁前还原母亲离开的真实原因，证明旧员工无罪，并向所有受影响的人公开父亲当年选择沉默、纵容栽赃的责任。',
        cost: '父亲失去家族长辈的信任，也承认自己无法继续保住照相馆。',
        finalState: '照相馆按计划拆除，证据完成备份，父女带着母亲留下的影像一起离开。',
        protagonistChoice:
          '女儿选择公开证据，但拒绝替父亲粉饰当年的沉默，也不再让愤怒替自己做决定。',
        relationshipOutcome: '父女没有立刻恢复亲密，却第一次建立了不再隐瞒、可以继续对话的新关系。',
      },
      episodes: [
        {
          closingHook: '显影纸上出现母亲离开当天的背影，而照片角落站着父亲。',
          complication: '父亲坚持底片已经作废并试图提前交出拆迁钥匙，阻止女儿继续冲洗。',
          decision: '女儿锁住暗房，决定在父亲交钥匙前冲洗剩余底片。',
          episodeGoal: '女儿必须确认最后一卷底片是否真的来自母亲失踪当天。',
          episodeNumber: 1,
          openingHook: '拆迁人员上门倒计时，女儿却在父亲封死的暗房里摸到一卷底片。',
          revelation: '底片不是家庭合影，而是母亲暗中拍下的账本和交接现场。',
          stateChange: '女儿从准备卖店离开，转为主动调查母亲离开的原因。',
          synopsis:
            '女儿回到旧照相馆处理拆迁，在封死暗房中找到母亲留下的底片。父亲强行阻止冲洗，使她确认底片关系到多年隐瞒；第一张照片显影后，父亲出现在母亲离开当晚的现场。',
          title: '暗房里的最后一卷',
        },
        {
          closingHook: '父亲交出最后一张未冲洗底片，承认自己当年选择了沉默。',
          complication: '底片编号指向旧员工，父亲却拿出旧报案记录，坚持对方才是盗窃者。',
          decision: '女儿没有把证据交给家族长辈，而是逼父亲陪她寻找缺失底片。',
          episodeGoal: '女儿要判断父亲是共犯、目击者，还是在保护另一个人。',
          episodeNumber: 2,
          openingHook: '照片里的账本编号，正属于一名被全家认定偷钱后逃走的旧员工。',
          revelation: '报案记录的时间早于照片拍摄时间，说明父亲和长辈共同伪造了叙述。',
          stateChange: '女儿对父亲的怀疑变成有证据的对质，父亲也从否认转为交出关键线索。',
          synopsis:
            '女儿循着编号核对旧报案记录，发现父亲的时间线无法成立。她原本认定父亲直接逼走母亲，却从照片细节看出父亲一直在偷偷保存证据。对质后，父亲承认自己没有伤害母亲，却因恐惧选择沉默并牺牲了旧员工。',
          title: '父亲说谎的时间',
        },
        {
          closingHook: '推土机落下前，父女带着完成备份的母亲影像走出暗房。',
          complication: '家族长辈赶来索要底片，并用保住照相馆交换父女继续沉默。',
          decision: '女儿公开证据，父亲则当众承认自己的沉默责任并向旧员工道歉。',
          episodeGoal: '父女必须在拆迁和家族施压前完成证据链并决定是否公开。',
          episodeNumber: 3,
          openingHook: '最后一张底片开始显影，门外的拆迁人员只再给他们十分钟。',
          revelation: '母亲主动离开是为保存证据和保护女儿，父亲的真正过错是默许栽赃。',
          stateChange: '真相被公开、旧员工洗清嫌疑，父女从互相定罪转为共同承担但不抹平伤害。',
          synopsis:
            '父女冲洗出母亲留下的完整说明，确认长辈挪用公款、父亲默许栽赃的因果。长辈以保住照相馆为条件要求沉默，女儿仍选择公开，父亲也第一次主动承担后果。照相馆最终拆除，但母亲的影像和真实历史被保存下来。',
          title: '显影之后',
        },
      ],
      seasons: [
        {
          centralConflict: '女儿越接近底片真相，父亲越必须在继续隐瞒与承担责任之间选择。',
          climax: '女儿公开全部证据，父亲当众承认自己长期沉默造成的伤害。',
          endingState: '照相馆被拆除，证据保存，父女建立不再隐瞒的新关系。',
          endEpisodeNumber: 3,
          nextSeasonHook: null,
          seasonGoal: '在照相馆拆除前还原母亲离开的真相并完成证据公开。',
          seasonNumber: 1,
          startEpisodeNumber: 1,
          title: '最后的显影',
        },
      ],
      synopsis:
        '离家多年的女儿回到三天后就要拆除的旧照相馆，在父亲封死的暗房里找到母亲失踪当天留下的底片。她通过逐张冲洗发现，母亲当年拍下家族长辈挪用公款的证据，父亲虽然没有伤害母亲，却因恐惧选择沉默，还让一名旧员工背负盗窃嫌疑。父亲不断阻止调查，女儿因此把他视为直接加害者；随着报案时间、底片划痕和账本编号逐一对上，她才看见父亲既保存了证据，也长期逃避责任。最后一张底片证明母亲主动带走部分证据以保护女儿。面对家族以保住照相馆为条件的交换，女儿选择公开真相，父亲也承认沉默造成的伤害。照相馆仍被拆除，父女没有立刻和好，却建立了不再隐瞒的新关系。',
    },
    decisionProposals: [],
    logline:
      '父亲准备卖掉旧照相馆时，疏远多年的女儿从最后一张未冲洗底片里发现失踪母亲留下的求救线索，三天内必须在拆迁前找出被全家掩埋的真相。',
    openQuestions: [],
    rationale: '把封闭空间、家庭裂痕与倒计时证据链绑定，让每集调查都同时改变父女关系。',
    storyCore: {
      centralConflict: {
        dilemma: '父亲必须在保护女儿与承认自己当年的沉默共同造成悲剧之间作出选择。',
        opposition: '家族长辈、即将拆除的现场与父亲自己的隐瞒共同阻止女儿还原真相。',
      },
      dramaticQuestion: '父女能否在照相馆被拆除前找到母亲失踪的真相，并重新决定彼此是不是家人？',
      emotionalPromise: {
        audienceExperience:
          '观众在逐张照片显影的悬疑推进中，经历怨恨被理解、沉默被打破的情感释放。',
        endingDirection: '真相公开后照相馆仍被拆除，但父女带着修复后的关系共同保存母亲留下的影像。',
      },
      premise:
        '一座三天后拆除的旧照相馆里，疏远父女通过母亲留下的底片逐层追查她失踪的真实原因；每一次显影都会揭开一段家庭谎言，也迫使父亲交出自己最不愿面对的证词。',
      protagonistDrive: {
        externalGoal: '女儿要在拆迁前找齐底片证据，查明母亲失踪的经过。',
        innerNeed: '她需要停止用愤怒替代哀伤，并判断父亲是否值得重新信任。',
        role: '离家多年的女儿，也是唯一会手工冲洗旧底片的人。',
      },
      stakes: {
        personal: '失败会让女儿永远失去理解母亲最后选择的机会。',
        relational: '父亲继续隐瞒就会彻底失去女儿，坦白则必须承担她的憎恨。',
        wider: '真相还决定一名被错误指责多年的旧员工能否洗清嫌疑。',
      },
      storyEngine: {
        escalationPattern: '每张底片先推翻上一层解释，再把线索指向更亲近的家人，并压缩剩余时间。',
        recurringMechanism:
          '父女寻找、冲洗并比对一张底片，现场物件与照片细节共同触发一次关系对质。',
      },
      thematicArgument: {
        counterPosition: '为了保护家人，善意的沉默比残酷的真相更安全。',
        position: '家庭只有承担真相带来的痛苦，保护才不会变成对彼此人生的剥夺。',
        transformation:
          '女儿从只想证明父亲有罪，转向要求所有人共同承担；父亲从控制真相转向交出选择权。',
      },
    },
    themeDirection: '真相不是对家庭的背叛，垄断他人的知情权才是。',
    title: '最后一张底片',
  };
}
