import { describe, expect, it, vi } from 'vitest';
import type { ProjectDetails } from '@narrativeos/contracts';
import type { CreativeDocument } from '../../creative-document/domain/creative-document';
import { CreativeProductionSourceService } from './creative-production-source-service';

function document(
  documentType: CreativeDocument['documentType'],
  version: string,
  dependencies: [string, string][] = [],
) {
  return {
    documentId: documentType,
    documentType,
    documentKey: 'main',
    current: {
      versionId: version,
      dependencies: dependencies.map(([targetDocumentId, targetVersionId]) => ({
        dependencyKind: 'derived_from',
        targetDocumentId,
        targetVersionId,
      })),
    },
  } as unknown as CreativeDocument;
}
function reader(documents: CreativeDocument[]) {
  return new CreativeProductionSourceService({
    projects: { openProject: vi.fn(async () => ({}) as ProjectDetails) },
    documents: {
      listCurrentByType: async (_project, type) =>
        documents.filter((doc) => doc.documentType === type),
    },
  });
}
describe('current formal production source closure', () => {
  it('rejects an old storyline source even when all direct screenplay dependencies are current', async () => {
    const source = reader([
      document('story_design', 'story-2'),
      document('character_design', 'cast-2'),
      document('episode_storyline', 'line-1', [['story_design', 'story-1']]),
      document('episode_screenplay', 'script-2', [
        ['story_design', 'story-2'],
        ['character_design', 'cast-2'],
        ['episode_storyline', 'line-1'],
      ]),
    ]);
    await expect(source.read('project')).rejects.toThrow('正式故事线（main）的来源已经变化');
  });
  it('follows visual and relationship source chains and identifies the actual stale intermediate document', async () => {
    const source = reader([
      document('story_design', 'story-2'),
      document('character_design', 'cast-2', [['story_design', 'story-1']]),
      document('episode_screenplay', 'script-2'),
      document('character_visual', 'visual-2', [['character_design', 'cast-2']]),
    ]);
    await expect(source.read('project')).rejects.toThrow('人物资料（main）的来源已经变化');
    const relationships = reader([
      document('story_design', 'story-2'),
      document('character_design', 'cast-2'),
      document('character_relationships', 'relationships-2', [['character_design', 'cast-1']]),
      document('episode_storyline', 'line-2', [['character_relationships', 'relationships-2']]),
      document('episode_screenplay', 'script-2', [['episode_storyline', 'line-2']]),
    ]);
    await expect(relationships.read('project')).rejects.toThrow('人物关系（main）的来源已经变化');
  });
});
