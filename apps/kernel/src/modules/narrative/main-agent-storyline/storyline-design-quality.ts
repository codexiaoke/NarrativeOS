import type {
  MainAgentCharacterDesignContent,
  MainAgentStorylineDesignContent,
} from '@narrativeos/contracts';

export function storylineDesignQualityError(
  content: MainAgentStorylineDesignContent,
  characters: MainAgentCharacterDesignContent,
  expectedEpisodeCount: number,
  options: {
    readonly requiredEpisodeNumbers?: readonly number[];
  } = {},
): string | null {
  const characterKeys = new Set(characters.characters.map((character) => character.characterKey));
  const protagonistKey = characters.characters.find(
    (character) => character.role === 'protagonist',
  )?.characterKey;
  const keys = new Set<string>();
  const ordered = content.events.toSorted(compareEvents);
  const orderByKey = new Map<string, number>();
  const episodeErrors: string[] = [];

  for (const [index, event] of ordered.entries()) {
    if (keys.has(event.eventKey)) return '故事事件稳定键不能重复。';
    keys.add(event.eventKey);
    orderByKey.set(event.eventKey, index);
  }

  const requiredEpisodeNumbers =
    options.requiredEpisodeNumbers ??
    Array.from({ length: expectedEpisodeCount }, (_, index) => index + 1);
  for (const episodeNumber of requiredEpisodeNumbers) {
    const episodeEvents = ordered.filter((event) => event.episodeNumber === episodeNumber);
    if (episodeEvents.length < 2) {
      return `第 ${String(episodeNumber)} 集至少需要两个产生状态变化的正式事件。`;
    }
    for (const [index, event] of episodeEvents.entries()) {
      if (event.sequenceInEpisode !== index + 1) {
        return `第 ${String(episodeNumber)} 集事件顺序必须从 1 连续排列。`;
      }
      const isLast = index === episodeEvents.length - 1;
      if (isLast && event.episodeEndHook === null) {
        return `第 ${String(episodeNumber)} 集最后一个事件必须给出集尾钩子或终局余波。`;
      }
      if (!isLast && event.episodeEndHook !== null) {
        return `第 ${String(episodeNumber)} 集只有最后一个事件可以标记集尾钩子。`;
      }
    }
    if (
      !episodeEvents.some((event) =>
        event.stateChanges.some((change) => change.kind === 'decision'),
      )
    ) {
      episodeErrors.push(`第 ${String(episodeNumber)} 集必须改变至少一个人物决定`);
    }
    if (
      protagonistKey !== undefined &&
      !episodeEvents.some((event) =>
        event.participants.some(
          (participant) =>
            participant.characterKey === protagonistKey && participant.role === 'actor',
        ),
      )
    ) {
      episodeErrors.push(`第 ${String(episodeNumber)} 集必须包含主角主动行动`);
    }
  }

  if (episodeErrors.length > 0) return `${episodeErrors.join('；')}。`;

  const outOfRange = ordered.find(
    (event) => event.episodeNumber < 1 || event.episodeNumber > expectedEpisodeCount,
  );
  if (outOfRange !== undefined) return `事件“${outOfRange.title}”超出项目集数。`;

  for (const [index, event] of ordered.entries()) {
    const participantKeys = new Set<string>();
    let actorCount = 0;
    for (const participant of event.participants) {
      if (!characterKeys.has(participant.characterKey)) {
        return `事件“${event.title}”引用了不存在的人物。`;
      }
      const participantKey = `${participant.characterKey}:${participant.role}`;
      if (participantKeys.has(participantKey)) return `事件“${event.title}”的人物角色重复。`;
      participantKeys.add(participantKey);
      if (participant.role === 'actor') actorCount += 1;
    }
    if (actorCount === 0) return `事件“${event.title}”必须有至少一个行动者。`;

    for (const update of event.knowledgeChange.characterUpdates) {
      if (!characterKeys.has(update.characterKey)) {
        return `事件“${event.title}”的认知变化引用了不存在的人物。`;
      }
    }
    for (const withheld of event.knowledgeChange.withheld) {
      if (withheld.fromCharacterKeys.some((key) => !characterKeys.has(key))) {
        return `事件“${event.title}”的信息权限引用了不存在的人物。`;
      }
    }

    if (index > 0 && event.predecessorEventKeys.length === 0) {
      return `事件“${event.title}”缺少直接前因，不能形成正式因果链。`;
    }
    for (const predecessorKey of event.predecessorEventKeys) {
      const predecessorOrder = orderByKey.get(predecessorKey);
      if (predecessorOrder === undefined) {
        return `事件“${event.title}”引用了不存在的前因 ${predecessorKey}。`;
      }
      if (predecessorOrder >= index) {
        return `事件“${event.title}”的前因必须发生在该事件之前。`;
      }
    }
    if (normalize(event.action) === normalize(event.outcome)) {
      return `事件“${event.title}”的行动和结果不能相同。`;
    }
  }
  return null;
}

function compareEvents(
  left: MainAgentStorylineDesignContent['events'][number],
  right: MainAgentStorylineDesignContent['events'][number],
): number {
  return (
    left.episodeNumber - right.episodeNumber ||
    left.sequenceInEpisode - right.sequenceInEpisode ||
    left.eventKey.localeCompare(right.eventKey)
  );
}

function normalize(value: string): string {
  return value.replaceAll(/\s+/gu, '').toLocaleLowerCase('zh-CN');
}
