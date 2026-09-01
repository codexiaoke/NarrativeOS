import { createHash } from 'node:crypto';

import {
  CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  type DeliveryBriefRelease,
  type DirectingKnowledgeBindingVersion,
  type ProjectDetails,
  type ScriptRelease,
  type VisualBibleDraft,
  type VisualBibleRelease,
  type VisualBibleWorkspace,
  type VisualClassificationSelection,
  type VisualClassificationVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { ScriptReleaseService } from '../narrative/application/script-release-service';
import type { VisualBibleService } from '../production/visual-development/application/visual-bible-service';
import type { VisualClassificationService } from '../production/visual-development/application/visual-classification-service';
import type { DeliveryBriefService } from '../workspace-project/application/delivery-brief-service';
import type { DirectingKnowledgeBindingService } from '../workspace-project/application/directing-knowledge-binding-service';
import type { WorkspaceProjectService } from '../workspace-project/application/project-service';

export interface AutonomousProductionFoundation {
  ensure(input: {
    readonly idempotencyNamespace: string;
    readonly projectId: string;
    readonly structuredScriptVersionId: string;
  }): Promise<{
    readonly deliveryBriefReleaseId: string;
    readonly directingKnowledgeBindingVersionId: string;
    readonly scriptReleaseId: string;
    readonly visualBibleReleaseId: string;
    readonly visualClassificationVersionId: string;
  }>;
}

export class AutonomousProductionFoundationService implements AutonomousProductionFoundation {
  public constructor(
    private readonly options: {
      readonly deliveryBriefs: Pick<DeliveryBriefService, 'get' | 'publish'>;
      readonly directingBindings: Pick<DirectingKnowledgeBindingService, 'bind' | 'get'>;
      readonly logger: Logger;
      readonly projects: Pick<WorkspaceProjectService, 'openProject'>;
      readonly scriptReleases: Pick<ScriptReleaseService, 'get' | 'publish'>;
      readonly visualBibles: Pick<VisualBibleService, 'get' | 'publish' | 'save'>;
      readonly visualClassifications: Pick<VisualClassificationService, 'get' | 'set'>;
    },
  ) {}

  public async ensure(input: {
    readonly idempotencyNamespace: string;
    readonly projectId: string;
    readonly structuredScriptVersionId: string;
  }) {
    const project = await this.options.projects.openProject(input.projectId);
    const delivery = await this.#ensureDeliveryBrief(input, project);
    const script = await this.#ensureScriptRelease(input, delivery);
    const classification = await this.#ensureVisualClassification(input, project, delivery, script);
    const visualBible = await this.#ensureVisualBible(input, classification, script);
    const binding = await this.#ensureDirectingBinding(input);
    this.options.logger.info('project.autonomous-production-foundation-ready', {
      deliveryBriefReleaseId: delivery.deliveryBriefReleaseId,
      directingKnowledgeBindingVersionId: binding.bindingVersionId,
      projectId: input.projectId,
      scriptReleaseId: script.scriptReleaseId,
      visualBibleReleaseId: visualBible.visualBibleReleaseId,
      visualClassificationVersionId: classification.visualClassificationVersionId,
    });
    return {
      deliveryBriefReleaseId: delivery.deliveryBriefReleaseId,
      directingKnowledgeBindingVersionId: binding.bindingVersionId,
      scriptReleaseId: script.scriptReleaseId,
      visualBibleReleaseId: visualBible.visualBibleReleaseId,
      visualClassificationVersionId: classification.visualClassificationVersionId,
    };
  }

  async #ensureDeliveryBrief(
    input: { readonly idempotencyNamespace: string; readonly projectId: string },
    project: ProjectDetails,
  ): Promise<DeliveryBriefRelease> {
    const collection = await this.options.deliveryBriefs.get({
      deliveryBriefReleaseId: null,
      projectId: input.projectId,
    });
    const current = collection.items.find(
      (item) => item.deliveryBriefReleaseId === collection.currentReleaseId,
    );
    if (
      current?.lifecycle === 'released' &&
      current.deliveryClassification.deliveryClassificationVersionId ===
        project.deliveryClassification.deliveryClassificationVersionId
    ) {
      return current;
    }
    return this.options.deliveryBriefs.publish({
      budget: {
        cloudExecutionRequiresApproval: false,
        currency: 'CNY',
        maximumCostMinorUnits: null,
      },
      changeSummary: '一条龙创作自动建立当前项目的制作交付基线。',
      compatibilityDeclaration: '绑定当前项目分类；后续可由 AI 按用户要求生成新版本。',
      deliverySpecification: automaticDeliverySpecification(
        project.deliveryClassification.aspectRatio,
      ),
      expectedCurrentDeliveryBriefReleaseId: current?.deliveryBriefReleaseId ?? null,
      idempotencyKey: deterministicUuid(input.idempotencyNamespace, 'production:delivery'),
      projectId: input.projectId,
    });
  }

  async #ensureScriptRelease(
    input: {
      readonly idempotencyNamespace: string;
      readonly projectId: string;
      readonly structuredScriptVersionId: string;
    },
    delivery: DeliveryBriefRelease,
  ): Promise<ScriptRelease> {
    const collection = await this.options.scriptReleases.get({
      projectId: input.projectId,
      scriptReleaseId: null,
    });
    const current = collection.items.find(
      (item) => item.scriptReleaseId === collection.currentReleaseId,
    );
    if (
      current?.lifecycle === 'released' &&
      current.deliveryBriefReleaseId === delivery.deliveryBriefReleaseId &&
      current.structuredScriptVersionId === input.structuredScriptVersionId
    ) {
      return current;
    }
    return this.options.scriptReleases.publish({
      changeSummary: '一条龙创作自动发布已通过质量门的正式剧本。',
      compatibilityDeclaration: '绑定当前故事、剧情与交付基线。',
      deliveryBriefReleaseId: delivery.deliveryBriefReleaseId,
      expectedCurrentScriptReleaseId: current?.scriptReleaseId ?? null,
      idempotencyKey: deterministicUuid(input.idempotencyNamespace, 'production:script'),
      projectId: input.projectId,
      reason: '进入导演与分镜制作阶段。',
      structuredScriptVersionId: input.structuredScriptVersionId,
    });
  }

  async #ensureVisualClassification(
    input: { readonly idempotencyNamespace: string; readonly projectId: string },
    project: ProjectDetails,
    delivery: DeliveryBriefRelease,
    script: ScriptRelease,
  ): Promise<VisualClassificationVersion> {
    const collection = await this.options.visualClassifications.get({
      projectId: input.projectId,
      visualClassificationVersionId: null,
    });
    const current = collection.items.find(
      (item) => item.visualClassificationVersionId === collection.currentVersionId,
    );
    if (
      current?.deliveryBriefReleaseId === delivery.deliveryBriefReleaseId &&
      current.scriptReleaseId === script.scriptReleaseId
    ) {
      return current;
    }
    return this.options.visualClassifications.set({
      deliveryBriefReleaseId: delivery.deliveryBriefReleaseId,
      expectedCurrentVersionId: current?.visualClassificationVersionId ?? null,
      idempotencyKey: deterministicUuid(input.idempotencyNamespace, 'production:visual-class'),
      projectId: input.projectId,
      reason: '一条龙创作根据内容形态建立可修改的视觉分类基线。',
      scriptReleaseId: script.scriptReleaseId,
      selection: automaticVisualClassification(project.deliveryClassification.contentFormTermId),
      vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
    });
  }

  async #ensureVisualBible(
    input: { readonly idempotencyNamespace: string; readonly projectId: string },
    classification: VisualClassificationVersion,
    script: ScriptRelease,
  ): Promise<VisualBibleRelease> {
    let workspace = await this.options.visualBibles.get({
      projectId: input.projectId,
      visualBibleReleaseId: null,
      visualBibleVersionId: null,
    });
    const currentRelease = workspace.releases.find(
      (item) => item.visualBibleReleaseId === workspace.currentReleaseId,
    );
    if (
      currentRelease?.lifecycle === 'released' &&
      currentRelease.deliveryBriefReleaseId === script.deliveryBriefReleaseId &&
      currentRelease.scriptReleaseId === script.scriptReleaseId &&
      currentRelease.visualClassificationVersionId ===
        classification.visualClassificationVersionId
    ) {
      return currentRelease;
    }
    let currentVersion = workspace.versions.find(
      (item) => item.visualBibleVersionId === workspace.currentVersionId,
    );
    if (
      currentVersion?.scriptReleaseId !== script.scriptReleaseId ||
      currentVersion.visualClassificationVersionId !==
        classification.visualClassificationVersionId
    ) {
      if (workspace.currentVersionId !== null) {
        throw new Error('Current Visual Bible must be regenerated for the current Script Release.');
      }
      const saved = await this.options.visualBibles.save({
        draft: buildAutomaticVisualBibleDraft(input.idempotencyNamespace, workspace),
        idempotencyKey: deterministicUuid(input.idempotencyNamespace, 'production:visual-bible'),
        projectId: input.projectId,
        reason: '一条龙创作建立可由 AI 继续修改的首版视觉圣经。',
        scriptReleaseId: script.scriptReleaseId,
        visualClassificationVersionId: classification.visualClassificationVersionId,
      });
      workspace = await this.options.visualBibles.get({
        projectId: input.projectId,
        visualBibleReleaseId: null,
        visualBibleVersionId: null,
      });
      currentVersion = saved;
    }
    if (currentVersion === undefined) {
      throw new Error('Visual Bible version was not created.');
    }
    return this.options.visualBibles.publish({
      changeSummary: '发布一条龙制作所需的首版视觉基线。',
      compatibilityDeclaration: '绑定当前正式剧本与视觉分类，所有视觉节点仍可由 AI 改版。',
      expectedCurrentReleaseId: currentRelease?.visualBibleReleaseId ?? null,
      idempotencyKey: deterministicUuid(input.idempotencyNamespace, 'production:visual-release'),
      projectId: input.projectId,
      visualBibleVersionId: currentVersion.visualBibleVersionId,
    });
  }

  async #ensureDirectingBinding(input: {
    readonly idempotencyNamespace: string;
    readonly projectId: string;
  }): Promise<DirectingKnowledgeBindingVersion> {
    const collection = await this.options.directingBindings.get({
      bindingVersionId: null,
      projectId: input.projectId,
    });
    const current = collection.items.find(
      (item) => item.bindingVersionId === collection.currentBindingVersionId,
    );
    if (
      current?.cinematicVocabularyReleaseId === CORE_CINEMATIC_VOCABULARY_RELEASE_ID &&
      current.directingRulePackReleaseId === FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID
    ) {
      return current;
    }
    return this.options.directingBindings.bind({
      cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
      directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
      expectedCurrentBindingVersionId: current?.bindingVersionId ?? null,
      idempotencyKey: deterministicUuid(input.idempotencyNamespace, 'production:directing'),
      projectId: input.projectId,
      reason: '一条龙创作绑定当前推荐导演知识规则包。',
    });
  }
}

export function automaticDeliverySpecification(aspectRatio: ProjectDetails['deliveryClassification']['aspectRatio']) {
  const dimensions =
    aspectRatio === '9:16'
      ? { heightPixels: 1_920, widthPixels: 1_080 }
      : aspectRatio === '1:1'
        ? { heightPixels: 1_080, widthPixels: 1_080 }
        : aspectRatio === '4:3'
          ? { heightPixels: 1_080, widthPixels: 1_440 }
          : { heightPixels: 1_080, widthPixels: 1_920 };
  return {
    audioCodec: 'aac' as const,
    audioSampleRateHz: 48_000 as const,
    channelLayout: 'stereo' as const,
    colorSpace: 'rec709' as const,
    container: 'mp4' as const,
    frameRate: { denominator: 1, numerator: 24 },
    ...dimensions,
    videoCodec: 'h264' as const,
  };
}

export function automaticVisualClassification(
  contentFormTermId: ProjectDetails['deliveryClassification']['contentFormTermId'],
): VisualClassificationSelection {
  const liveAction = new Set([
    'nos.delivery.form.advertisement',
    'nos.delivery.form.film',
    'nos.delivery.form.film_previsualization',
    'nos.delivery.form.series',
    'nos.delivery.form.short_drama',
  ]).has(contentFormTermId);
  return liveAction
    ? {
        motionStyleTermIds: ['nos.visual.motion.naturalistic'],
        paletteMoodTermIds: ['nos.visual.palette.muted'],
        realismLevelTermId: 'nos.visual.realism.realistic',
        renderTechniqueTermIds: ['nos.visual.render.photographed'],
        styleFamilyTermIds: ['nos.visual.style.cinematic_realism'],
        visualMediumTermId: 'nos.visual.medium.live_action',
      }
    : {
        motionStyleTermIds: ['nos.visual.motion.limited_animation'],
        paletteMoodTermIds: ['nos.visual.palette.muted'],
        realismLevelTermId: 'nos.visual.realism.stylized',
        renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
        styleFamilyTermIds: ['nos.visual.style.anime_inspired'],
        visualMediumTermId: 'nos.visual.medium.two_d_animation',
      };
}

export function buildAutomaticVisualBibleDraft(
  namespace: string,
  workspace: Pick<VisualBibleWorkspace, 'subjects'>,
): VisualBibleDraft {
  const subjects = [...workspace.subjects]
    .sort(
      (left, right) =>
        subjectOrder(left.subjectKind) - subjectOrder(right.subjectKind) ||
        left.displayName.localeCompare(right.displayName),
    )
    .slice(0, 500);
  if (subjects.length === 0) {
    throw new Error('Visual Bible requires at least one current Story Entity subject.');
  }
  return {
    continuityGroups: [],
    expectedCurrentVersionId: null,
    lookBindings: [],
    looks: subjects.map((subject) => {
      const common = {
        colorPalette: [
          { hex: '#2B3340', name: '叙事深灰', usage: '主体结构与暗部' },
          { hex: '#C8B79C', name: '记忆暖色', usage: '情感重点与生活痕迹' },
        ],
        designIntent: `保持“${subject.displayName}”在全部分镜中的身份、轮廓与色彩连续；细节可由 AI 继续改版。`,
        expectedCurrentVersionId: null,
        label: `${subject.displayName}·自动基础视觉`,
        materialNotes: ['材质服务人物身份、空间功能与叙事情绪'],
        negativeConstraints: ['禁止无剧情依据的身份、年代或造型突变'],
        referenceArtifacts: [],
        silhouette: '优先保证竖屏中景与近景下清晰可辨的主体轮廓。',
        storyEntityId: subject.storyEntityId,
        visualLookId: deterministicUuid(namespace, `visual-look:${subject.storyEntityId}`),
      };
      if (subject.subjectKind === 'character') {
        return {
          ...common,
          accessories: [],
          hair: '符合人物身份的稳定基础发型，关键变化必须有剧情依据。',
          kind: 'character' as const,
          makeup: '自然克制，以表演和情绪可读性为先。',
          wardrobe: ['符合人物身份、年代与场景功能的基础服装'],
        };
      }
      if (subject.subjectKind === 'location') {
        return {
          ...common,
          architecture: '保持空间结构、出入口和关键视线关系稳定。',
          kind: 'location' as const,
          lighting: '以人物表演可读性和情绪层次为先，保持主光方向连续。',
          setDressing: ['保留与剧情动作和事件证据直接相关的陈设'],
          spatialLayout: '建立可连续拍摄的前景、中景、后景与人物行动路径。',
          weather: '遵循正式故事时间与场景设定，不无依据改变。',
        };
      }
      return {
        ...common,
        condition: '状态变化必须由正式事件或场内动作驱动。',
        form: '保持功能明确、轮廓清楚并适合镜头识别。',
        function: '服务剧情行动、证据呈现或人物关系推进。',
        kind: 'prop' as const,
        markings: [],
      };
    }),
    styleBible: {
      compositionPrinciples: ['按 9:16 竖屏优先组织前中后景，人物关系一眼可读。'],
      expectedCurrentVersionId: null,
      lightingPrinciples: ['光线必须服务情绪、表演和连续性，不遮挡关键叙事信息。'],
      lineAndShapePrinciples: ['用稳定轮廓区分人物与空间层级，避免背景抢戏。'],
      materialPrinciples: ['材质细节保持克制，并在相邻镜头中连续。'],
      negativeConstraints: ['禁止无剧情依据的造型漂移、空间跳变和高频风格切换。'],
      palette: [
        { hex: '#2B3340', name: '叙事深灰', usage: '基础暗部与空间结构' },
        { hex: '#C8B79C', name: '记忆暖色', usage: '亲情、回忆与情感转折' },
        { hex: '#7D8896', name: '克制蓝灰', usage: '环境过渡与冷静情绪' },
      ],
      visualStyleBibleId: deterministicUuid(namespace, 'visual-style-bible'),
    },
    visualBibleId: deterministicUuid(namespace, 'visual-bible'),
  };
}

function subjectOrder(kind: VisualBibleWorkspace['subjects'][number]['subjectKind']): number {
  return kind === 'character' ? 0 : kind === 'location' ? 1 : 2;
}

function deterministicUuid(namespace: string, value: string): string {
  const hex = createHash('sha256').update(`${namespace}:${value}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(
    17,
    20,
  )}-${hex.slice(20, 32)}`;
}
