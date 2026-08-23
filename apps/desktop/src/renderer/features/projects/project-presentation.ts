import type {
  DeliveryContentFormTermId,
  ProjectAspectRatio,
  ProjectLanguage,
  ProjectPlatform,
  ProjectPrivacy,
  ProjectQuality,
  ProjectRights,
  ProjectStructure,
} from '@narrativeos/contracts';

export const contentFormLabels: Readonly<Record<DeliveryContentFormTermId, string>> = {
  'nos.delivery.form.advertisement': '广告',
  'nos.delivery.form.animation': '动画作品',
  'nos.delivery.form.dynamic_comic': '动态漫',
  'nos.delivery.form.film': '电影',
  'nos.delivery.form.film_previsualization': '影视预演',
  'nos.delivery.form.interactive_story': '互动叙事',
  'nos.delivery.form.series': '连续剧／系列',
  'nos.delivery.form.short_drama': '短剧',
  'nos.delivery.form.story_video': '故事视频',
  'nos.delivery.form.unspecified': '待确定',
};

export const platformLabels: Readonly<Record<ProjectPlatform, string>> = {
  bilibili: '哔哩哔哩',
  douyin: '抖音',
  kuaishou: '快手',
  other: '其他',
  tiktok: 'TikTok',
  undecided: '待确定',
  'wechat-channels': '视频号',
  xiaohongshu: '小红书',
  youtube: 'YouTube',
};

export const languageLabels: Readonly<Record<ProjectLanguage, string>> = {
  en: '英语',
  ja: '日语',
  ko: '韩语',
  other: '其他',
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
};

export const aspectRatioLabels: Readonly<Record<ProjectAspectRatio, string>> = {
  '1:1': '1:1 方形',
  '4:3': '4:3 标准',
  '9:16': '9:16 竖屏',
  '16:9': '16:9 横屏',
  other: '其他',
};

export const qualityLabels: Readonly<Record<ProjectQuality, string>> = {
  draft: '草稿',
  premium: '精品',
  standard: '标准',
};

export const privacyLabels: Readonly<Record<ProjectPrivacy, string>> = {
  'cloud-allowed': '允许云端',
  hybrid: '混合处理',
  'local-only': '仅限本地',
};

export const rightsLabels: Readonly<Record<ProjectRights, string>> = {
  authorized: '已获授权',
  original: '原创内容',
  pending: '待确认',
  unknown: '暂不确定',
};

export function formatProjectStructure(structure: ProjectStructure): string {
  if (structure.kind === 'single') {
    return `单篇 · ${formatDuration(structure.targetDurationSeconds)}`;
  }

  return `${structure.targetEpisodeCount} 集 · 每集 ${formatDuration(
    structure.targetEpisodeDurationSeconds,
  )}`;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} 秒`;
  }

  if (seconds % 60 === 0) {
    return `${seconds / 60} 分钟`;
  }

  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}
