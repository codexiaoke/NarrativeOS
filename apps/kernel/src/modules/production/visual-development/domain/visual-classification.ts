import { createHash } from 'node:crypto';

import type {
  ClassificationTermDefinition,
  ProductionSetVisualClassificationRequest,
  VisualClassificationSelection,
  VisualClassificationVersion,
} from '@narrativeos/contracts';

export type ProductionVisualErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class ProductionVisualError extends Error {
  public constructor(
    public readonly code: ProductionVisualErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProductionVisualError';
  }
}

export const VISUAL_CLASSIFICATION_DIMENSIONS = [
  'visual.medium',
  'visual.style_family',
  'visual.render_technique',
  'visual.motion_style',
  'visual.realism_level',
  'visual.palette_mood',
] as const;

export type VisualClassificationDimension = (typeof VISUAL_CLASSIFICATION_DIMENSIONS)[number];
export type VisualClassificationChangeItem =
  VisualClassificationVersion['changeSet']['changeItems'][number];
export type VisualClassificationImpactItem =
  VisualClassificationVersion['impactAssessment']['items'][number];

export function normalizeVisualClassificationReason(reason: string): string {
  const normalized = reason.trim();
  if (normalized.length === 0 || normalized.length > 500) {
    throw new ProductionVisualError('VALIDATION_ERROR', 'Visual Classification reason is invalid.');
  }
  return normalized;
}

export function normalizeVisualClassificationSelection(
  selection: VisualClassificationSelection,
  terms: readonly ClassificationTermDefinition[],
): VisualClassificationSelection {
  assertUnique(selection.styleFamilyTermIds, 'Style Family contains duplicate Terms.');
  assertUnique(selection.renderTechniqueTermIds, 'Render Technique contains duplicate Terms.');
  assertUnique(selection.motionStyleTermIds, 'Motion Style contains duplicate Terms.');
  assertUnique(selection.paletteMoodTermIds, 'Palette Mood contains duplicate Terms.');
  const termsById = new Map(terms.map((term) => [term.termId, term]));
  assertDimension(termsById, selection.visualMediumTermId, 'visual.medium');
  assertDimension(termsById, selection.realismLevelTermId, 'visual.realism_level');
  selection.styleFamilyTermIds.forEach((termId) =>
    assertDimension(termsById, termId, 'visual.style_family'),
  );
  selection.renderTechniqueTermIds.forEach((termId) =>
    assertDimension(termsById, termId, 'visual.render_technique'),
  );
  selection.motionStyleTermIds.forEach((termId) =>
    assertDimension(termsById, termId, 'visual.motion_style'),
  );
  selection.paletteMoodTermIds.forEach((termId) =>
    assertDimension(termsById, termId, 'visual.palette_mood'),
  );
  return {
    motionStyleTermIds: [...selection.motionStyleTermIds].sort(),
    paletteMoodTermIds: [...selection.paletteMoodTermIds].sort(),
    realismLevelTermId: selection.realismLevelTermId,
    renderTechniqueTermIds: [...selection.renderTechniqueTermIds].sort(),
    styleFamilyTermIds: [...selection.styleFamilyTermIds].sort(),
    visualMediumTermId: selection.visualMediumTermId,
  };
}

export function createVisualClassificationChanges(
  previous: VisualClassificationSelection | null,
  next: VisualClassificationSelection,
): readonly VisualClassificationChangeItem[] {
  const candidates: readonly VisualClassificationChangeItem[] = [
    change('visual.medium', previous === null ? [] : [previous.visualMediumTermId], [
      next.visualMediumTermId,
    ]),
    change('visual.style_family', previous?.styleFamilyTermIds ?? [], next.styleFamilyTermIds),
    change(
      'visual.render_technique',
      previous?.renderTechniqueTermIds ?? [],
      next.renderTechniqueTermIds,
    ),
    change('visual.motion_style', previous?.motionStyleTermIds ?? [], next.motionStyleTermIds),
    change('visual.realism_level', previous === null ? [] : [previous.realismLevelTermId], [
      next.realismLevelTermId,
    ]),
    change('visual.palette_mood', previous?.paletteMoodTermIds ?? [], next.paletteMoodTermIds),
  ];
  return candidates.filter((item) => !sameTerms(item.oldTermIds, item.newTermIds));
}

export function assessVisualClassificationChanges(
  changes: readonly VisualClassificationChangeItem[],
): readonly VisualClassificationImpactItem[] {
  const impacts = new Map<VisualClassificationImpactItem['area'], VisualClassificationImpactItem>();
  const add = (
    areas: readonly VisualClassificationImpactItem['area'][],
    reason: string,
    severity: VisualClassificationImpactItem['severity'],
  ): void => {
    for (const area of areas) {
      const next: VisualClassificationImpactItem = {
        area,
        reason,
        requiresReview: severity === 'review',
        severity,
      };
      const current = impacts.get(area);
      if (current === undefined || (current.severity === 'advisory' && severity === 'review')) {
        impacts.set(area, next);
      }
    }
  };

  for (const item of changes) {
    if (item.dimensionId === 'visual.medium') {
      add(
        ['assets', 'quality-control', 'storyboard', 'visual-bible', 'workflows'],
        '视觉媒介变化需要复核视觉圣经、镜头实现、工作流、资产和技术质检。',
        'review',
      );
    } else if (
      item.dimensionId === 'visual.style_family' ||
      item.dimensionId === 'visual.render_technique' ||
      item.dimensionId === 'visual.realism_level'
    ) {
      add(
        ['assets', 'prompts', 'quality-control', 'visual-bible', 'workflows'],
        '风格、渲染或写实度变化需要复核视觉规则、生成语境、工作流和既有资产。',
        'review',
      );
    } else if (item.dimensionId === 'visual.motion_style') {
      add(
        ['assets', 'quality-control', 'storyboard', 'workflows'],
        '运动风格变化需要复核分镜时间设计、工作流、资产和技术质检。',
        'review',
      );
    } else {
      add(
        ['assets', 'prompts', 'quality-control', 'visual-bible'],
        '色调情绪变化进入视觉圣经、提示词、资产与质检复核，不自动改写具体色值。',
        'advisory',
      );
    }
  }
  return [...impacts.values()].sort((left, right) => left.area.localeCompare(right.area));
}

export function visualClassificationIntentFingerprint(
  payload: ProductionSetVisualClassificationRequest['payload'],
): string {
  return createHash('sha256')
    .update(JSON.stringify(sortJson({ ...payload, reason: payload.reason.trim() })))
    .digest('hex');
}

function change(
  dimensionId: VisualClassificationDimension,
  oldTermIds: readonly string[],
  newTermIds: readonly string[],
): VisualClassificationChangeItem {
  return {
    dimensionId,
    newTermIds: [...newTermIds].sort(),
    oldTermIds: [...oldTermIds].sort(),
  };
}

function assertUnique(values: readonly string[], message: string): void {
  if (new Set(values).size !== values.length) {
    throw new ProductionVisualError('VALIDATION_ERROR', message);
  }
}

function assertDimension(
  termsById: ReadonlyMap<string, ClassificationTermDefinition>,
  termId: string,
  expectedDimension: VisualClassificationDimension,
): void {
  const term = termsById.get(termId);
  if (term === undefined || term.status !== 'published') {
    throw new ProductionVisualError(
      'VALIDATION_ERROR',
      'Visual Classification Term is not published.',
    );
  }
  if (term.ownerContext !== 'production' || term.dimensionId !== expectedDimension) {
    throw new ProductionVisualError(
      'VALIDATION_ERROR',
      'Visual Classification Term belongs to another dimension.',
    );
  }
}

function sameTerms(left: readonly string[], right: readonly string[]): boolean {
  const normalizedLeft = [...left].sort();
  const normalizedRight = [...right].sort();
  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((termId, index) => termId === normalizedRight[index])
  );
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    const normalized = value.map(sortJson);
    return normalized.every((entry): entry is string => typeof entry === 'string')
      ? normalized.sort((left, right) => left.localeCompare(right))
      : normalized;
  }
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortJson(entry)]),
  );
}
