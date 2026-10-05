import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { AssetLibraryReadInput, LibraryAsset } from '@narrativeos/contracts/library';
import { AssetSemanticsReadInputSchema, AssetSemanticsSaveInputSchema, AssetSemanticSearchInputSchema,
  type AssetSemanticsReadInput, type AssetSemanticsReadOutput, type AssetSemanticsSaveInput, type AssetSemanticsWriteOutput,
  type AssetSemanticSearchInput, type AssetSemanticSearchOutput, type AssetSemanticIndex,
} from '@narrativeos/contracts/library/semantics';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const key = (row: { collection: string; candidateRef: string }) => `${row.collection}:${row.candidateRef}`;
function currentIndexes(rows: AssetSemanticIndex[]) { const byKey = new Map<string, AssetSemanticIndex>(); for (const row of rows) if ((byKey.get(key(row))?.version ?? 0) < row.version) byKey.set(key(row), row); return byKey; }
function unit(vector: number[]) { const length = Math.hypot(...vector); if (!Number.isFinite(length) || !length || vector.some(value => !Number.isFinite(value))) return invalid('向量须来自实际嵌入能力且为有限非零数值。'); return vector.map(value => value / length); }
export function createLibrarySemantics(ports: { persistence: Persistence; system: System; catalog(input: AssetLibraryReadInput, ctx: ExecutionContext): { rows: LibraryAsset[]; versions: unknown[] } }) {
  const { persistence, system, catalog } = ports;
  function authorizeScope(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write') {
    authorize(ctx, permission); const project = persistence.read.projects.openScope(scopeRef);
    if (!project) throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到素材所在作品。', retryable: false }); authorize(ctx, permission, project.project.projectRef);
  }
  function decorate(row: LibraryAsset): LibraryAsset {
    const index = currentIndexes(persistence.read.library.read(row.scopeRef)?.indexes ?? []).get(key(row));
    return index ? { ...row, semantics: { indexRef: index.indexRef, version: index.version, description: index.description, concepts: index.concepts,
      stale: index.basisFingerprint !== row.basisFingerprint || index.sha256 !== row.sha256, hasEmbedding: !!index.embedding } } : row;
  }
  return {
    decorate,
    assetSemanticsRead(input: AssetSemanticsReadInput, ctx: ExecutionContext): AssetSemanticsReadOutput {
      if (!Value.Check(AssetSemanticsReadInputSchema, input)) invalid('素材语义索引读取参数无效。'); authorizeScope(input.scopeRef, ctx, 'read');
      const state = persistence.read.library.read(input.scopeRef) ?? { scopeRef: input.scopeRef, revision: 'library:empty', indexes: [] };
      if ((input.revision && input.revision !== state.revision) || (input.after && !input.revision)) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '素材语义索引已变化，请重新读取。', currentRevision: state.revision, retryable: false });
      const assets = new Map(catalog({ scopeRef: input.scopeRef }, ctx).rows.map(row => [key(row), row]));
      const rows = [...currentIndexes(state.indexes).values()].filter(row => !input.candidateRef || row.candidateRef === input.candidateRef).sort((a, b) => a.indexRef.localeCompare(b.indexRef));
      const start = input.after ? rows.findIndex(row => row.indexRef === input.after) + 1 : 0; if (input.after && !start) invalid('素材语义索引游标无效。');
      const page = rows.slice(start, start + (input.limit ?? 20));
      return { scopeRef: input.scopeRef, revision: state.revision, total: rows.length, nextCursor: start + page.length < rows.length ? page.at(-1)!.indexRef : null,
        indexes: page.map(({ embedding, ...row }) => ({ ...row, ...(embedding ? { embedding: { modelId: embedding.modelId, modelRevision: embedding.modelRevision, dimensions: embedding.values.length } } : {}),
          stale: assets.get(key(row))?.basisFingerprint !== row.basisFingerprint || assets.get(key(row))?.sha256 !== row.sha256 })) };
    },
    assetSemanticsSave(input: AssetSemanticsSaveInput, ctx: ExecutionContext): AssetSemanticsWriteOutput {
      if (!Value.Check(AssetSemanticsSaveInputSchema, input) || !input.description.trim() || input.concepts.some(value => !value.trim())) invalid('请保存真实素材的语义描述与概念，不填写空白内容。');
      if (input.embedding) unit(input.embedding.values); authorizeScope(input.scopeRef, ctx, 'write');
      const operation = { clientId: ctx.clientId, action: 'asset_semantics_save', scopeRef: input.scopeRef, key: input.idempotencyKey }, fingerprint = system.fingerprint(input);
      return persistence.transaction(tx => {
        const prior = tx.operations.find(operation); if (prior) {
          if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '操作标识已用于其他语义索引。', retryable: false });
          if (!('ref' in prior.result) || !('version' in prior.result)) throw new Error('Unexpected index operation result'); return { ...prior.result, version: prior.result.version!, replayed: true };
        }
        const asset = catalog({ scopeRef: input.scopeRef, collections: [input.collection] }, ctx).rows.find(row => row.candidateRef === input.candidateRef && row.collection === input.collection);
        if (!asset) return invalid('没有找到对应真实素材候选。');
        if (asset.sourceStateRevision !== input.expectedSourceRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: asset.sourceStateRevision, message: '素材来源已变化，请重新读取并核对原图或原片。', retryable: false });
        const state = structuredClone(tx.library.read(input.scopeRef) ?? { scopeRef: input.scopeRef, revision: 'library:empty', indexes: [] });
        if (state.revision !== input.expectedLibraryRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: state.revision, message: '语义索引已更新，请重新读取。', retryable: false });
        const previous = currentIndexes(state.indexes).get(key(input)), indexRef = previous?.indexRef ?? system.newRef('asset_semantics'), version = (previous?.version ?? 0) + 1;
        state.indexes.push({ indexRef, version, collection: input.collection, candidateRef: asset.candidateRef, assetRef: asset.assetRef,
          sha256: asset.sha256, basisFingerprint: asset.basisFingerprint, sourceStateRevision: asset.sourceStateRevision,
          description: input.description, concepts: input.concepts, ...(input.embedding ? { embedding: input.embedding } : {}), source: input.source, clientId: ctx.clientId, createdAt: system.now() });
        state.revision = system.newRef('library_rev'); tx.library.save(state, input.expectedLibraryRevision);
        const result = { revision: state.revision, ref: indexRef, version, replayed: false }; tx.operations.save({ ...operation, fingerprint, result }); return result;
      });
    },
    assetSemanticSearch(input: AssetSemanticSearchInput, ctx: ExecutionContext): AssetSemanticSearchOutput {
      if (!Value.Check(AssetSemanticSearchInputSchema, input)) invalid('请提供客户端理解后的概念，或同一模型及版本的真实查询向量。');
      if (input.after && !input.catalogVersion) invalid('素材语义检索翻页须沿用目录版本。');
      const filters = { ...(input.projectRef ? { projectRef: input.projectRef } : {}), ...(input.scopeRef ? { scopeRef: input.scopeRef } : {}), ...(input.collections ? { collections: input.collections } : {}), ...(input.kind ? { kind: input.kind } : {}) };
      const { rows: all, versions } = catalog(filters, ctx), rows = all.filter(row => (!input.kind || row.kind === input.kind) && (!input.collections || input.collections.includes(row.collection)));
      const queryVector = input.embedding ? unit(input.embedding.values) : undefined, queryConcepts = input.concepts?.map(value => value.trim().toLocaleLowerCase());
      if (queryConcepts?.some(value => !value)) invalid('查询概念不能为空白。');
      const coverage = { totalAssets: rows.length, indexedAssets: 0, searchableAssets: 0, staleIndexes: 0, unindexedAssets: 0 };
      const results: { asset: AssetSemanticSearchOutput['assets'][number]; rank: number }[] = [];
      const indexes = new Map<string, Map<string, AssetSemanticIndex>>();
      for (const row of rows) {
        if (!indexes.has(row.scopeRef)) indexes.set(row.scopeRef, currentIndexes(persistence.read.library.read(row.scopeRef)?.indexes ?? []));
        const index = indexes.get(row.scopeRef)!.get(key(row));
        if (!index) { coverage.unindexedAssets++; continue; } coverage.indexedAssets++;
        if (index.basisFingerprint !== row.basisFingerprint || index.sha256 !== row.sha256) { coverage.staleIndexes++; continue; }
        const text = `${index.description}\n${index.concepts.join('\n')}`.toLocaleLowerCase(), matchedConcepts = input.concepts?.filter((_value, i) => text.includes(queryConcepts![i]!)) ?? [];
        let similarity: number | undefined;
        if (input.method === 'embedding') {
          if (!index.embedding || !input.embedding || index.embedding.modelId !== input.embedding.modelId || index.embedding.modelRevision !== input.embedding.modelRevision || index.embedding.values.length !== queryVector!.length) continue;
          const vector = unit(index.embedding.values); similarity = Math.max(-1, Math.min(1, vector.reduce((sum, value, i) => sum + value * queryVector![i]!, 0)));
        }
        coverage.searchableAssets++; if (input.method === 'concepts' && !matchedConcepts.length) continue;
        results.push({ asset: { ...decorate(row), match: { indexRef: index.indexRef, indexVersion: index.version, matchedConcepts, ...(similarity !== undefined ? { similarity } : {}) } }, rank: similarity ?? matchedConcepts.length });
      }
      const rowKey = (row: LibraryAsset) => system.fingerprint([row.scopeRef, row.collection, row.candidateRef]);
      results.sort((a, b) => b.rank - a.rank || rowKey(a.asset).localeCompare(rowKey(b.asset)));
      const catalogVersion = system.fingerprint({ versions, filters, query: input.query, method: input.method, concepts: input.concepts, embedding: input.embedding });
      if (input.catalogVersion && input.catalogVersion !== catalogVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: catalogVersion, message: '素材或查询索引已变化，请重新检索。', retryable: false });
      const start = input.after ? results.findIndex(row => rowKey(row.asset) === input.after) + 1 : 0; if (input.after && !start) invalid('素材检索游标无效。');
      const page = results.slice(start, start + (input.limit ?? 20)).map(row => row.asset);
      return { method: input.method, catalogVersion, assets: page, total: results.length, coverage, nextCursor: start + page.length < results.length ? rowKey(page.at(-1)!) : null };
    },
  };
}
