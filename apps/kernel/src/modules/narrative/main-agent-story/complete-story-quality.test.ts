import {
  mainAgentStoryDesignContentSchema,
  type MainAgentStoryDesignContent,
} from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { completeStoryQualityError } from './complete-story-quality';

describe('completeStoryQualityError', () => {
  it('accepts a consecutive three-episode story with resolved causality', () => {
    expect(completeStoryQualityError(storyDesign(), '写一个三集现实家庭悬疑故事。', 3)).toBeNull();
  });

  it('rejects a story whose episode count does not match the project', () => {
    const content = storyDesign();
    expect(
      completeStoryQualityError(
        {
          ...content,
          completeStory: {
            ...content.completeStory,
            episodes: content.completeStory.episodes.slice(0, 2),
          },
        },
        '写一个三集故事。',
        3,
      ),
    ).toContain('必须包含 3 集');
  });

  it('requires a contiguous season blueprint for a series', () => {
    const content = storyDesign();
    expect(
      completeStoryQualityError(
        {
          ...content,
          completeStory: { ...content.completeStory, seasons: undefined },
        },
        '写一部长篇系列。',
        3,
      ),
    ).toContain('分季蓝图');
    expect(
      mainAgentStoryDesignContentSchema.safeParse({
        ...content,
        completeStory: {
          ...content.completeStory,
          seasons: [
            {
              ...content.completeStory.seasons![0]!,
              endEpisodeNumber: 2,
            },
          ],
        },
      }).success,
    ).toBe(false);
  });

  it('支持八十集内容按两季连续覆盖', () => {
    const content = storyDesign();
    const episodeTemplate = content.completeStory.episodes[0]!;
    const longStory = {
      ...content,
      completeStory: {
        ...content.completeStory,
        episodes: Array.from({ length: 80 }, (_, index) => ({
          ...episodeTemplate,
          episodeNumber: index + 1,
          stateChange: `第${String(index + 1)}集产生不可逆的新状态。`,
          title: `第${String(index + 1)}集`,
        })),
        seasons: [
          {
            ...content.completeStory.seasons![0]!,
            endEpisodeNumber: 40,
            nextSeasonHook: '第一季结案证据指向尚未露面的真正决策者。',
            title: '第一季：追查',
          },
          {
            ...content.completeStory.seasons![0]!,
            endEpisodeNumber: 80,
            nextSeasonHook: null,
            seasonNumber: 2,
            startEpisodeNumber: 41,
            title: '第二季：清算',
          },
        ],
      },
    };

    const parsed = mainAgentStoryDesignContentSchema.parse(longStory);
    expect(
      completeStoryQualityError(parsed, '把《午夜回响》做成八十集、两季的长篇故事。', 80),
    ).toBeNull();
  });

  it('rejects user-excluded elements anywhere in the formal design', () => {
    const content = storyDesign();
    expect(
      completeStoryQualityError(
        {
          ...content,
          completeStory: {
            ...content.completeStory,
            ending: { ...content.completeStory.ending, cost: '她放弃父亲留下的隐藏遗产。' },
          },
        },
        '不要遗产、身世或绝症反转。',
        3,
      ),
    ).toBe('用户明确排除的元素“遗产”仍出现在正式内容中。');
  });

  it('rejects an unresolved central answer and backwards setup payoff', () => {
    const content = storyDesign();
    expect(
      completeStoryQualityError(
        {
          ...content,
          completeStory: {
            ...content.completeStory,
            ending: {
              ...content.completeStory.ending,
              centralQuestionAnswer: '真相也许永远不会被揭晓，答案留待以后再说。',
            },
          },
        },
        '完成故事。',
        3,
      ),
    ).toContain('明确回答核心问题');

    expect(
      completeStoryQualityError(
        {
          ...content,
          completeStory: {
            ...content.completeStory,
            causalSpine: {
              ...content.completeStory.causalSpine,
              setupPayoffs: [
                {
                  introducedInEpisode: 3,
                  payoff: '第二集提前解释这张汇款回执的实际用途。',
                  payoffEpisode: 2,
                  setup: '第三集才第一次出现能够解释汇款用途的银行回执。',
                },
              ],
            },
          },
        },
        '完成故事。',
        3,
      ),
    ).toContain('不能在出现之前回收');
  });
});

function storyDesign(): MainAgentStoryDesignContent {
  const episodes = [1, 2, 3].map((episodeNumber) => ({
    closingHook: `第${String(episodeNumber)}集结尾用一个明确行动留下后续压力。`,
    complication: `第${String(episodeNumber)}集的调查触动另一方利益并制造新的现实阻力。`,
    decision: `主角在第${String(episodeNumber)}集依据新证据作出不可撤销的临时决定。`,
    episodeGoal: `主角必须完成第${String(episodeNumber)}阶段的具体调查目标。`,
    episodeNumber,
    openingHook: `第${String(episodeNumber)}集开场立即出现一项可见异常。`,
    revelation: `第${String(episodeNumber)}集的新证据改变了主角此前的判断。`,
    stateChange: `第${String(episodeNumber)}集结束后信息状态推进到阶段${String(episodeNumber)}。`,
    synopsis: `主角围绕第${String(episodeNumber)}阶段目标采取行动，现实阻力让原方案失效，新证据随后改变判断。她据此作出新的选择，关系与信息状态发生实际变化，并把下一步压力留到后续。`,
    title: `第${String(episodeNumber)}阶段`,
  }));
  return {
    completeStory: {
      causalSpine: {
        causalChain: [
          {
            cause: '父亲生前长期替儿子偿还生活欠款。',
            effect: '父亲去世后，老人受托继续完成这项安排。',
          },
          { cause: '老人把部分房租按月寄给弟弟。', effect: '姐姐误以为老人和弟弟共同欺骗自己。' },
          { cause: '姐姐查到父亲留下的普通转账记录。', effect: '她理解事实并决定亲自向弟弟求证。' },
        ],
        setupPayoffs: [
          {
            introducedInEpisode: 1,
            payoff: '第三集银行回执证明这笔钱延续了父亲生前的固定安排。',
            payoffEpisode: 3,
            setup: '第一集出现每月同一天寄出的房租回执。',
          },
        ],
        storyTruth:
          '老人不是替弟弟骗钱，而是在父亲去世前答应继续转交一笔固定生活费。父亲没有留下巨额财物，只是用自己能承担的小额支出维持姐弟重新说话的可能。',
      },
      ending: {
        centralQuestionAnswer:
          '姐姐查清汇款来自父亲生前的普通约定，并确认老人和弟弟都没有侵占她的钱。',
        cost: '她必须承认自己四年来一直用愤怒逃避沟通。',
        finalState: '汇款停止，房租恢复正常，姐弟开始直接协商各自的现实困难。',
        protagonistChoice: '姐姐选择当面向弟弟求证，并承担自己先开口可能再次被拒绝的风险。',
        relationshipOutcome: '姐弟没有立刻和好，但从彻底失联转为能够直接说出钱和照护问题。',
      },
      episodes,
      seasons: [
        {
          centralConflict: '姐姐越接近汇款真相，越必须承认自己对弟弟的误解。',
          climax: '姐姐当面核对回执与旧账本，并亲自拨通了弟弟的电话。',
          endingState: '汇款停止，姐弟开始直接协商各自的现实困难。',
          endEpisodeNumber: 3,
          nextSeasonHook: null,
          seasonGoal: '查清老人汇款的真实来源，并决定是否重新联系弟弟。',
          seasonNumber: 1,
          startEpisodeNumber: 1,
          title: '汇款真相',
        },
      ],
      synopsis:
        '女孩在父亲去世后出租他的房间，却发现老人每月把部分房租寄给失联四年的弟弟。她先把汇款理解成合谋欺骗，随后从固定日期、旧转账记录和父亲留下的普通记账本中，查出老人只是延续父亲生前的小额生活支持。调查迫使她看见姐弟决裂背后的照护分配与沟通失败。最后她没有继续让老人传话，而是亲自联系弟弟，汇款停止，三人重新明确钱和关系的边界。',
    },
    decisionProposals: [],
    logline:
      '女孩发现老租客每月把部分房租寄给失联弟弟，必须查清父亲留下的普通约定并决定是否重新开口。',
    openQuestions: [],
    rationale: '让每一笔固定汇款同时推进调查、家庭账目和姐弟关系变化。',
    storyCore: {
      centralConflict: {
        dilemma: '揭开汇款真相可能证明她误解了父亲和弟弟，继续回避则能暂时保护自己。',
        opposition: '老人守诺不愿解释，弟弟拒绝接电话，姐姐自己的怨恨也阻止她求证。',
      },
      dramaticQuestion: '她能否查清房租流向，并在不抹平旧伤的前提下重新面对弟弟？',
      emotionalPromise: {
        audienceExperience: '观众从生活账目的异常进入悬疑，最终获得克制而真实的家庭和解。',
        endingDirection: '真相被说明，旧伤没有消失，但家人停止通过第三个人传递责任。',
      },
      premise: '父亲去世后，女孩出租他的房间，却从租客的固定汇款中发现父亲仍在影响失联姐弟的生活。',
      protagonistDrive: {
        externalGoal: '查清老人为什么把部分房租寄给弟弟，并阻止未经同意的转账。',
        innerNeed: '承认愤怒不能替代沟通，也不能替她判断弟弟现在是谁。',
        role: '处理亡父房间和家庭账目的姐姐。',
      },
      stakes: {
        personal: '她可能永远被错误判断困住。',
        relational: '姐弟会失去最后一次直接沟通的机会。',
        wider: '老人也会因替人守诺继续承担不属于自己的家庭矛盾。',
      },
      storyEngine: {
        escalationPattern: '汇款回执、旧账本和当面对质逐层改变她对钱与亲情的解释。',
        recurringMechanism: '每次核对一笔钱，都会揭开一项被家人用沉默代替的责任。',
      },
      thematicArgument: {
        counterPosition: '只要不联系，旧伤就不会再次发生。',
        position: '边界只有在当事人直接说清责任后才真正成立。',
        transformation: '姐姐从依赖猜测保护自己，转为愿意直接求证并承担答案。',
      },
    },
    themeDirection: '家庭中的钱不是爱的替代品，沉默也不是边界。',
    title: '寄出去的房租',
  };
}
