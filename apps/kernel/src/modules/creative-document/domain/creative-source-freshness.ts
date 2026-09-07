import type { CreativeDocument } from './creative-document';

type SourceDocument = Pick<CreativeDocument, 'documentId' | 'documentType' | 'documentKey'> & {
  readonly current: Pick<CreativeDocument['current'], 'versionId' | 'dependencies'>;
};
export const CREATIVE_SOURCE_LABELS: Partial<Record<CreativeDocument['documentType'], string>> = {
  story_design: '正式故事',
  character_design: '人物资料',
  character_relationships: '人物关系',
  episode_storyline: '正式故事线',
  episode_screenplay: '正式剧本',
  character_visual: '人物视觉设定',
};

/** Report stale edges throughout the actually referenced closure, including behind stale edges. */
export function staleCreativeSources(
  seeds: readonly SourceDocument[],
  documents: readonly SourceDocument[],
) {
  const heads = new Map(documents.map((document) => [document.documentId, document]));
  const visited = new Set<string>();
  const findings: {
    document: SourceDocument;
    targetDocumentId: string;
    expectedVersionId: string;
    currentVersionId: string | null;
  }[] = [];
  const visit = (document: SourceDocument): void => {
    if (visited.has(document.documentId)) return;
    visited.add(document.documentId);
    for (const dependency of document.current.dependencies) {
      const target = heads.get(dependency.targetDocumentId);
      if (target?.current.versionId !== dependency.targetVersionId)
        findings.push({
          document,
          targetDocumentId: dependency.targetDocumentId,
          expectedVersionId: dependency.targetVersionId,
          currentVersionId: target?.current.versionId ?? null,
        });
      if (target) visit(target);
    }
  };
  seeds.forEach(visit);
  return findings;
}
