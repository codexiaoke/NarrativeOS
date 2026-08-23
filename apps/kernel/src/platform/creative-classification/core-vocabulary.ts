import { createHash } from 'node:crypto';

import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  creativeVocabularyReleaseSchema,
  type ClassificationDimensionId,
  type ClassificationTermDefinition,
  type CreativeVocabularyRelease,
} from '@narrativeos/contracts';

export const CORE_CREATIVE_VOCABULARY_PUBLISHED_AT = '2026-08-23T00:00:00.000Z';

type OwnerContext = ClassificationTermDefinition['ownerContext'];
type TermEntry = readonly [canonicalKey: string, label: string, aliases?: readonly string[]];

interface TermGroup {
  readonly dimensionId: ClassificationDimensionId;
  readonly entries: readonly TermEntry[];
  readonly namespace: string;
  readonly ownerContext: OwnerContext;
}

const TERM_GROUPS: readonly TermGroup[] = [
  {
    dimensionId: 'delivery.content_form',
    entries: [
      ['advertisement', '广告'],
      ['animation', '动画作品'],
      ['dynamic_comic', '动态漫画', ['动态漫']],
      ['film', '电影'],
      ['film_previsualization', '影视预演', ['预演']],
      ['interactive_story', '互动故事'],
      ['series', '连续剧／系列'],
      ['short_drama', '短剧'],
      ['story_video', '故事视频'],
      ['unspecified', '未确定'],
    ],
    namespace: 'nos.delivery.form',
    ownerContext: 'workspace-project',
  },
  {
    dimensionId: 'narrative.story_era',
    entries: [
      ['alternate_era', '架空时代'],
      ['ancient', '古代'],
      ['contemporary', '当代'],
      ['far_future', '远未来'],
      ['modern_history', '近现代历史'],
      ['multi_era', '跨时代'],
      ['near_future', '近未来'],
      ['timeless', '无明确时代'],
      ['unspecified', '未确定'],
    ],
    namespace: 'nos.narrative.era',
    ownerContext: 'narrative',
  },
  {
    dimensionId: 'narrative.world_mode',
    entries: [
      ['alternate_history', '架空历史'],
      ['fantasy_world', '奇幻世界'],
      ['fictional_world', '完全架空'],
      ['historical_fictionalized', '历史演绎'],
      ['historical_realistic', '真实历史'],
      ['multi_world', '多世界'],
      ['mythological_world', '神话世界'],
      ['real_world', '现实世界'],
      ['science_fiction_world', '科幻世界'],
      ['unspecified', '未确定'],
    ],
    namespace: 'nos.narrative.world',
    ownerContext: 'narrative',
  },
  {
    dimensionId: 'narrative.genre',
    entries: [
      ['action', '动作'],
      ['adventure', '冒险'],
      ['coming_of_age', '成长'],
      ['comedy', '喜剧'],
      ['crime', '犯罪'],
      ['drama', '剧情'],
      ['family', '家庭'],
      ['fantasy', '奇幻'],
      ['healing', '治愈'],
      ['history', '历史'],
      ['horror', '恐怖'],
      ['political_intrigue', '权谋'],
      ['revenge', '复仇'],
      ['romance', '爱情'],
      ['science_fiction', '科幻'],
      ['slice_of_life', '日常生活'],
      ['suspense', '悬疑'],
      ['war', '战争'],
      ['wuxia', '武侠'],
      ['xianxia', '仙侠'],
    ],
    namespace: 'nos.narrative.genre',
    ownerContext: 'narrative',
  },
  {
    dimensionId: 'narrative.setting',
    entries: [
      ['battlefield', '战场'],
      ['campus', '校园'],
      ['confined_space', '密闭空间'],
      ['courtroom', '法庭'],
      ['family_home', '家庭住宅'],
      ['hospital', '医院'],
      ['jianghu', '江湖'],
      ['palace', '宫廷'],
      ['police_station', '警局'],
      ['post_apocalypse', '末日废土'],
      ['road', '公路'],
      ['rural', '乡村'],
      ['sect', '宗门'],
      ['space', '太空'],
      ['urban', '都市'],
      ['virtual_world', '虚拟世界'],
      ['workplace', '职场'],
    ],
    namespace: 'nos.narrative.setting',
    ownerContext: 'narrative',
  },
  {
    dimensionId: 'narrative.tone',
    entries: [
      ['absurd', '荒诞'],
      ['dark', '暗黑'],
      ['epic', '史诗'],
      ['fast_paced', '快节奏'],
      ['healing', '治愈'],
      ['lighthearted', '轻松'],
      ['oppressive', '压抑'],
      ['passionate', '热血'],
      ['realistic', '写实'],
      ['restrained', '克制'],
      ['romantic', '浪漫'],
      ['satirical', '讽刺'],
      ['slow_burn', '慢热'],
    ],
    namespace: 'nos.narrative.tone',
    ownerContext: 'narrative',
  },
  {
    dimensionId: 'visual.medium',
    entries: [
      ['illustrated_motion', '插画动效'],
      ['live_action', '真人实拍'],
      ['mixed_media', '混合媒介'],
      ['stop_motion', '定格动画'],
      ['three_d_animation', '3D 动画'],
      ['two_d_animation', '2D 动画'],
      ['unspecified', '未确定'],
    ],
    namespace: 'nos.visual.medium',
    ownerContext: 'production',
  },
];

export const CORE_CREATIVE_CLASSIFICATION_TERMS: readonly ClassificationTermDefinition[] =
  TERM_GROUPS.flatMap((group) =>
    group.entries.map(([canonicalKey, label, aliases = []]) => ({
      aliases: [...aliases],
      broaderTermIds: [],
      canonicalKey,
      description: `${label}，属于 ${group.dimensionId} 维度。`,
      dimensionId: group.dimensionId,
      label,
      ownerContext: group.ownerContext,
      replacementTermIds: [],
      status: 'published' as const,
      termId: `${group.namespace}.${canonicalKey}`,
    })),
  );

export const CORE_CREATIVE_VOCABULARY_CONTENT_HASH = creativeVocabularyTermsContentHash(
  CORE_CREATIVE_CLASSIFICATION_TERMS,
);

export function creativeVocabularyTermsContentHash(
  terms: readonly ClassificationTermDefinition[],
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([...terms].sort((left, right) => left.termId.localeCompare(right.termId))),
    )
    .digest('hex');
}

export function createCoreCreativeVocabularyRelease(): CreativeVocabularyRelease {
  assertValidTaxonomy(CORE_CREATIVE_CLASSIFICATION_TERMS);
  return creativeVocabularyReleaseSchema.parse({
    contentHash: CORE_CREATIVE_VOCABULARY_CONTENT_HASH,
    packageId: 'nos.core.creative',
    publishedAt: CORE_CREATIVE_VOCABULARY_PUBLISHED_AT,
    schemaVersion: 1,
    status: 'published',
    terms: CORE_CREATIVE_CLASSIFICATION_TERMS,
    version: 1,
    vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  });
}

export function assertValidTaxonomy(terms: readonly ClassificationTermDefinition[]): void {
  const termById = new Map(terms.map((term) => [term.termId, term]));
  if (termById.size !== terms.length) throw new Error('Classification Term IDs must be unique.');

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (termId: string): void => {
    if (visiting.has(termId)) throw new Error('Classification taxonomy must be acyclic.');
    if (visited.has(termId)) return;
    const term = termById.get(termId);
    if (term === undefined) throw new Error('Classification taxonomy references an unknown Term.');
    visiting.add(termId);
    for (const broaderTermId of term.broaderTermIds) {
      const broader = termById.get(broaderTermId);
      if (broader === undefined || broader.dimensionId !== term.dimensionId) {
        throw new Error('Classification taxonomy has an invalid broader Term.');
      }
      visit(broaderTermId);
    }
    visiting.delete(termId);
    visited.add(termId);
  };

  for (const term of terms) visit(term.termId);
  for (const term of terms) {
    for (const replacementTermId of term.replacementTermIds) {
      const replacement = termById.get(replacementTermId);
      if (replacement === undefined || replacement.dimensionId !== term.dimensionId) {
        throw new Error('Classification taxonomy has an invalid replacement Term.');
      }
    }
  }
}

export function createCoreCreativeVocabularySeedSql(): string {
  const release = createCoreCreativeVocabularyRelease();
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
      INSERT INTO creative_vocabulary_releases (
        vocabulary_release_id, package_id, version, schema_version, status,
        content_hash, published_at
      ) VALUES (
        ${sql(release.vocabularyReleaseId)}, ${sql(release.packageId)}, ${release.version},
        ${release.schemaVersion}, ${sql(release.status)}, ${sql(release.contentHash)},
        ${sql(release.publishedAt)}
      );

      INSERT INTO creative_classification_term_identities (
        term_id, dimension_id, canonical_key, owner_context, created_in_release_id
      ) VALUES
        ${identities};

      INSERT INTO creative_classification_term_versions (
        vocabulary_release_id, term_id, label_zh_cn, description_zh_cn, aliases_json, status
      ) VALUES
        ${definitions};
  `;
}

function sql(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
