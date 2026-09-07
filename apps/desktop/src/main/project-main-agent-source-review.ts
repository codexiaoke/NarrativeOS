interface SourceDocument {
  readonly documentId: string;
  readonly documentType: string;
  readonly documentKey: string;
  readonly current: {
    readonly versionId: string;
    readonly dependencies: readonly {
      readonly targetDocumentId: string;
      readonly targetVersionId: string;
    }[];
  };
}

/** Small head-of-context index; detailed documents remain authoritative below it. */
export function createSourceReviewSummary(documents: readonly SourceDocument[]) {
  const heads = new Map(documents.map((document) => [document.documentId, document]));
  const affected = documents.flatMap((document) => {
    const stale = document.current.dependencies.filter(
      (dependency) =>
        heads.get(dependency.targetDocumentId)?.current.versionId !== dependency.targetVersionId,
    );
    return stale.length === 0
      ? []
      : [
          {
            documentType: document.documentType,
            documentKey: document.documentKey,
            changedSourceTypes: [
              ...new Set(
                stale.map(
                  (dependency) => heads.get(dependency.targetDocumentId)?.documentType ?? 'missing',
                ),
              ),
            ],
          },
        ];
  });
  return {
    status: affected.length === 0 ? 'current' : 'review_required',
    affectedDocuments: affected.slice(0, 32),
    affectedDocumentCount: affected.length,
    omittedDocumentCount: Math.max(0, affected.length - 32),
    ...(affected.length === 0
      ? {}
      : {
          instruction:
            '这些正式文档自身引用了旧来源。已获授权继续创作或修复时，按故事→人物及关系→故事线→剧本依次核对保存，人物视觉另行复核。内容一致可保留底稿全文并保存来源复核版本；仅重存下游不能解决中间资料过期。省略的项目请从相应领域上下文按集读取，不猜测。只读委托仅报告，不写入。',
        }),
  };
}
