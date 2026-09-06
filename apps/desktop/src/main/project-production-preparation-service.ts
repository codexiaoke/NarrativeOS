import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import {
  VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  createLibraryGetDirectingKnowledgeCatalogRequest,
  createNarrativeGetPlotPlanRequest,
  createNarrativeGetScreenplayAgentWorkspaceRequest,
  createNarrativeGetScriptReleasesRequest,
  createNarrativeGetStructuredScriptRequest,
  createNarrativePublishScriptReleaseRequest,
  createNarrativeSaveStructuredScriptRequest,
  createProductionGetVisualBibleRequest,
  createProductionGetDirectingWorkspaceRequest,
  createProductionGetVisualClassificationRequest,
  createProductionPublishVisualBibleRequest,
  createProductionSaveVisualBibleRequest,
  createProductionSetVisualClassificationRequest,
  createProjectBindDirectingKnowledgeRequest,
  createProjectGetDeliveryBriefsRequest,
  createProjectGetDirectingKnowledgeBindingRequest,
  createProjectOpenRequest,
  createProjectPublishDeliveryBriefRequest,
  libraryGetDirectingKnowledgeCatalogResponseSchema,
  narrativeGetPlotPlanResponseSchema,
  narrativeGetScreenplayAgentWorkspaceResponseSchema,
  narrativeGetScriptReleasesResponseSchema,
  narrativeGetStructuredScriptResponseSchema,
  narrativePublishScriptReleaseResponseSchema,
  narrativeSaveStructuredScriptResponseSchema,
  productionGetVisualBibleResponseSchema,
  productionGetDirectingWorkspaceResponseSchema,
  productionGetVisualClassificationResponseSchema,
  productionPublishVisualBibleResponseSchema,
  productionSaveVisualBibleResponseSchema,
  productionSetVisualClassificationResponseSchema,
  projectBindDirectingKnowledgeResponseSchema,
  projectGetDeliveryBriefsResponseSchema,
  projectGetDirectingKnowledgeBindingResponseSchema,
  projectOpenResponseSchema,
  projectPublishDeliveryBriefResponseSchema,
  structuredScriptDraftSchema,
  type DeliveryBriefRelease,
  type LookBindingDraft,
  type PlotPlanVersion,
  type ProjectDetails,
  type ScriptRelease,
  type ScreenplayAgentWorkspace,
  type StructuredScriptCollection,
  type StructuredScriptDraft,
  type StructuredScriptVersion,
  type VisualBibleDraft,
  type VisualBibleRelease,
  type VisualBibleVersion,
  type VisualBibleWorkspace,
  type VisualClassificationSelection,
  type VisualClassificationVersion,
  type VisualLookDraft,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import { ProjectAgentQueryService, ProjectAgentToolError } from './project-agent-query-service';

const PRODUCTION_SCRIPT_SUFFIX = '· 制作总剧本';

type PreparationAction = 'created' | 'reused' | 'updated';

interface PreparedStep<T> {
  readonly action: PreparationAction;
  readonly value: T;
}

interface FormalEpisodeScript {
  readonly episodeNumber: number;
  readonly sceneContractIds: readonly string[];
  readonly script: StructuredScriptVersion;
  readonly title: string;
}

interface CharacterVisualDetails {
  readonly appearance: {
    readonly everydayStyle: string;
    readonly hairAndMakeup: string;
    readonly identityMarkers: readonly string[];
    readonly stablePhysicalTraits: readonly string[];
  } | null;
  readonly description: string;
  readonly storyFunction: string | null;
}

interface SubjectScene {
  readonly sceneRef: { readonly scriptSceneId: string; readonly version: number };
  readonly worldRange: { readonly endOrdinal: number | null; readonly startOrdinal: number };
}

/**
 * Resolves the formal source used by directing. Creative documents are consumed directly;
 * projects still using the legacy screenplay keep their existing preparation path.
 */
export class ProjectProductionPreparationService {
  readonly #kernel: KernelClient;
  readonly #projectId: string | null;
  readonly #queries: ProjectAgentQueryService;

  public constructor(kernel: KernelClient, projectId: string | null) {
    this.#kernel = kernel;
    this.#projectId = projectId;
    this.#queries = new ProjectAgentQueryService(kernel, projectId);
  }

  public async prepare() {
    const projectId = this.#requireProjectId();
    const directing = productionGetDirectingWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetDirectingWorkspaceRequest(randomUUID(), {
          projectId,
          scriptSceneId: null,
        }),
      ),
    );
    if (!directing.ok) throw kernelFailure(directing.error);
    const source = directing.result.upstream?.creativeSource;
    if (source !== undefined) {
      const episodeCount = new Set(source.scenes.map((scene) => scene.episodeNumber)).size;
      return {
        contractVersion: 1,
        counts: { episodes: episodeCount, scenes: source.scenes.length },
        message: `已接入当前正式剧本：${episodeCount} 集、${source.scenes.length} 场，可以开始文字导演与镜头设计。`,
        nextStep: '按用户要求设计指定集、场的导演方案；参考图和视频尚未生成。',
        projectId,
        source,
        status: 'ready',
        steps: [publicStep('正式剧本与人物设定', 'reused')],
      };
    }
    const [project, screenplay, allScripts, characterResult] = await Promise.all([
      this.#loadProject(),
      this.#loadScreenplayWorkspace(),
      this.#loadScripts(),
      this.#queries.listCharacters(),
    ]);
    const episodes = await this.#loadFormalEpisodeScripts(screenplay, allScripts);
    const assembly = await this.#ensureProductionScript(project, episodes, allScripts);
    const delivery = await this.#ensureDeliveryBrief(project);
    const scriptRelease = await this.#ensureScriptRelease(assembly.value, delivery.value);
    const visualClassification = await this.#ensureVisualClassification(
      delivery.value,
      scriptRelease.value,
    );
    const [plotPlan, visualBibleWorkspace] = await Promise.all([
      this.#loadPlotPlan(assembly.value.plotPlanVersionId),
      this.#loadVisualBible(),
    ]);
    const characterDetails = new Map<string, CharacterVisualDetails>(
      characterResult.items.map((character) => [
        character.characterId,
        {
          appearance:
            character.appearance === null
              ? null
              : {
                  everydayStyle: character.appearance.everydayStyle,
                  hairAndMakeup: character.appearance.hairAndMakeup,
                  identityMarkers: character.appearance.identityMarkers,
                  stablePhysicalTraits: character.appearance.stablePhysicalTraits,
                },
          description: character.description,
          storyFunction: character.storyFunction,
        },
      ]),
    );
    const visualBible = await this.#ensureVisualBible(
      project,
      assembly.value,
      scriptRelease.value,
      visualClassification.value,
      plotPlan,
      visualBibleWorkspace,
      characterDetails,
    );
    const directingKnowledge = await this.#ensureDirectingKnowledge();
    const steps = [
      publicStep('全季制作总剧本', assembly.action),
      publicStep('交付简报', delivery.action),
      publicStep('剧本发布', scriptRelease.action),
      publicStep('视觉分类', visualClassification.action),
      publicStep('视觉圣经发布', visualBible.action),
      publicStep('导演知识绑定', directingKnowledge.action),
    ];

    return {
      contractVersion: 1,
      counts: {
        episodes: episodes.length,
        scenes: assembly.value.scenes.length,
        visualLooks: visualBible.value.visualLookVersionIds.length,
      },
      message: `导演制作资料已经准备完成：${String(episodes.length)} 集、${String(assembly.value.scenes.length)} 场正式剧本均已锁定，可以开始逐场导演设计。`,
      nextStep: '从第 1 集第 1 场开始生成导演方案，并在右侧完整审阅后采用。',
      status: 'ready',
      steps,
      projectName: project.name,
    };
  }

  async #loadProject(): Promise<ProjectDetails> {
    const response = projectOpenResponseSchema.parse(
      await this.#kernel.request(createProjectOpenRequest(randomUUID(), this.#requireProjectId())),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadScreenplayWorkspace(): Promise<ScreenplayAgentWorkspace> {
    const response = narrativeGetScreenplayAgentWorkspaceResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetScreenplayAgentWorkspaceRequest(randomUUID(), {
          episodeContractId: null,
          projectId: this.#requireProjectId(),
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadScripts() {
    const response = narrativeGetStructuredScriptResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetStructuredScriptRequest(randomUUID(), {
          narrativeRealizationId: null,
          projectId: this.#requireProjectId(),
          structuredScriptVersionId: null,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #loadFormalEpisodeScripts(
    screenplay: ScreenplayAgentWorkspace,
    allScripts: StructuredScriptCollection,
  ): Promise<readonly FormalEpisodeScript[]> {
    const episodes = screenplay.episodes.toSorted(
      (left, right) => left.episodeNumber - right.episodeNumber,
    );
    if (episodes.length === 0) {
      throw new ProjectAgentToolError(
        'SCRIPT_NOT_READY',
        '当前项目还没有正式分集剧本，请先完成并采用分集剧本。',
      );
    }
    const incomplete = episodes.filter(
      (episode) =>
        episode.state !== 'draft' ||
        episode.structuredScriptVersionId === null ||
        episode.sceneContractIds.length === 0,
    );
    if (incomplete.length > 0) {
      throw new ProjectAgentToolError(
        'SCRIPT_NOT_READY',
        `第 ${incomplete.map((episode) => String(episode.episodeNumber)).join('、')} 集还不是已采用的正式草稿，请先完成这些分集。`,
      );
    }

    const result: FormalEpisodeScript[] = [];
    for (const episode of episodes) {
      const structuredScriptVersionId = episode.structuredScriptVersionId;
      if (structuredScriptVersionId === null) continue;
      let script = allScripts.items.find(
        (item) => item.structuredScriptVersionId === structuredScriptVersionId,
      );
      if (script === undefined) {
        const response = narrativeGetStructuredScriptResponseSchema.parse(
          await this.#kernel.request(
            createNarrativeGetStructuredScriptRequest(randomUUID(), {
              narrativeRealizationId: null,
              projectId: this.#requireProjectId(),
              structuredScriptVersionId,
            }),
          ),
        );
        if (!response.ok) throw kernelFailure(response.error);
        script = response.result.items[0];
      }
      if (script === undefined) {
        throw new ProjectAgentToolError(
          'SCRIPT_NOT_READY',
          `第 ${String(episode.episodeNumber)} 集采用的正式剧本版本无法读取，请重新采用该集。`,
        );
      }
      const missingScene = episode.sceneContractIds.find(
        (sceneContractId) =>
          !script.scenes.some((scene) => scene.sceneContractId === sceneContractId),
      );
      if (missingScene !== undefined) {
        throw new ProjectAgentToolError(
          'SCRIPT_NOT_READY',
          `第 ${String(episode.episodeNumber)} 集正式剧本没有覆盖全部已规划场景，请重新生成该集。`,
        );
      }
      result.push({
        episodeNumber: episode.episodeNumber,
        sceneContractIds: episode.sceneContractIds,
        script,
        title: episode.title,
      });
    }
    return result;
  }

  async #ensureProductionScript(
    project: ProjectDetails,
    episodes: readonly FormalEpisodeScript[],
    allScripts: StructuredScriptCollection,
  ): Promise<PreparedStep<StructuredScriptVersion>> {
    const first = episodes[0]?.script;
    if (first === undefined) {
      throw new ProjectAgentToolError('SCRIPT_NOT_READY', '没有可组装的正式分集剧本。');
    }
    for (const episode of episodes.slice(1)) {
      const script = episode.script;
      if (
        script.branchId !== first.branchId ||
        script.canonScopeId !== first.canonScopeId ||
        script.plotPlanVersionId !== first.plotPlanVersionId ||
        script.realityFrameId !== first.realityFrameId ||
        script.storyBaseline.storyBaselineId !== first.storyBaseline.storyBaselineId
      ) {
        throw new ProjectAgentToolError(
          'SCRIPT_COORDINATES_MISMATCH',
          '各分集正式剧本基于不同的故事或剧情版本，不能安全组装；请重新生成过期分集。',
        );
      }
    }

    const title = clippedTitle(`${project.name} ${PRODUCTION_SCRIPT_SUFFIX}`);
    const draft = assembleProductionScript(title, episodes);
    const existing = allScripts.items
      .filter((script) => script.title === title)
      .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
    if (
      existing !== undefined &&
      isDeepStrictEqual(
        comparableStructuredScriptDraft(toStructuredScriptDraft(existing)),
        comparableStructuredScriptDraft(draft),
      )
    ) {
      return { action: 'reused', value: existing };
    }

    const response = narrativeSaveStructuredScriptResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeSaveStructuredScriptRequest(randomUUID(), {
          branchId: first.branchId,
          canonScopeId: first.canonScopeId,
          expectedCurrentStructuredScriptVersionId: existing?.structuredScriptVersionId ?? null,
          idempotencyKey: randomUUID(),
          narrativeRealizationId: existing?.narrativeRealizationId ?? null,
          plotPlanVersionId: first.plotPlanVersionId,
          projectId: this.#requireProjectId(),
          realityFrameId: first.realityFrameId,
          reason: '用户确认进入制作阶段，按正式分集顺序组装全季制作总剧本。',
          script: draft,
          storyBaselineId: first.storyBaseline.storyBaselineId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return { action: existing === undefined ? 'created' : 'updated', value: response.result };
  }

  async #ensureDeliveryBrief(project: ProjectDetails): Promise<PreparedStep<DeliveryBriefRelease>> {
    const projectId = this.#requireProjectId();
    const query = projectGetDeliveryBriefsResponseSchema.parse(
      await this.#kernel.request(
        createProjectGetDeliveryBriefsRequest(randomUUID(), {
          deliveryBriefReleaseId: null,
          projectId,
        }),
      ),
    );
    if (!query.ok) throw kernelFailure(query.error);
    const current = currentItem(
      query.result.items,
      query.result.currentReleaseId,
      (item) => item.deliveryBriefReleaseId,
    );
    if (
      current?.lifecycle === 'released' &&
      current.deliveryClassification.deliveryClassificationVersionId ===
        project.deliveryClassification.deliveryClassificationVersionId
    ) {
      return { action: 'reused', value: current };
    }

    const response = projectPublishDeliveryBriefResponseSchema.parse(
      await this.#kernel.request(
        createProjectPublishDeliveryBriefRequest(randomUUID(), {
          budget: {
            cloudExecutionRequiresApproval: true,
            currency: 'CNY',
            maximumCostMinorUnits: null,
          },
          changeSummary: '锁定当前项目画幅、交付编码和声音规格，供导演与分镜阶段使用。',
          compatibilityDeclaration: '交付规格来自当前已确认的项目类型与画幅设置。',
          deliverySpecification: defaultDeliverySpecification(
            project.deliveryClassification.aspectRatio,
          ),
          expectedCurrentDeliveryBriefReleaseId: query.result.currentReleaseId,
          idempotencyKey: randomUUID(),
          projectId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return { action: current === undefined ? 'created' : 'updated', value: response.result };
  }

  async #ensureScriptRelease(
    script: StructuredScriptVersion,
    delivery: DeliveryBriefRelease,
  ): Promise<PreparedStep<ScriptRelease>> {
    const projectId = this.#requireProjectId();
    const query = narrativeGetScriptReleasesResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetScriptReleasesRequest(randomUUID(), {
          projectId,
          scriptReleaseId: null,
        }),
      ),
    );
    if (!query.ok) throw kernelFailure(query.error);
    const current = currentItem(
      query.result.items,
      query.result.currentReleaseId,
      (item) => item.scriptReleaseId,
    );
    if (
      current?.lifecycle === 'released' &&
      current.deliveryBriefReleaseId === delivery.deliveryBriefReleaseId &&
      current.structuredScriptVersionId === script.structuredScriptVersionId
    ) {
      return { action: 'reused', value: current };
    }

    const response = narrativePublishScriptReleaseResponseSchema.parse(
      await this.#kernel.request(
        createNarrativePublishScriptReleaseRequest(randomUUID(), {
          changeSummary: '发布按分集规划完整组装的制作总剧本。',
          compatibilityDeclaration: '全部场景来自用户逐集采用的正式剧本，未改写动作、对白或表演。',
          deliveryBriefReleaseId: delivery.deliveryBriefReleaseId,
          expectedCurrentScriptReleaseId: query.result.currentReleaseId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '用户确认将全部正式分集交接给导演与分镜阶段。',
          structuredScriptVersionId: script.structuredScriptVersionId,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return { action: current === undefined ? 'created' : 'updated', value: response.result };
  }

  async #ensureVisualClassification(
    delivery: DeliveryBriefRelease,
    script: ScriptRelease,
  ): Promise<PreparedStep<VisualClassificationVersion>> {
    const projectId = this.#requireProjectId();
    const query = productionGetVisualClassificationResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetVisualClassificationRequest(randomUUID(), {
          projectId,
          visualClassificationVersionId: null,
        }),
      ),
    );
    if (!query.ok) throw kernelFailure(query.error);
    const current = currentItem(
      query.result.items,
      query.result.currentVersionId,
      (item) => item.visualClassificationVersionId,
    );
    if (
      current !== undefined &&
      current.deliveryBriefReleaseId === delivery.deliveryBriefReleaseId &&
      current.scriptReleaseId === script.scriptReleaseId
    ) {
      return { action: 'reused', value: current };
    }

    const response = productionSetVisualClassificationResponseSchema.parse(
      await this.#kernel.request(
        createProductionSetVisualClassificationRequest(randomUUID(), {
          deliveryBriefReleaseId: delivery.deliveryBriefReleaseId,
          expectedCurrentVersionId: query.result.currentVersionId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '用户确认进入导演阶段，锁定与当前正式剧本一致的视觉方向。',
          scriptReleaseId: script.scriptReleaseId,
          selection: current?.selection ?? defaultVisualClassification(),
          vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return { action: current === undefined ? 'created' : 'updated', value: response.result };
  }

  async #loadPlotPlan(plotPlanVersionId: string): Promise<PlotPlanVersion> {
    const response = narrativeGetPlotPlanResponseSchema.parse(
      await this.#kernel.request(
        createNarrativeGetPlotPlanRequest(
          randomUUID(),
          this.#requireProjectId(),
          plotPlanVersionId,
        ),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    if (response.result.currentVersion === null) {
      throw new ProjectAgentToolError(
        'PLOT_NOT_READY',
        '正式剧情规划无法读取，暂时不能建立人物与场景的视觉连续性。',
      );
    }
    return response.result.currentVersion;
  }

  async #loadVisualBible(): Promise<VisualBibleWorkspace> {
    const response = productionGetVisualBibleResponseSchema.parse(
      await this.#kernel.request(
        createProductionGetVisualBibleRequest(randomUUID(), {
          projectId: this.#requireProjectId(),
          visualBibleReleaseId: null,
          visualBibleVersionId: null,
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #ensureVisualBible(
    project: ProjectDetails,
    script: StructuredScriptVersion,
    scriptRelease: ScriptRelease,
    classification: VisualClassificationVersion,
    plotPlan: PlotPlanVersion,
    workspace: VisualBibleWorkspace,
    characterDetails: ReadonlyMap<string, CharacterVisualDetails>,
  ): Promise<PreparedStep<VisualBibleRelease>> {
    const currentRelease = currentItem(
      workspace.releases,
      workspace.currentReleaseId,
      (item) => item.visualBibleReleaseId,
    );
    if (
      currentRelease?.lifecycle === 'released' &&
      currentRelease.deliveryBriefReleaseId === scriptRelease.deliveryBriefReleaseId &&
      currentRelease.scriptReleaseId === scriptRelease.scriptReleaseId &&
      currentRelease.visualClassificationVersionId === classification.visualClassificationVersionId
    ) {
      return { action: 'reused', value: currentRelease };
    }

    const matchingVersion = findCurrentVisualBibleVersion(workspace, {
      deliveryBriefReleaseId: scriptRelease.deliveryBriefReleaseId,
      scriptReleaseId: scriptRelease.scriptReleaseId,
      visualClassificationVersionId: classification.visualClassificationVersionId,
    });
    let visualBibleVersion = matchingVersion;
    if (visualBibleVersion === undefined) {
      if (workspace.subjects.length === 0) {
        throw new ProjectAgentToolError(
          'VISUAL_SUBJECTS_NOT_READY',
          '当前正式故事没有可建立视觉造型的人物、地点或道具，请先补全人物与世界设定。',
        );
      }
      const currentVersion = currentItem(
        workspace.versions,
        workspace.currentVersionId,
        (item) => item.visualBibleVersionId,
      );
      const draft = buildVisualBibleDraft({
        characterDetails,
        existing: currentVersion,
        plotPlan,
        project,
        script,
        subjects: workspace.subjects,
      });
      const save = productionSaveVisualBibleResponseSchema.parse(
        await this.#kernel.request(
          createProductionSaveVisualBibleRequest(randomUUID(), {
            draft,
            idempotencyKey: randomUUID(),
            projectId: this.#requireProjectId(),
            reason: '用户确认进入制作阶段，建立与正式剧本场景对应的基础视觉圣经。',
            scriptReleaseId: scriptRelease.scriptReleaseId,
            visualClassificationVersionId: classification.visualClassificationVersionId,
          }),
        ),
      );
      if (!save.ok) throw kernelFailure(save.error);
      visualBibleVersion = save.result;
    }

    const publish = productionPublishVisualBibleResponseSchema.parse(
      await this.#kernel.request(
        createProductionPublishVisualBibleRequest(randomUUID(), {
          changeSummary: '发布与当前正式剧本、人物和场景对应的视觉连续性基线。',
          compatibilityDeclaration:
            '人物、地点和基础道具造型保留现有已确认设计；人物与地点连续性重新绑定到当前正式场景。',
          expectedCurrentReleaseId: workspace.currentReleaseId,
          idempotencyKey: randomUUID(),
          projectId: this.#requireProjectId(),
          visualBibleVersionId: visualBibleVersion.visualBibleVersionId,
        }),
      ),
    );
    if (!publish.ok) throw kernelFailure(publish.error);
    return {
      action: currentRelease === undefined ? 'created' : 'updated',
      value: publish.result,
    };
  }

  async #ensureDirectingKnowledge(): Promise<PreparedStep<{ readonly bindingVersionId: string }>> {
    const projectId = this.#requireProjectId();
    const [catalogResponse, bindingResponse] = await Promise.all([
      this.#kernel.request(createLibraryGetDirectingKnowledgeCatalogRequest(randomUUID())),
      this.#kernel.request(
        createProjectGetDirectingKnowledgeBindingRequest(randomUUID(), {
          bindingVersionId: null,
          projectId,
        }),
      ),
    ]);
    const catalog = libraryGetDirectingKnowledgeCatalogResponseSchema.parse(catalogResponse);
    const binding = projectGetDirectingKnowledgeBindingResponseSchema.parse(bindingResponse);
    if (!catalog.ok) throw kernelFailure(catalog.error);
    if (!binding.ok) throw kernelFailure(binding.error);
    const current = currentItem(
      binding.result.items,
      binding.result.currentBindingVersionId,
      (item) => item.bindingVersionId,
    );
    if (
      current?.cinematicVocabularyReleaseId ===
        catalog.result.vocabularyRelease.vocabularyReleaseId &&
      current.directingRulePackReleaseId === catalog.result.recommendedRulePackReleaseId
    ) {
      return { action: 'reused', value: current };
    }

    const response = projectBindDirectingKnowledgeResponseSchema.parse(
      await this.#kernel.request(
        createProjectBindDirectingKnowledgeRequest(randomUUID(), {
          cinematicVocabularyReleaseId: catalog.result.vocabularyRelease.vocabularyReleaseId,
          directingRulePackReleaseId: catalog.result.recommendedRulePackReleaseId,
          expectedCurrentBindingVersionId: binding.result.currentBindingVersionId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '用户确认进入导演阶段，绑定当前推荐的导演知识规则。',
        }),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return { action: current === undefined ? 'created' : 'updated', value: response.result };
  }

  #requireProjectId(): string {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.#projectId;
  }
}

export function assembleProductionScript(
  title: string,
  episodes: readonly FormalEpisodeScript[],
): StructuredScriptDraft {
  const scenes: StructuredScriptDraft['scenes'] = [];
  const scriptBeats: StructuredScriptDraft['scriptBeats'] = [];
  const actionBlocks: StructuredScriptDraft['actionBlocks'] = [];
  const dialogueLines: StructuredScriptDraft['dialogueLines'] = [];
  const performanceBeats: StructuredScriptDraft['performanceBeats'] = [];
  const dialogueInteractions: StructuredScriptDraft['dialogueInteractions'] = [];

  for (const episode of episodes) {
    for (const sceneContractId of episode.sceneContractIds) {
      const sourceScene = episode.script.scenes.find(
        (scene) => scene.sceneContractId === sceneContractId,
      );
      if (sourceScene === undefined) continue;
      scenes.push({ ...draftMember(sourceScene), order: scenes.length });
      const sourceBeats = episode.script.scriptBeats
        .filter((beat) => beat.scriptSceneId === sourceScene.scriptSceneId)
        .toSorted((left, right) => left.order - right.order);
      const beatIds = new Set(sourceBeats.map((beat) => beat.scriptBeatId));
      const sourceLines = episode.script.dialogueLines.filter((line) =>
        beatIds.has(line.scriptBeatId),
      );
      const lineIds = new Set(sourceLines.map((line) => line.dialogueLineId));
      scriptBeats.push(...sourceBeats.map(draftMember));
      actionBlocks.push(
        ...episode.script.actionBlocks
          .filter((item) => beatIds.has(item.scriptBeatId))
          .map(draftMember),
      );
      dialogueLines.push(...sourceLines.map(draftMember));
      performanceBeats.push(
        ...episode.script.performanceBeats
          .filter((item) => beatIds.has(item.scriptBeatId))
          .map(draftMember),
      );
      dialogueInteractions.push(
        ...episode.script.dialogueInteractions
          .filter(
            (item) =>
              lineIds.has(item.anchorDialogueLineId) && lineIds.has(item.entrantDialogueLineId),
          )
          .map(draftMember),
      );
    }
  }

  const language = episodes[0]?.script.language ?? 'zh-CN';
  return structuredScriptDraftSchema.parse({
    actionBlocks,
    dialogueInteractions,
    dialogueLines,
    language,
    performanceBeats,
    scenes,
    scriptBeats,
    title,
  });
}

export function findCurrentVisualBibleVersion(
  workspace: {
    readonly currentVersionId: string | null;
    readonly versions: readonly Pick<
      VisualBibleVersion,
      | 'deliveryBriefReleaseId'
      | 'scriptReleaseId'
      | 'visualBibleVersionId'
      | 'visualClassificationVersionId'
    >[];
  },
  dependencies: {
    readonly deliveryBriefReleaseId: string;
    readonly scriptReleaseId: string;
    readonly visualClassificationVersionId: string;
  },
):
  | Pick<
      VisualBibleVersion,
      | 'deliveryBriefReleaseId'
      | 'scriptReleaseId'
      | 'visualBibleVersionId'
      | 'visualClassificationVersionId'
    >
  | undefined {
  if (workspace.currentVersionId === null) return undefined;
  const current = workspace.versions.find(
    (version) => version.visualBibleVersionId === workspace.currentVersionId,
  );
  if (
    current?.deliveryBriefReleaseId !== dependencies.deliveryBriefReleaseId ||
    current.scriptReleaseId !== dependencies.scriptReleaseId ||
    current.visualClassificationVersionId !== dependencies.visualClassificationVersionId
  ) {
    return undefined;
  }
  return current;
}

function toStructuredScriptDraft(script: StructuredScriptVersion): StructuredScriptDraft {
  return structuredScriptDraftSchema.parse({
    actionBlocks: script.actionBlocks.map(draftMember),
    dialogueInteractions: script.dialogueInteractions.map(draftMember),
    dialogueLines: script.dialogueLines.map(draftMember),
    language: script.language,
    performanceBeats: script.performanceBeats.map(draftMember),
    scenes: script.scenes.map(draftMember),
    scriptBeats: script.scriptBeats.map(draftMember),
    title: script.title,
  });
}

function comparableStructuredScriptDraft(script: StructuredScriptDraft): StructuredScriptDraft {
  const byId =
    <T>(select: (item: T) => string) =>
    (left: T, right: T) =>
      select(left).localeCompare(select(right));
  return {
    ...script,
    actionBlocks: script.actionBlocks.toSorted(byId((item) => item.scriptActionBlockId)),
    dialogueInteractions: script.dialogueInteractions.toSorted(
      byId((item) => item.dialogueInteractionId),
    ),
    dialogueLines: script.dialogueLines.toSorted(byId((item) => item.dialogueLineId)),
    performanceBeats: script.performanceBeats.toSorted(
      byId((item) => item.scriptPerformanceBeatId),
    ),
    scenes: script.scenes.toSorted(byId((item) => item.scriptSceneId)),
    scriptBeats: script.scriptBeats.toSorted(byId((item) => item.scriptBeatId)),
  };
}

function draftMember<
  T extends { readonly createdAt: string; readonly createdBy: 'user'; readonly version: number },
>(member: T): Omit<T, 'createdAt' | 'createdBy' | 'version'> {
  const draft: Record<string, unknown> = { ...member };
  Reflect.deleteProperty(draft, 'createdAt');
  Reflect.deleteProperty(draft, 'createdBy');
  Reflect.deleteProperty(draft, 'version');
  return draft as Omit<T, 'createdAt' | 'createdBy' | 'version'>;
}

function buildVisualBibleDraft(input: {
  readonly characterDetails: ReadonlyMap<string, CharacterVisualDetails>;
  readonly existing: VisualBibleVersion | undefined;
  readonly plotPlan: PlotPlanVersion;
  readonly project: ProjectDetails;
  readonly script: StructuredScriptVersion;
  readonly subjects: VisualBibleWorkspace['subjects'];
}): VisualBibleDraft {
  const existingLooks = new Map(
    input.existing?.looks.map((look) => [`${look.kind}:${look.storyEntityId}`, look]) ?? [],
  );
  const looks = input.subjects.map((subject) => {
    const existing = existingLooks.get(`${subject.subjectKind}:${subject.storyEntityId}`);
    return existing === undefined
      ? createVisualLook(subject, input.characterDetails.get(subject.storyEntityId))
      : toVisualLookDraft(existing);
  });
  const lookBySubject = new Map(looks.map((look) => [look.storyEntityId, look]));
  const scenesBySubject = collectSubjectScenes(input.script, input.plotPlan);
  const continuityGroups: VisualBibleDraft['continuityGroups'] = [];
  const lookBindings: LookBindingDraft[] = [];
  for (const subject of input.subjects) {
    const subjectScenes = scenesBySubject.get(subject.storyEntityId) ?? [];
    const look = lookBySubject.get(subject.storyEntityId);
    if (subjectScenes.length === 0 || look === undefined) continue;
    const continuityGroupId = randomUUID();
    continuityGroups.push({
      allowDocumentedOverride: false,
      baselineVisualLookId: look.visualLookId,
      changeReason: '以正式剧情规划中的在场关系和时空范围保持跨镜头连续。',
      continuityGroupId,
      dimensions: continuityDimensions(subject.subjectKind),
      expectedCurrentVersionId: null,
      label: `${subject.displayName}·正式场景连续性`,
      sceneRefs: subjectScenes.map((item) => item.sceneRef),
      storyEntityId: subject.storyEntityId,
      subjectKind: subject.subjectKind,
      worldRange: mergeWorldRanges(subjectScenes.map((item) => item.worldRange)),
    });
    for (const subjectScene of subjectScenes) {
      lookBindings.push({
        continuityGroupId,
        expectedCurrentVersionId: null,
        lookBindingId: randomUUID(),
        overrideReason: null,
        sceneRef: subjectScene.sceneRef,
        storyEntityId: subject.storyEntityId,
        subjectKind: subject.subjectKind,
        visualLookId: look.visualLookId,
        worldRange: subjectScene.worldRange,
      });
    }
  }

  const existingStyle = input.existing?.styleBible;
  return {
    continuityGroups,
    expectedCurrentVersionId: input.existing?.visualBibleVersionId ?? null,
    lookBindings,
    looks,
    styleBible:
      existingStyle === undefined
        ? createStyleBible(input.project, input.script)
        : {
            compositionPrinciples: existingStyle.compositionPrinciples,
            expectedCurrentVersionId: existingStyle.visualStyleBibleVersionId,
            lightingPrinciples: existingStyle.lightingPrinciples,
            lineAndShapePrinciples: existingStyle.lineAndShapePrinciples,
            materialPrinciples: existingStyle.materialPrinciples,
            negativeConstraints: existingStyle.negativeConstraints,
            palette: existingStyle.palette,
            visualStyleBibleId: existingStyle.visualStyleBibleId,
          },
    visualBibleId: input.existing?.visualBibleId ?? randomUUID(),
  };
}

function collectSubjectScenes(
  script: StructuredScriptVersion,
  plotPlan: PlotPlanVersion,
): ReadonlyMap<string, readonly SubjectScene[]> {
  const result = new Map<string, SubjectScene[]>();
  for (const scene of script.scenes) {
    const contract = plotPlan.sceneContracts.find(
      (candidate) => candidate.sceneContractId === scene.sceneContractId,
    );
    if (contract === undefined) continue;
    const subjectIds = new Set(contract.presentCharacterIds);
    if (contract.locationStoryEntityId !== null) subjectIds.add(contract.locationStoryEntityId);
    for (const storyEntityId of subjectIds) {
      const existing = result.get(storyEntityId) ?? [];
      existing.push({
        sceneRef: { scriptSceneId: scene.scriptSceneId, version: scene.version },
        worldRange: contract.worldRange,
      });
      result.set(storyEntityId, existing);
    }
  }
  return result;
}

function createVisualLook(
  subject: VisualBibleWorkspace['subjects'][number],
  character: CharacterVisualDetails | undefined,
): VisualLookDraft {
  const common = {
    colorPalette: basePalette(),
    designIntent: `${subject.displayName}的基础视觉造型必须忠于正式故事设定，并在纵向动态漫画的远景、中景与特写中保持可辨识。${character?.description === undefined || character.description.length === 0 ? '' : ` ${character.description}`}`,
    expectedCurrentVersionId: null,
    label: `${subject.displayName}·基础造型`,
    materialNotes: ['材质在连续镜头中保持颜色、磨损和湿润状态一致。'],
    negativeConstraints: [
      '不得擅自改变身份、年代、关键标记或已确认的状态。',
      '不得出现未授权品牌标识。',
    ],
    referenceArtifacts: [],
    silhouette: silhouetteFor(subject.displayName, character),
    storyEntityId: subject.storyEntityId,
    visualLookId: randomUUID(),
  };
  if (subject.subjectKind === 'character') {
    const appearance = character?.appearance;
    const hairAndMakeup = appearance?.hairAndMakeup.trim();
    return {
      ...common,
      accessories: [...(appearance?.identityMarkers ?? [])],
      hair:
        hairAndMakeup === undefined || hairAndMakeup.length === 0
          ? '保持正式人物设定中的发型、发色与风吹湿润状态，不自行改造。'
          : hairAndMakeup,
      kind: 'character',
      makeup:
        hairAndMakeup === undefined || hairAndMakeup.length === 0
          ? '妆面服务于情绪与环境，保持年龄感和疲劳程度连续。'
          : hairAndMakeup,
      wardrobe: [appearance?.everydayStyle.trim() || '服装遵循正式人物身份与当前场景环境。'],
    };
  }
  if (subject.subjectKind === 'location') {
    return {
      ...common,
      architecture: `保留${subject.displayName}的正式空间身份、年代与结构逻辑。`,
      kind: 'location',
      lighting: '主光源方向、色温和天气影响必须在相邻镜头间连续。',
      setDressing: ['只使用正式剧本和世界设定支持的陈设与安全线索。'],
      spatialLayout: '建立可复用的入口、出口、行动路径和画面轴线，避免镜头间空间跳变。',
      weather: '天气、风向、湿度与地面状态跟随正式剧本时间连续变化。',
    };
  }
  return {
    ...common,
    condition: '道具的新旧、干湿、损伤和所在位置必须跟随动作结果连续。',
    form: `保持${subject.displayName}的轮廓、比例、颜色和识别标记。`,
    function: '只承担正式故事已经确认的功能，不增加改变剧情的新能力。',
    kind: 'prop',
    markings: ['保留正式设定中的文字、磨损和身份标记。'],
  };
}

function toVisualLookDraft(look: VisualBibleVersion['looks'][number]): VisualLookDraft {
  const common = {
    colorPalette: look.colorPalette,
    designIntent: look.designIntent,
    expectedCurrentVersionId: look.visualLookVersionId,
    label: look.label,
    materialNotes: look.materialNotes,
    negativeConstraints: look.negativeConstraints,
    referenceArtifacts: look.referenceArtifacts.map((artifact) => ({
      artifactId: artifact.artifactId,
      rightsBasis: artifact.rightsBasis,
      role: artifact.role,
    })),
    silhouette: look.silhouette,
    storyEntityId: look.storyEntityId,
    visualLookId: look.visualLookId,
  } as const;
  if (look.kind === 'character') {
    return {
      ...common,
      accessories: look.accessories,
      hair: look.hair,
      kind: look.kind,
      makeup: look.makeup,
      wardrobe: look.wardrobe,
    };
  }
  if (look.kind === 'location') {
    return {
      ...common,
      architecture: look.architecture,
      kind: look.kind,
      lighting: look.lighting,
      setDressing: look.setDressing,
      spatialLayout: look.spatialLayout,
      weather: look.weather,
    };
  }
  return {
    ...common,
    condition: look.condition,
    form: look.form,
    function: look.function,
    kind: look.kind,
    markings: look.markings,
  };
}

function createStyleBible(
  project: ProjectDetails,
  script: StructuredScriptVersion,
): VisualBibleDraft['styleBible'] {
  const aspect = project.deliveryClassification.aspectRatio;
  const headings = script.scenes
    .slice(0, 5)
    .map((scene) => scene.heading)
    .join('、');
  return {
    compositionPrinciples: [
      `${aspect} 构图优先保证人物情绪、行动方向和关键故事线索清晰可读。`,
      '建立明确的前中后景与视线落点，特写只用于关键情绪或证据。',
      '为动态漫画的有限运动预留分层、推拉和景深变化空间。',
    ],
    expectedCurrentVersionId: null,
    lightingPrinciples: [
      `围绕正式场景（${headings || '当前剧本场景'}）建立可追踪的主光源和色温变化。`,
      '相邻镜头保持时间、天气、人物受光方向与阴影强度连续。',
    ],
    lineAndShapePrinciples: [
      '采用清晰、有方向性的漫画线条与块面，人物轮廓在手机屏幕上仍可识别。',
      '背景细节服从叙事焦点，避免平均用力和不必要的视觉噪声。',
    ],
    materialPrinciples: [
      '潮湿、磨损、织物、金属和木材的质感必须与动作和环境状态一致。',
      '同一物体跨镜头保持颜色、纹理、损伤位置和反光特征一致。',
    ],
    negativeConstraints: [
      '不得漂移为写实摄影、三维塑料质感或横屏构图。',
      '不得擅自改变人物年龄、身份特征、服装关键标记和空间方向。',
      '不得添加会改变剧情事实、人物关系或安全状态的新物件。',
    ],
    palette: basePalette(),
    visualStyleBibleId: randomUUID(),
  };
}

function basePalette(): VisualBibleDraft['styleBible']['palette'] {
  return [
    { hex: '#243447', name: '深海蓝灰', usage: '环境主色、阴影与风雨氛围' },
    { hex: '#D34A3A', name: '线索红', usage: '关键线索、危险与叙事强调' },
    { hex: '#E5D5B0', name: '灯火暖黄', usage: '人物肤色、灯光与情感回忆' },
    { hex: '#737B82', name: '风雨灰', usage: '天空、湿地面与中性过渡' },
  ];
}

function silhouetteFor(name: string, character: CharacterVisualDetails | undefined): string {
  const traits = character?.appearance?.stablePhysicalTraits ?? [];
  if (traits.length > 0) return `${traits.join('；')}。在所有景别中保持这些稳定轮廓特征。`;
  const functionText = character?.storyFunction?.trim();
  return `${name}保持与正式身份${functionText === undefined || functionText.length === 0 ? '' : `（${functionText}）`}一致的体型、年龄感和重心，远景中也能通过轮廓辨认。`;
}

function continuityDimensions(
  subjectKind: 'character' | 'location' | 'prop',
): VisualBibleDraft['continuityGroups'][number]['dimensions'] {
  if (subjectKind === 'character') {
    return ['hair', 'makeup', 'wardrobe', 'accessory', 'color', 'condition'];
  }
  if (subjectKind === 'location') {
    return ['architecture', 'spatial-layout', 'lighting', 'weather', 'material'];
  }
  return ['shape', 'color', 'condition', 'material'];
}

function mergeWorldRanges(
  ranges: readonly { readonly endOrdinal: number | null; readonly startOrdinal: number }[],
) {
  return {
    endOrdinal: ranges.some((range) => range.endOrdinal === null)
      ? null
      : Math.max(...ranges.map((range) => range.endOrdinal ?? range.startOrdinal)),
    startOrdinal: Math.min(...ranges.map((range) => range.startOrdinal)),
  };
}

function defaultVisualClassification(): VisualClassificationSelection {
  return {
    motionStyleTermIds: ['nos.visual.motion.limited_animation'],
    paletteMoodTermIds: ['nos.visual.palette.muted'],
    realismLevelTermId: 'nos.visual.realism.stylized',
    renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
    styleFamilyTermIds: ['nos.visual.style.graphic_novel'],
    visualMediumTermId: 'nos.visual.medium.two_d_animation',
  };
}

function defaultDeliverySpecification(
  aspectRatio: ProjectDetails['deliveryClassification']['aspectRatio'],
) {
  const dimensions = {
    '1:1': { heightPixels: 1_080, widthPixels: 1_080 },
    '4:3': { heightPixels: 1_080, widthPixels: 1_440 },
    '9:16': { heightPixels: 1_920, widthPixels: 1_080 },
    '16:9': { heightPixels: 1_080, widthPixels: 1_920 },
    other: { heightPixels: 1_080, widthPixels: 1_920 },
  }[aspectRatio];
  return {
    audioCodec: 'aac' as const,
    audioSampleRateHz: 48_000 as const,
    channelLayout: 'stereo' as const,
    colorSpace: 'rec709' as const,
    container: 'mp4' as const,
    frameRate: { denominator: 1, numerator: 30 },
    ...dimensions,
    videoCodec: 'h264' as const,
  };
}

function currentItem<T>(
  items: readonly T[],
  currentId: string | null,
  id: (item: T) => string,
): T | undefined {
  return currentId === null ? undefined : items.find((item) => id(item) === currentId);
}

function publicStep(name: string, action: PreparationAction) {
  return {
    action: { created: '新建', reused: '复用', updated: '更新' }[action],
    name,
  };
}

function clippedTitle(value: string): string {
  const normalized = value.trim();
  return normalized.length <= 120 ? normalized : normalized.slice(0, 120);
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  const message = error.message.includes('unresolved release diagnostics')
    ? '制作总剧本仍有警告级发布诊断，请先修正诊断后再进入导演阶段。'
    : `制作资料准备未完成：${error.message}`;
  return new ProjectAgentToolError(error.code, message);
}
