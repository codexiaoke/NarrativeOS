import {
  characterDocumentContentSchema,
  characterRelationshipDocumentContentSchema,
  episodeStorylineDocumentContentSchema,
  mainAgentCharacterDesignContentSchema,
  mainAgentStorylineDesignContentSchema,
  storyDocumentContentSchema,
  type CreativeDocumentWriteStorylineRequest,
  type MainAgentStorylineDesignContent,
  type ProjectDetails,
} from '@narrativeos/contracts';

import { storylineDesignQualityError } from '../../narrative/main-agent-storyline/storyline-design-quality';
import {
  CreativeDocumentError,
  episodeDocumentKey,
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

export class StorylineDocumentService {
  public constructor(
    private readonly documents: CreativeDocumentService,
    private readonly projects: ProjectReader,
  ) {}

  public async read(projectId: string): Promise<readonly CreativeDocument[]> {
    await this.projects.openProject(projectId);
    return this.documents.listCurrentByType(projectId, 'episode_storyline');
  }

  public async write(
    input: CreativeDocumentWriteStorylineRequest['payload'],
  ): Promise<readonly CreativeDocumentCommit[]> {
    return this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: 'storyline.write',
        idempotencyKey: input.idempotencyKey,
        intent: JSON.parse(JSON.stringify(input)) as unknown,
      },
      () => this.prepare(input),
    );
  }

  private async prepare(
    input: CreativeDocumentWriteStorylineRequest['payload'],
  ): Promise<readonly WriteCreativeDocumentInput[]> {
    const [project, story, characters, relationships, current] = await Promise.all([
      this.projects.openProject(input.projectId),
      this.documents.getCurrentByKey(input.projectId, 'story_design', 'main'),
      this.documents.getCurrentByKey(input.projectId, 'character_design', 'main'),
      this.documents.getCurrentByKey(input.projectId, 'character_relationships', 'main'),
      this.documents.listCurrentByType(input.projectId, 'episode_storyline'),
    ]);
    if (story === undefined || characters === undefined || relationships === undefined) {
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        '请先完成正式故事、人物档案和人物关系，再创建分集故事线。',
      );
    }
    const storyContent = storyDocumentContentSchema.parse(story.current.content);
    if (storyContent.world === null) {
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        '请先补全正式故事中的时间地点、世界前提和世界规则，再创建分集故事线。',
      );
    }
    const characterPackage = mainAgentCharacterDesignContentSchema.parse({
      ...characterDocumentContentSchema.parse(characters.current.content),
      ...characterRelationshipDocumentContentSchema.parse(relationships.current.content),
    });
    const content = mainAgentStorylineDesignContentSchema.parse(input.content);
    const episodeCount = targetEpisodeCount(project);
    const coveredEpisodeNumbers = [
      ...new Set(content.events.map((event) => event.episodeNumber)),
    ].toSorted((left, right) => left - right);
    const qualityError = storylineDesignQualityError(
      content,
      characterPackage,
      episodeCount,
      input.mode === 'replace_all' ? {} : { requiredEpisodeNumbers: coveredEpisodeNumbers },
    );
    if (qualityError !== null) {
      throw new CreativeDocumentError('VALIDATION_ERROR', qualityError);
    }
    const episodeNumbers = validateEpisodeTargets(input, current, episodeCount);
    const expectedVersions = validateExpectedVersions(input.expectedEpisodes, episodeNumbers);
    const affectedEpisodeNumbers = findAffectedEpisodes(current, content, episodeNumbers);
    const dependencies = [
      {
        dependencyKind: 'derived_from_story',
        targetDocumentId: story.documentId,
        targetVersionId: story.current.versionId,
      },
      {
        dependencyKind: 'uses_characters',
        targetDocumentId: characters.documentId,
        targetVersionId: characters.current.versionId,
      },
      {
        dependencyKind: 'uses_character_relationships',
        targetDocumentId: relationships.documentId,
        targetVersionId: relationships.current.versionId,
      },
    ] as const;
    return episodeNumbers.map((episodeNumber, index) => {
      return {
        authorType: 'agent' as const,
        requireCurrentDependencies: true,
        ...(index === 0 ? { expectedSourceVersions: input.expectedSourceVersions } : {}),
        changeSet: {
          affectedEpisodeNumbers,
          episodeNumber,
          kind: input.mode === 'revise' ? 'patch' : input.mode,
        },
        changeSummary: input.changeSummary,
        content: episodeContent(content, episodeNumber),
        dependencies,
        documentKey: episodeDocumentKey(episodeNumber),
        documentType: 'episode_storyline' as const,
        expectedCurrentVersionId: expectedVersions.get(episodeNumber) ?? null,
        idempotencyKey: `${input.idempotencyKey}:${episodeDocumentKey(episodeNumber)}`,
        modelId: input.modelId,
        projectId: input.projectId,
        providerId: input.providerId,
        skillName: input.skillName,
        skillVersion: input.skillVersion,
      };
    });
  }
}

/** Report existing downstream episodes for review without rewriting their versions. */
function findAffectedEpisodes(
  current: readonly CreativeDocument[],
  replacement: MainAgentStorylineDesignContent,
  episodeNumbers: readonly number[],
): number[] {
  const targets = new Set(episodeNumbers);
  const previous = current.flatMap(
    (document) => episodeStorylineDocumentContentSchema.parse(document.current.content).events,
  );
  const replacementEvents = replacement.events.filter((event) => targets.has(event.episodeNumber));
  const previousByKey = new Map(previous.map((event) => [event.eventKey, event]));
  const nextByKey = new Map(replacementEvents.map((event) => [event.eventKey, event]));
  const affectedKeys = new Set<string>();
  for (const event of [
    ...previous.filter((item) => targets.has(item.episodeNumber)),
    ...replacementEvents,
  ]) {
    if (
      JSON.stringify(previousByKey.get(event.eventKey)) !==
      JSON.stringify(nextByKey.get(event.eventKey))
    ) {
      affectedKeys.add(event.eventKey);
    }
  }
  const dependents = new Map<string, string[]>();
  for (const event of [...previous, ...replacementEvents]) {
    for (const predecessor of event.predecessorEventKeys) {
      const keys = dependents.get(predecessor) ?? [];
      keys.push(event.eventKey);
      dependents.set(predecessor, keys);
    }
  }
  const queue = [...affectedKeys];
  for (let index = 0; index < queue.length; index += 1) {
    for (const key of dependents.get(queue[index]!) ?? []) {
      if (!affectedKeys.has(key)) {
        affectedKeys.add(key);
        queue.push(key);
      }
    }
  }
  return [
    ...new Set(
      previous
        .filter((event) => !targets.has(event.episodeNumber) && affectedKeys.has(event.eventKey))
        .map((event) => event.episodeNumber),
    ),
  ].toSorted((left, right) => left - right);
}

function targetEpisodeCount(project: ProjectDetails): number {
  return project.deliveryClassification.structure.kind === 'series'
    ? project.deliveryClassification.structure.targetEpisodeCount
    : 1;
}

function episodeContent(content: MainAgentStorylineDesignContent, episodeNumber: number) {
  return {
    episodeNumber,
    events: content.events.filter((event) => event.episodeNumber === episodeNumber),
    summary: content.summary,
  };
}

function validateExpectedVersions(
  expected: CreativeDocumentWriteStorylineRequest['payload']['expectedEpisodes'],
  episodeNumbers: readonly number[],
): ReadonlyMap<number, string | null> {
  const expectedByEpisode = new Map<number, string | null>();
  for (const item of expected) {
    if (expectedByEpisode.has(item.episodeNumber)) {
      throw new CreativeDocumentError('VALIDATION_ERROR', '同一集故事线只能提供一个预期版本。');
    }
    expectedByEpisode.set(item.episodeNumber, item.versionId);
  }
  if (
    expectedByEpisode.size !== episodeNumbers.length ||
    episodeNumbers.some((episodeNumber) => !expectedByEpisode.has(episodeNumber))
  ) {
    throw new CreativeDocumentError('VALIDATION_ERROR', '故事线预期版本必须覆盖本次修改的每一集。');
  }
  return expectedByEpisode;
}

function validateEpisodeTargets(
  input: CreativeDocumentWriteStorylineRequest['payload'],
  current: readonly CreativeDocument[],
  episodeCount: number,
): readonly number[] {
  const episodeNumbers = [...new Set(input.episodeNumbers)].toSorted((left, right) => left - right);
  if (
    episodeNumbers.length !== input.episodeNumbers.length ||
    episodeNumbers.some((episodeNumber) => episodeNumber > episodeCount)
  ) {
    throw new CreativeDocumentError('VALIDATION_ERROR', '故事线目标集数无效或重复。');
  }
  if (
    input.mode === 'replace_all' &&
    (episodeNumbers.length !== episodeCount ||
      episodeNumbers.some((episodeNumber, index) => episodeNumber !== index + 1))
  ) {
    throw new CreativeDocumentError('VALIDATION_ERROR', '完整保存必须覆盖项目的每一集。');
  }
  if (input.mode === 'append') {
    const currentEpisodeNumbers = current
      .map(
        (document) =>
          episodeStorylineDocumentContentSchema.parse(document.current.content).episodeNumber,
      )
      .toSorted((left, right) => left - right);
    if (currentEpisodeNumbers.some((episodeNumber, index) => episodeNumber !== index + 1)) {
      throw new CreativeDocumentError('DEPENDENCY_ERROR', '当前故事线覆盖不连续，无法继续展开。');
    }
    const expectedStart = currentEpisodeNumbers.length + 1;
    const isNewBatch =
      episodeNumbers.length > 0 &&
      episodeNumbers.every((episodeNumber, index) => episodeNumber === expectedStart + index);
    const isLatestBatchReplay =
      episodeNumbers.length > 0 &&
      episodeNumbers.at(-1) === currentEpisodeNumbers.length &&
      input.expectedEpisodes.every((episode) => episode.versionId === null) &&
      episodeNumbers.every((episodeNumber, index) => {
        const firstEpisodeNumber = episodeNumbers[0];
        return (
          firstEpisodeNumber !== undefined &&
          episodeNumber === firstEpisodeNumber + index &&
          currentEpisodeNumbers.includes(episodeNumber)
        );
      });
    if (!isNewBatch && !isLatestBatchReplay) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `新增故事线必须从第 ${String(expectedStart)} 集开始连续展开。`,
      );
    }
  }
  if (input.mode === 'revise') {
    const currentEpisodes = new Set(
      current.map(
        (document) =>
          episodeStorylineDocumentContentSchema.parse(document.current.content).episodeNumber,
      ),
    );
    if (episodeNumbers.some((episodeNumber) => !currentEpisodes.has(episodeNumber))) {
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        '只能修改已经建立的分集故事线，请先展开目标集。',
      );
    }
  }
  return episodeNumbers;
}
