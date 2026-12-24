import type { GuidanceCatalogData, GuideSummary } from '@narrativeos/contracts/guidance';
export interface GuidanceCatalog {
  catalog: GuidanceCatalogData;
  read(guideRef: string): { guideRef: string; title: string; content: string; relatedGuides: GuideSummary[] } | undefined;
}
