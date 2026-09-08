import {
  assessScreenplayDuration,
  characterDocumentContentSchema,
  characterRelationshipDocumentContentSchema,
  episodeScreenplayCreativeDocumentSchema,
  episodeScreenplayDocumentContentSchema,
  episodeStorylineCreativeDocumentSchema,
  mainAgentScreenplayCommitResultSchema,
  mainAgentScreenplayEpisodeDraftSchema,
  storyDocumentContentSchema,
  type EpisodeScreenplayCreativeDocument,
  type EpisodeScreenplayDocumentContent,
  type EpisodeScreenplayVersionSummary,
  type CharacterDocumentContent,
  type CompleteStoryDocument,
  type EpisodeStorylineDocumentContent,
  type MainAgentScreenplayEpisodeDraft,
  type NarrativeCommitMainAgentScreenplayEpisodeRequest,
  type ProjectDetails,
  type ScreenplayQualityReport,
  type StoryKnowledgeProjectHead,
  type StoryKnowledgeSnapshot,
  type ScreenplayEditTextInput,
  type ScreenplayReadVersionInput,
  type ScreenplayRestoreVersionInput,
  screenplayVersionSchema,
} from '@narrativeos/contracts';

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
import { identifyScreenplayElements } from '../domain/screenplay-element-identity';
import { staleCreativeSources, CREATIVE_SOURCE_LABELS } from '../domain/creative-source-freshness';

interface ProjectReader {
  openProject(projectId: string): Promise<ProjectDetails>;
}

interface StoryKnowledgeReader {
  getSnapshot(input: {
    readonly branchId: string;
    readonly projectId: string;
    readonly revisionId?: string | undefined;
    readonly worldOrdinal: number;
  }): Promise<StoryKnowledgeSnapshot>;
  initializeProject(projectId: string): Promise<StoryKnowledgeProjectHead>;
}

const LATEST_WORLD_ORDINAL = 2_147_483_647;

type StorylineDocument = ReturnType<typeof episodeStorylineCreativeDocumentSchema.parse>;

export class ScreenplayDocumentService {
  public constructor(
    private readonly documents: CreativeDocumentService,
    private readonly projects: ProjectReader,
    private readonly knowledge?: StoryKnowledgeReader,
  ) {}

  public async read(projectId: string): Promise<readonly EpisodeScreenplayCreativeDocument[]> {
    await this.projects.openProject(projectId);
    const documents = await this.documents.listCurrentByType(projectId, 'episode_screenplay');
    return documents
      .map((document) => episodeScreenplayCreativeDocumentSchema.parse(document))
      .toSorted(
        (left, right) => left.current.content.episodeNumber - right.current.content.episodeNumber,
      );
  }

  public async editText(input: ScreenplayEditTextInput) {
    await this.projects.openProject(input.projectId);
    const [commit] = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: 'screenplay.editText',
        idempotencyKey: input.idempotencyKey,
        intent: input,
      },
      async () => {
        const current = await this.documents.getCurrentByKey(
          input.projectId,
          'episode_screenplay',
          episodeDocumentKey(input.episodeNumber),
        );
        if (!current) throw new CreativeDocumentError('NOT_FOUND', '这集还没有正式剧本。');
        assertExpectedVersion(current, input.expectedCurrentVersionId);
        const content = episodeScreenplayDocumentContentSchema.parse(current.current.content);
        if (content.status === 'frozen')
          throw new CreativeDocumentError('CONFLICT', '这集剧本已锁定。');
        const scene = content.scenes.find((scene) => scene.sceneKey === input.sceneKey);
        const element = scene?.elements[input.elementIndex];
        const text = element?.kind === 'performance' ? element.note : element?.text;
        if (
          !element ||
          text !== input.expectedText ||
          input.startOffset < 0 ||
          input.startOffset >= input.endOffset ||
          input.endOffset > text.length
        ) {
          throw new CreativeDocumentError('CONFLICT', '选段与当前剧本不一致，请刷新后重新选择。');
        }
        const replacement =
          text.slice(0, input.startOffset) + input.replacement + text.slice(input.endOffset);
        if (element.kind === 'performance') element.note = replacement;
        else element.text = replacement;
        if (scene !== undefined && replacement !== text)
          scene.sceneRevision = (scene.sceneRevision ?? 1) + 1;
        // Human edits keep the original dependencies and knowledge revision. Editing
        // a line cannot silently certify that upstream changes were reconciled.
        const parsed = episodeScreenplayDocumentContentSchema.parse(content);
        return [
          {
            authorType: 'user',
            changeSet: {
              kind: 'edit-text',
              sceneKey: input.sceneKey,
              elementIndex: input.elementIndex,
            },
            changeSummary: `编辑第 ${input.episodeNumber} 集 · ${input.sceneKey} 的${element.kind === 'dialogue' ? '对白' : element.kind === 'action' ? '动作' : '表演'}`,
            content: parsed,
            dependencies: current.current.dependencies,
            documentKey: current.documentKey,
            documentType: 'episode_screenplay',
            expectedCurrentVersionId: input.expectedCurrentVersionId,
            idempotencyKey: input.idempotencyKey,
            projectId: input.projectId,
            skipIfUnchanged: true,
          },
        ];
      },
    );
    if (!commit) throw new CreativeDocumentError('INTERNAL_ERROR', '剧本保存没有返回结果。');
    return {
      changed: commit.event !== null,
      document: episodeScreenplayCreativeDocumentSchema.parse(commit.document),
    };
  }

  public async readVersions(
    projectId: string,
  ): Promise<readonly EpisodeScreenplayVersionSummary[]> {
    const current = await this.read(projectId);
    const histories = await Promise.all(
      current.map(async (document) => {
        const versions = await this.documents.listVersions(projectId, document.documentId);
        return versions.map((version) => {
          const content = episodeScreenplayDocumentContentSchema.parse(version.content);
          return {
            changeSummary: version.changeSummary,
            createdAt: version.createdAt,
            documentId: document.documentId,
            episodeNumber: content.episodeNumber,
            parentVersionId: version.parentVersionId,
            versionId: version.versionId,
            versionNumber: version.versionNumber,
          };
        });
      }),
    );
    return histories
      .flat()
      .toSorted(
        (left, right) =>
          left.episodeNumber - right.episodeNumber || right.versionNumber - left.versionNumber,
      );
  }

  public async readVersion(input: ScreenplayReadVersionInput) {
    await this.projects.openProject(input.projectId);
    const current = await this.documents.getCurrentByKey(
      input.projectId,
      'episode_screenplay',
      episodeDocumentKey(input.episodeNumber),
    );
    const version = await this.documents.getVersion(input.projectId, input.versionId);
    if (!current || version.documentId !== current.documentId)
      throw new CreativeDocumentError('NOT_FOUND', '这个版本不属于当前分集剧本。');
    return screenplayVersionSchema.parse(version);
  }

  public async restoreVersion(input: ScreenplayRestoreVersionInput) {
    await this.projects.openProject(input.projectId);
    const [commit] = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: 'screenplay.restoreVersion',
        idempotencyKey: input.idempotencyKey,
        intent: input,
      },
      async () => {
        const current = await this.documents.getCurrentByKey(
          input.projectId,
          'episode_screenplay',
          episodeDocumentKey(input.episodeNumber),
        );
        if (!current) throw new CreativeDocumentError('NOT_FOUND', '这集还没有正式剧本。');
        assertExpectedVersion(current, input.expectedCurrentVersionId);
        if (
          episodeScreenplayDocumentContentSchema.parse(current.current.content).status === 'frozen'
        )
          throw new CreativeDocumentError('CONFLICT', '这集剧本已锁定。');
        const version = await this.readVersion(input);
        return [
          {
            authorType: 'user',
            changeSet: { kind: 'restore-version', sourceVersionId: version.versionId },
            changeSummary: `恢复第 ${input.episodeNumber} 集的 v${version.versionNumber}`,
            content: version.content,
            dependencies: version.dependencies,
            documentKey: current.documentKey,
            documentType: 'episode_screenplay',
            expectedCurrentVersionId: input.expectedCurrentVersionId,
            idempotencyKey: input.idempotencyKey,
            projectId: input.projectId,
            skipIfUnchanged: true,
          },
        ];
      },
    );
    if (!commit) throw new CreativeDocumentError('INTERNAL_ERROR', '剧本恢复没有返回结果。');
    return {
      changed: commit.event !== null,
      document: episodeScreenplayCreativeDocumentSchema.parse(commit.document),
    };
  }

  public async commit(input: NarrativeCommitMainAgentScreenplayEpisodeRequest['payload']): Promise<{
    readonly commit: CreativeDocumentCommit;
    readonly result: ReturnType<typeof mainAgentScreenplayCommitResultSchema.parse>;
  }> {
    const commits = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: 'screenplay.write',
        idempotencyKey: input.idempotencyKey,
        intent: JSON.parse(JSON.stringify(input)) as unknown,
      },
      async () => [await this.prepare(input)],
    );
    const commit = commits[0];
    if (commit === undefined)
      throw new CreativeDocumentError('INTERNAL_ERROR', 'Screenplay receipt is empty.');
    const content = episodeScreenplayDocumentContentSchema.parse(commit.document.current.content);
    const counts = countElements(content);
    return {
      commit,
      result: mainAgentScreenplayCommitResultSchema.parse({
        actionBlockCount: counts.actions,
        changed: commit.event !== null,
        committedAt: commit.document.updatedAt,
        completionLevel: 'formal_episode_script',
        dialogueLineCount: counts.dialogues,
        episodeNumber: content.episodeNumber,
        performanceBeatCount: counts.performances,
        sceneCount: content.scenes.length,
        skillName: input.skillName,
        skillVersion: input.skillVersion,
        version: commit.document.current.versionNumber,
      }),
    };
  }

  private async prepare(
    input: NarrativeCommitMainAgentScreenplayEpisodeRequest['payload'],
  ): Promise<WriteCreativeDocumentInput> {
    const draft = mainAgentScreenplayEpisodeDraftSchema.parse(input.content);
    const [project, story, characters, relationships, storylineDocuments, current] =
      await Promise.all([
        this.projects.openProject(input.projectId),
        this.documents.getCurrentByKey(input.projectId, 'story_design', 'main'),
        this.documents.getCurrentByKey(input.projectId, 'character_design', 'main'),
        this.documents.getCurrentByKey(input.projectId, 'character_relationships', 'main'),
        this.documents.listCurrentByType(input.projectId, 'episode_storyline'),
        this.documents.getCurrentByKey(
          input.projectId,
          'episode_screenplay',
          episodeDocumentKey(draft.episodeNumber),
        ),
      ]);
    if (story === undefined || characters === undefined || relationships === undefined) {
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        '请先完成正式故事、人物档案和人物关系，再创作分集剧本。',
      );
    }
    const expectedCurrentVersionId = input.expectedCurrentVersionId ?? null;
    assertExpectedVersion(current, expectedCurrentVersionId);
    const storyContent = storyDocumentContentSchema.parse(story.current.content);
    const characterContent = characterDocumentContentSchema.parse(characters.current.content);
    characterRelationshipDocumentContentSchema.parse(relationships.current.content);
    const storyline = storylineDocuments
      .map((document) => episodeStorylineCreativeDocumentSchema.parse(document))
      .find((document) => document.current.content.episodeNumber === draft.episodeNumber);
    if (storyline === undefined) {
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        `请先完成第 ${String(draft.episodeNumber)} 集正式故事线，再创作剧本。`,
      );
    }
    const storyEpisode = storyContent.completeStory.episodes.find(
      (episode) => episode.episodeNumber === draft.episodeNumber,
    );
    if (storyEpisode === undefined) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `正式故事中没有第 ${String(draft.episodeNumber)} 集。`,
      );
    }
    assertStorylineParticipantsGrounded(
      storyContent.completeStory,
      characterContent,
      storyline.current.content,
    );
    const knowledgeSnapshot = await this.#readKnowledgeSnapshot(input.projectId);
    const content = normalizeEpisodeContent(
      draft,
      storyEpisode,
      storyContent.completeStory.seasons,
      storyline,
      project,
      new Set(characterContent.characters.map((character) => character.characterKey)),
      knowledgeSnapshot?.revision.revisionId ?? null,
      current === undefined
        ? undefined
        : episodeScreenplayDocumentContentSchema.parse(current.current.content),
      current?.current.versionNumber ?? 0,
    );
    assertNoPrematureReveals(storyContent.completeStory, content);
    assertNoHardScreenplayDefects(content);
    return {
      authorType: 'agent',
      expectedSourceVersions: input.expectedSourceVersions,
      requireCurrentDependencies: true,
      changeSet: {
        episodeNumber: draft.episodeNumber,
        kind: current === undefined ? 'create' : 'replace',
        sceneKeys: content.scenes.map((scene) => scene.sceneKey),
      },
      changeSummary: input.instruction.slice(0, 1_000),
      content,
      dependencies: [
        dependency('derived_from_story', story),
        dependency('uses_characters', characters),
        dependency('uses_character_relationships', relationships),
        dependency('realizes_storyline', storyline),
      ],
      documentKey: episodeDocumentKey(draft.episodeNumber),
      documentType: 'episode_screenplay',
      expectedCurrentVersionId,
      idempotencyKey: input.idempotencyKey,
      modelId: input.modelId,
      projectId: input.projectId,
      providerId: input.providerId,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
      skipIfUnchanged: true,
    };
  }

  public async checkQuality(projectId: string): Promise<ScreenplayQualityReport> {
    const [project, story, characters, relationships, storylineDocuments, screenplays, knowledge] =
      await Promise.all([
        this.projects.openProject(projectId),
        this.documents.getCurrentByKey(projectId, 'story_design', 'main'),
        this.documents.getCurrentByKey(projectId, 'character_design', 'main'),
        this.documents.getCurrentByKey(projectId, 'character_relationships', 'main'),
        this.documents.listCurrentByType(projectId, 'episode_storyline'),
        this.read(projectId),
        this.#readKnowledgeSnapshot(projectId),
      ]);
    const targetEpisodes =
      project.deliveryClassification.structure.kind === 'series'
        ? project.deliveryClassification.structure.targetEpisodeCount
        : 1;
    if (screenplays.length === 0) {
      return {
        coverage: { completedEpisodes: 0, targetEpisodes },
        episodeReports: [],
        findingCounts: { P0: 0, P1: 0, P2: 0 },
        findings: [],
        ledgers: [],
        status: 'empty',
      };
    }
    const findings: ScreenplayQualityReport['findings'][number][] = [];
    const completeStory =
      story === undefined
        ? null
        : storyDocumentContentSchema.parse(story.current.content).completeStory;
    const characterContent =
      characters === undefined
        ? null
        : characterDocumentContentSchema.parse(characters.current.content);
    if (screenplays.length < targetEpisodes) {
      const missing = Array.from({ length: targetEpisodes }, (_, index) => index + 1).filter(
        (episodeNumber) =>
          !screenplays.some(
            (screenplay) => screenplay.current.content.episodeNumber === episodeNumber,
          ),
      );
      findings.push({
        code: 'SCREENPLAY_COVERAGE_INCOMPLETE',
        episodeNumber: null,
        evidence: `已经完成 ${String(screenplays.length)} 集，项目目标为 ${String(targetEpisodes)} 集。`,
        message: '全剧文学剧本尚未完成。',
        recommendation: `继续按样集验证和每批 5 至 10 集的方式创作；当前缺少第 ${compactNumbers(missing)} 集。`,
        sceneKey: null,
        severity: 'P1',
      });
    }
    const currentDocuments = [
      story,
      characters,
      relationships,
      ...storylineDocuments,
      ...screenplays,
    ].filter((document): document is CreativeDocument => document !== undefined);
    for (const screenplay of screenplays) {
      const episodeNumber = screenplay.current.content.episodeNumber;
      if (
        knowledge !== null &&
        screenplay.current.content.knowledgeRevisionId !== knowledge.revision.revisionId
      ) {
        findings.push({
          code: 'SCREENPLAY_KNOWLEDGE_REVISION_STALE',
          episodeNumber,
          evidence:
            screenplay.current.content.knowledgeRevisionId === null ||
            screenplay.current.content.knowledgeRevisionId === undefined
              ? '该剧本没有绑定创作时使用的 Canon Revision。'
              : '该剧本绑定的 Canon Revision 已不是当前正式版本。',
          message: `第 ${String(episodeNumber)} 集没有经过当前知识图谱版本核对。`,
          recommendation: '重新读取当前 Canon Revision，核对七类连续性账并保存新的正式剧本版本。',
          sceneKey: null,
          severity: 'P0',
        });
      }
      for (const stale of staleCreativeSources([screenplay], currentDocuments)) {
        const direct = stale.document.documentId === screenplay.documentId;
        const label =
          CREATIVE_SOURCE_LABELS[stale.document.documentType] ?? stale.document.documentType;
        findings.push({
          code: direct ? 'SCREENPLAY_DEPENDENCY_STALE' : 'SCREENPLAY_UPSTREAM_DEPENDENCY_STALE',
          episodeNumber,
          evidence: `${label}（${stale.document.documentKey}）引用的来源版本 ${stale.expectedVersionId} 已非当前版本 ${stale.currentVersionId ?? '缺失'}。`,
          message: direct
            ? `第 ${String(episodeNumber)} 集剧本可能与最新正式内容不一致。`
            : `第 ${String(episodeNumber)} 集使用的${label}自身尚未按最新来源复核。`,
          recommendation:
            '按故事→人物及关系→故事线→剧本的顺序核对受影响内容并保存。正文已一致时保留草稿全文，仅保存有依据的来源复核版本；不能只重绑剧本跳过仍过期的中间资料。',
          sceneKey: null,
          severity: 'P0',
        });
      }
      inspectEpisode(screenplay.current.content, findings);
      if (completeStory !== null) {
        inspectPrematureReveals(completeStory, screenplay.current.content, findings);
        const storyline = storylineDocuments
          .map((document) => episodeStorylineCreativeDocumentSchema.parse(document))
          .find(
            (document) =>
              document.current.content.episodeNumber === screenplay.current.content.episodeNumber,
          );
        if (characterContent !== null && storyline !== undefined) {
          inspectStorylineParticipantGrounding(
            completeStory,
            characterContent,
            storyline.current.content,
            findings,
          );
        }
      }
    }
    const episodeReports = screenplays.map((screenplay) => {
      const content = screenplay.current.content;
      const own = findings.filter((finding) => finding.episodeNumber === content.episodeNumber);
      const findingCounts = countFindings(own);
      return {
        durationAssessment: assessScreenplayDuration(content, content.targetDurationSeconds),
        episodeNumber: content.episodeNumber,
        findingCounts,
        status:
          findingCounts.P0 > 0
            ? ('blocked' as const)
            : findingCounts.P1 > 0
              ? ('needs_revision' as const)
              : ('ready' as const),
        targetDurationSeconds: content.targetDurationSeconds,
      };
    });
    const findingCounts = countFindings(findings);
    return {
      coverage: { completedEpisodes: screenplays.length, targetEpisodes },
      episodeReports,
      findingCounts,
      findings,
      ledgers: buildLedgers(storylineDocuments, screenplays),
      status: findingCounts.P0 > 0 ? 'blocked' : findingCounts.P1 > 0 ? 'needs_revision' : 'ready',
    };
  }

  async #readKnowledgeSnapshot(projectId: string): Promise<StoryKnowledgeSnapshot | null> {
    if (this.knowledge === undefined) return null;
    const head = await this.knowledge.initializeProject(projectId);
    return this.knowledge.getSnapshot({
      branchId: head.branchId,
      projectId,
      worldOrdinal: LATEST_WORLD_ORDINAL,
    });
  }
}

const REVEAL_ENTITY_SUFFIXES = [
  '申请表',
  '校验卡',
  '工号贴',
  '水位线',
  '传呼机',
  '分机号',
  '中继线',
  '线路图',
  '分机',
  '工位',
  '申请',
  '回执',
  '车票',
  '药包',
  '雨伞',
  '磁带',
  '留言',
  '号码',
  '索引',
  '记录',
  '日志',
  '名单',
  '证词',
  '广播',
  '硬盘',
  '档案',
  '戒指',
  '饭盒',
  '扇区',
  '照片',
  '钥匙',
  '手表',
  '发卡',
] as const;

const REVEAL_RELATION_SUFFIXES = ['分机号', '分机', '工位'] as const;

interface FutureRevealSource {
  readonly episodeNumber: number;
  readonly texts: readonly string[];
}

export interface PrematureRevealMatch {
  readonly episodeNumber: number;
  readonly marker: string;
}

export function findPrematureRevealMatches(
  allowedTexts: readonly string[],
  futureSources: readonly FutureRevealSource[],
  screenplayTexts: readonly string[],
): readonly PrematureRevealMatch[] {
  const allowed = normalizeRevealText(allowedTexts.join('\n'));
  const screenplay = normalizeRevealText(screenplayTexts.join('\n'));
  const matches = new Map<string, PrematureRevealMatch>();
  for (const source of futureSources) {
    for (const marker of source.texts.flatMap(extractRevealMarkers)) {
      if (containsRevealMarker(allowed, marker) || !containsRevealMarker(screenplay, marker)) {
        continue;
      }
      const current = matches.get(marker);
      if (current === undefined || source.episodeNumber < current.episodeNumber) {
        matches.set(marker, { episodeNumber: source.episodeNumber, marker });
      }
    }
  }
  return [...matches.values()]
    .filter(
      (candidate) =>
        ![...matches.keys()].some(
          (marker) => marker !== candidate.marker && marker.includes(candidate.marker),
        ),
    )
    .toSorted(
      (left, right) =>
        left.episodeNumber - right.episodeNumber || right.marker.length - left.marker.length,
    );
}

function assertNoPrematureReveals(
  story: CompleteStoryDocument,
  content: EpisodeScreenplayDocumentContent,
): void {
  const matches = prematureRevealMatches(story, content);
  if (matches.length === 0) return;
  const evidence = matches
    .slice(0, 6)
    .map((match) => `“${match.marker}”（第 ${String(match.episodeNumber)} 集首次揭示）`)
    .join('、');
  throw new CreativeDocumentError(
    'VALIDATION_ERROR',
    `第 ${String(content.episodeNumber)} 集提前使用了后续信息：${evidence}。请从动作、对白、表演、场景说明和制作提示中全部移除。`,
  );
}

function inspectPrematureReveals(
  story: CompleteStoryDocument,
  content: EpisodeScreenplayDocumentContent,
  findings: ScreenplayQualityReport['findings'][number][],
): void {
  for (const match of prematureRevealMatches(story, content).slice(0, 12)) {
    findings.push({
      code: 'SCREENPLAY_PREMATURE_REVEAL',
      episodeNumber: content.episodeNumber,
      evidence: `剧本出现“${match.marker}”，正式故事在第 ${String(match.episodeNumber)} 集才首次揭示。`,
      message: '本集提前使用了后续信息、证据或道具。',
      recommendation: '从动作、对白、表演、场景说明和制作提示中全部移除，只保留本集已成立的信息。',
      sceneKey: null,
      severity: 'P0',
    });
  }
}

function prematureRevealMatches(
  story: CompleteStoryDocument,
  content: EpisodeScreenplayDocumentContent,
): readonly PrematureRevealMatch[] {
  const allowedEpisodes = story.episodes.filter(
    (episode) => episode.episodeNumber <= content.episodeNumber,
  );
  const futureEpisodes = story.episodes.filter(
    (episode) => episode.episodeNumber > content.episodeNumber,
  );
  return findPrematureRevealMatches(
    allowedEpisodes.flatMap(episodeRevealTexts),
    [
      ...futureEpisodes.map((episode) => ({
        episodeNumber: episode.episodeNumber,
        texts: episodeRevealTexts(episode),
      })),
      ...story.causalSpine.setupPayoffs
        .filter((item) => item.introducedInEpisode > content.episodeNumber)
        .map((item) => ({ episodeNumber: item.introducedInEpisode, texts: [item.setup] })),
    ],
    screenplayTextParts(content),
  );
}

function episodeRevealTexts(episode: CompleteStoryDocument['episodes'][number]): readonly string[] {
  return [
    episode.title,
    episode.openingHook,
    episode.episodeGoal,
    episode.complication,
    episode.revelation,
    episode.decision,
    episode.stateChange,
    episode.closingHook,
    episode.synopsis,
  ];
}

export interface StorylineParticipantGroundingSource {
  readonly episodeNumber: number;
  readonly texts: readonly string[];
}

export function findUngroundedStorylineParticipantNames(
  episodeNumber: number,
  storySources: readonly StorylineParticipantGroundingSource[],
  characters: readonly {
    readonly aliases: readonly string[];
    readonly characterKey: string;
    readonly name: string;
    readonly episodeStates?: readonly { readonly episodeNumber: number }[];
  }[],
  participantKeys: readonly string[],
): readonly string[] {
  const establishedStory = normalizeRevealText(
    storySources
      .filter((source) => source.episodeNumber <= episodeNumber)
      .flatMap((source) => source.texts)
      .join('\n'),
  );
  const ungrounded = new Set<string>();
  for (const characterKey of participantKeys) {
    const character = characters.find((candidate) => candidate.characterKey === characterKey);
    if (character === undefined) continue;
    // The formal cast already binds a person to their episode state. Prose may
    // use a relationship or role (e.g. "父亲") instead of repeating their name.
    // A future-only cast state cannot establish an earlier appearance.
    if (character.episodeStates?.some((state) => state.episodeNumber <= episodeNumber)) continue;
    const names = [character.name, ...character.aliases]
      .map(normalizeRevealText)
      .filter((name) => name.length >= 2);
    if (names.some((name) => establishedStory.includes(name))) continue;
    ungrounded.add(character.name);
  }
  return [...ungrounded].toSorted((left, right) => left.localeCompare(right, 'zh-CN'));
}

function storylineParticipantGroundingNames(
  story: CompleteStoryDocument,
  characters: CharacterDocumentContent,
  storyline: EpisodeStorylineDocumentContent,
): readonly string[] {
  return findUngroundedStorylineParticipantNames(
    storyline.episodeNumber,
    story.episodes.map((episode) => ({
      episodeNumber: episode.episodeNumber,
      texts: episodeRevealTexts(episode),
    })),
    characters.characters,
    storyline.events.flatMap((event) =>
      event.participants.map((participant) => participant.characterKey),
    ),
  );
}

function assertStorylineParticipantsGrounded(
  story: CompleteStoryDocument,
  characters: CharacterDocumentContent,
  storyline: EpisodeStorylineDocumentContent,
): void {
  const names = storylineParticipantGroundingNames(story, characters, storyline);
  if (names.length === 0) return;
  throw new CreativeDocumentError(
    'VALIDATION_ERROR',
    `第 ${String(storyline.episodeNumber)} 集正式故事线使用了尚未在本集或此前正式故事中成立的人物：${names.join('、')}。请先修正本集故事线人物，不能在剧本中另造身份或提前出场。`,
  );
}

function inspectStorylineParticipantGrounding(
  story: CompleteStoryDocument,
  characters: CharacterDocumentContent,
  storyline: EpisodeStorylineDocumentContent,
  findings: ScreenplayQualityReport['findings'][number][],
): void {
  const names = storylineParticipantGroundingNames(story, characters, storyline);
  if (names.length === 0) return;
  findings.push({
    code: 'SCREENPLAY_STORYLINE_PARTICIPANT_UNGROUNDED',
    episodeNumber: storyline.episodeNumber,
    evidence: `正式故事线加入了人物“${names.join('、')}”，但这些人物尚未在本集或此前正式故事中成立。`,
    message: '剧本依赖的故事线人物与正式故事不一致。',
    recommendation:
      '先修正本集正式故事线，使具名参与者来自本集故事或此前已经建立的人物，再重新保存并质检剧本。',
    sceneKey: null,
    severity: 'P0',
  });
}

function screenplayTextParts(content: EpisodeScreenplayDocumentContent): readonly string[] {
  return content.scenes.flatMap((scene) => [
    scene.heading,
    scene.location,
    scene.summary,
    scene.entryText,
    scene.exitText,
    scene.productionNotes,
    ...scene.elements.map((element) =>
      element.kind === 'performance' ? element.note : element.text,
    ),
  ]);
}

function extractRevealMarkers(text: string): readonly string[] {
  const normalized = normalizeRevealText(text);
  const markers = new Set<string>();
  for (const suffix of REVEAL_ENTITY_SUFFIXES) {
    let fromIndex = 0;
    while (fromIndex < normalized.length) {
      const index = normalized.indexOf(suffix, fromIndex);
      if (index < 0) break;
      const prefixChunk = normalized
        .slice(Math.max(0, index - 8), index)
        .match(/[\p{Script=Han}]+$/u)?.[0];
      for (
        let prefixLength = 2;
        prefixLength <= Math.min(4, prefixChunk?.length ?? 0);
        prefixLength += 1
      ) {
        const prefix = prefixChunk!.slice(-prefixLength);
        if (/^[的了在有将把被与和从到向为是就又才]$/u.test(prefix[0]!)) continue;
        markers.add(`${prefix}${suffix}`);
      }
      fromIndex = index + suffix.length;
    }
  }
  for (const match of normalized.matchAll(/(?:[A-Z]{1,4}[-_.]\d{1,4}|\d{4,})/gu)) {
    markers.add(match[0]);
  }
  const anchors = [...normalized.matchAll(/(?:[A-Z]{1,4}[-_.]?\d{1,4}|\d{4,})/gu)].map(
    (match) => match[0],
  );
  for (const anchor of anchors) {
    const anchorIndex = normalized.indexOf(anchor);
    for (const suffix of REVEAL_RELATION_SUFFIXES) {
      const suffixIndex = normalized.indexOf(suffix);
      if (suffixIndex < 0 || Math.abs(suffixIndex - anchorIndex) > 24) continue;
      markers.add(`${anchor}…${suffix}`);
    }
  }
  return [...markers].filter((marker) => marker.length >= 4);
}

function containsRevealMarker(text: string, marker: string): boolean {
  const relationSeparator = marker.indexOf('…');
  if (relationSeparator < 0) return text.includes(marker);
  const anchor = marker.slice(0, relationSeparator);
  const suffix = marker.slice(relationSeparator + 1);
  const anchorIndex = text.indexOf(anchor);
  if (anchorIndex < 0) return false;
  let fromIndex = 0;
  while (fromIndex < text.length) {
    const suffixIndex = text.indexOf(suffix, fromIndex);
    if (suffixIndex < 0) return false;
    if (Math.abs(suffixIndex - anchorIndex) <= 48) return true;
    fromIndex = suffixIndex + suffix.length;
  }
  return false;
}

function normalizeRevealText(text: string): string {
  return text.normalize('NFKC').replace(/[\s\p{Punctuation}\p{Symbol}]+/gu, '');
}

function assertSceneEventOrder(
  draft: MainAgentScreenplayEpisodeDraft,
  events: StorylineDocument['current']['content']['events'],
): void {
  const eventOrder = new Map(events.map((event, index) => [event.eventKey, index]));
  const problems: string[] = [];
  let latestOrder = 0;
  let latestSceneKey: string | undefined;
  draft.scenes.forEach((scene, index) => {
    const eventKeys =
      scene.storylineEventKeys ??
      (scene.storylineEventKey === undefined ? [] : [scene.storylineEventKey]);
    const orders = eventKeys.map((key) => eventOrder.get(key));
    // Unknown references are reported by the normal reference validation.
    if (orders.some((order) => order === undefined) || orders.length === 0) return;
    const knownOrders = orders as number[];
    const sceneKey = scene.sceneKey ?? eventKeys[0] ?? String(index + 1);
    if (
      knownOrders.some((order, position) => position > 0 && order < knownOrders[position - 1]!) ||
      knownOrders[0]! < latestOrder
    ) {
      problems.push(
        `第 ${index + 1} 场“${sceneKey}”的事件映射 [${eventKeys.join(', ')}] 倒退或逆序。` +
          (latestSceneKey
            ? `前序场“${latestSceneKey}”已推进到事件 ${events[latestOrder]!.eventKey}。`
            : ''),
      );
    }
    const furthest = Math.max(...knownOrders);
    if (latestSceneKey === undefined || furthest >= latestOrder) {
      latestOrder = furthest;
      latestSceneKey = sceneKey;
    }
  });
  if (problems.length)
    throw new CreativeDocumentError(
      'VALIDATION_ERROR',
      `发现 ${problems.length} 处场景事件顺序问题：\n${problems.join('\n')}\n` +
        `正式事件顺序：${events.map((event) => event.eventKey).join(' → ')}。` +
        '请一次修正全部相关 storylineEventKeys 或场景顺序；过渡场景可延续当前事件，不要因为回顾前情就映射回已经结束的事件。',
    );
}

function normalizeEpisodeContent(
  draft: MainAgentScreenplayEpisodeDraft,
  storyEpisode: CompleteStoryDocument['episodes'][number],
  seasons: CompleteStoryDocument['seasons'],
  storyline: StorylineDocument,
  project: ProjectDetails,
  characterKeys: ReadonlySet<string>,
  knowledgeRevisionId: string | null,
  current?: EpisodeScreenplayDocumentContent,
  currentVersion = 0,
): EpisodeScreenplayDocumentContent {
  const events = storyline.current.content.events.toSorted(
    (left, right) => left.sequenceInEpisode - right.sequenceInEpisode,
  );
  assertSceneEventOrder(draft, events);
  const lastSceneIndexByEvent = new Map<string, number>();
  draft.scenes.forEach((scene, sceneIndex) => {
    const eventKeys =
      scene.storylineEventKeys ??
      (scene.storylineEventKey === undefined ? [] : [scene.storylineEventKey]);
    for (const eventKey of eventKeys) lastSceneIndexByEvent.set(eventKey, sceneIndex);
  });
  const seenSceneKeys = new Set<string>();
  const coveredEvents = new Set<string>();
  let hasDialogue = false;
  const scenes = draft.scenes.map((scene, sceneIndex) => {
    const eventKeys =
      scene.storylineEventKeys ??
      (scene.storylineEventKey === undefined ? [] : [scene.storylineEventKey]);
    const sceneKey = scene.sceneKey ?? eventKeys[0];
    if (sceneKey === undefined || seenSceneKeys.has(sceneKey)) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `第 ${String(sceneIndex + 1)} 场缺少唯一且稳定的 sceneKey。`,
      );
    }
    seenSceneKeys.add(sceneKey);
    const previousScene = current?.scenes.find((candidate) => candidate.sceneKey === sceneKey);
    const mappedEvents = eventKeys.map((eventKey) => {
      const event = events.find((candidate) => candidate.eventKey === eventKey);
      if (event === undefined) {
        throw new CreativeDocumentError(
          'VALIDATION_ERROR',
          `场景 ${sceneKey} 引用了不存在的正式故事线事件 ${eventKey}。`,
        );
      }
      coveredEvents.add(eventKey);
      return event;
    });
    if (!scene.elements.some((element) => element.kind === 'action')) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        `场景“${scene.heading}”必须包含观众能够看到的动作。`,
      );
    }
    const participants = new Set(
      mappedEvents.flatMap((event) =>
        event.participants.map((participant) => participant.characterKey),
      ),
    );
    for (const element of scene.elements) {
      const speakers =
        element.kind === 'dialogue'
          ? [element.characterKey]
          : element.kind === 'performance'
            ? element.characterKeys
            : [];
      if (element.kind === 'dialogue') hasDialogue = true;
      for (const characterKey of speakers) {
        if (!characterKeys.has(characterKey)) {
          throw new CreativeDocumentError(
            'VALIDATION_ERROR',
            `剧本引用了正式人物档案中不存在的人物 ${characterKey}。`,
          );
        }
        if (!participants.has(characterKey)) {
          throw new CreativeDocumentError(
            'VALIDATION_ERROR',
            `人物 ${characterKey} 不在场景 ${sceneKey} 所关联事件的参与名单中。`,
          );
        }
      }
    }
    const heading = parseHeading(scene.heading);
    const firstElementText = screenplayElementText(scene.elements[0]!);
    const lastElementText = screenplayElementText(scene.elements.at(-1)!);
    const concludesMappedEvents = eventKeys.every(
      (eventKey) => lastSceneIndexByEvent.get(eventKey) === sceneIndex,
    );
    const result: EpisodeScreenplayDocumentContent['scenes'][number] = {
      elements: identifyScreenplayElements(scene.elements, previousScene?.elements),
      entryText: scene.entryText || firstElementText,
      exitText: scene.exitText || lastElementText,
      heading: scene.heading,
      interiorExterior: scene.interiorExterior ?? heading.interiorExterior,
      location: scene.location ?? heading.location,
      objective:
        scene.objective ??
        previousScene?.objective ??
        mappedEvents.map((event) => event.objective).join('；'),
      obstacle:
        scene.obstacle ??
        previousScene?.obstacle ??
        mappedEvents.map((event) => event.stakes).join('；'),
      outcome: scene.outcome ?? previousScene?.outcome ?? (scene.exitText || lastElementText),
      productionNotes: scene.productionNotes,
      sceneKey,
      storylineEventKeys: eventKeys,
      summary: scene.summary,
      timeOfDay: scene.timeOfDay ?? heading.timeOfDay,
      turn:
        scene.turn ??
        previousScene?.turn ??
        (concludesMappedEvents
          ? mappedEvents.map((event) => event.turn).join('；')
          : scene.summary),
    };
    const unchanged =
      previousScene !== undefined &&
      (Object.keys(result) as (keyof typeof result)[]).every(
        (field) => JSON.stringify(result[field]) === JSON.stringify(previousScene[field]),
      );
    result.sceneRevision =
      previousScene === undefined
        ? 1
        : (previousScene.sceneRevision ?? currentVersion) + (unchanged ? 0 : 1);
    return result;
  });
  const missingEvents = events
    .filter((event) => !coveredEvents.has(event.eventKey))
    .map((event) => event.eventKey);
  if (missingEvents.length > 0) {
    throw new CreativeDocumentError(
      'VALIDATION_ERROR',
      `剧本尚未实现正式故事线事件：${missingEvents.join('、')}。`,
    );
  }
  if (!hasDialogue) {
    throw new CreativeDocumentError('VALIDATION_ERROR', '完整分集剧本至少需要一句可表演对白。');
  }
  const previousEpisode = storyEpisode.episodeNumber - 1;
  const structure = project.deliveryClassification.structure;
  return episodeScreenplayDocumentContentSchema.parse({
    audiencePromise: storyEpisode.openingHook,
    entryState:
      previousEpisode === 0
        ? `全剧开场：${storyEpisode.openingHook}`
        : `承接第 ${String(previousEpisode)} 集结尾，并进入：${storyEpisode.openingHook}`,
    episodeNumber: storyEpisode.episodeNumber,
    episodeObjective: storyEpisode.episodeGoal,
    exitState: storyEpisode.stateChange,
    knowledgeRevisionId,
    nextQuestion: storyEpisode.closingHook,
    scenes,
    seasonNumber:
      storyEpisode.seasonNumber ?? resolveSeasonNumber(seasons, storyEpisode.episodeNumber),
    status: 'formal',
    targetDurationSeconds:
      structure.kind === 'series'
        ? structure.targetEpisodeDurationSeconds
        : structure.targetDurationSeconds,
    title: storyEpisode.title,
  });
}

function resolveSeasonNumber(
  seasons: CompleteStoryDocument['seasons'],
  episodeNumber: number,
): number {
  return (
    seasons?.find(
      (season) =>
        episodeNumber >= season.startEpisodeNumber && episodeNumber <= season.endEpisodeNumber,
    )?.seasonNumber ?? 1
  );
}

function dependency(kind: string, document: CreativeDocument) {
  return {
    dependencyKind: kind,
    targetDocumentId: document.documentId,
    targetVersionId: document.current.versionId,
  };
}

function assertExpectedVersion(
  current: CreativeDocument | undefined,
  expectedCurrentVersionId: string | null,
): void {
  if (
    current === undefined
      ? expectedCurrentVersionId !== null
      : current.current.versionId !== expectedCurrentVersionId
  ) {
    throw new CreativeDocumentError('CONFLICT', '该集剧本已在读取后发生变化，请重新读取。');
  }
}

function parseHeading(heading: string): {
  readonly interiorExterior: 'exterior' | 'interior' | 'mixed';
  readonly location: string;
  readonly timeOfDay: string;
} {
  const compact = heading.trim();
  const hasInterior = /(?:^|[·\s])内(?:景)?(?:[·\s]|$)/u.test(compact);
  const hasExterior = /(?:^|[·\s])外(?:景)?(?:[·\s]|$)/u.test(compact);
  const time = compact.match(
    /(?:清晨|早晨|上午|中午|午后|下午|傍晚|黄昏|夜|深夜|凌晨|白天|日)/u,
  )?.[0];
  const parts = compact
    .split(/[·｜|]/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const location = parts.find(
    (part) =>
      !/^(?:内景?|外景?|日|夜|白天|清晨|早晨|上午|中午|午后|下午|傍晚|黄昏|深夜|凌晨)$/u.test(part),
  );
  return {
    interiorExterior:
      hasInterior && hasExterior
        ? 'mixed'
        : hasExterior
          ? 'exterior'
          : hasInterior
            ? 'interior'
            : 'mixed',
    location: location ?? '地点未明确',
    timeOfDay: time ?? '时间未明确',
  };
}

function countElements(content: EpisodeScreenplayDocumentContent) {
  return content.scenes
    .flatMap((scene) => scene.elements)
    .reduce(
      (counts, element) => ({
        actions: counts.actions + (element.kind === 'action' ? 1 : 0),
        dialogues: counts.dialogues + (element.kind === 'dialogue' ? 1 : 0),
        performances: counts.performances + (element.kind === 'performance' ? 1 : 0),
      }),
      { actions: 0, dialogues: 0, performances: 0 },
    );
}

function screenplayElementText(
  element: EpisodeScreenplayDocumentContent['scenes'][number]['elements'][number],
): string {
  return element.kind === 'performance' ? element.note : element.text;
}

function inspectEpisode(
  content: EpisodeScreenplayDocumentContent,
  findings: ScreenplayQualityReport['findings'][number][],
): void {
  const duration = assessScreenplayDuration(content, content.targetDurationSeconds);
  findings.push({
    code: 'SCREENPLAY_DURATION_UNVERIFIED',
    episodeNumber: content.episodeNumber,
    evidence: `对白粗估 ${duration.dialogueSecondsMin}–${duration.dialogueSecondsMax} 秒，目标 ${content.targetDurationSeconds} 秒；${duration.untimedActionCount} 条动作、${duration.untimedPerformanceCount} 条表演尚未计时。作者填写的 ${duration.unverifiedDialogueTimingCount} 项对白目标时长不视为实测。`,
    message: '全片时长尚未验证，文字量和场次数不能证明内容满足目标。',
    recommendation:
      '独立审读实际行动、阻力、反作用和选择的容量；非对白戏按具体表演与后续分镜核对。保留有效沉默，不增加修饰语或重复停顿凑时长。',
    sceneKey: null,
    severity: 'P2',
  });
  if (
    duration.dialogueComparison === 'below_target' ||
    duration.dialogueComparison === 'overrun_risk'
  ) {
    findings.push({
      code: 'SCREENPLAY_DURATION_RISK',
      episodeNumber: content.episodeNumber,
      evidence: `对白粗估 ${duration.dialogueSecondsMin}–${duration.dialogueSecondsMax} 秒，全片目标 ${content.targetDurationSeconds} 秒；动作与并行表演不在该范围中。`,
      message: '对白范围提示时长风险，需要结合实际非对白戏核实。',
      recommendation:
        duration.dialogueComparison === 'below_target'
          ? '检查其余时长是否有具体、持续变化的非对白行动支撑；确有跳过的尝试与后果再补写，不能仅凭少对白认定作品单薄。'
          : '核对语速、叠话和重复说明；确认过长后压缩重复内容，保留关键选择。',
      sceneKey: null,
      severity: 'P2',
    });
  }
  inspectTimeline(content, findings);
  inspectEpisodeEnding(content, findings);
  const counts = countElements(content);
  if (content.targetDurationSeconds >= 120 && counts.dialogues < 2) {
    findings.push({
      code: 'SCREENPLAY_AUDIBLE_DRAMA_THIN',
      episodeNumber: content.episodeNumber,
      evidence: `目标 ${String(content.targetDurationSeconds)} 秒，整集只有 ${String(counts.dialogues)} 条结构化对白或旁白。`,
      message: '本稿主要依赖非对白行动，需要核实其戏剧变化和表演容量。',
      recommendation:
        '审读非对白行动是否完成目标、阻力与后果。无对白本身不构成缺陷；不要为达到条数添加说明台词。',
      sceneKey: null,
      severity: 'P2',
    });
  }
  for (const scene of content.scenes) {
    inspectRepeatedActions(content.episodeNumber, scene, findings);
    const visibleSceneText = scene.elements.map(screenplayElementText).join('\n');
    if (
      scene.exitText.length >= 8 &&
      visibleSceneText.length >= 8 &&
      textBigramCoverage(scene.exitText, visibleSceneText) < 0.2
    ) {
      findings.push({
        code: 'SCENE_EXIT_NOT_STAGED',
        episodeNumber: content.episodeNumber,
        evidence: `场景“${scene.heading}”的退出状态“${scene.exitText.slice(0, 120)}”与正文的字面重合较低；相同含义可能使用不同措辞。`,
        message: '需结合完整正文核对退出状态，字面相似度不能确认事件缺失。',
        recommendation:
          '审读实际行动是否达到退出状态；只有确认缺失时才补写或修正元数据，无需复述同一句话。',
        sceneKey: scene.sceneKey,
        severity: 'P2',
      });
    }
    if (scene.location === '地点未明确' || scene.timeOfDay === '时间未明确') {
      findings.push({
        code: 'SCENE_HEADING_INCOMPLETE',
        episodeNumber: content.episodeNumber,
        evidence: `场景标题为“${scene.heading}”。`,
        message: '场景标题没有完整说明内外景、地点或时段。',
        recommendation: '补齐内/外景、具体地点和日夜时段，使剧本可读、可演、可制作。',
        sceneKey: scene.sceneKey,
        severity: 'P1',
      });
    }
    if (/(?:镜头|运镜|焦距|特写|中景|远景|提示词|prompt)/iu.test(scene.productionNotes)) {
      findings.push({
        code: 'LITERARY_SCRIPT_CONTAINS_SHOT_DIRECTIONS',
        episodeNumber: content.episodeNumber,
        evidence: `场景“${scene.heading}”的制作提示混入了镜头或生成指令。`,
        message: '文学剧本与分镜/生成提示词边界不清。',
        recommendation: '只保留剧情连续性和表演限制；镜头、分镜与生成参数放到下游版本。',
        sceneKey: scene.sceneKey,
        severity: 'P1',
      });
    }
    const authorIntrusion = scene.elements.find((element) =>
      /(?:这是(?:关键)?反转|本集|下一集|第[一二三四五六七八九十百千\d]+集|观众此时|作者|编剧|阶段[一二三四五六七八九十\d]+)/u.test(
        screenplayElementText(element),
      ),
    );
    if (authorIntrusion !== undefined) {
      findings.push({
        code: 'SCREENPLAY_AUTHOR_INTRUSION',
        episodeNumber: content.episodeNumber,
        evidence: `场景“${scene.heading}”出现“${screenplayElementText(authorIntrusion).slice(0, 120)}”。`,
        message: '文学剧本出现作者编号、制作阶段或替观众下结论的表达。',
        recommendation: '改成角色能够表演、观众能够看见或听见的动作与对白。',
        sceneKey: scene.sceneKey,
        severity: 'P1',
      });
    }
    // Reactions and pauses may already be staged in ordinary action prose.
    // Their dramatic usefulness is reviewed from the text, not a required tag.
  }
}

export function inspectScreenplayEpisodeQuality(
  content: EpisodeScreenplayDocumentContent,
): ScreenplayQualityReport['findings'] {
  const findings: ScreenplayQualityReport['findings'][number][] = [];
  inspectEpisode(content, findings);
  return findings;
}

function assertNoHardScreenplayDefects(content: EpisodeScreenplayDocumentContent): void {
  const findings: ScreenplayQualityReport['findings'][number][] = [];
  inspectEpisode(content, findings);
  const hard = findings.find((finding) => finding.severity === 'P0');
  if (hard === undefined) return;
  throw new CreativeDocumentError(
    'VALIDATION_ERROR',
    `${hard.message} ${hard.evidence} ${hard.recommendation}`,
  );
}

function inspectTimeline(
  content: EpisodeScreenplayDocumentContent,
  findings: ScreenplayQualityReport['findings'][number][],
): void {
  let previous: {
    readonly date: string;
    readonly minutes: number;
    readonly sceneKey: string;
  } | null = null;
  for (const scene of content.scenes) {
    const text = [
      scene.heading,
      scene.timeOfDay,
      scene.entryText,
      scene.exitText,
      ...scene.elements.map(screenplayElementText),
    ].join('\n');
    const dateMatches = [...text.matchAll(/(\d{1,2})月(\d{1,2})日/gu)];
    const timeMatches = [...text.matchAll(/(?:^|[^\d])(\d{1,2})[：:](\d{2})(?!\d)/gu)];
    const date = dateMatches.at(-1);
    const time = timeMatches.at(-1);
    if (date === undefined || time === undefined) continue;
    const hours = Number(time[1]);
    const minutes = Number(time[2]);
    if (hours > 23 || minutes > 59) continue;
    const current = {
      date: `${date[1]}-${date[2]}`,
      minutes: hours * 60 + minutes,
      sceneKey: scene.sceneKey,
    };
    if (previous !== null && previous.date === current.date && current.minutes < previous.minutes) {
      findings.push({
        code: 'SCREENPLAY_TIME_REGRESSION',
        episodeNumber: content.episodeNumber,
        evidence: `同为 ${current.date.replace('-', '月')}日，场景 ${previous.sceneKey} 的时间晚于场景 ${current.sceneKey}，但剧本仍按当前顺序推进。`,
        message: '同一天内的明确钟点发生倒退，时间线无法成立。',
        recommendation: '修正日期或钟点；若跨午夜，必须明确写出次日日期和跨夜依据。',
        sceneKey: current.sceneKey,
        severity: 'P0',
      });
    }
    previous = current;
  }
}

function inspectEpisodeEnding(
  content: EpisodeScreenplayDocumentContent,
  findings: ScreenplayQualityReport['findings'][number][],
): void {
  const lastScene = content.scenes.at(-1);
  if (lastScene === undefined) return;
  const endingText = normalizeRevealText(
    [lastScene.exitText, lastScene.summary, ...lastScene.elements.map(screenplayElementText)].join(
      '\n',
    ),
  );
  const missingMarkers = extractRevealMarkers(content.nextQuestion).filter(
    (marker) => !containsRevealMarker(endingText, marker),
  );
  if (missingMarkers.length === 0) return;
  findings.push({
    code: 'SCREENPLAY_END_HOOK_NOT_STAGED',
    episodeNumber: content.episodeNumber,
    evidence: `正式结尾钩子中的“${missingMarkers.slice(0, 3).join('、')}”没有被末场字面匹配命中。`,
    message: '需审读结尾是否兑现，关键词未命中不等于情节缺失。',
    recommendation:
      '核对末场实际行动、声音与决定是否兑现结尾；确认缺失后再修正，不要求照抄上游措辞。',
    sceneKey: lastScene.sceneKey,
    severity: 'P2',
  });
}

function inspectRepeatedActions(
  episodeNumber: number,
  scene: EpisodeScreenplayDocumentContent['scenes'][number],
  findings: ScreenplayQualityReport['findings'][number][],
): void {
  const actions = scene.elements.filter(
    (element): element is Extract<typeof element, { readonly kind: 'action' }> =>
      element.kind === 'action',
  );
  for (let leftIndex = 0; leftIndex < actions.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < actions.length; rightIndex += 1) {
      const left = actions[leftIndex]!.text;
      const right = actions[rightIndex]!.text;
      if (Math.min(left.length, right.length) < 10 || textBigramSimilarity(left, right) < 0.55) {
        continue;
      }
      findings.push({
        code: 'SCREENPLAY_REPEATED_ACTION',
        episodeNumber,
        evidence: `同一场内动作近似重复：“${left.slice(0, 80)}”／“${right.slice(0, 80)}”。`,
        message: '动作文字近似，需结合前后语境判断是否重复。',
        recommendation:
          '审读后一次行动是否产生新的反作用或含义；仅在确认无推进时合并，保留有戏剧作用的重复。',
        sceneKey: scene.sceneKey,
        severity: 'P2',
      });
      return;
    }
  }
}

function textBigramSimilarity(left: string, right: string): number {
  const leftGrams = textBigrams(left);
  const rightGrams = textBigrams(right);
  const union = new Set([...leftGrams, ...rightGrams]);
  if (union.size === 0) return 0;
  let intersection = 0;
  for (const gram of leftGrams) if (rightGrams.has(gram)) intersection += 1;
  return intersection / union.size;
}

function textBigramCoverage(expected: string, actual: string): number {
  const expectedGrams = textBigrams(expected);
  const actualGrams = textBigrams(actual);
  if (expectedGrams.size === 0) return 0;
  let intersection = 0;
  for (const gram of expectedGrams) if (actualGrams.has(gram)) intersection += 1;
  return intersection / expectedGrams.size;
}

function textBigrams(value: string): ReadonlySet<string> {
  const normalized = normalizeRevealText(value);
  const result = new Set<string>();
  for (let index = 0; index < normalized.length - 1; index += 1) {
    result.add(normalized.slice(index, index + 2));
  }
  return result;
}

function countFindings(findings: readonly ScreenplayQualityReport['findings'][number][]) {
  return findings.reduce(
    (counts, finding) => ({ ...counts, [finding.severity]: counts[finding.severity] + 1 }),
    { P0: 0, P1: 0, P2: 0 },
  );
}

function buildLedgers(
  storylineDocuments: readonly CreativeDocument[],
  screenplays: readonly EpisodeScreenplayCreativeDocument[],
): ScreenplayQualityReport['ledgers'] {
  const sceneByEvent = new Map<string, { readonly evidence: string; readonly sceneKey: string }>();
  for (const screenplay of screenplays) {
    for (const scene of screenplay.current.content.scenes) {
      for (const eventKey of scene.storylineEventKeys) {
        if (!sceneByEvent.has(eventKey)) {
          sceneByEvent.set(eventKey, {
            evidence: scene.elements.map(screenplayElementText).join(' ').slice(0, 900),
            sceneKey: scene.sceneKey,
          });
        }
      }
    }
  }
  const ledgers: ScreenplayQualityReport['ledgers'][number][] = [];
  for (const raw of storylineDocuments) {
    const storyline = episodeStorylineCreativeDocumentSchema.parse(raw);
    for (const event of storyline.current.content.events) {
      const realized = sceneByEvent.get(event.eventKey);
      if (realized === undefined) continue;
      const sceneKey = realized.sceneKey;
      for (const change of event.stateChanges) {
        ledgers.push({
          after: change.after,
          before: change.before,
          episodeNumber: event.episodeNumber,
          evidence: `${event.title}｜实际剧本：${realized.evidence}`,
          kind: ledgerKind(change.kind),
          sceneKey,
        });
      }
      for (const update of event.knowledgeChange.characterUpdates) {
        for (const learned of update.learns) {
          ledgers.push({
            after: `${update.characterKey} 获知：${learned}`,
            before: null,
            episodeNumber: event.episodeNumber,
            evidence: `${event.title}｜实际剧本：${realized.evidence}`,
            kind: 'information',
            sceneKey,
          });
        }
      }
      for (const fact of event.knowledgeChange.audienceLearns) {
        ledgers.push({
          after: `观众获知：${fact}`,
          before: null,
          episodeNumber: event.episodeNumber,
          evidence: `${event.title}｜实际剧本：${realized.evidence}`,
          kind: 'information',
          sceneKey,
        });
      }
    }
  }
  return ledgers;
}

function ledgerKind(
  kind:
    | 'authority'
    | 'decision'
    | 'information'
    | 'location'
    | 'physical'
    | 'promise'
    | 'prop'
    | 'relationship'
    | 'resource'
    | 'risk'
    | 'time',
): ScreenplayQualityReport['ledgers'][number]['kind'] {
  if (kind === 'information') return 'information';
  if (kind === 'resource') return 'resource';
  if (kind === 'authority') return 'authority';
  if (kind === 'prop') return 'prop';
  if (kind === 'location' || kind === 'time') return 'time';
  if (kind === 'promise' || kind === 'risk') return 'promise';
  return 'character';
}

function compactNumbers(numbers: readonly number[]): string {
  if (numbers.length <= 12) return numbers.join('、');
  return `${numbers.slice(0, 10).join('、')} 等 ${String(numbers.length)} 集`;
}
