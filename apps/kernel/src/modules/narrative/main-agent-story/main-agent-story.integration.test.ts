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
  type StoryCoreCandidateContent,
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
      skillVersion: '1',
    });
    const committed = await service.handle(commitRequest);
    expect(committed).toMatchObject({
      ok: true,
      operation: 'narrative.commitMainAgentStoryCore',
      result: { title: '最后一张底片', version: 2 },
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

function storyCandidate(): StoryCoreCandidateContent {
  return {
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
