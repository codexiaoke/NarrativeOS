import type { CreativeClassificationSnapshot } from '@narrativeos/contracts';

export type CreativeSettingSection =
  'boundaries' | 'brief' | 'classification' | 'delivery' | 'research';

export function creativeSettingSectionLabel(section: CreativeSettingSection): string {
  const labels: Readonly<Record<CreativeSettingSection, string>> = {
    boundaries: '事实边界',
    brief: '创作简报',
    classification: '故事分类',
    delivery: '交付目标',
    research: '调研与澄清',
  };
  return labels[section];
}

export function targetClassificationVersionLabel(
  snapshot: CreativeClassificationSnapshot | null,
): string {
  const current =
    snapshot?.narrative.state === 'ready'
      ? snapshot.narrative.scopes.find(({ canonScope }) => canonScope.kind === 'target')
          ?.currentClassification
      : undefined;
  return current === null || current === undefined ? '分类待确认' : `分类 v${current.version}`;
}
