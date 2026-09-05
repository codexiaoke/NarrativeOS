import type { MainAgentCharacterDesignContent } from '@narrativeos/contracts';

export function characterDesignQualityError(
  content: MainAgentCharacterDesignContent,
  expectedEpisodeCount: number,
): string | null {
  const keys = new Set<string>();
  const names = new Set<string>();
  let protagonistKey: string | null = null;
  const pressureKeys = new Set<string>();

  for (const character of content.characters) {
    const normalizedName = character.name.trim().toLocaleLowerCase('zh-CN');
    if (keys.has(character.characterKey)) return '人物稳定键不能重复。';
    if (names.has(normalizedName)) return '人物名称不能重复。';
    keys.add(character.characterKey);
    names.add(normalizedName);
    if (character.role === 'protagonist') {
      if (protagonistKey !== null) return '完整人物设计只能有一个主角。';
      protagonistKey = character.characterKey;
    }
    if (character.role === 'opponent' || character.role === 'pressure') {
      pressureKeys.add(character.characterKey);
    }
    let previousEpisodeNumber = 0;
    for (const state of character.episodeStates) {
      if (state.episodeNumber > expectedEpisodeCount) {
        return `人物“${character.name}”的状态节点超出项目集数。`;
      }
      if (state.episodeNumber <= previousEpisodeNumber) {
        return `人物“${character.name}”的状态节点必须按集号严格递增。`;
      }
      previousEpisodeNumber = state.episodeNumber;
    }
  }
  if (protagonistKey === null) return '完整人物设计必须有一个主角。';
  if (pressureKeys.size === 0) return '完整人物设计必须有一个对手或压力角色。';

  const relationshipKeys = new Set<string>();
  const relationshipPairs = new Set<string>();
  const connectedCharacters = new Set<string>();
  let protagonistPressureConnected = false;
  for (const relationship of content.relationships) {
    if (relationshipKeys.has(relationship.relationshipKey)) return '关系稳定键不能重复。';
    relationshipKeys.add(relationship.relationshipKey);
    if (!keys.has(relationship.fromCharacterKey) || !keys.has(relationship.toCharacterKey)) {
      return `关系“${relationship.label}”引用了不存在的人物。`;
    }
    if (relationship.fromCharacterKey === relationship.toCharacterKey) {
      return `关系“${relationship.label}”不能连接人物自身。`;
    }
    const pair = [relationship.fromCharacterKey, relationship.toCharacterKey].sort().join(':');
    if (relationshipPairs.has(pair)) return '同一对人物只能有一条核心关系。';
    relationshipPairs.add(pair);
    connectedCharacters.add(relationship.fromCharacterKey);
    connectedCharacters.add(relationship.toCharacterKey);
    if (
      (relationship.fromCharacterKey === protagonistKey &&
        pressureKeys.has(relationship.toCharacterKey)) ||
      (relationship.toCharacterKey === protagonistKey &&
        pressureKeys.has(relationship.fromCharacterKey))
    ) {
      protagonistPressureConnected = true;
    }
    const changeEpisodes = new Set<number>();
    for (const change of relationship.changes) {
      if (change.episodeNumber > expectedEpisodeCount) {
        return `关系“${relationship.label}”的变化超出项目集数。`;
      }
      if (changeEpisodes.has(change.episodeNumber)) {
        return `关系“${relationship.label}”同一集只能记录一次核心变化。`;
      }
      changeEpisodes.add(change.episodeNumber);
    }
    if (normalize(relationship.startState) === normalize(relationship.finalState)) {
      return `关系“${relationship.label}”必须产生可见变化。`;
    }
  }
  if (!protagonistPressureConnected) return '主角必须与对手或压力角色建立核心关系。';
  const isolated = content.characters.filter(
    (character) => !connectedCharacters.has(character.characterKey),
  );
  if (isolated.length > 0)
    return `人物“${isolated.map((character) => character.name).join('、')}”尚未接入关系图谱。请一次补齐所有列出人物（包括功能性人物）的关系后重试。`;
  return null;
}

function normalize(value: string): string {
  return value.replaceAll(/\s+/gu, '').toLocaleLowerCase('zh-CN');
}
