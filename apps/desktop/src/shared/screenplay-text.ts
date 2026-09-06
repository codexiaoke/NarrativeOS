import type { EpisodeScreenplayDocumentContent } from '@narrativeos/contracts';

export function screenplaySceneTextLines(
  scene: EpisodeScreenplayDocumentContent['scenes'][number],
  names: ReadonlyMap<string, string>,
  includeDesign = false,
) {
  const label = (key: string) => names.get(key) ?? key;
  return [
    scene.heading,
    `${{ interior: '内景', exterior: '外景', mixed: '内外景' }[scene.interiorExterior]} · ${scene.location} · ${scene.timeOfDay}`,
    ...(includeDesign
      ? [
          `场景概要：${scene.summary}`,
          `目标：${scene.objective}`,
          `阻碍：${scene.obstacle}`,
          `转折：${scene.turn}`,
          `入场：${scene.entryText}`,
          `结果：${scene.outcome}`,
          `离场：${scene.exitText}`,
          `制作备注：${scene.productionNotes}`,
        ]
      : []),
    ...scene.elements.map((element) => {
      if (element.kind === 'action') return element.text;
      if (element.kind === 'performance')
        return `（${element.characterKeys.map(label).join('、')}${element.characterKeys.length ? '：' : ''}${element.note}）${includeDesign ? `\n表演：${{ breath: '呼吸', hesitation: '迟疑', nonverbal_vocalization: '非语言发声', pause: '停顿', reaction: '反应', silence: '沉默' }[element.performanceKind]} · ${{ short: '短', medium: '中', long: '长' }[element.duration]} · ${{ audible: '可听见', inaudible: '无声', unspecified: '未限定声音' }[element.audibility]}` : ''}`;
      const presentation =
        element.presentation === 'voice_over'
          ? '（旁白）'
          : element.presentation === 'off_screen'
            ? '（画外音）'
            : '';
      return `${label(element.characterKey)}${presentation}\n${element.text}${includeDesign ? `\n情绪：${element.emotionalIntent} · 表达：${element.deliveryIntent}${element.targetDurationMilliseconds === null ? '' : ` · ${element.targetDurationMilliseconds / 1000} 秒`}` : ''}`;
    }),
  ];
}

export function screenplayEpisodeText(
  content: EpisodeScreenplayDocumentContent,
  names: ReadonlyMap<string, string>,
) {
  return [
    `第 ${content.episodeNumber} 集 · ${content.title}`,
    ...content.scenes.map(
      (scene, index) =>
        `第 ${index + 1} 场\n${screenplaySceneTextLines(scene, names).join('\n\n')}`,
    ),
  ].join('\n\n');
}
