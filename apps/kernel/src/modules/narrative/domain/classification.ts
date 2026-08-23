import { NarrativeError } from './narrative';

export const NARRATIVE_CLASSIFICATION_DIMENSIONS = [
  'narrative.story_era',
  'narrative.world_mode',
  'narrative.genre',
  'narrative.setting',
  'narrative.tone',
] as const;

export type NarrativeClassificationDimension = (typeof NARRATIVE_CLASSIFICATION_DIMENSIONS)[number];

export interface NarrativeClassificationSelectionValue {
  readonly primaryGenreTermId: string | null;
  readonly secondaryGenreTermIds: string[];
  readonly settingTermIds: string[];
  readonly storyEraTermId: string;
  readonly toneTermIds: string[];
  readonly worldModeTermId: string;
}

export interface ClassificationTermLookup {
  readonly dimensionId: string;
  readonly status: string;
  readonly termId: string;
}

export interface ClassificationChangeValue {
  readonly dimensionId: NarrativeClassificationDimension;
  readonly newTermIds: readonly string[];
  readonly oldTermIds: readonly string[];
}

export type ClassificationImpactArea =
  | 'characters'
  | 'dramatic-obligations'
  | 'locations'
  | 'music-and-tone'
  | 'plot-and-climax'
  | 'prompts'
  | 'retrieval'
  | 'scenes'
  | 'story-baseline'
  | 'story-design'
  | 'visual-development';

export interface ClassificationImpactValue {
  readonly area: ClassificationImpactArea;
  readonly reason: string;
  readonly requiresReview: boolean;
  readonly severity: 'advisory' | 'review';
}

export function normalizeClassificationReason(value: string): string {
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > 500) {
    throw new NarrativeError('VALIDATION_ERROR', 'Classification reason is invalid.');
  }
  return normalized;
}

export function normalizeNarrativeClassificationSelection(
  selection: NarrativeClassificationSelectionValue,
  terms: readonly ClassificationTermLookup[],
): NarrativeClassificationSelectionValue {
  assertUnique(selection.secondaryGenreTermIds, 'Secondary Genre contains duplicates.');
  assertUnique(selection.settingTermIds, 'Setting contains duplicates.');
  assertUnique(selection.toneTermIds, 'Tone contains duplicates.');
  if (
    selection.primaryGenreTermId !== null &&
    selection.secondaryGenreTermIds.includes(selection.primaryGenreTermId)
  ) {
    throw new NarrativeError('VALIDATION_ERROR', 'Primary Genre cannot also be a Secondary Genre.');
  }

  const termById = new Map(terms.map((term) => [term.termId, term]));
  assertDimension(termById, selection.storyEraTermId, 'narrative.story_era');
  assertDimension(termById, selection.worldModeTermId, 'narrative.world_mode');
  if (selection.primaryGenreTermId !== null) {
    assertDimension(termById, selection.primaryGenreTermId, 'narrative.genre');
  }
  for (const termId of selection.secondaryGenreTermIds) {
    assertDimension(termById, termId, 'narrative.genre');
  }
  for (const termId of selection.settingTermIds) {
    assertDimension(termById, termId, 'narrative.setting');
  }
  for (const termId of selection.toneTermIds) {
    assertDimension(termById, termId, 'narrative.tone');
  }

  return {
    primaryGenreTermId: selection.primaryGenreTermId,
    secondaryGenreTermIds: [...selection.secondaryGenreTermIds].sort(),
    settingTermIds: [...selection.settingTermIds].sort(),
    storyEraTermId: selection.storyEraTermId,
    toneTermIds: [...selection.toneTermIds].sort(),
    worldModeTermId: selection.worldModeTermId,
  };
}

export function createClassificationChanges(
  previous: NarrativeClassificationSelectionValue | null,
  next: NarrativeClassificationSelectionValue,
): readonly ClassificationChangeValue[] {
  const candidates: readonly ClassificationChangeValue[] = [
    {
      dimensionId: 'narrative.story_era',
      newTermIds: [next.storyEraTermId],
      oldTermIds: previous === null ? [] : [previous.storyEraTermId],
    },
    {
      dimensionId: 'narrative.world_mode',
      newTermIds: [next.worldModeTermId],
      oldTermIds: previous === null ? [] : [previous.worldModeTermId],
    },
    {
      dimensionId: 'narrative.genre',
      newTermIds: genreTerms(next),
      oldTermIds: previous === null ? [] : genreTerms(previous),
    },
    {
      dimensionId: 'narrative.setting',
      newTermIds: next.settingTermIds,
      oldTermIds: previous?.settingTermIds ?? [],
    },
    {
      dimensionId: 'narrative.tone',
      newTermIds: next.toneTermIds,
      oldTermIds: previous?.toneTermIds ?? [],
    },
  ];
  return candidates.filter((change) => !sameTerms(change.oldTermIds, change.newTermIds));
}

export function assessClassificationChanges(
  changes: readonly ClassificationChangeValue[],
): readonly ClassificationImpactValue[] {
  const impacts = new Map<ClassificationImpactArea, ClassificationImpactValue>();
  const add = (impact: ClassificationImpactValue): void => {
    const existing = impacts.get(impact.area);
    if (existing === undefined || existing.severity === 'advisory')
      impacts.set(impact.area, impact);
  };

  for (const change of changes) {
    if (
      change.dimensionId === 'narrative.story_era' ||
      change.dimensionId === 'narrative.world_mode'
    ) {
      for (const area of [
        'story-design',
        'story-baseline',
        'characters',
        'locations',
        'scenes',
        'prompts',
        'visual-development',
      ] as const) {
        add({
          area,
          reason: '时代或世界模式变化需要检查实际依赖，不会自动改写既有事实。',
          requiresReview: true,
          severity: 'review',
        });
      }
    } else if (change.dimensionId === 'narrative.genre') {
      for (const area of ['plot-and-climax', 'dramatic-obligations', 'prompts'] as const) {
        add({
          area,
          reason: '题材变化需要复核剧情结构、戏剧义务和生成语境。',
          requiresReview: true,
          severity: 'review',
        });
      }
    } else if (change.dimensionId === 'narrative.setting') {
      for (const area of ['locations', 'scenes', 'retrieval', 'visual-development'] as const) {
        add({
          area,
          reason: '场域变化只复核命中的地点、场景、检索与视觉设计。',
          requiresReview: true,
          severity: 'review',
        });
      }
    } else {
      for (const area of ['prompts', 'music-and-tone'] as const) {
        add({
          area,
          reason: '基调变化进入提示词与音画风格软评估，不自动阻断既有版本。',
          requiresReview: false,
          severity: 'advisory',
        });
      }
    }
  }
  return [...impacts.values()].sort((left, right) => left.area.localeCompare(right.area));
}

function assertUnique(values: readonly string[], message: string): void {
  if (new Set(values).size !== values.length) {
    throw new NarrativeError('VALIDATION_ERROR', message);
  }
}

function assertDimension(
  termById: ReadonlyMap<string, ClassificationTermLookup>,
  termId: string,
  expectedDimension: NarrativeClassificationDimension,
): void {
  const term = termById.get(termId);
  if (term === undefined || term.status !== 'published') {
    throw new NarrativeError('VALIDATION_ERROR', 'Classification Term is not published.');
  }
  if (term.dimensionId !== expectedDimension) {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      'Classification Term belongs to another dimension.',
    );
  }
}

function genreTerms(selection: NarrativeClassificationSelectionValue): readonly string[] {
  return [
    ...(selection.primaryGenreTermId === null ? [] : [selection.primaryGenreTermId]),
    ...selection.secondaryGenreTermIds,
  ].sort();
}

function sameTerms(left: readonly string[], right: readonly string[]): boolean {
  const normalizedLeft = [...left].sort();
  const normalizedRight = [...right].sort();
  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((termId, index) => termId === normalizedRight[index])
  );
}
