import type { CharacterVisualCreativeDocument } from './character-visuals';

export function characterImagePromptLabel(
  assetKind: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['assetKind'],
  view: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['view'],
): string {
  const asset = {
    costume_reference: '服装参考',
    expression_sheet: '表情表',
    face_closeup: '脸部近景',
    pose_sheet: '姿态表',
    turnaround: '三视图',
  }[assetKind];
  const angle = {
    turnaround_sheet: '正面／侧面／背面合图',
    back_full_body: '背面全身',
    costume_reference: '服装拆解',
    expression_sheet: '表情参考',
    face_closeup: '正面脸部',
    front_full_body: '正面全身',
    pose_sheet: '动作姿态',
    side_full_body: '侧面全身',
    three_quarter: '四分之三全身',
  }[view];
  return `${asset} · ${angle}`;
}

export function characterImagePromptGenerationRole(
  view: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['view'],
): string {
  return {
    turnaround_sheet: '人物三视图合图',
    back_full_body: '背面全身标准图',
    costume_reference: '服装拆解参考图',
    expression_sheet: '六宫格表情表',
    face_closeup: '正面脸部近景',
    front_full_body: '正面全身标准图',
    pose_sheet: '动作姿态表',
    side_full_body: '侧面全身标准图',
    three_quarter: '四分之三全身标准图',
  }[view];
}

export function characterImageGenerationTargets(document: CharacterVisualCreativeDocument | null) {
  return (document?.current.content.characters ?? []).map((character) => ({
    targetType: 'character' as const,
    targetId: character.characterKey,
    name: character.name,
    roles: character.prompts.map((prompt) => ({
      role: characterImagePromptGenerationRole(prompt.view),
      label: characterImagePromptLabel(prompt.assetKind, prompt.view),
      view: prompt.view,
      promptId: prompt.promptId,
      promptRevision: prompt.revision,
      visualVersionId: document!.current.versionId,
      lookId: character.look.lookId,
      positivePrompt: prompt.effectivePositivePrompt,
      negativePrompt: prompt.effectiveNegativePrompt,
      status: prompt.status,
    })),
  }));
}

// Exact formal labels and a bounded set of unambiguous consumer aliases; never infer from a vague
// role or another character.
export function characterImageRoleMatches(
  role: string,
  prompt: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number],
  characterName: string,
): boolean {
  const label = characterImagePromptLabel(prompt.assetKind, prompt.view);
  const angle = label.split(' · ')[1]!;
  const aliases = [
    characterImagePromptGenerationRole(prompt.view),
    label,
    prompt.view,
    `${angle}参考图`,
    ...naturalCharacterImageRoleAliases(prompt.view),
  ];
  return aliases.some((alias) => role === alias || role === `${characterName}${alias}`);
}

function naturalCharacterImageRoleAliases(
  view: CharacterVisualCreativeDocument['current']['content']['characters'][number]['prompts'][number]['view'],
): readonly string[] {
  return {
    turnaround_sheet: ['人物三视图', '三视图'],
    back_full_body: ['背面全身图'],
    costume_reference: ['服装拆解图', '服装参考图'],
    expression_sheet: ['表情表', '六宫格表情图', '表情表 · 六宫格表情'],
    face_closeup: ['脸部近景', '正面脸部图'],
    front_full_body: ['正面全身图'],
    pose_sheet: ['动作表', '动作姿态图'],
    side_full_body: ['侧面全身图'],
    three_quarter: ['四分之三全身图'],
  }[view];
}

export function characterImageSourceStatus(
  snapshot: Readonly<Record<string, unknown>>,
  current: { promptId: string; promptRevision: number; visualVersionId: string; lookId: string },
): 'current' | 'outdated' | 'unrecorded' {
  const sourceKeys = ['promptId', 'promptRevision', 'lookId'] as const;
  if ([...sourceKeys, 'visualVersionId'].every((key) => snapshot[key] === undefined))
    return 'unrecorded';
  // The document version advances when any character prompt changes. A picture only becomes
  // stale when its own prompt or the character's look changes; unrelated prompt edits must not
  // invalidate an otherwise identical reference image.
  return sourceKeys.every((key) => snapshot[key] === current[key]) ? 'current' : 'outdated';
}
