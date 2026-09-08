import {
  characterDocumentContentSchema,
  characterRelationshipDocumentContentSchema,
  episodeStorylineDocumentContentSchema,
  mainAgentCharacterDesignContentSchema,
  mainAgentStorylineDesignContentSchema,
  storyDocumentContentSchema,
  type CreativeDocumentPatchStoryRequest,
  type CreativeDocumentWriteStoryRequest,
  type ProjectDetails,
  type StoryContinuityReport,
  type StoryDocumentContent,
  type StoryDocumentPatch,
} from '@narrativeos/contracts';

import { characterDesignQualityError } from '../../narrative/main-agent-character/character-design-quality';
import { storylineDesignQualityError } from '../../narrative/main-agent-storyline/storyline-design-quality';
import {
  CreativeDocumentError,
  type CreativeDocument,
  type CreativeDocumentCommit,
  type JsonObject,
} from '../domain/creative-document';
import type { CreativeDocumentService } from './creative-document-service';

interface ProjectReader {
  openProject(projectId: string): Promise<ProjectDetails>;
}

export class StoryDocumentService {
  public constructor(
    private readonly documents: CreativeDocumentService,
    private readonly projects: ProjectReader,
  ) {}

  public async readContext(projectId: string): Promise<{
    readonly project: {
      readonly creativeBrief?: ProjectDetails['creativeBrief'];
      readonly aspectRatio: ProjectDetails['deliveryClassification']['aspectRatio'];
      readonly contentFormTermId: ProjectDetails['deliveryClassification']['contentFormTermId'];
      readonly language: ProjectDetails['deliveryClassification']['language'];
      readonly name: string;
      readonly projectId: string;
      readonly quality: ProjectDetails['deliveryClassification']['quality'];
      readonly structure: ProjectDetails['deliveryClassification']['structure'];
    };
    readonly characterRelationships: CreativeDocument | null;
    readonly characterVisual: CreativeDocument | null;
    readonly characters: CreativeDocument | null;
    readonly story: CreativeDocument | null;
    readonly storylines: readonly CreativeDocument[];
  }> {
    const project = await this.projects.openProject(projectId);
    const [story, characters, characterRelationships, characterVisual, storylines] =
      await Promise.all([
        this.documents.getCurrentByKey(projectId, 'story_design', 'main'),
        this.documents.getCurrentByKey(projectId, 'character_design', 'main'),
        this.documents.getCurrentByKey(projectId, 'character_relationships', 'main'),
        this.documents.getCurrentByKey(projectId, 'character_visual', 'main'),
        this.documents.listCurrentByType(projectId, 'episode_storyline'),
      ]);
    return {
      characterRelationships: characterRelationships ?? null,
      characterVisual: characterVisual ?? null,
      characters: characters ?? null,
      project: {
        creativeBrief: project.creativeBrief,
        aspectRatio: project.deliveryClassification.aspectRatio,
        contentFormTermId: project.deliveryClassification.contentFormTermId,
        language: project.deliveryClassification.language,
        name: project.name,
        projectId: project.projectId,
        quality: project.deliveryClassification.quality,
        structure: project.deliveryClassification.structure,
      },
      story: story ?? null,
      storylines,
    };
  }

  public async write(
    input: CreativeDocumentWriteStoryRequest['payload'],
  ): Promise<CreativeDocumentCommit> {
    const project = await this.projects.openProject(input.projectId);
    const content = validateStoryContent(input.content, project.deliveryClassification.structure);
    return this.documents.commit({
      authorType: 'agent',
      changeSet: { kind: 'replace' },
      expectedSourceVersions: input.expectedSourceVersions,
      changeSummary: input.changeSummary,
      content,
      documentKey: 'main',
      documentType: 'story_design',
      expectedCurrentVersionId: input.expectedCurrentVersionId,
      idempotencyKey: input.idempotencyKey,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    });
  }

  public async patch(
    input: CreativeDocumentPatchStoryRequest['payload'],
  ): Promise<CreativeDocumentCommit> {
    if (!containsStoryChange(input.changes)) {
      throw new CreativeDocumentError('VALIDATION_ERROR', 'Story patch must contain a change.');
    }
    const [project, current] = await Promise.all([
      this.projects.openProject(input.projectId),
      this.documents.getCurrentById(input.projectId, input.documentId),
    ]);
    if (current.documentType !== 'story_design' || current.documentKey !== 'main') {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        'Target is not the formal story document.',
      );
    }
    const currentContent = parseStoredStoryContent(current.current.content);
    const nextContent = validateStoryContent(
      applyStoryPatch(currentContent, input.changes),
      project.deliveryClassification.structure,
    );
    return this.documents.commit({
      authorType: 'agent',
      changeSet: input.changes,
      changeSummary: input.changeSummary,
      content: nextContent,
      documentId: input.documentId,
      documentKey: 'main',
      documentType: 'story_design',
      expectedCurrentVersionId: input.expectedCurrentVersionId,
      idempotencyKey: input.idempotencyKey,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
    });
  }

  public async checkContinuity(projectId: string): Promise<StoryContinuityReport> {
    const [project, story, characters, characterRelationships, storylines] = await Promise.all([
      this.projects.openProject(projectId),
      this.documents.getCurrentByKey(projectId, 'story_design', 'main'),
      this.documents.getCurrentByKey(projectId, 'character_design', 'main'),
      this.documents.getCurrentByKey(projectId, 'character_relationships', 'main'),
      this.documents.listCurrentByType(projectId, 'episode_storyline'),
    ]);
    const targetEpisodes = targetEpisodeCount(project.deliveryClassification.structure);
    if (story === undefined) {
      return {
        checkedVersionId: null,
        issues: [
          {
            code: 'STORY_DOCUMENT_MISSING',
            message: '正式故事文档尚未创建。',
            path: 'story',
            severity: 'error',
          },
        ],
        knowledgeGraph: emptyKnowledgeGraph(targetEpisodes),
        valid: false,
      };
    }
    const content = parseStoredStoryContent(story.current.content);
    const characterIssues = characterContinuityIssues(
      characters,
      characterRelationships,
      project.deliveryClassification.structure,
    );
    const graph = inspectKnowledgeGraph(
      characters,
      characterRelationships,
      storylines,
      targetEpisodes,
    );
    const issues = [
      ...storyContinuityIssues(content, project.deliveryClassification.structure),
      ...characterIssues,
      ...graph.issues,
    ];
    return {
      checkedVersionId: story.current.versionId,
      issues,
      knowledgeGraph: graph.summary,
      valid: issues.every((issue) => issue.severity !== 'error'),
    };
  }
}

function emptyKnowledgeGraph(targetEpisodes: number): StoryContinuityReport['knowledgeGraph'] {
  return {
    causalEdges: 0,
    characterNodes: 0,
    coveredEpisodes: 0,
    eventNodes: 0,
    relationshipEdges: 0,
    status: 'not_ready',
    targetEpisodes,
  };
}

function inspectKnowledgeGraph(
  characters: CreativeDocument | undefined,
  relationships: CreativeDocument | undefined,
  storylines: readonly CreativeDocument[],
  targetEpisodes: number,
): {
  readonly issues: StoryContinuityReport['issues'];
  readonly summary: StoryContinuityReport['knowledgeGraph'];
} {
  const empty = emptyKnowledgeGraph(targetEpisodes);
  if (characters === undefined || relationships === undefined) {
    return { issues: [], summary: empty };
  }
  const characterContent = characterDocumentContentSchema.safeParse(characters.current.content);
  const relationshipContent = characterRelationshipDocumentContentSchema.safeParse(
    relationships.current.content,
  );
  if (!characterContent.success || !relationshipContent.success) {
    return { issues: [], summary: empty };
  }
  const foundation = {
    ...empty,
    characterNodes: characterContent.data.characters.length,
    relationshipEdges: relationshipContent.data.relationships.length,
    status: 'foundation_ready' as const,
  };
  if (storylines.length === 0) return { issues: [], summary: foundation };

  const parsedStorylines = storylines.map((document) =>
    episodeStorylineDocumentContentSchema.safeParse(document.current.content),
  );
  if (parsedStorylines.some((result) => !result.success)) {
    return {
      issues: [
        {
          code: 'STORYLINE_GRAPH_INVALID',
          message: '已保存的故事线无法建立可验证的知识图谱。',
          path: 'storylines',
          severity: 'error',
        },
      ],
      summary: { ...foundation, status: 'conflict' },
    };
  }
  const contents = parsedStorylines.map((result) => result.data!);
  const events = contents.flatMap((content) => content.events);
  const coveredEpisodes = new Set(contents.map((content) => content.episodeNumber)).size;
  const characterPackage = mainAgentCharacterDesignContentSchema.parse({
    ...characterContent.data,
    ...relationshipContent.data,
  });
  const storyline = mainAgentStorylineDesignContentSchema.safeParse({
    events,
    summary: contents[0]?.summary ?? '正式故事线。',
  });
  const graphError = storyline.success
    ? storylineDesignQualityError(storyline.data, characterPackage, targetEpisodes, {
        requiredEpisodeNumbers: [...new Set(contents.map((content) => content.episodeNumber))],
      })
    : '故事线事件结构不完整。';
  const summary: StoryContinuityReport['knowledgeGraph'] = {
    causalEdges: events.reduce((total, event) => total + event.predecessorEventKeys.length, 0),
    characterNodes: characterContent.data.characters.length,
    coveredEpisodes,
    eventNodes: events.length,
    relationshipEdges: relationshipContent.data.relationships.length,
    status:
      graphError !== null ? 'conflict' : coveredEpisodes === targetEpisodes ? 'ready' : 'building',
    targetEpisodes,
  };
  return graphError === null
    ? { issues: [], summary }
    : {
        issues: [
          {
            code: 'STORYLINE_GRAPH_INVALID',
            message: `知识图谱连续性检查未通过：${graphError}`,
            path: 'storylines',
            severity: 'error',
          },
        ],
        summary,
      };
}

function targetEpisodeCount(
  structure: ProjectDetails['deliveryClassification']['structure'],
): number {
  return structure.kind === 'series' ? structure.targetEpisodeCount : 1;
}

function characterContinuityIssues(
  characters: CreativeDocument | undefined,
  relationships: CreativeDocument | undefined,
  structure: ProjectDetails['deliveryClassification']['structure'],
): StoryContinuityReport['issues'] {
  const issues: StoryContinuityReport['issues'][number][] = [];
  if (characters === undefined) {
    issues.push({
      code: 'CHARACTER_DOCUMENT_MISSING',
      message: '正式人物档案尚未创建。',
      path: 'characters',
      severity: 'error',
    });
  }
  if (relationships === undefined) {
    issues.push({
      code: 'CHARACTER_RELATIONSHIP_DOCUMENT_MISSING',
      message: '正式人物关系尚未创建。',
      path: 'characterRelationships',
      severity: 'error',
    });
  }
  if (characters === undefined || relationships === undefined) return issues;
  const characterContent = characterDocumentContentSchema.safeParse(characters.current.content);
  const relationshipContent = characterRelationshipDocumentContentSchema.safeParse(
    relationships.current.content,
  );
  if (!characterContent.success || !relationshipContent.success) {
    return [
      {
        code: 'CHARACTER_PACKAGE_INVALID',
        message: '已保存的人物或关系内容无法读取。',
        path: 'characters',
        severity: 'error',
      },
    ];
  }
  const packageContent = mainAgentCharacterDesignContentSchema.parse({
    ...characterContent.data,
    ...relationshipContent.data,
  });
  const expectedEpisodeCount = structure.kind === 'series' ? structure.targetEpisodeCount : 1;
  const qualityError = characterDesignQualityError(packageContent, expectedEpisodeCount);
  return qualityError === null
    ? []
    : [
        {
          code: 'CHARACTER_PACKAGE_INVALID',
          message: qualityError,
          path: 'characters',
          severity: 'error',
        },
      ];
}

function containsStoryChange(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsStoryChange);
  if (value === null || typeof value !== 'object') return value !== undefined;
  return Object.values(value).some(containsStoryChange);
}

function applyStoryPatch(current: StoryDocumentContent, changes: StoryDocumentPatch): unknown {
  const completeStoryChanges = changes.completeStory;
  const episodeChanges = completeStoryChanges?.episodeChanges ?? [];
  if (completeStoryChanges?.episodes !== undefined && episodeChanges.length > 0) {
    throw new CreativeDocumentError(
      'VALIDATION_ERROR',
      '完整替换逐集大纲时不能同时提交局部分集修改。',
    );
  }
  const byEpisode = new Map<number, (typeof episodeChanges)[number]['updates']>();
  for (const change of episodeChanges) {
    if (Object.keys(change.updates).length === 0) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `Episode ${String(change.episodeNumber)} patch is empty.`,
      );
    }
    if (byEpisode.has(change.episodeNumber)) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `Episode ${String(change.episodeNumber)} is patched more than once.`,
      );
    }
    byEpisode.set(change.episodeNumber, change.updates);
  }
  for (const episodeNumber of byEpisode.keys()) {
    if (
      !current.completeStory.episodes.some((episode) => episode.episodeNumber === episodeNumber)
    ) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `Episode ${String(episodeNumber)} does not exist in the formal story.`,
      );
    }
  }
  return {
    completeStory: {
      ...current.completeStory,
      causalSpine: {
        ...current.completeStory.causalSpine,
        ...(completeStoryChanges?.causalSpine ?? {}),
      },
      ending: {
        ...current.completeStory.ending,
        ...(completeStoryChanges?.ending ?? {}),
      },
      episodes:
        completeStoryChanges?.episodes ??
        current.completeStory.episodes.map((episode) => ({
          ...episode,
          ...(byEpisode.get(episode.episodeNumber) ?? {}),
        })),
      ...(completeStoryChanges?.seasons === undefined
        ? {}
        : { seasons: completeStoryChanges.seasons }),
      ...(completeStoryChanges?.synopsis === undefined
        ? {}
        : { synopsis: completeStoryChanges.synopsis }),
    },
    logline: changes.logline ?? current.logline,
    storyCore: {
      ...current.storyCore,
      ...(changes.storyCore ?? {}),
      centralConflict: {
        ...current.storyCore.centralConflict,
        ...(changes.storyCore?.centralConflict ?? {}),
      },
      emotionalPromise: {
        ...current.storyCore.emotionalPromise,
        ...(changes.storyCore?.emotionalPromise ?? {}),
      },
      protagonistDrive: {
        ...current.storyCore.protagonistDrive,
        ...(changes.storyCore?.protagonistDrive ?? {}),
      },
      stakes: { ...current.storyCore.stakes, ...(changes.storyCore?.stakes ?? {}) },
      storyEngine: {
        ...current.storyCore.storyEngine,
        ...(changes.storyCore?.storyEngine ?? {}),
      },
      thematicArgument: {
        ...current.storyCore.thematicArgument,
        ...(changes.storyCore?.thematicArgument ?? {}),
      },
    },
    themeDirection: changes.themeDirection ?? current.themeDirection,
    title: changes.title ?? current.title,
    world:
      changes.world === undefined
        ? current.world
        : {
            ...(current.world ?? {}),
            ...changes.world,
          },
  };
}

function validateStoryContent(
  value: unknown,
  structure: ProjectDetails['deliveryClassification']['structure'],
): StoryDocumentContent {
  const result = storyDocumentContentSchema.safeParse(value);
  if (!result.success) {
    throw new CreativeDocumentError('VALIDATION_ERROR', 'Story document content is invalid.');
  }
  const issues = storyContinuityIssues(result.data, structure).filter(
    (issue) => issue.severity === 'error',
  );
  if (issues.length > 0) {
    throw new CreativeDocumentError('VALIDATION_ERROR', issues[0]?.message ?? 'Story is invalid.');
  }
  return result.data;
}

function parseStoredStoryContent(value: JsonObject): StoryDocumentContent {
  const result = storyDocumentContentSchema.safeParse(value);
  if (!result.success) {
    throw new CreativeDocumentError('INTERNAL_ERROR', 'Stored story document is invalid.');
  }
  return result.data;
}

function storyContinuityIssues(
  content: StoryDocumentContent,
  structure: ProjectDetails['deliveryClassification']['structure'],
): StoryContinuityReport['issues'] {
  const issues: StoryContinuityReport['issues'][number][] = [];
  const targetEpisodeCount = structure.kind === 'series' ? structure.targetEpisodeCount : 1;
  if (content.world === null) {
    issues.push({
      code: 'STORY_WORLD_MISSING',
      message: '正式故事文档缺少世界设定。',
      path: 'world',
      severity: 'error',
    });
  }
  if (content.completeStory.episodes.length !== targetEpisodeCount) {
    issues.push({
      code: 'EPISODE_COUNT_MISMATCH',
      message: `故事包含 ${String(content.completeStory.episodes.length)} 集，但项目要求 ${String(targetEpisodeCount)} 集。`,
      path: 'completeStory.episodes',
      severity: 'error',
    });
  }
  if (structure.kind === 'series' && content.completeStory.seasons === undefined) {
    issues.push({
      code: 'SEASON_PLAN_MISSING',
      message: '系列项目必须先建立分季蓝图，再展开逐集故事。',
      path: 'completeStory.seasons',
      severity: 'error',
    });
  }
  content.completeStory.episodes.forEach((episode, index) => {
    const expected = index + 1;
    if (episode.episodeNumber !== expected) {
      issues.push({
        code: 'EPISODE_NUMBER_GAP',
        message: `第 ${String(expected)} 个故事单元的集号不是 ${String(expected)}。`,
        path: `completeStory.episodes[${String(index)}].episodeNumber`,
        severity: 'error',
      });
    }
  });
  content.completeStory.causalSpine.setupPayoffs.forEach((setupPayoff, index) => {
    if (
      setupPayoff.introducedInEpisode > setupPayoff.payoffEpisode ||
      setupPayoff.payoffEpisode > targetEpisodeCount
    ) {
      issues.push({
        code: 'SETUP_PAYOFF_RANGE',
        message: '伏笔的回收不能早于出现，也不能超出项目集数。',
        path: `completeStory.causalSpine.setupPayoffs[${String(index)}]`,
        severity: 'error',
      });
    }
  });
  return issues;
}
