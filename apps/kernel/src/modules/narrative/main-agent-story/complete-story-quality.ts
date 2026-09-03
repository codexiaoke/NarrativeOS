import type { MainAgentStoryDesignContent } from '@narrativeos/contracts';

const USER_EXCLUSION_TERMS = [
  '遗产',
  '身世',
  '绝症',
  '出轨',
  '怀孕',
  '重生',
  '穿越',
  '系统',
  '超能力',
] as const;

export function completeStoryQualityError(
  content: MainAgentStoryDesignContent,
  instruction: string,
  expectedEpisodeCount: number,
): string | null {
  const episodes = content.completeStory.episodes;
  if (episodes.length !== expectedEpisodeCount) {
    return `完整故事必须包含 ${String(expectedEpisodeCount)} 集，当前提交了 ${String(episodes.length)} 集。`;
  }
  if (expectedEpisodeCount > 1 && content.completeStory.seasons === undefined) {
    return '系列项目必须提供覆盖全部分集的分季蓝图。';
  }
  for (const [index, episode] of episodes.entries()) {
    if (episode.episodeNumber !== index + 1) {
      return `分集编号必须从 1 连续排列；第 ${String(index + 1)} 项的集数不正确。`;
    }
  }

  for (const setupPayoff of content.completeStory.causalSpine.setupPayoffs) {
    if (
      setupPayoff.introducedInEpisode > expectedEpisodeCount ||
      setupPayoff.payoffEpisode > expectedEpisodeCount
    ) {
      return '伏笔出现集或回收集超出了项目集数。';
    }
    if (setupPayoff.payoffEpisode < setupPayoff.introducedInEpisode) {
      return '伏笔不能在出现之前回收。';
    }
  }

  if (episodes.length > 1) {
    const stateChanges = new Set(episodes.map((episode) => normalize(episode.stateChange)));
    if (stateChanges.size !== episodes.length) {
      return '每一集都必须产生不同的决定、关系、资源或信息状态变化。';
    }
  }

  const endingAnswer = content.completeStory.ending.centralQuestionAnswer;
  if (
    /[？?]/u.test(endingAnswer) ||
    /(?:尚未|未揭晓|不确定|也许|可能|留待|开放式悬念)/u.test(endingAnswer)
  ) {
    return '完整故事必须明确回答核心问题，不能把关键真相留作开放悬念。';
  }

  const candidateText = JSON.stringify(content);
  for (const term of USER_EXCLUSION_TERMS) {
    if (isExplicitlyExcluded(instruction, term) && candidateText.includes(term)) {
      return `用户明确排除的元素“${term}”仍出现在正式内容中。`;
    }
  }
  return null;
}

function isExplicitlyExcluded(instruction: string, term: string): boolean {
  let index = instruction.indexOf(term);
  while (index !== -1) {
    const prefix = instruction.slice(Math.max(0, index - 24), index);
    if (/(?:不要|不能|不得|避免|排除|拒绝|不使用|不涉及)/u.test(prefix)) return true;
    index = instruction.indexOf(term, index + term.length);
  }
  return false;
}

function normalize(value: string): string {
  return value.replaceAll(/\s+/gu, '');
}
