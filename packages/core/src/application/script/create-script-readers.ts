import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import { ScriptOutlineInputSchema, type ScriptOutlineInput, type ScriptOutlineOutput } from '@narrativeos/contracts/script';
import type { ExecutionContext } from '../execution-context.js';

export function createScriptReaders(readSnapshot: (scopeRef: string, revision: string | undefined, ctx: ExecutionContext) => ContentSnapshot) {
  return {
    scriptOutlineRead(input: ScriptOutlineInput, ctx: ExecutionContext): ScriptOutlineOutput {
      if (!Value.Check(ScriptOutlineInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '分集读取参数不符合契约。', retryable: false });
      if (input.after && !input.revision) throw new BusinessError({ code: 'INVALID_INPUT', message: '分集翻页请沿用首次读取的版本。', retryable: false });
      const state = readSnapshot(input.scopeRef, input.revision, ctx);
      if (input.seasonRef && !state.entities.some(row => row.entityRef === input.seasonRef && row.payload.entityType === 'Season')) throw new BusinessError({ code: 'NOT_FOUND', message: '没有这个季度。', retryable: false });
      const seasonOrder = new Map(state.entities.filter(row => row.payload.entityType === 'Season').map(row => [row.entityRef, row.payload.entityType === 'Season' ? row.payload.data.number : 0]));
      const episodes = state.entities.filter(row => row.payload.entityType === 'Episode' && (input.seasonRef === undefined || (row.payload.entityType === 'Episode' && (row.payload.data.seasonRef ?? null) === input.seasonRef)))
        .sort((a, b) => (seasonOrder.get(a.payload.entityType === 'Episode' ? a.payload.data.seasonRef ?? '' : '') ?? 0) - (seasonOrder.get(b.payload.entityType === 'Episode' ? b.payload.data.seasonRef ?? '' : '') ?? 0) || (a.payload.entityType === 'Episode' ? a.payload.data.number : 0) - (b.payload.entityType === 'Episode' ? b.payload.data.number : 0));
      const start = input.after ? episodes.findIndex(row => row.entityRef === input.after) + 1 : 0;
      if (input.after && !start) throw new BusinessError({ code: 'NOT_FOUND', message: '分集游标不属于这个版本，请重新读取分集目录。', retryable: false });
      const scenes = state.entities.filter(row => row.payload.entityType === 'Scene');
      const page = episodes.slice(start, start + (input.limit ?? 20));
      return { scopeRef: state.scopeRef, revision: state.revision, total: episodes.length,
        unassignedSceneCount: scenes.filter(row => row.payload.entityType === 'Scene' && !row.payload.data.episodeRef).length,
        episodes: page.map(row => {
          if (row.payload.entityType !== 'Episode') throw new Error('Unexpected episode record.');
          const seasonRef = row.payload.data.seasonRef;
          const season = state.entities.find(season => season.entityRef === seasonRef);
          const members = scenes.filter(scene => scene.payload.entityType === 'Scene' && scene.payload.data.episodeRef === row.entityRef);
          return { episodeRef: row.entityRef, recordRevision: row.recordRevision, ...row.payload.data, ...(season?.payload.entityType === 'Season' ? { seasonTitle: season.payload.data.title } : {}), sceneCount: members.length,
            orderedSceneCount: members.filter(scene => scene.payload.entityType === 'Scene' && scene.payload.data.orderInEpisode != null).length };
        }), nextCursor: start + page.length < episodes.length ? page.at(-1)!.entityRef : null };
    },
  };
}
