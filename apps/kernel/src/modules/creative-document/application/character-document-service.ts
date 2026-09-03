import {
  characterDocumentContentSchema,
  characterRelationshipDocumentContentSchema,
  mainAgentCharacterDesignContentSchema,
  storyDocumentContentSchema,
  type CreativeDocumentWriteCharactersRequest,
  type MainAgentCharacterDesignContent,
  type ProjectDetails,
} from '@narrativeos/contracts';

import { characterDesignQualityError } from '../../narrative/main-agent-character/character-design-quality';
import {
  CreativeDocumentError,
  type CreativeDocument,
  type CreativeDocumentCommit,
} from '../domain/creative-document';
import type { CreativeDocumentService } from './creative-document-service';

interface ProjectReader {
  openProject(projectId: string): Promise<ProjectDetails>;
}

export class CharacterDocumentService {
  public constructor(
    private readonly documents: CreativeDocumentService,
    private readonly projects: ProjectReader,
  ) {}

  public async write(input: CreativeDocumentWriteCharactersRequest['payload']): Promise<{
    readonly characters: CreativeDocumentCommit;
    readonly relationships: CreativeDocumentCommit;
  }> {
    const [project, story, currentCharacters, currentRelationships] = await Promise.all([
      this.projects.openProject(input.projectId),
      this.documents.getCurrentByKey(input.projectId, 'story_design', 'main'),
      this.documents.getCurrentByKey(input.projectId, 'character_design', 'main'),
      this.documents.getCurrentByKey(input.projectId, 'character_relationships', 'main'),
    ]);
    if (story === undefined) {
      throw new CreativeDocumentError('DEPENDENCY_ERROR', '请先建立正式故事，再创建人物与关系。');
    }
    storyDocumentContentSchema.parse(story.current.content);
    assertExpectedVersion(currentCharacters, input.expectedCharacterVersionId, '人物档案');
    assertExpectedVersion(currentRelationships, input.expectedRelationshipVersionId, '人物关系');
    const content = validateCharacterContent(
      input.content,
      project.deliveryClassification.structure,
    );
    const storyDependency = {
      dependencyKind: 'derived_from_story',
      targetDocumentId: story.documentId,
      targetVersionId: story.current.versionId,
    } as const;
    const characters = await this.documents.commit({
      authorType: 'agent',
      changeSet: { kind: 'replace' },
      changeSummary: input.changeSummary,
      content: characterDocumentContentSchema.parse({
        characters: content.characters,
        summary: content.summary,
      }),
      dependencies: [storyDependency],
      documentKey: 'main',
      documentType: 'character_design',
      expectedCurrentVersionId: input.expectedCharacterVersionId,
      idempotencyKey: `${input.idempotencyKey}:characters`,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    });
    const relationships = await this.documents.commit({
      authorType: 'agent',
      changeSet: { kind: 'replace' },
      changeSummary: input.changeSummary,
      content: characterRelationshipDocumentContentSchema.parse({
        relationships: content.relationships,
      }),
      dependencies: [
        storyDependency,
        {
          dependencyKind: 'uses_characters',
          targetDocumentId: characters.document.documentId,
          targetVersionId: characters.document.current.versionId,
        },
      ],
      documentKey: 'main',
      documentType: 'character_relationships',
      expectedCurrentVersionId: input.expectedRelationshipVersionId,
      idempotencyKey: `${input.idempotencyKey}:relationships`,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    });
    return { characters, relationships };
  }
}

function validateCharacterContent(
  value: unknown,
  structure: ProjectDetails['deliveryClassification']['structure'],
): MainAgentCharacterDesignContent {
  const result = mainAgentCharacterDesignContentSchema.safeParse(value);
  if (!result.success) {
    throw new CreativeDocumentError('VALIDATION_ERROR', '人物与关系内容不完整。');
  }
  const expectedEpisodeCount = structure.kind === 'series' ? structure.targetEpisodeCount : 1;
  const qualityError = characterDesignQualityError(result.data, expectedEpisodeCount);
  if (qualityError !== null) throw new CreativeDocumentError('VALIDATION_ERROR', qualityError);
  return result.data;
}

function assertExpectedVersion(
  document: CreativeDocument | undefined,
  expectedVersionId: string | null,
  label: string,
): void {
  if (
    document === undefined
      ? expectedVersionId !== null
      : document.current.versionId !== expectedVersionId
  ) {
    throw new CreativeDocumentError('CONFLICT', `${label}已在读取后发生变化。`);
  }
}
