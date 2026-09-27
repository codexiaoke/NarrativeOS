import type { ImagePreparation, ReferenceStandard, SceneViews } from '@narrativeos/contracts/media';

const version = 'reference-assets@1';
export function referenceStandard(): ReferenceStandard {
  return {
    version,
    character: '人物基准为每人、每套造型独立的正面／侧面／背面完整全身三视图；脸、体型、发型、服装一致。脸部、表情和局部图按需补充。',
    scene: '场景基准为同一地点的无人物 2×2 四宫格：全景、入口、活动区、关键结构。四格共享布局、材质和光照，不混入人物、肢体、剪影或人物倒影，也不是四个剧情镜头。',
    prop: '道具独立设计并说明比例、材料和部件；安装位置、支撑与可达关系以场景为准，冲突时先修正素材。',
    storyboard: '分镜图可以包含人物和动作，须关联具体剧本段落；不能冒充无人场景资产。场景准备不自动授权制作人物分镜。',
    continuity: '跨段接续使用前段实际生成的末帧、尾视频和对应人物声音，核对入口、站位、道具状态与声线；参考素材存在不等于连续性通过。',
    workflow: '使用用户 ComfyUI 导出的原 API 图，按真实端口绑定素材，只替换已声明输入，不擅自修改模型、采样、节点或连线。四宫格不自动拆成四个输入或四个镜头。',
    verification: '这是全软件素材规范，不限定作品画风。结构化准备只检查字段与用途，不证明文字语义或实际画面合格；生成、入库、看图复核、用户采用分别记录。历史素材不自动改写或宣称达标。',
  };
}

export function prepareVisualPrompt(kind: 'scene' | 'prop' | 'storyboard', text: string, views?: SceneViews): ImagePreparation {
  if (kind !== 'scene') return { standardVersion: version, status: 'prepared', executionText: text, issues: [], imageInspection: 'not_performed' };
  if (!views || Object.values(views).some(value => !value.trim())) return {
    standardVersion: version, status: 'draft', issues: ['场景生成须补齐四格内容与共享空间关系；草稿已保留，尚未准备生成。'], imageInspection: 'not_performed',
  };
  return {
    standardVersion: version, status: 'prepared', issues: [], imageInspection: 'not_performed',
    executionText: [
      'NarrativeOS scene reference standard: create ONE 2-by-2 FOUR-PANEL environment reference sheet of the SAME location.',
      'ALL FOUR PANELS MUST BE UNPOPULATED: no people, body parts, silhouettes, human shadows or human reflections. This is a location asset, not a narrative storyboard.',
      'Keep geometry, entrances, furniture, installed equipment, materials, time and light sources consistent across panels. Change the camera, not the physical layout. No captions, labels or watermarks.',
      `Shared spatial constraints: ${views.spatialConsistency}`,
      `Top left — establishing view: ${views.establishing}`,
      `Top right — entrance and connected route: ${views.entrance}`,
      `Bottom left — unoccupied action area: ${views.actionArea}`,
      `Bottom right — key structure / installation detail: ${views.keyStructure}`,
      `Location and art direction:\n${text}`,
    ].join('\n'),
  };
}
