export function AssetReferenceGuide({ kind }: { kind: 'character' | 'scene' }) {
  const character = kind === 'character';
  return <details className="asset-reference-guide">
    <summary><span>默认基准图</span>{character ? '左侧脸部特写 + 右侧正、侧、背全身三视图' : '同一地点 · 无人静态 2×2 空间四宫格'}</summary>
    <div>{character ? <>
      <p>每套造型一张图：左侧清楚展示脸部，右侧依次展示正面、侧面和背面，三张全身都要头脚完整。</p>
      <p>生成后核对四个视图的身份、发型、衣服、鞋袜和配件是否一致。</p>
    </> : <>
      <p>四格分别展示全景、入口、主要活动区和关键结构；同一时间与布置下改变观察视点，门窗、家具和光源保持对应。</p>
      <p>用于交代空间，不表现动作先后或时间变化，不做成连续帧、帧动画或剧情分镜。</p>
    </>}<p>沿用作品画风；你明确指定的其他构图优先。</p></div>
  </details>;
}
