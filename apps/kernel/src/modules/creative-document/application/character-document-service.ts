import {
  characterDocumentContentSchema,
  CharacterDesignRevisionError,
  mergeCharacterDesignRevision,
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
import type {
  CreativeDocumentService,
  WriteCreativeDocumentInput,
} from './creative-document-service';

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
    const commits = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: 'characters.write',
        idempotencyKey: input.idempotencyKey,
        intent: JSON.parse(JSON.stringify(input)) as unknown,
      },
      () => this.prepare(input),
    );
    const [characters, relationships] = commits;
    if (characters === undefined || relationships === undefined) {
      throw new CreativeDocumentError(
        'INTERNAL_ERROR',
        'Character command returned an incomplete receipt.',
      );
    }
    return { characters, relationships };
  }

  private async prepare(
    input: CreativeDocumentWriteCharactersRequest['payload'],
  ): Promise<readonly WriteCreativeDocumentInput[]> {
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
    const expectedCharacters =
      input.expectedCharacterVersionId === undefined
        ? (currentCharacters?.current.versionId ?? null)
        : input.expectedCharacterVersionId;
    const expectedRelationships =
      input.expectedRelationshipVersionId === undefined
        ? (currentRelationships?.current.versionId ?? null)
        : input.expectedRelationshipVersionId;
    assertExpectedVersion(currentCharacters, expectedCharacters, '人物档案');
    assertExpectedVersion(currentRelationships, expectedRelationships, '人物关系');
    let value: unknown = input.content;
    if (input.changes !== undefined) {
      if (currentCharacters === undefined || currentRelationships === undefined) {
        throw new CreativeDocumentError(
          'DEPENDENCY_ERROR',
          '当前项目还没有完整人物设计，请先创建人物。',
        );
      }
      try {
        value = mergeCharacterDesignRevision(
          mainAgentCharacterDesignContentSchema.parse({
            ...currentCharacters.current.content,
            ...currentRelationships.current.content,
          }),
          input.changes,
        );
      } catch (error) {
        if (error instanceof CharacterDesignRevisionError) {
          throw new CreativeDocumentError('VALIDATION_ERROR', error.message);
        }
        throw error;
      }
    }
    const content = validateCharacterContent(value, project.deliveryClassification.structure);
    const storyDependency = {
      dependencyKind: 'derived_from_story',
      targetDocumentId: story.documentId,
      targetVersionId: story.current.versionId,
    } as const;
    const common = {
      authorType: 'agent' as const,
      requireCurrentDependencies: true,
      changeSet:
        input.changes === undefined ? { kind: 'replace' } : { kind: 'patch', ...input.changes },
      changeSummary: input.changeSummary,
      documentKey: 'main',
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    };
    return [
      {
        ...common,
        expectedSourceVersions: input.expectedSourceVersions,
        content: characterDocumentContentSchema.parse({
          characters: content.characters,
          summary: content.summary,
        }),
        dependencies: [storyDependency],
        documentType: 'character_design',
        expectedCurrentVersionId: expectedCharacters,
        idempotencyKey: `${input.idempotencyKey}:characters`,
      },
      {
        ...common,
        content: characterRelationshipDocumentContentSchema.parse({
          relationships: content.relationships,
        }),
        dependencies: [storyDependency],
        batchDependencies: [{ inputIndex: 0, dependencyKind: 'uses_characters' }],
        documentType: 'character_relationships',
        expectedCurrentVersionId: expectedRelationships,
        idempotencyKey: `${input.idempotencyKey}:relationships`,
      },
    ];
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
