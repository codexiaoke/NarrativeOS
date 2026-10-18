export function AssetReferenceGuide({ kind }: { kind: 'character' | 'scene' }) {
  const character = kind === 'character';
  return <details className="asset-reference-guide">
    <summary><span>默认基准图</span>{character ? '独立正、侧、背全身三视图' : '同一地点 · 无人静态 2×2 空间四宫格'}</summary>
    <div>{character ? <>
      <p>每套造型独立一张正面、侧面和背面三视图，全身头脚完整；不默认附加脸部特写或拆成多张参考。</p>
      <p>生成后核对三个视图的身份、发型、衣服、鞋袜和配件是否一致。</p>
    </> : <>
      <p>四格分别展示全景、入口、主要活动区和关键结构；同一时间与布置下改变观察视点，门窗、家具和光源保持对应。</p>
      <p>用于交代空间，不表现动作先后或时间变化，不做成连续帧、帧动画或剧情分镜。</p>
    </>}<p>视频图片参考只用独立人物、道具和无人场景。动作、站位和机位写进提示词，不用人物构图、分镜图或视频抽帧作关键帧参考。</p><p>沿用作品画风；你明确指定的其他构图优先。</p></div>
  </details>;
}
