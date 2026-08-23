import { createHash } from 'node:crypto';

import {
  VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  visualVocabularyReleaseSchema,
  type ClassificationDimensionId,
  type ClassificationTermDefinition,
  type VisualVocabularyRelease,
} from '@narrativeos/contracts';

import { CORE_CREATIVE_CLASSIFICATION_TERMS } from './core-vocabulary';

export const VISUAL_CREATIVE_VOCABULARY_PUBLISHED_AT = '2026-08-24T00:00:00.000Z';

type TermEntry = readonly [canonicalKey: string, label: string, aliases?: readonly string[]];

interface TermGroup {
  readonly dimensionId: ClassificationDimensionId;
  readonly entries: readonly TermEntry[];
  readonly namespace: string;
}

const VISUAL_TERM_GROUPS: readonly TermGroup[] = [
  {
    dimensionId: 'visual.style_family',
    entries: [
      ['anime_inspired', '动漫风格启发'],
      ['cinematic_realism', '电影写实'],
      ['graphic_novel', '图像小说'],
      ['ink_painting', '水墨'],
      ['minimal_flat', '极简扁平'],
      ['painterly', '绘画质感'],
    ],
    namespace: 'nos.visual.style',
  },
  {
    dimensionId: 'visual.render_technique',
    entries: [
      ['cel_shaded', '赛璐璐着色'],
      ['collage', '拼贴'],
      ['hand_drawn', '手绘'],
      ['photographed', '摄影采集'],
      ['physically_based', '基于物理的渲染'],
      ['vector_graphics', '矢量图形'],
    ],
    namespace: 'nos.visual.render',
  },
  {
    dimensionId: 'visual.motion_style',
    entries: [
      ['cutout_animation', '剪纸／切片动画'],
      ['full_animation', '全动画'],
      ['limited_animation', '有限动画'],
      ['motion_graphics', '动态图形'],
      ['naturalistic', '自然运动'],
      ['static_with_camera', '静帧运镜'],
    ],
    namespace: 'nos.visual.motion',
  },
  {
    dimensionId: 'visual.realism_level',
    entries: [
      ['abstract', '抽象'],
      ['highly_stylized', '高度风格化'],
      ['photorealistic', '照片级写实'],
      ['realistic', '写实'],
      ['stylized', '风格化'],
      ['unspecified', '未确定'],
    ],
    namespace: 'nos.visual.realism',
  },
  {
    dimensionId: 'visual.palette_mood',
    entries: [
      ['cool', '冷色倾向'],
      ['dark', '暗色倾向'],
      ['high_contrast', '高对比'],
      ['monochrome', '单色'],
      ['muted', '低饱和'],
      ['pastel', '柔和粉彩'],
      ['vibrant', '鲜明高饱和'],
      ['warm', '暖色倾向'],
    ],
    namespace: 'nos.visual.palette',
  },
];

const mediumTerms = CORE_CREATIVE_CLASSIFICATION_TERMS.filter(
  (term) => term.dimensionId === 'visual.medium',
);

export const VISUAL_CREATIVE_CLASSIFICATION_TERMS: readonly ClassificationTermDefinition[] = [
  ...mediumTerms,
  ...VISUAL_TERM_GROUPS.flatMap((group) =>
    group.entries.map(([canonicalKey, label, aliases = []]) => ({
      aliases: [...aliases],
      broaderTermIds: [],
      canonicalKey,
      description: `${label}，属于 ${group.dimensionId} 维度。`,
      dimensionId: group.dimensionId,
      label,
      ownerContext: 'production' as const,
      replacementTermIds: [],
      status: 'published' as const,
      termId: `${group.namespace}.${canonicalKey}`,
    })),
  ),
].sort((left, right) => left.termId.localeCompare(right.termId));

export const VISUAL_CREATIVE_VOCABULARY_CONTENT_HASH = createHash('sha256')
  .update(JSON.stringify(VISUAL_CREATIVE_CLASSIFICATION_TERMS))
  .digest('hex');

export function createVisualCreativeVocabularyRelease(): VisualVocabularyRelease {
  assertVisualVocabulary(VISUAL_CREATIVE_CLASSIFICATION_TERMS);
  return visualVocabularyReleaseSchema.parse({
    contentHash: VISUAL_CREATIVE_VOCABULARY_CONTENT_HASH,
    packageId: 'nos.core.visual',
    publishedAt: VISUAL_CREATIVE_VOCABULARY_PUBLISHED_AT,
    schemaVersion: 1,
    status: 'published',
    terms: VISUAL_CREATIVE_CLASSIFICATION_TERMS,
    version: 1,
    vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  });
}

export function createVisualCreativeVocabularySeedSql(): string {
  const release = createVisualCreativeVocabularyRelease();
  const identities = release.terms
    .map(
      (term) =>
        `(${sql(term.termId)}, ${sql(term.dimensionId)}, ${sql(term.canonicalKey)}, ${sql(term.ownerContext)}, ${sql(release.vocabularyReleaseId)})`,
    )
    .join(',\n        ');
  const definitions = release.terms
    .map(
      (term) =>
        `(${sql(release.vocabularyReleaseId)}, ${sql(term.termId)}, ${sql(term.label)}, ${sql(term.description)}, ${sql(JSON.stringify(term.aliases))}, ${sql(term.status)})`,
    )
    .join(',\n        ');

  return `
      INSERT INTO production_visual_vocabulary_releases (
        vocabulary_release_id, package_id, version, schema_version, status,
        content_hash, published_at
      ) VALUES (
        ${sql(release.vocabularyReleaseId)}, ${sql(release.packageId)}, ${release.version},
        ${release.schemaVersion}, ${sql(release.status)}, ${sql(release.contentHash)},
        ${sql(release.publishedAt)}
      );

      INSERT INTO production_visual_term_identities (
        term_id, dimension_id, canonical_key, owner_context, created_in_release_id
      ) VALUES
        ${identities};

      INSERT INTO production_visual_term_versions (
        vocabulary_release_id, term_id, label_zh_cn, description_zh_cn, aliases_json, status
      ) VALUES
        ${definitions};
  `;
}

function assertVisualVocabulary(terms: readonly ClassificationTermDefinition[]): void {
  const termIds = new Set(terms.map((term) => term.termId));
  if (termIds.size !== terms.length)
    throw new Error('Visual Classification Term IDs must be unique.');
  if (
    terms.some(
      (term) => term.ownerContext !== 'production' || !term.dimensionId.startsWith('visual.'),
    )
  ) {
    throw new Error('Visual Vocabulary can only contain Production-owned visual terms.');
  }
}

function sql(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
