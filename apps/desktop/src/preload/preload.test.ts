import {
  PROJECT_GET_SETTINGS_CHANNEL,
  PROJECT_UPDATE_SETTINGS_CHANNEL,
} from '@narrativeos/contracts';
import {
  PROJECT_SET_CREATIVE_BRIEF_CHANNEL,
  projectCreativeBriefSchema,
} from '@narrativeos/contracts';
import {
  AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_DISCOVER_MODELS_CHANNEL,
  AI_PROVIDER_GET_CATALOG_CHANNEL,
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL,
  AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_TEST_CONNECTION_CHANNEL,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL,
  ARTIFACT_IMPORT_CHANNEL,
  ARTIFACT_LIST_CHANNEL,
  ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL,
  ARTIFACT_READ_MEDIA_PREVIEW_CHANNEL,
  ARTIFACT_RESTORE_CHANNEL,
  ARTIFACT_SELECT_FILE_CHANNEL,
  ARTIFACT_TRASH_CHANNEL,
  CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL,
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL,
  CREATIVE_DOCUMENT_CHANGES_CHANNEL,
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL,
  EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
  CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
  MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
  MEDIA_GENERATION_RETRY_JOB_CHANNEL,
  MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL,
  MEDIA_GENERATION_TEST_CONNECTION_CHANNEL,
  NARRATIVE_CREATE_STORY_ENTITY_CHANNEL,
  NARRATIVE_GET_ONTOLOGY_CHANNEL,
  NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL,
  NARRATIVE_GET_OVERVIEW_CHANNEL,
  NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL,
  NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL,
  NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL,
  NARRATIVE_GET_WORLD_STATE_CHANNEL,
  NARRATIVE_INITIALIZE_CHANNEL,
  NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL,
  NARRATIVE_SET_CLASSIFICATION_CHANNEL,
  NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
  NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL,
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL,
  NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL,
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL,
  PROTOCOL_VERSION,
  PROJECT_CREATE_CHANNEL,
  PROJECT_START_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL,
  PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL,
  PROJECT_GET_DELIVERY_BRIEFS_CHANNEL,
  PROJECT_LIST_CHANNEL,
  PROJECT_OPEN_CHANNEL,
  PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL,
  PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL,
  PRODUCTION_GET_VISUAL_BIBLE_CHANNEL,
  PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL,
  PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
  PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
  PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL,
  PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL,
  PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL,
  PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL,
  PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
  PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL,
  PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
  PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL,
  PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL,
  PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL,
  PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL,
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL,
  STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL,
  STORY_KNOWLEDGE_INITIALIZE_CHANNEL,
  type ArtifactRecord,
  type CreativeClassificationSnapshot,
  type DeliveryClassificationSelection,
  type DirectingKnowledgeBindingVersion,
  type NarrativeClassificationVersion,
  type NarrativeOntologySnapshot,
  type NarrativeOverview,
  type ProjectDetails,
  type ProjectSummary,
  type StoryFactMutationResult,
  type StoryKnowledgeChangeSetInput,
  type WorldStateSnapshot,
  type VisualClassificationVersion,
} from '@narrativeos/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DSH_RUNTIME_ANSWER_QUESTION_CHANNEL,
  DSH_RUNTIME_EVENT_CHANNEL,
  DSH_RUNTIME_LIST_MODELS_CHANNEL,
  DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL,
  DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL,
  DSH_RUNTIME_SELECT_MODEL_CHANNEL,
  DSH_RUNTIME_SEND_MESSAGE_CHANNEL,
  DSH_RUNTIME_START_SESSION_CHANNEL,
  DSH_RUNTIME_STATUS_CHANNEL,
} from '@narrativeos/runtime-contracts';

import type { NarrativeOSBridge } from './preload';

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
}));

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: {
    invoke: electron.invoke,
    on: electron.on,
    removeListener: electron.removeListener,
  },
}));

const requestId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
const idempotencyKey = 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef';
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};
const project: ProjectSummary = {
  createdAt: '2026-08-23T10:00:00.000Z',
  formatVersion: 1,
  name: '星海计划',
  projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
  status: 'active',
};
const directingKnowledgeBinding: DirectingKnowledgeBindingVersion = {
  bindingId: '8ca9b51b-e1ec-4b75-b493-88d918c12d34',
  bindingVersionId: '1a0bd96f-734e-49d0-a935-3f4f1f377b86',
  changeKind: 'initial',
  cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  createdAt: '2026-08-23T10:00:00.000Z',
  createdBy: 'user',
  directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
  parentBindingVersionId: null,
  projectId: project.projectId,
  reason: '锁定基础导演知识。',
  rolledBackToBindingVersionId: null,
  version: 1,
};
const projectDetails: ProjectDetails = {
  ...project,
  creationSource: 'blank',
  deliveryClassification: {
    ...deliveryClassification,
    createdAt: project.createdAt,
    createdBy: 'user',
    deliveryClassificationVersionId: '919eb22c-63d6-4dca-a86f-fb1543f80fc8',
    projectId: project.projectId,
    provenance: 'user-confirmed',
    reason: 'Initial project delivery classification.',
    reviewStatus: 'accepted',
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
};
const artifact: ArtifactRecord = {
  artifactId: '184893c1-81b6-4c46-8357-f4a1b70cfdca',
  byteSize: 9,
  displayName: 'reference.txt',
  importedAt: '2026-08-23T10:00:00.000Z',
  mediaType: 'text/plain',
  sha256: 'a'.repeat(64),
  state: 'active',
  storeId: `project:${project.projectId}`,
  trashedAt: null,
};
const narrativeOverview: NarrativeOverview = {
  currentStoryBaseline: {
    canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
    createdAt: '2026-08-23T10:00:00.000Z',
    mainBranchId: '2bfd24c9-7ef8-4865-9a25-41959c614077',
    mainRealityFrameId: '087312ae-50cb-4a91-b9a4-cfa6f60e15a4',
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: '5e513641-4cca-4e5b-baba-865908046714',
    storyDesignVersionId: '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d',
    version: 1,
  },
  currentStoryDesign: {
    completeStory: null,
    createdAt: '2026-08-23T10:00:00.000Z',
    createdBy: 'user',
    logline: '失忆的航海家寻找真相。',
    storyCore: null,
    themeDirection: null,
    storyDesignVersionId: '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d',
    title: '逆风之海',
    version: 1,
  },
  initializedAt: '2026-08-23T10:00:00.000Z',
  mode: 'original',
  narrativeProjectId: 'f14806ad-f17d-4384-ae18-312a6b537aa3',
  projectId: project.projectId,
  realizations: [],
  sourceCanons: [],
  sources: [],
  targetCanon: {
    canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
    kind: 'target',
    label: '目标正典',
  },
};
const narrativeOntology: NarrativeOntologySnapshot = {
  binding: {
    boundAt: '2026-08-23T10:00:00.000Z',
    boundBy: 'system',
    narrativeProjectId: narrativeOverview.narrativeProjectId,
    ontologyBindingVersionId: 'f42d6d71-b887-4e70-863d-52ded0cc023a',
    ontologyReleaseId: 'core:narrative:v1',
    projectId: project.projectId,
    reason: 'Initial Narrative ontology binding.',
    version: 1,
  },
  projectId: project.projectId,
  release: {
    contentHash: 'c'.repeat(64),
    fields: [],
    ontologyReleaseId: 'core:narrative:v1',
    packageId: 'core:narrative',
    publishedAt: '2026-08-23T00:00:00.000Z',
    relations: [],
    schemaVersion: 1,
    status: 'published',
    types: [],
    version: 1,
  },
  state: 'ready',
};
const creativeClassificationSnapshot: CreativeClassificationSnapshot = {
  composedAt: '2026-08-23T10:00:00.000Z',
  delivery: projectDetails.deliveryClassification,
  narrative: { scopes: [], state: 'not_initialized' },
  projectId: project.projectId,
  schemaVersion: 1,
  snapshotHash: 'b'.repeat(64),
  visual: { state: 'not_configured' },
  vocabularyRelease: {
    contentHash: 'a'.repeat(64),
    packageId: 'nos.core.creative',
    publishedAt: '2026-08-23T00:00:00.000Z',
    schemaVersion: 1,
    status: 'published',
    terms: [
      {
        aliases: ['动态漫'],
        broaderTermIds: [],
        canonicalKey: 'dynamic_comic',
        description: '动态漫画交付形态。',
        dimensionId: 'delivery.content_form',
        label: '动态漫画',
        ownerContext: 'workspace-project',
        replacementTermIds: [],
        status: 'published',
        termId: 'nos.delivery.form.dynamic_comic',
      },
    ],
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
};
const classificationVersion: NarrativeClassificationVersion = {
  canonKind: 'target',
  canonScopeId: narrativeOverview.targetCanon.canonScopeId,
  changeSet: {
    canonScopeId: narrativeOverview.targetCanon.canonScopeId,
    changeItems: [
      {
        dimensionId: 'narrative.story_era',
        newTermIds: ['nos.narrative.era.unspecified'],
        oldTermIds: [],
      },
    ],
    changeSetId: '30f4b2af-39f5-48fb-94a8-49cb50db0567',
    createdAt: '2026-08-23T10:10:00.000Z',
    newClassificationVersionId: '8f5d80e5-a2f5-47bd-930d-8dfa3d1a9766',
    oldClassificationVersionId: null,
    reason: '确认分类。',
  },
  createdAt: '2026-08-23T10:10:00.000Z',
  createdBy: 'user',
  impactAssessment: {
    changeSetId: '30f4b2af-39f5-48fb-94a8-49cb50db0567',
    createdAt: '2026-08-23T10:10:00.000Z',
    impactAssessmentId: '15f7b7d9-6fdf-4c49-96cc-8b79ea3ed8b0',
    items: [
      {
        area: 'story-design',
        reason: '需要复核。',
        requiresReview: true,
        severity: 'review',
      },
    ],
  },
  narrativeClassificationVersionId: '8f5d80e5-a2f5-47bd-930d-8dfa3d1a9766',
  narrativeProjectId: narrativeOverview.narrativeProjectId,
  provenance: 'user-confirmed',
  reason: '确认分类。',
  reviewStatus: 'accepted',
  selection: {
    primaryGenreTermId: null,
    secondaryGenreTermIds: [],
    settingTermIds: [],
    storyEraTermId: 'nos.narrative.era.unspecified',
    toneTermIds: [],
    worldModeTermId: 'nos.narrative.world.unspecified',
  },
  version: 1,
  vocabularyReleaseId: 'nos.core.creative:v1',
};
const visualTerm = {
  aliases: [],
  broaderTermIds: [],
  canonicalKey: 'unspecified',
  description: '未确定视觉媒介。',
  dimensionId: 'visual.medium',
  label: '未确定',
  ownerContext: 'production',
  replacementTermIds: [],
  status: 'published',
  termId: 'nos.visual.medium.unspecified',
} as const;
const visualVocabularyRelease = {
  contentHash: 'd'.repeat(64),
  packageId: 'nos.core.visual',
  publishedAt: '2026-08-24T00:00:00.000Z',
  schemaVersion: 1,
  status: 'published',
  terms: [visualTerm],
  version: 1,
  vocabularyReleaseId: 'nos.core.visual:v1',
} as const;
const visualClassificationVersion: VisualClassificationVersion = {
  changeSet: {
    changeItems: [
      {
        dimensionId: 'visual.medium',
        newTermIds: ['nos.visual.medium.unspecified'],
        oldTermIds: [],
      },
      {
        dimensionId: 'visual.realism_level',
        newTermIds: ['nos.visual.realism.unspecified'],
        oldTermIds: [],
      },
    ],
    changeSetId: '2d08dadc-0842-4e46-a5d6-173f28366167',
    createdAt: '2026-08-24T10:00:00.000Z',
    newVisualClassificationVersionId: 'fe24feaf-2e04-4d0f-b86b-34ae2aa66811',
    oldVisualClassificationVersionId: null,
    reason: '确认视觉分类。',
    visualClassificationId: '280b3b10-3b17-416b-a418-6a25cd6ccf09',
  },
  createdAt: '2026-08-24T10:00:00.000Z',
  createdBy: 'user',
  deliveryBriefReleaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
  deliveryBriefReleaseSequence: 1,
  dependencies: [
    {
      createdAt: '2026-08-24T10:00:00.000Z',
      dependencyKind: 'delivery_brief',
      releaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
      releaseSequence: 1,
      versionDependencyId: 'a6af225b-7371-4e0b-90bf-1f0f34acf498',
    },
    {
      createdAt: '2026-08-24T10:00:00.000Z',
      dependencyKind: 'script_release',
      releaseId: '80b2c62f-3625-4500-9300-7a05c7b29ee9',
      releaseSequence: 1,
      versionDependencyId: 'b2eedf06-df65-4f2e-b5da-067676e901c0',
    },
  ],
  impactAssessment: {
    changeSetId: '2d08dadc-0842-4e46-a5d6-173f28366167',
    createdAt: '2026-08-24T10:00:00.000Z',
    impactAssessmentId: 'fd8b34a6-d2e8-41e8-a5e2-e7048651c3f9',
    items: [
      {
        area: 'visual-bible',
        reason: '需要复核视觉圣经。',
        requiresReview: true,
        severity: 'review',
      },
    ],
    ruleVersion: 'nos.visual-classification.impact:v1',
  },
  projectId: project.projectId,
  provenance: 'user-confirmed',
  reason: '确认视觉分类。',
  reviewStatus: 'accepted',
  scriptReleaseId: '80b2c62f-3625-4500-9300-7a05c7b29ee9',
  scriptReleaseSequence: 1,
  selection: {
    motionStyleTermIds: [],
    paletteMoodTermIds: [],
    realismLevelTermId: 'nos.visual.realism.unspecified',
    renderTechniqueTermIds: [],
    styleFamilyTermIds: [],
    visualMediumTermId: 'nos.visual.medium.unspecified',
  },
  version: 1,
  visualClassificationId: '280b3b10-3b17-416b-a418-6a25cd6ccf09',
  visualClassificationVersionId: 'fe24feaf-2e04-4d0f-b86b-34ae2aa66811',
  vocabularyReleaseId: 'nos.core.visual:v1',
};

const graphMutation: StoryFactMutationResult = {
  baseline: {
    canonScopeId: narrativeOverview.targetCanon.canonScopeId,
    createdAt: '2026-08-23T10:11:00.000Z',
    factChangeSetId: '2af99398-bb70-4efe-9243-0966e45e3c1e',
    mainBranchId: narrativeOverview.currentStoryBaseline.mainBranchId,
    mainRealityFrameId: narrativeOverview.currentStoryBaseline.mainRealityFrameId,
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: narrativeOverview.currentStoryBaseline.storyBaselineId,
    storyBaselineId: 'ed315ae7-0ca1-4e8b-9c3e-8295d77a701c',
    storyDesignVersionId: narrativeOverview.currentStoryDesign.storyDesignVersionId,
    version: 2,
  },
  changeSet: {
    actor: 'user',
    createdAt: '2026-08-23T10:11:00.000Z',
    factChangeSetId: '2af99398-bb70-4efe-9243-0966e45e3c1e',
    fromStoryBaselineId: narrativeOverview.currentStoryBaseline.storyBaselineId,
    reason: '创建主角。',
    toStoryBaselineId: 'ed315ae7-0ca1-4e8b-9c3e-8295d77a701c',
  },
  changedAssertion: null,
  changedEntity: {
    aliases: [],
    canonScopeId: narrativeOverview.targetCanon.canonScopeId,
    createdAt: '2026-08-23T10:11:00.000Z',
    createdBy: 'user',
    description: '失忆的航海家。',
    displayName: '林舟',
    entityTypeId: 'nos.core.character',
    narrativeProfile: null,
    storyEntityId: '735a49c2-fd8a-4648-b73d-5ce119086d95',
    storyEntityVersionId: '631357c8-3a45-435a-8752-f49897d44021',
    version: 1,
  },
  changedEvent: null,
};
const worldState: WorldStateSnapshot = {
  assertions: [],
  baseline: graphMutation.baseline,
  conflicts: [],
  cursor: {
    branchId: graphMutation.baseline.mainBranchId,
    canonScopeId: graphMutation.baseline.canonScopeId,
    projectId: project.projectId,
    realityFrameId: graphMutation.baseline.mainRealityFrameId,
    reviewScope: 'accepted',
    storyBaselineId: graphMutation.baseline.storyBaselineId,
    worldOrdinal: 0,
  },
  entities: graphMutation.changedEntity === null ? [] : [graphMutation.changedEntity],
  events: [],
  inverseRelations: [],
};

let bridge: NarrativeOSBridge;

beforeEach(async () => {
  vi.resetModules();
  electron.exposeInMainWorld.mockReset();
  electron.invoke.mockReset();
  electron.on.mockReset();
  electron.removeListener.mockReset();
  await import('./preload');
  const exposed = electron.exposeInMainWorld.mock.calls[0]?.[1] as NarrativeOSBridge | undefined;

  if (exposed === undefined) {
    throw new Error('Preload bridge was not exposed.');
  }

  bridge = exposed;
});

describe('NarrativeOS preload project bridge', () => {
  it('validates document notifications and removes its subscription', () => {
    const listener = vi.fn();
    const remove = bridge.creativeDocuments.onChanged(listener);
    const handler = electron.on.mock.calls.at(-1)?.[1] as (
      event: unknown,
      payload: unknown,
    ) => void;
    handler({}, { type: 'creative-documents.committed', events: [] });
    handler({}, { type: 'creative-documents.resync', unexpected: true });
    expect(listener).not.toHaveBeenCalled();
    handler({}, { type: 'creative-documents.resync' });
    expect(listener).toHaveBeenCalledWith({ type: 'creative-documents.resync' });
    remove();
    expect(electron.removeListener).toHaveBeenCalledWith(
      CREATIVE_DOCUMENT_CHANGES_CHANNEL,
      handler,
    );
  });
  it('exposes validated project settings reads and updates', async () => {
    const project = projectDetails;
    electron.invoke.mockResolvedValueOnce(
      successResponse('project.getSettings', { project, revision: 0 }),
    );
    await expect(bridge.projects.getSettings(project.projectId)).resolves.toEqual({
      project,
      revision: 0,
    });
    expect(electron.invoke).toHaveBeenLastCalledWith(PROJECT_GET_SETTINGS_CHANNEL, {
      projectId: project.projectId,
    });
    const payload = {
      projectId: project.projectId,
      expectedRevision: 0,
      expectedCreativeBriefRevision: 0,
      expectedDeliveryClassificationVersionId:
        project.deliveryClassification.deliveryClassificationVersionId,
      idempotencyKey: 'ac27ffaf-fdc5-4098-94a3-fb2a28f6c679',
      patch: { name: '新名称' },
    };
    const result = { project: { ...project, name: '新名称' }, revision: 1, notice: '已有内容保留' };
    electron.invoke.mockResolvedValueOnce(successResponse('project.updateSettings', result));
    await expect(bridge.projects.updateSettings(payload)).resolves.toEqual(result);
    expect(electron.invoke).toHaveBeenLastCalledWith(PROJECT_UPDATE_SETTINGS_CHANNEL, payload);
  });

  it('saves the project creative brief and propagates version conflicts', async () => {
    const payload = {
      projectId: project.projectId,
      idempotencyKey: 'ac27ffaf-fdc5-4098-94a3-fb2a28f6c679',
      expectedRevision: 0,
      content: projectCreativeBriefSchema.parse({ genre: '悬疑', exclusions: '不使用失忆反转' }),
    };
    const result = { content: payload.content, revision: 1, updatedAt: '2026-09-05T00:00:00.000Z' };
    electron.invoke.mockResolvedValueOnce(successResponse('project.setCreativeBrief', result));
    await expect(bridge.projects.setCreativeBrief(payload)).resolves.toEqual(result);
    expect(electron.invoke).toHaveBeenCalledWith(PROJECT_SET_CREATIVE_BRIEF_CHANNEL, payload);
    electron.invoke.mockResolvedValueOnce({
      operation: 'project.setCreativeBrief',
      protocolVersion: PROTOCOL_VERSION,
      requestId: 'ac27ffaf-fdc5-4098-94a3-fb2a28f6c679',
      ok: false,
      error: {
        code: 'CONFLICT',
        message: '创作简报已修改',
        retryable: false,
        traceId: 'ac27ffaf-fdc5-4098-94a3-fb2a28f6c679',
      },
    });
    await expect(bridge.projects.setCreativeBrief(payload)).rejects.toThrow('CONFLICT');
  });

  it('exposes only typed autonomous scene production controls', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const runId = '7e759418-c208-4910-9544-46dbedda1498';
    const run = {
      activeStageId: 'directing' as const,
      authorization: 'user_scoped_auto_adopt' as const,
      blocked: null,
      childRunId: null,
      completedAt: null,
      completedStageIds: [],
      createdAt: '2026-09-01T00:00:00.000Z',
      failure: null,
      policy: 'auto_adopt_with_gates' as const,
      progress: { completed: 0, total: 3 as const },
      projectId: project.projectId,
      resumeCount: 0,
      runId,
      scriptSceneId,
      stageAttempt: 0,
      status: 'running' as const,
      target: 'storyboard_formal' as const,
      updatedAt: '2026-09-01T00:00:01.000Z',
      version: 2,
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL) {
        return successResponse('production.startAutonomousSceneCreation', run);
      }
      if (channel === PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL) {
        return successResponse('production.getAutonomousSceneCreation', run);
      }
      if (channel === PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL) {
        return successResponse('production.cancelAutonomousSceneCreation', {
          ...run,
          activeStageId: null,
          completedAt: '2026-09-01T00:00:02.000Z',
          status: 'cancelled',
          version: 3,
        });
      }
      throw new Error('Unexpected channel');
    });
    const startInput = {
      idempotencyKey,
      instruction: '一次完成当前场的导演、镜头和分镜板。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-director',
        providerId: 'loopback_openai' as const,
      },
      scriptSceneId,
      target: 'storyboard_formal' as const,
    };

    await expect(bridge.production.startAutonomousSceneCreation(startInput)).resolves.toEqual(run);
    await expect(
      bridge.production.getAutonomousSceneCreation({
        projectId: project.projectId,
        runId,
        scriptSceneId,
      }),
    ).resolves.toEqual(run);
    await expect(
      bridge.production.cancelAutonomousSceneCreation({
        idempotencyKey,
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({ runId, status: 'cancelled' });
    expect(electron.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      PRODUCTION_START_AUTONOMOUS_SCENE_CREATION_CHANNEL,
      PRODUCTION_GET_AUTONOMOUS_SCENE_CREATION_CHANNEL,
      PRODUCTION_CANCEL_AUTONOMOUS_SCENE_CREATION_CHANNEL,
    ]);
    electron.invoke.mockClear();
    await expect(
      bridge.production.startAutonomousSceneCreation({
        ...startInput,
        databasePath: '/private/project.sqlite',
      } as never),
    ).rejects.toThrow();
    expect(electron.invoke).not.toHaveBeenCalled();
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes typed storyboard image generation controls', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const runId = '7e759418-c208-4910-9544-46dbedda1498';
    const unitId = '92306edf-28cf-42d6-b30e-41c45899586c';
    const unit = {
      artifactId: null,
      boundPanelVersionId: null,
      boundTimingPlanVersionId: null,
      completedAt: null,
      executionRequestId: 'd3b0e589-c6a9-4425-89e4-23316618fed6',
      failure: null,
      originalPanelVersionId: 'e63f9f6e-e65c-4aed-882c-a872b7419487',
      promptHash: 'a'.repeat(64),
      status: 'running' as const,
      unitId,
      updatedAt: '2026-09-01T00:00:01.000Z',
    };
    const run = {
      activeUnitId: unitId,
      blocked: null,
      completedAt: null,
      createdAt: '2026-09-01T00:00:00.000Z',
      currentTimingPlanVersionId: '289058e1-c79e-4c9f-a430-f288c5ae5bea',
      failure: null,
      generationHandoffContentHash: 'b'.repeat(64),
      generationHandoffVersionId: 'e7f75ba4-6732-485a-95af-9e14cc388cbc',
      progress: { completed: 0, total: 1 },
      projectId: project.projectId,
      resumeCount: 0,
      runId,
      scriptSceneId,
      status: 'running' as const,
      units: [unit],
      updatedAt: '2026-09-01T00:00:01.000Z',
      version: 2,
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL) {
        return successResponse('production.startScenePanelImageGeneration', run);
      }
      if (channel === PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL) {
        return successResponse('production.getScenePanelImageGeneration', run);
      }
      if (channel === PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL) {
        return successResponse('production.retryScenePanelImageGeneration', run);
      }
      if (channel === PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL) {
        return successResponse('production.cancelScenePanelImageGeneration', {
          ...run,
          activeUnitId: null,
          completedAt: '2026-09-01T00:00:02.000Z',
          status: 'cancelled',
          units: [
            {
              ...unit,
              completedAt: '2026-09-01T00:00:02.000Z',
              status: 'cancelled',
            },
          ],
          version: 3,
        });
      }
      throw new Error('Unexpected channel');
    });
    const startInput = {
      generationHandoffContentHash: run.generationHandoffContentHash,
      generationHandoffVersionId: run.generationHandoffVersionId,
      idempotencyKey: 'a49d64e7-b00c-4f5d-b3c4-ac540b8faf0e',
      projectId: project.projectId,
      scriptSceneId,
    };

    await expect(bridge.production.startScenePanelImageGeneration(startInput)).resolves.toEqual(
      run,
    );
    await expect(
      bridge.production.getScenePanelImageGeneration({
        projectId: project.projectId,
        runId,
        scriptSceneId,
      }),
    ).resolves.toEqual(run);
    await expect(
      bridge.production.retryScenePanelImageGeneration({
        idempotencyKey: '744afed7-b711-472f-bb66-990acfab67ee',
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toEqual(run);
    await expect(
      bridge.production.cancelScenePanelImageGeneration({
        idempotencyKey: '856c4ae0-46fa-4bc8-8ae0-f101a5fa20ce',
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({ runId, status: 'cancelled' });
    expect(electron.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      PRODUCTION_START_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
      PRODUCTION_GET_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
      PRODUCTION_RETRY_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
      PRODUCTION_CANCEL_SCENE_PANEL_IMAGE_GENERATION_CHANNEL,
    ]);

    electron.invoke.mockClear();
    await expect(
      bridge.production.startScenePanelImageGeneration({
        ...startInput,
        databasePath: '/private/project.sqlite',
      } as never),
    ).rejects.toThrow();
    expect(electron.invoke).not.toHaveBeenCalled();
  });

  it('treats a missing autonomous scene production run as an untouched scene', async () => {
    electron.invoke.mockResolvedValue({
      error: {
        code: 'NOT_FOUND',
        message: 'Autonomous scene creation run was not found.',
        retryable: false,
        traceId: requestId,
      },
      ok: false,
      operation: 'production.getAutonomousSceneCreation',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });

    await expect(
      bridge.production.getAutonomousSceneCreation({
        projectId: project.projectId,
        runId: null,
        scriptSceneId: '892c18d4-6055-48c9-8b9c-30b8dad10852',
      }),
    ).resolves.toBeNull();
  });

  it('returns the latest autonomous run and treats an untouched project as empty', async () => {
    const run = {
      activeStageId: 'story_core',
      authorization: 'user_scoped_auto_adopt',
      blocked: null,
      childRunId: null,
      completedAt: null,
      completedStageIds: ['creative_brief'],
      createdAt: '2026-08-31T15:00:00.000Z',
      failure: null,
      policy: 'auto_adopt_with_gates',
      progress: { completed: 1, total: 8 },
      projectId: project.projectId,
      resumeCount: 0,
      runId: '55555555-5555-4555-8555-555555555555',
      stageAttempt: 0,
      status: 'running',
      target: 'story_handoff',
      updatedAt: '2026-08-31T15:01:00.000Z',
      version: 3,
    } as const;
    electron.invoke.mockResolvedValueOnce(
      successResponse('narrative.getAutonomousStoryCreation', run),
    );

    await expect(bridge.narrative.getAutonomousStoryCreation(project.projectId)).resolves.toEqual(
      run,
    );
    expect(electron.invoke).toHaveBeenCalledWith(NARRATIVE_GET_AUTONOMOUS_STORY_CREATION_CHANNEL, {
      projectId: project.projectId,
      runId: null,
    });

    electron.invoke.mockResolvedValueOnce({
      error: {
        code: 'NOT_FOUND',
        message: 'Autonomous story creation run was not found.',
        retryable: false,
        traceId: requestId,
      },
      ok: false,
      operation: 'narrative.getAutonomousStoryCreation',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
    await expect(
      bridge.narrative.getAutonomousStoryCreation(project.projectId),
    ).resolves.toBeNull();
  });

  it('exposes only typed Story Knowledge initialization, commit, and snapshot capabilities', async () => {
    const branchId = '2bfd24c9-7ef8-4865-9a25-41959c614077';
    const rootRevisionId = '5e513641-4cca-4e5b-baba-865908046714';
    const committedRevisionId = '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d';
    const nodeId = '087312ae-50cb-4a91-b9a4-cfa6f60e15a4';
    const nodeRevisionId = '919eb22c-63d6-4dca-a86f-fb1543f80fc8';
    const rootRevision = {
      branchId,
      createdAt: '2026-08-23T10:00:00.000Z',
      ontologyPackageId: 'nos.story-knowledge.core@1',
      parentRevisionId: null,
      projectId: project.projectId,
      revisionId: rootRevisionId,
      sequence: 1,
      status: 'draft',
    } as const;
    const changeSet: StoryKnowledgeChangeSetInput = {
      baseRevisionId: rootRevisionId,
      branchId,
      changeSetId: '8ca9b51b-e1ec-4b75-b493-88d918c12d34',
      editIntentId: '1a0bd96f-734e-49d0-a935-3f4f1f377b86',
      effects: [],
      events: [],
      evidence: [],
      facts: [],
      idempotencyKey,
      intent: '新增人物。',
      nodes: [
        {
          description: '守着旧房间的父亲。',
          displayName: '父亲',
          nodeId,
          nodeRevisionId,
          nodeTypeKey: 'nos.core.character',
        },
      ],
      origin: 'ai',
      projectId: project.projectId,
      reason: '建立人物。',
      relationships: [],
    };
    const committedRevision = {
      ...rootRevision,
      parentRevisionId: rootRevisionId,
      revisionId: committedRevisionId,
      sequence: 2,
    };
    const commitResult = {
      changeSetId: changeSet.changeSetId,
      changed: {
        effectIds: [],
        eventIds: [],
        evidenceIds: [],
        factIds: [],
        nodeIds: [nodeId],
        relationshipIds: [],
      },
      revision: committedRevision,
    };
    const snapshot = {
      events: [],
      facts: [],
      nodes: [
        {
          ...changeSet.nodes[0],
          createdRevisionId: committedRevisionId,
          version: 1,
        },
      ],
      relationships: [],
      revision: committedRevision,
      worldOrdinal: 10,
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === STORY_KNOWLEDGE_INITIALIZE_CHANNEL)
        return successResponse('storyKnowledge.initialize', {
          branchId,
          currentRevision: rootRevision,
        });
      if (channel === STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL)
        return successResponse('storyKnowledge.commitChangeSet', commitResult);
      if (channel === STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL)
        return successResponse('storyKnowledge.getSnapshot', snapshot);
      throw new Error('Unexpected channel');
    });

    await expect(bridge.storyKnowledge.initializeProject(project.projectId)).resolves.toEqual({
      branchId,
      currentRevision: rootRevision,
    });
    await expect(bridge.storyKnowledge.commitChangeSet(changeSet)).resolves.toEqual(commitResult);
    await expect(
      bridge.storyKnowledge.getSnapshot({
        branchId,
        projectId: project.projectId,
        worldOrdinal: 10,
      }),
    ).resolves.toEqual(snapshot);
    expect(electron.invoke).toHaveBeenNthCalledWith(1, STORY_KNOWLEDGE_INITIALIZE_CHANNEL, {
      projectId: project.projectId,
    });
    expect(electron.invoke).toHaveBeenNthCalledWith(
      2,
      STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL,
      changeSet,
    );
    expect(electron.invoke).toHaveBeenNthCalledWith(3, STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL, {
      branchId,
      projectId: project.projectId,
      worldOrdinal: 10,
    });
  });

  it('exposes only named Creative Brief Agent lifecycle capabilities', async () => {
    const workspace = {
      activeRun: null,
      candidateHistory: [],
      decisions: [],
      latestCandidate: null,
      messages: [],
      researchDossier: null,
      reviewReadiness: { state: 'none' },
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL)
        return successResponse('narrative.getCreativeBriefAgentWorkspace', workspace);
      if (channel === NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL)
        return successResponse('narrative.startCreativeBriefAgentRun', workspace);
      if (channel === NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL)
        return successResponse('narrative.cancelCreativeBriefAgentRun', workspace);
      if (channel === NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL)
        return successResponse('narrative.rejectCreativeBriefAgentCandidate', workspace);
      if (channel === NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL)
        return successResponse('narrative.adoptCreativeBriefAgentCandidate', { workspace });
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.narrative.getCreativeBriefAgentWorkspace(project.projectId),
    ).resolves.toEqual(workspace);
    expect(electron.invoke).toHaveBeenCalledWith(
      NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL,
      { projectId: project.projectId },
    );
    expect(typeof bridge.narrative.startCreativeBriefAgentRun).toBe('function');
    expect(typeof bridge.narrative.cancelCreativeBriefAgentRun).toBe('function');
    expect(typeof bridge.narrative.adoptCreativeBriefAgentCandidate).toBe('function');
    expect(typeof bridge.narrative.rejectCreativeBriefAgentCandidate).toBe('function');
    await expect(
      bridge.narrative.startCreativeBriefAgentRun({
        idempotencyKey,
        instruction: '分析设定。',
        projectId: project.projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-model',
          providerId: 'loopback_openai',
        },
      }),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.narrative.cancelCreativeBriefAgentRun({
        projectId: project.projectId,
        runId: requestId,
      }),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.narrative.rejectCreativeBriefAgentCandidate({
        candidateId: requestId,
        idempotencyKey,
        projectId: project.projectId,
      }),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.narrative.adoptCreativeBriefAgentCandidate({
        candidateId: requestId,
        idempotencyKey,
        projectId: project.projectId,
      }),
    ).resolves.toEqual({ workspace });
    expect('invoke' in bridge.narrative).toBe(false);
  });

  it('exposes one-way AI Provider credential capabilities without a secret read method', async () => {
    const secret = 'sk-private-test-value';
    const profile = {
      authentication: {
        credentialRef: 'nos.credential.ai-provider.deepseek.default',
        kind: 'api-key' as const,
      },
      baseUrl: 'https://api.deepseek.com',
      catalogProviderId: 'deepseek',
      displayName: 'DeepSeek',
      id: 'deepseek',
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [
        {
          contextWindow: 131_072,
          description: '快速模型',
          id: 'deepseek-chat',
          input: ['text' as const],
          maxOutputTokens: 8_192,
          name: 'DeepSeek Chat',
          reasoningEfforts: ['off' as const, 'high' as const],
        },
      ],
      protocol: 'dsh-catalog' as const,
      requestTimeoutMs: 120_000,
      source: 'dsh-catalog' as const,
    };
    const selection = {
      modelId: 'deepseek-chat',
      providerId: 'deepseek',
      reasoningEffort: 'high' as const,
    };
    const catalog = {
      presets: [
        {
          api: 'openai-completions',
          baseUrl: 'https://api.deepseek.com',
          catalogProviderId: 'deepseek',
          displayName: 'DeepSeek',
          models: profile.models,
          requiresApiKey: true,
        },
      ],
      profiles: [{ configured: true, profile, secureStorageAvailable: true }],
      revision: 2,
      selection,
      updatedAt: '2026-08-25T00:00:00.000Z',
    };
    const textModelSettings = {
      profiles: [profile],
      revision: 2,
      selection,
      updatedAt: '2026-08-25T00:00:00.000Z',
    };
    const credentialStatus = {
      configured: true,
      profileId: 'deepseek',
      secureStorageAvailable: true,
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === AI_PROVIDER_GET_CATALOG_CHANNEL) {
        return successResponse('aiProvider.getCatalog', catalog);
      }
      if (channel === AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL) {
        return successResponse('aiProvider.saveCredential', credentialStatus);
      }
      if (channel === AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL) {
        return successResponse('aiProvider.deleteCredential', {
          ...credentialStatus,
          configured: false,
        });
      }
      if (channel === AI_PROVIDER_DISCOVER_MODELS_CHANNEL) {
        return successResponse('aiProvider.discoverModels', {
          models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }],
          profileId: 'deepseek',
        });
      }
      if (channel === AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL) {
        return successResponse('aiProvider.getTextModelSettings', textModelSettings);
      }
      if (channel === AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL) {
        return successResponse('aiProvider.setTextModelSettings', textModelSettings);
      }
      if (channel === AI_PROVIDER_TEST_CONNECTION_CHANNEL) {
        return successResponse('aiProvider.testConnection', {
          checkedAt: '2026-08-25T00:00:00.000Z',
          endpoint: 'https://api.deepseek.com',
          profileId: 'deepseek',
          status: 'ready',
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(bridge.aiProviders.getCatalog()).resolves.toEqual(catalog);
    await expect(bridge.aiProviders.saveCredential('deepseek', secret)).resolves.toEqual(
      credentialStatus,
    );
    await expect(bridge.aiProviders.deleteCredential('deepseek')).resolves.toMatchObject({
      configured: false,
    });
    await expect(bridge.aiProviders.discoverModels({ profile })).resolves.toMatchObject({
      profileId: 'deepseek',
    });
    await expect(bridge.aiProviders.getTextModelSettings()).resolves.toEqual(textModelSettings);
    await expect(
      bridge.aiProviders.setTextModelSettings({
        configuration: { profiles: [profile], selection },
        expectedRevision: 1,
        idempotencyKey,
      }),
    ).resolves.toEqual(textModelSettings);
    await expect(bridge.aiProviders.testConnection('deepseek')).resolves.toMatchObject({
      profileId: 'deepseek',
      status: 'ready',
    });
    expect(electron.invoke).toHaveBeenCalledWith(AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL, {
      apiKey: secret,
      profileId: 'deepseek',
    });
    expect(Object.keys(bridge.aiProviders)).toEqual([
      'deleteCredential',
      'discoverModels',
      'getCatalog',
      'getTextModelSettings',
      'saveCredential',
      'setTextModelSettings',
      'testConnection',
    ]);
    expect(JSON.stringify(bridge.aiProviders)).not.toContain(secret);
  });

  it('exposes a validated local DSH bridge and filters malformed push events', async () => {
    const sessionId = 'story-test-1';
    const runId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === DSH_RUNTIME_STATUS_CHANNEL) {
        return {
          availability: 'ready',
          descriptor: {
            displayName: 'DeepSeek Harness',
            id: 'dsh',
            transport: 'headless-json-rpc',
          },
          detail: '本地 DSH Runtime 已就绪。',
        };
      }
      if (channel === DSH_RUNTIME_START_SESSION_CHANNEL) return { sessionId };
      if (channel === DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL) {
        return {
          sessions: [
            {
              blank: false,
              createdAt: 1,
              sessionId,
              title: '雨夜重逢',
              updatedAt: 2,
            },
          ],
        };
      }
      if (channel === DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL) {
        return {
          createdAt: 1,
          sessionId,
          title: '雨夜重逢',
          turns: [],
          updatedAt: 2,
        };
      }
      if (channel === DSH_RUNTIME_SEND_MESSAGE_CHANNEL) {
        return { messageId: 'message-1', runId };
      }
      if (channel === DSH_RUNTIME_ANSWER_QUESTION_CHANNEL) return undefined;
      if (channel === DSH_RUNTIME_LIST_MODELS_CHANNEL) {
        return {
          models: [
            {
              description: '速度优先',
              id: 'deepseek-v4-flash',
              name: 'DeepSeek V4 Flash',
              provider: 'deepseek-official',
              providerName: 'DeepSeek',
              reasoningEfforts: ['off', 'low', 'high', 'max'],
            },
          ],
          selection: {
            modelId: 'deepseek-v4-flash',
            provider: 'deepseek-official',
            reasoningEffort: 'high',
          },
        };
      }
      if (channel === DSH_RUNTIME_SELECT_MODEL_CHANNEL) {
        return {
          modelId: 'deepseek-v4-pro',
          provider: 'deepseek-official',
          reasoningEffort: 'max',
        };
      }
      throw new Error('Unexpected channel');
    });

    await expect(bridge.dsh.status()).resolves.toMatchObject({ availability: 'ready' });
    await expect(
      bridge.dsh.startSession({
        projectId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
        sessionId,
      }),
    ).resolves.toEqual({ sessionId });
    await expect(bridge.dsh.listStoredSessions()).resolves.toMatchObject({
      sessions: [{ sessionId, title: '雨夜重逢' }],
    });
    await expect(bridge.dsh.loadStoredSession({ sessionId })).resolves.toMatchObject({
      sessionId,
      title: '雨夜重逢',
    });
    await expect(
      bridge.dsh.sendMessage({ sessionId, text: '写一个雨夜重逢场景' }),
    ).resolves.toEqual({
      messageId: 'message-1',
      runId,
    });
    const answerInput = {
      sessionId,
      requestId: '492c5c73-b10c-4492-94b6-6b0b0b3704c6',
      answer: { answers: [{ id: 'ending', selected: ['克制和解'] }] },
    };
    await expect(bridge.dsh.answerQuestion(answerInput)).resolves.toBeUndefined();
    expect(electron.invoke).toHaveBeenCalledWith(DSH_RUNTIME_ANSWER_QUESTION_CHANNEL, answerInput);
    await expect(bridge.dsh.listModels({ sessionId })).resolves.toMatchObject({
      selection: { modelId: 'deepseek-v4-flash' },
    });
    await expect(
      bridge.dsh.selectModel({
        modelId: 'deepseek-v4-pro',
        provider: 'deepseek-official',
        reasoningEffort: 'max',
        sessionId,
      }),
    ).resolves.toMatchObject({ modelId: 'deepseek-v4-pro', reasoningEffort: 'max' });

    const listener = vi.fn();
    const remove = bridge.dsh.onEvent(listener);
    const handler = electron.on.mock.calls[0]?.[1] as
      ((event: unknown, payload: unknown) => void) | undefined;
    handler?.({}, { type: 'message.delta' });
    handler?.({}, { runId, sessionId, text: '开场', type: 'message.delta' });
    expect(listener).toHaveBeenCalledTimes(1);
    handler?.({}, { runId, sessionId, text: '部分正文', type: 'message.updated' });
    expect(listener).toHaveBeenCalledTimes(1);
    const snapshot = {
      runId,
      sessionId,
      messageId: runId,
      text: '部分正文',
      type: 'message.updated',
    };
    handler?.({}, snapshot);
    expect(listener).toHaveBeenLastCalledWith(snapshot);
    expect(listener).toHaveBeenCalledTimes(2);
    remove();
    expect(electron.removeListener).toHaveBeenCalledWith(DSH_RUNTIME_EVENT_CHANNEL, handler);
  });

  it('exposes a named, strictly validated directing-knowledge binding capability', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL) {
        return successResponse('project.bindDirectingKnowledgeRelease', directingKnowledgeBinding);
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.directingKnowledge.bind({
        cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
        directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
        expectedCurrentBindingVersionId: null,
        idempotencyKey,
        projectId: project.projectId,
        reason: '锁定基础导演知识。',
      }),
    ).resolves.toEqual(directingKnowledgeBinding);
    expect(electron.invoke).toHaveBeenCalledWith(PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL, {
      cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
      directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
      expectedCurrentBindingVersionId: null,
      idempotencyKey,
      projectId: project.projectId,
      reason: '锁定基础导演知识。',
    });
    expect('invoke' in bridge.directingKnowledge).toBe(false);
  });

  it('exposes fixed Production Visual Classification capabilities', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL) {
        return successResponse('production.getVisualClassification', {
          currentVersionId: visualClassificationVersion.visualClassificationVersionId,
          items: [visualClassificationVersion],
          projectId: project.projectId,
          state: 'ready',
          vocabularyRelease: visualVocabularyRelease,
        });
      }
      if (channel === PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL) {
        return successResponse('production.setVisualClassification', visualClassificationVersion);
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.production.getVisualClassification({
        projectId: project.projectId,
        visualClassificationVersionId: null,
      }),
    ).resolves.toMatchObject({ state: 'ready' });
    await expect(
      bridge.production.setVisualClassification({
        deliveryBriefReleaseId: visualClassificationVersion.deliveryBriefReleaseId,
        expectedCurrentVersionId: null,
        idempotencyKey,
        projectId: project.projectId,
        reason: '确认视觉分类。',
        scriptReleaseId: visualClassificationVersion.scriptReleaseId,
        selection: visualClassificationVersion.selection,
        vocabularyReleaseId: 'nos.core.visual:v1',
      }),
    ).resolves.toEqual(visualClassificationVersion);
    expect(electron.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL,
      PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL,
    ]);
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes only named Visual Bible capabilities and validates the workspace response', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_GET_VISUAL_BIBLE_CHANNEL) {
        return successResponse('production.getVisualBible', {
          currentReleaseId: null,
          currentVersionId: null,
          projectId: project.projectId,
          referenceArtifacts: [],
          releases: [],
          scenes: [],
          state: 'blocked',
          subjects: [],
          upstream: null,
          versions: [],
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.production.getVisualBible({
        projectId: project.projectId,
        visualBibleReleaseId: null,
        visualBibleVersionId: null,
      }),
    ).resolves.toMatchObject({ state: 'blocked', upstream: null });
    expect(electron.invoke).toHaveBeenCalledWith(PRODUCTION_GET_VISUAL_BIBLE_CHANNEL, {
      projectId: project.projectId,
      visualBibleReleaseId: null,
      visualBibleVersionId: null,
    });
    expect(typeof bridge.production.saveVisualBible).toBe('function');
    expect(typeof bridge.production.publishVisualBible).toBe('function');
    expect(typeof bridge.production.revokeVisualBible).toBe('function');
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes the media generation workspace through a named, validated channel', async () => {
    const workspace = {
      assets: [],
      bindings: [],
      connections: [],
      jobs: [],
      presets: [],
      projectId: project.projectId,
      promptTemplates: [],
    };
    electron.invoke.mockResolvedValue(successResponse('mediaGeneration.getWorkspace', workspace));

    await expect(bridge.mediaGeneration.getWorkspace(project.projectId)).resolves.toEqual(
      workspace,
    );
    expect(electron.invoke).toHaveBeenCalledWith(MEDIA_GENERATION_GET_WORKSPACE_CHANNEL, {
      projectId: project.projectId,
    });
    expect('invoke' in bridge.mediaGeneration).toBe(false);
  });

  it('retries a failed media generation task through a named channel', async () => {
    const job = {
      attempts: [],
      candidates: [],
      connectorType: 'comfyui' as const,
      contextSnapshot: {},
      createdAt: '2026-09-04T10:00:00.000Z',
      effectiveNegativePrompt: '',
      effectivePositivePrompt: '林晚秋雨夜回望',
      finishedAt: '2026-09-04T10:01:00.000Z',
      id: '91000000-0000-4000-8000-000000000002',
      parametersSnapshot: {},
      presetVersionId: '91000000-0000-4000-8000-000000000003',
      projectId: project.projectId,
      role: '人物动态镜头',
      status: 'failed' as const,
      targetId: '林晚秋',
      targetType: 'character' as const,
      updatedAt: '2026-09-04T10:01:00.000Z',
      workflowProfileVersionId: '91000000-0000-4000-8000-000000000004',
    };
    electron.invoke.mockResolvedValue(successResponse('mediaGeneration.retryJob', job));

    await expect(
      bridge.mediaGeneration.retryJob({ jobId: job.id, projectId: project.projectId }),
    ).resolves.toEqual(job);
    expect(electron.invoke).toHaveBeenCalledWith(MEDIA_GENERATION_RETRY_JOB_CHANNEL, {
      jobId: job.id,
      projectId: project.projectId,
    });
  });

  it('exposes named ComfyUI connection save and test capabilities', async () => {
    const connection = {
      baseUrl: 'http://192.168.1.100:8288',
      capabilitySnapshot: {},
      connectorType: 'comfyui' as const,
      createdAt: '2026-09-04T10:00:00.000Z',
      credentialConfigured: false,
      deploymentMode: 'local' as const,
      id: '9f7b914c-afc4-4fdc-8c6c-33c813a75ada',
      isDefault: true,
      lastCheckedAt: null,
      name: '局域网 ComfyUI',
      proxyUrl: 'http://127.0.0.1:8189',
      status: 'unverified' as const,
      updatedAt: '2026-09-04T10:00:00.000Z',
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL) {
        return successResponse('mediaGeneration.saveConnection', connection);
      }
      if (channel === MEDIA_GENERATION_TEST_CONNECTION_CHANNEL) {
        return successResponse('mediaGeneration.testConnection', {
          ...connection,
          lastCheckedAt: '2026-09-04T10:01:00.000Z',
          status: 'available',
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.mediaGeneration.saveConnection({
        baseUrl: 'http://192.168.1.100:8288/',
        deploymentMode: 'local',
        expectedUpdatedAt: null,
        isDefault: true,
        name: '局域网 ComfyUI',
        proxyUrl: 'http://127.0.0.1:8189/',
      }),
    ).resolves.toEqual(connection);
    await expect(
      bridge.mediaGeneration.testConnection({
        connectionId: connection.id,
        projectId: project.projectId,
      }),
    ).resolves.toMatchObject({ status: 'available' });
    expect(electron.invoke.mock.calls).toEqual([
      [
        MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL,
        {
          baseUrl: 'http://192.168.1.100:8288',
          deploymentMode: 'local',
          expectedUpdatedAt: null,
          isDefault: true,
          name: '局域网 ComfyUI',
          proxyUrl: 'http://127.0.0.1:8189',
        },
      ],
      [
        MEDIA_GENERATION_TEST_CONNECTION_CHANNEL,
        { connectionId: connection.id, projectId: project.projectId },
      ],
    ]);
  });

  it('exposes named workflow analysis and catalog capabilities', async () => {
    const analysis = {
      discoveredInputs: [],
      executable: false,
      findings: [
        {
          code: 'UI_FORMAT' as const,
          message: '这是普通界面工作流。',
          severity: 'blocking' as const,
        },
      ],
      format: 'ui' as const,
      modelFiles: [],
      nodeTypes: [],
      suggestedManifest: null,
    };
    const catalog = {
      candidates: [],
      dependencyReviews: [],
      isTruncated: false,
      profiles: [],
      projectId: project.projectId,
      validationReports: [],
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL) {
        return successResponse('execution.analyzeComfyUiWorkflow', analysis);
      }
      if (channel === EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL) {
        return successResponse('execution.getWorkflowCatalog', catalog);
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.execution.analyzeComfyUiWorkflow({
        displayName: '我的工作流',
        mediaKind: 'image',
        projectId: project.projectId,
        workflowArtifact: {
          artifactId: artifact.artifactId,
          expectedSha256: artifact.sha256,
        },
      }),
    ).resolves.toEqual(analysis);
    await expect(bridge.execution.getWorkflowCatalog(project.projectId)).resolves.toEqual(catalog);
    expect(electron.invoke.mock.calls[1]).toEqual([
      EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
      { limit: 200, projectId: project.projectId },
    ]);
  });

  it('exposes only named directing-plan capabilities', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL) {
        return successResponse('production.getDirectingWorkspace', {
          coveragePlanVersions: [],
          currentProfile: null,
          dramaticAnalysisVersions: [],
          freshness: {
            assessedAt: '2026-08-23T10:00:00.000Z',
            freshness: 'blocked',
            reasons: ['导演计划上游未就绪。'],
          },
          profileVersions: [],
          projectId: project.projectId,
          scenes: [],
          stagingPlanVersions: [],
          state: 'blocked',
          upstream: null,
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.production.getDirectingWorkspace({
        projectId: project.projectId,
        scriptSceneId: null,
      }),
    ).resolves.toMatchObject({ state: 'blocked', upstream: null });
    expect(electron.invoke).toHaveBeenCalledWith(PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL, {
      projectId: project.projectId,
      scriptSceneId: null,
    });
    expect(typeof bridge.production.createDirectingProfile).toBe('function');
    expect(typeof bridge.production.createSceneDramaticAnalysis).toBe('function');
    expect(typeof bridge.production.createStagingPlan).toBe('function');
    expect(typeof bridge.production.createCoveragePlan).toBe('function');
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes typed scene-directing agent lifecycle capabilities', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const candidateId = '8aa35352-f982-4dd8-acce-0e48f69229dd';
    const runId = '29506523-3b6f-4a32-b096-c9dc27a60fbe';
    const workspace = {
      activeRun: null,
      candidateHistory: [],
      latestCandidate: null,
      projectId: project.projectId,
      reviewReadiness: { state: 'none' as const },
      scene: null,
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      const operationByChannel = {
        [PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL]:
          'production.startSceneDirectingAgentRun',
        [PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL]:
          'production.getSceneDirectingAgentWorkspace',
        [PRODUCTION_CANCEL_SCENE_DIRECTING_AGENT_RUN_CHANNEL]:
          'production.cancelSceneDirectingAgentRun',
        [PRODUCTION_REJECT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL]:
          'production.rejectSceneDirectingAgentCandidate',
      } as const;
      if (channel === PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL) {
        return successResponse('production.listSceneDirectingAgentWorkspaces', {
          items: [workspace],
          projectId: project.projectId,
          truncated: false,
        });
      }
      const operation = operationByChannel[channel as keyof typeof operationByChannel];
      if (operation !== undefined) return successResponse(operation, workspace);
      if (channel === PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL) {
        return {
          error: {
            code: 'CONFLICT',
            message: '这个方案已经被处理过了。',
            retryable: false,
            traceId: requestId,
          },
          ok: false,
          operation: 'production.adoptSceneDirectingAgentCandidate',
          protocolVersion: PROTOCOL_VERSION,
          requestId,
        };
      }
      throw new Error('Unexpected channel');
    });
    const startInput = {
      idempotencyKey,
      instruction: '这一场我想拍得再克制一点，先别解释海上的船影。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-director',
        providerId: 'loopback_openai' as const,
      },
      scriptSceneId,
    };

    await expect(bridge.production.startSceneDirectingAgentRun(startInput)).resolves.toEqual(
      workspace,
    );
    await expect(
      bridge.production.getSceneDirectingAgentWorkspace(project.projectId, scriptSceneId),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.production.listSceneDirectingAgentWorkspaces(project.projectId),
    ).resolves.toEqual({
      items: [workspace],
      projectId: project.projectId,
      truncated: false,
    });
    await expect(
      bridge.production.cancelSceneDirectingAgentRun({ projectId: project.projectId, runId }),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.production.rejectSceneDirectingAgentCandidate({
        candidateId,
        idempotencyKey,
        projectId: project.projectId,
      }),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.production.adoptSceneDirectingAgentCandidate({
        candidateId,
        idempotencyKey,
        projectId: project.projectId,
      }),
    ).rejects.toThrow('CONFLICT: 这个方案已经被处理过了。');

    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_START_SCENE_DIRECTING_AGENT_RUN_CHANNEL,
      startInput,
    );
    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_GET_SCENE_DIRECTING_AGENT_WORKSPACE_CHANNEL,
      { projectId: project.projectId, scriptSceneId },
    );
    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_LIST_SCENE_DIRECTING_AGENT_WORKSPACES_CHANNEL,
      { limit: 50, projectId: project.projectId },
    );
    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_ADOPT_SCENE_DIRECTING_AGENT_CANDIDATE_CHANNEL,
      { candidateId, idempotencyKey, projectId: project.projectId },
    );
    expect('invoke' in bridge.production).toBe(false);
  });

  it('rejects malformed scene-directing input before it reaches IPC', async () => {
    await expect(
      bridge.production.startSceneDirectingAgentRun({
        idempotencyKey,
        instruction: '   ',
        projectId: project.projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-director',
          providerId: 'loopback_openai',
        },
        scriptSceneId: 'not-a-scene-id',
      }),
    ).rejects.toBeDefined();
    expect(electron.invoke).not.toHaveBeenCalled();
  });

  it('exposes typed scene-shot agent lifecycle capabilities', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const candidateId = '8aa35352-f982-4dd8-acce-0e48f69229dd';
    const runId = '29506523-3b6f-4a32-b096-c9dc27a60fbe';
    const workspace = {
      activeRun: null,
      candidateHistory: [],
      latestCandidate: null,
      projectId: project.projectId,
      reviewReadiness: { state: 'none' as const },
      scene: null,
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      const operationByChannel = {
        [PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL]: 'production.startSceneShotAgentRun',
        [PRODUCTION_GET_SCENE_SHOT_AGENT_WORKSPACE_CHANNEL]:
          'production.getSceneShotAgentWorkspace',
        [PRODUCTION_CANCEL_SCENE_SHOT_AGENT_RUN_CHANNEL]: 'production.cancelSceneShotAgentRun',
        [PRODUCTION_REJECT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL]:
          'production.rejectSceneShotAgentCandidate',
      } as const;
      if (channel === PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL) {
        return successResponse('production.listSceneShotAgentWorkspaces', {
          items: [workspace],
          projectId: project.projectId,
          truncated: false,
        });
      }
      const operation = operationByChannel[channel as keyof typeof operationByChannel];
      if (operation !== undefined) return successResponse(operation, workspace);
      if (channel === PRODUCTION_ADOPT_SCENE_SHOT_AGENT_CANDIDATE_CHANNEL) {
        return {
          error: {
            code: 'CONFLICT',
            message: '这版分镜已经被处理过了。',
            retryable: false,
            traceId: requestId,
          },
          ok: false,
          operation: 'production.adoptSceneShotAgentCandidate',
          protocolVersion: PROTOCOL_VERSION,
          requestId,
        };
      }
      throw new Error('Unexpected channel');
    });
    const startInput = {
      idempotencyKey,
      instruction: '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-shot-designer',
        providerId: 'loopback_openai' as const,
      },
      scriptSceneId,
    };
    expect(startInput.instruction).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);

    await expect(bridge.production.startSceneShotAgentRun(startInput)).resolves.toEqual(workspace);
    await expect(
      bridge.production.getSceneShotAgentWorkspace(project.projectId, scriptSceneId),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.production.listSceneShotAgentWorkspaces(project.projectId),
    ).resolves.toEqual({
      items: [workspace],
      projectId: project.projectId,
      truncated: false,
    });
    await expect(
      bridge.production.cancelSceneShotAgentRun({ projectId: project.projectId, runId }),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.production.rejectSceneShotAgentCandidate({
        candidateId,
        idempotencyKey,
        projectId: project.projectId,
      }),
    ).resolves.toEqual(workspace);
    await expect(
      bridge.production.adoptSceneShotAgentCandidate({
        candidateId,
        idempotencyKey,
        projectId: project.projectId,
      }),
    ).rejects.toThrow('CONFLICT: 这版分镜已经被处理过了。');

    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_START_SCENE_SHOT_AGENT_RUN_CHANNEL,
      startInput,
    );
    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_LIST_SCENE_SHOT_AGENT_WORKSPACES_CHANNEL,
      { limit: 50, projectId: project.projectId },
    );
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes storyboard-panel generation using ordinary creator language', async () => {
    const scriptSceneId = '892c18d4-6055-48c9-8b9c-30b8dad10852';
    const workspace = {
      activeRun: null,
      candidateHistory: [],
      latestCandidate: null,
      projectId: project.projectId,
      reviewReadiness: { state: 'none' as const },
      scene: null,
    };
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL) {
        return successResponse('production.startStoryboardPanelAgentRun', workspace);
      }
      if (channel === PRODUCTION_LIST_STORYBOARD_PANEL_AGENT_WORKSPACES_CHANNEL) {
        return successResponse('production.listStoryboardPanelAgentWorkspaces', {
          items: [workspace],
          projectId: project.projectId,
          truncated: false,
        });
      }
      throw new Error('Unexpected channel');
    });
    const startInput = {
      idempotencyKey,
      instruction: '第一场先别切太碎，开门和发现档案被动过，各留一张关键画面。',
      projectId: project.projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-panel-designer',
        providerId: 'loopback_openai' as const,
      },
      scriptSceneId,
    };
    expect(startInput.instruction).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);

    await expect(bridge.production.startStoryboardPanelAgentRun(startInput)).resolves.toEqual(
      workspace,
    );
    await expect(
      bridge.production.listStoryboardPanelAgentWorkspaces(project.projectId),
    ).resolves.toEqual({
      items: [workspace],
      projectId: project.projectId,
      truncated: false,
    });
    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_START_STORYBOARD_PANEL_AGENT_RUN_CHANNEL,
      startInput,
    );
  });

  it('exposes only named Shot contract capabilities', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL) {
        return successResponse('production.getShotWorkspace', {
          currentSequence: null,
          freshness: {
            assessedAt: '2026-08-23T10:00:00.000Z',
            issues: [
              {
                code: 'CONTRACT_INCOMPLETE',
                fieldPath: 'upstream',
                message: '请选择一个已发布场景。',
                severity: 'error',
              },
            ],
            readiness: 'blocked',
            ruleVersion: 'nos.shot-contract.validation:v1',
          },
          planVersions: [],
          projectId: project.projectId,
          sceneRef: null,
          sequenceVersions: [],
          state: 'empty',
          upstream: null,
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.production.getShotWorkspace({
        projectId: project.projectId,
        scriptSceneId: null,
      }),
    ).resolves.toMatchObject({ state: 'empty', upstream: null });
    expect(electron.invoke).toHaveBeenCalledWith(PRODUCTION_GET_SHOT_WORKSPACE_CHANNEL, {
      projectId: project.projectId,
      scriptSceneId: null,
    });
    expect(typeof bridge.production.createShotPlan).toBe('function');
    expect(typeof bridge.production.createShotSequence).toBe('function');
    expect(typeof bridge.production.reorderShotSequence).toBe('function');
    expect(typeof bridge.production.splitShot).toBe('function');
    expect(typeof bridge.production.mergeShots).toBe('function');
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes only named Storyboard draft and submission capabilities', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL) {
        return successResponse('production.getStoryboardWorkspace', {
          checkpoints: [],
          currentDraft: null,
          currentTimingPlan: null,
          draftSessions: [],
          issues: ['请先建立 current ready ShotSequence。'],
          panelVersions: [],
          projectId: project.projectId,
          scriptSceneRef: null,
          state: 'blocked',
          timingPlanVersions: [],
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.production.getStoryboardWorkspace({
        projectId: project.projectId,
        scriptSceneId: null,
      }),
    ).resolves.toMatchObject({ state: 'blocked', currentDraft: null });
    expect(electron.invoke).toHaveBeenCalledWith(PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL, {
      projectId: project.projectId,
      scriptSceneId: null,
    });
    expect(typeof bridge.production.createStoryboardDraft).toBe('function');
    expect(typeof bridge.production.saveStoryboardDraft).toBe('function');
    expect(typeof bridge.production.submitStoryboardDraft).toBe('function');
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes only named Storyboard continuity, Animatic and Release capabilities', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL) {
        return successResponse('production.getStoryboardReleaseWorkspace', {
          animaticTimelineVersions: [],
          continuityReports: [],
          currentAnimaticTimelineVersionId: null,
          currentContinuityReportVersionId: null,
          currentReleaseId: null,
          intentionalDeviations: [],
          issues: ['请选择一个已提交正式 Panel/Timing 的场景。'],
          projectId: project.projectId,
          releases: [],
          scriptSceneRef: null,
          state: 'blocked',
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.production.getStoryboardReleaseWorkspace({
        projectId: project.projectId,
        scriptSceneId: null,
        storyboardReleaseId: null,
      }),
    ).resolves.toMatchObject({ state: 'blocked', currentReleaseId: null });
    expect(electron.invoke).toHaveBeenCalledWith(
      PRODUCTION_GET_STORYBOARD_RELEASE_WORKSPACE_CHANNEL,
      {
        projectId: project.projectId,
        scriptSceneId: null,
        storyboardReleaseId: null,
      },
    );
    expect(typeof bridge.production.evaluateStoryboardContinuity).toBe('function');
    expect(typeof bridge.production.recordContinuityDeviation).toBe('function');
    expect(typeof bridge.production.createAnimaticTimeline).toBe('function');
    expect(typeof bridge.production.publishStoryboardRelease).toBe('function');
    expect(typeof bridge.production.revokeStoryboardRelease).toBe('function');
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes a schema-bound media generation readiness query', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL) {
        return successResponse('production.getSceneMediaGenerationHandoff', {
          currentHandoff: null,
          history: [],
          issues: ['请选择一场已经完成正式分镜的戏。'],
          projectId: project.projectId,
          scriptSceneRef: null,
          state: 'blocked',
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.production.getSceneMediaGenerationHandoff({
        projectId: project.projectId,
        scriptSceneId: null,
      }),
    ).resolves.toMatchObject({ state: 'blocked', currentHandoff: null });
    expect(electron.invoke).toHaveBeenCalledWith(PRODUCTION_GET_SCENE_MEDIA_HANDOFF_CHANNEL, {
      projectId: project.projectId,
      scriptSceneId: null,
    });
    expect('invoke' in bridge.production).toBe(false);
  });

  it('exposes fixed Delivery Brief and Script Release queries', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PROJECT_GET_DELIVERY_BRIEFS_CHANNEL) {
        return successResponse('project.getDeliveryBriefReleases', {
          currentReleaseId: null,
          items: [],
          projectId: project.projectId,
          state: 'empty',
        });
      }
      if (channel === NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL) {
        return successResponse('narrative.getScriptReleases', {
          currentReleaseId: null,
          impactAssessments: [],
          items: [],
          projectId: project.projectId,
          state: 'empty',
        });
      }
      if (channel === NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL) {
        return successResponse('narrative.getDialogueFlowSnapshot', {
          contentHash: 'a'.repeat(64),
          projectId: project.projectId,
          ruleVersion: 'nos.dialogue-flow:v1',
          scenes: [
            {
              continuationChains: [],
              dialogueInteractions: [],
              dialogueLines: [],
              orderedElements: [],
              performanceBeats: [],
              scriptSceneId: requestId,
            },
          ],
          scriptReleaseId: idempotencyKey,
          structuredScriptVersionId: requestId,
        });
      }
      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.projects.getDeliveryBriefs({
        deliveryBriefReleaseId: null,
        projectId: project.projectId,
      }),
    ).resolves.toMatchObject({ items: [], state: 'empty' });
    await expect(
      bridge.narrative.getScriptReleases({
        projectId: project.projectId,
        scriptReleaseId: null,
      }),
    ).resolves.toMatchObject({ impactAssessments: [], items: [], state: 'empty' });
    await expect(
      bridge.narrative.getDialogueFlow({
        projectId: project.projectId,
        scriptReleaseId: idempotencyKey,
        scriptSceneId: requestId,
      }),
    ).resolves.toMatchObject({ ruleVersion: 'nos.dialogue-flow:v1', scenes: [{}] });
    expect(electron.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      PROJECT_GET_DELIVERY_BRIEFS_CHANNEL,
      NARRATIVE_GET_SCRIPT_RELEASES_CHANNEL,
      NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL,
    ]);
  });

  it('exposes only fixed project capabilities and validates their responses', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PROJECT_CREATE_CHANNEL) {
        return successResponse('project.create', projectDetails);
      }

      if (channel === PROJECT_LIST_CHANNEL) {
        return successResponse('project.list', { items: [project] });
      }

      if (channel === PROJECT_OPEN_CHANNEL) {
        return successResponse('project.open', projectDetails);
      }

      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.projects.create({
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey,
        name: project.name,
      }),
    ).resolves.toEqual(projectDetails);
    await expect(bridge.projects.list()).resolves.toEqual([project]);
    await expect(bridge.projects.open(project.projectId)).resolves.toEqual(projectDetails);
    expect(electron.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      PROJECT_CREATE_CHANNEL,
      PROJECT_LIST_CHANNEL,
      PROJECT_OPEN_CHANNEL,
    ]);
    expect('invoke' in bridge).toBe(false);
  });

  it('exposes the autonomous project creation lifecycle without internal paths or run lookup work', async () => {
    const runId = '55555555-5555-4555-8555-555555555555';
    const run = {
      activeChild: null,
      activeStageId: 'story',
      authorization: 'user_scoped_auto_adopt',
      blocked: null,
      completedAt: null,
      completedStageIds: [],
      createdAt: '2026-09-01T01:00:00.000Z',
      failure: null,
      policy: 'auto_adopt_with_gates',
      progress: {
        episodes: { completed: 0, total: 0 },
        scenes: { completed: 0, total: 0 },
        stages: { completed: 0, total: 3 },
      },
      projectId: project.projectId,
      resumeCount: 0,
      runId,
      status: 'running',
      target: 'formal_storyboards',
      updatedAt: '2026-09-01T01:00:01.000Z',
      version: 2,
    } as const;
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PROJECT_START_AUTONOMOUS_CREATION_CHANNEL) {
        return successResponse('project.startAutonomousCreation', run);
      }
      if (channel === PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL) {
        return successResponse('project.getAutonomousCreation', run);
      }
      if (channel === PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL) {
        return successResponse('project.resumeAutonomousCreation', {
          ...run,
          resumeCount: 1,
          version: 3,
        });
      }
      if (channel === PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL) {
        return successResponse('project.cancelAutonomousCreation', {
          ...run,
          activeStageId: null,
          completedAt: '2026-09-01T01:00:02.000Z',
          status: 'cancelled',
          version: 4,
        });
      }
      throw new Error('Unexpected channel');
    });
    const provider = {
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'local-writer',
      providerId: 'loopback_openai' as const,
    };

    await expect(
      bridge.projects.startAutonomousCreation({
        idempotencyKey,
        instruction: '一条龙完成故事、逐集正式剧本和全部正式分镜。',
        projectId: project.projectId,
        provider,
        target: 'formal_storyboards',
      }),
    ).resolves.toEqual(run);
    await expect(
      bridge.projects.getAutonomousCreation({ projectId: project.projectId, runId: null }),
    ).resolves.toEqual(run);
    await expect(
      bridge.projects.resumeAutonomousCreation({
        idempotencyKey,
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({ resumeCount: 1, runId });
    await expect(
      bridge.projects.cancelAutonomousCreation({
        idempotencyKey,
        projectId: project.projectId,
        runId,
      }),
    ).resolves.toMatchObject({ runId, status: 'cancelled' });
    expect(electron.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      PROJECT_START_AUTONOMOUS_CREATION_CHANNEL,
      PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL,
      PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL,
      PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL,
    ]);
    expect(JSON.stringify(electron.invoke.mock.calls)).not.toContain('databasePath');
  });

  it('exposes fixed Artifact capabilities without paths', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === ARTIFACT_SELECT_FILE_CHANNEL) {
        return successResponse('artifact.selectFile', {
          grant: {
            byteSize: 9,
            displayName: artifact.displayName,
            expiresAt: '2026-08-23T10:05:00.000Z',
            grantId: '24dc5675-ab98-44a6-a3ed-f87823fe29e0',
          },
        });
      }
      if (channel === ARTIFACT_LIST_CHANNEL)
        return successResponse('artifact.list', { items: [artifact] });
      if (channel === ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL)
        return successResponse('artifact.readImagePreview', {
          bytes: new Uint8Array([137, 80, 78, 71]),
          mediaType: 'image/png',
          sha256: 'b'.repeat(64),
        });
      if (channel === ARTIFACT_READ_MEDIA_PREVIEW_CHANNEL)
        return successResponse('artifact.readMediaPreview', {
          bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
          mediaType: 'video/mp4',
          sha256: 'c'.repeat(64),
        });
      if (channel === ARTIFACT_IMPORT_CHANNEL) return successResponse('artifact.import', artifact);
      if (channel === ARTIFACT_TRASH_CHANNEL)
        return successResponse('artifact.trash', {
          ...artifact,
          state: 'trashed',
          trashedAt: '2026-08-23T10:03:00.000Z',
        });
      if (channel === ARTIFACT_RESTORE_CHANNEL)
        return successResponse('artifact.restore', artifact);
      throw new Error('Unexpected channel');
    });

    const grant = await bridge.artifacts.selectFile();
    expect(grant).not.toHaveProperty('sourcePath');
    await expect(bridge.artifacts.list(project.projectId)).resolves.toEqual([artifact]);
    await expect(
      bridge.artifacts.readImagePreview(project.projectId, artifact.artifactId),
    ).resolves.toMatchObject({ mediaType: 'image/png', sha256: 'b'.repeat(64) });
    await expect(
      bridge.artifacts.readMediaPreview(project.projectId, artifact.artifactId),
    ).resolves.toMatchObject({ mediaType: 'video/mp4', sha256: 'c'.repeat(64) });
    await expect(
      bridge.artifacts.import(project.projectId, grant?.grantId ?? '', idempotencyKey),
    ).resolves.toEqual(artifact);
    await expect(
      bridge.artifacts.trash(project.projectId, artifact.artifactId, idempotencyKey),
    ).resolves.toMatchObject({ state: 'trashed' });
    await expect(
      bridge.artifacts.restore(project.projectId, artifact.artifactId, idempotencyKey),
    ).resolves.toEqual(artifact);
    expect('invoke' in bridge.artifacts).toBe(false);
  });

  it('exposes fixed Narrative capabilities with strict pathless DTOs', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === NARRATIVE_GET_ONTOLOGY_CHANNEL)
        return successResponse('narrative.getOntology', narrativeOntology);
      if (channel === NARRATIVE_GET_OVERVIEW_CHANNEL)
        return successResponse('narrative.getOverview', narrativeOverview);
      if (channel === NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL)
        return successResponse('narrative.getStructuredScript', {
          items: [],
          projectId: project.projectId,
          state: 'empty',
        });
      if (channel === NARRATIVE_CREATE_STORY_ENTITY_CHANNEL)
        return successResponse('narrative.createStoryEntity', graphMutation);
      if (channel === NARRATIVE_GET_WORLD_STATE_CHANNEL)
        return successResponse('narrative.getWorldStateAt', worldState);
      if (channel === NARRATIVE_INITIALIZE_CHANNEL)
        return successResponse('narrative.initialize', narrativeOverview);
      if (channel === NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL)
        return successResponse('narrative.registerTargetRealization', narrativeOverview);
      if (channel === CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL)
        return successResponse(
          'creativeClassification.getSnapshot',
          creativeClassificationSnapshot,
        );
      if (channel === NARRATIVE_SET_CLASSIFICATION_CHANNEL)
        return successResponse('narrative.setClassification', classificationVersion);
      if (channel === NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL)
        return successResponse('narrative.getStoryStageAgentWorkspace', {
          activeRun: null,
          latestCandidate: null,
          stageId: 'world_building',
        });
      if (channel === NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL)
        return successResponse('narrative.getStoryPlotStageAgentWorkspace', {
          activeRun: null,
          latestCandidate: null,
          stageId: 'plot_structure',
        });
      if (channel === NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL)
        return successResponse('narrative.getStoryFinalizationWorkspace', {
          currentHandoff: null,
          currentReport: null,
          handoffIsCurrent: false,
          projectId: project.projectId,
          reportIsCurrent: false,
        });
      throw new Error('Unexpected channel');
    });

    await expect(bridge.narrative.getOntology(project.projectId)).resolves.toEqual(
      narrativeOntology,
    );
    await expect(bridge.narrative.getOverview(project.projectId)).resolves.toEqual(
      narrativeOverview,
    );
    await expect(
      bridge.narrative.getStructuredScript({
        narrativeRealizationId: null,
        projectId: project.projectId,
        structuredScriptVersionId: null,
      }),
    ).resolves.toEqual({ items: [], projectId: project.projectId, state: 'empty' });
    await expect(
      bridge.narrative.createStoryEntity({
        aliases: [],
        canonScopeId: narrativeOverview.targetCanon.canonScopeId,
        description: '失忆的航海家。',
        displayName: '林舟',
        entityTypeId: 'nos.core.character',
        expectedStoryBaselineId: narrativeOverview.currentStoryBaseline.storyBaselineId,
        idempotencyKey,
        projectId: project.projectId,
        reason: '创建主角。',
      }),
    ).resolves.toEqual(graphMutation);
    await expect(
      bridge.narrative.getWorldState({
        branchId: graphMutation.baseline.mainBranchId,
        canonScopeId: graphMutation.baseline.canonScopeId,
        entityIds: [],
        projectId: project.projectId,
        realityFrameId: graphMutation.baseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: graphMutation.baseline.storyBaselineId,
        worldOrdinal: 0,
      }),
    ).resolves.toEqual(worldState);
    await expect(
      bridge.narrative.initialize({
        idempotencyKey,
        logline: narrativeOverview.currentStoryDesign.logline,
        mode: 'original',
        projectId: project.projectId,
        title: narrativeOverview.currentStoryDesign.title,
      }),
    ).resolves.toEqual(narrativeOverview);
    await expect(bridge.creativeClassification.getSnapshot(project.projectId)).resolves.toEqual(
      creativeClassificationSnapshot,
    );
    await expect(
      bridge.narrative.setClassification({
        canonScopeId: narrativeOverview.targetCanon.canonScopeId,
        expectedCurrentVersionId: null,
        idempotencyKey,
        projectId: project.projectId,
        reason: '确认分类。',
        selection: classificationVersion.selection,
        vocabularyReleaseId: 'nos.core.creative:v1',
      }),
    ).resolves.toEqual(classificationVersion);
    await expect(
      bridge.narrative.registerTargetRealization({
        artifactId: artifact.artifactId,
        idempotencyKey,
        projectId: project.projectId,
        realizationType: 'screenplay',
        title: '剧本第一稿',
      }),
    ).resolves.toEqual(narrativeOverview);
    await expect(
      bridge.narrative.getStoryStageAgentWorkspace(project.projectId, 'world_building'),
    ).resolves.toEqual({
      activeRun: null,
      candidateHistory: [],
      decisions: [],
      latestCandidate: null,
      messages: [],
      reviewReadiness: { state: 'none' },
      stageId: 'world_building',
    });
    await expect(
      bridge.narrative.getStoryPlotStageAgentWorkspace(project.projectId, 'plot_structure'),
    ).resolves.toEqual({
      activeRun: null,
      candidateHistory: [],
      decisions: [],
      latestCandidate: null,
      messages: [],
      reviewReadiness: { state: 'none' },
      stageId: 'plot_structure',
    });
    await expect(
      bridge.narrative.getStoryFinalizationWorkspace(project.projectId),
    ).resolves.toMatchObject({
      currentHandoff: null,
      currentReport: null,
      projectId: project.projectId,
    });
    expect(JSON.stringify(bridge)).not.toContain('sourcePath');
    expect('invoke' in bridge.narrative).toBe(false);
  });

  it('exposes the current versioned story document through a narrow bridge', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel !== CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL) {
        throw new Error('Unexpected channel');
      }
      return successResponse('creativeDocument.getSeriesContext', {
        characterRelationships: null,
        characters: null,
        project: {
          aspectRatio: deliveryClassification.aspectRatio,
          contentFormTermId: deliveryClassification.contentFormTermId,
          language: deliveryClassification.language,
          name: project.name,
          projectId: project.projectId,
          quality: deliveryClassification.quality,
          structure: deliveryClassification.structure,
        },
        screenplayQuality: {
          coverage: { completedEpisodes: 0, targetEpisodes: 24 },
          episodeReports: [],
          findingCounts: { P0: 0, P1: 0, P2: 0 },
          findings: [],
          ledgers: [],
          status: 'empty',
        },
        screenplayVersions: [],
        screenplays: [],
        story: null,
        storylines: [],
      });
    });

    await expect(bridge.creativeDocuments.getSeriesContext(project.projectId)).resolves.toEqual({
      characterRelationships: null,
      characters: null,
      project: {
        aspectRatio: deliveryClassification.aspectRatio,
        contentFormTermId: deliveryClassification.contentFormTermId,
        language: deliveryClassification.language,
        name: project.name,
        projectId: project.projectId,
        quality: deliveryClassification.quality,
        structure: deliveryClassification.structure,
      },
      screenplayQuality: {
        coverage: { completedEpisodes: 0, targetEpisodes: 24 },
        episodeReports: [],
        findingCounts: { P0: 0, P1: 0, P2: 0 },
        findings: [],
        ledgers: [],
        status: 'empty',
      },
      screenplayVersions: [],
      screenplays: [],
      story: null,
      storylines: [],
    });
    expect(electron.invoke).toHaveBeenCalledWith(CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL, {
      projectId: project.projectId,
    });
    expect('invoke' in bridge.creativeDocuments).toBe(false);
  });

  it('rejects invalid renderer input before it reaches IPC', async () => {
    await expect(
      bridge.projects.create({
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey,
        name: '   ',
      }),
    ).rejects.toBeDefined();
    await expect(bridge.projects.open('../../escape')).rejects.toBeDefined();
    expect(electron.invoke).not.toHaveBeenCalled();
  });

  it('maps a safe protocol failure to a renderer error', async () => {
    electron.invoke.mockResolvedValue({
      error: {
        code: 'NOT_FOUND',
        message: 'Project was not found.',
        retryable: false,
        traceId: requestId,
      },
      ok: false,
      operation: 'project.open',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });

    await expect(bridge.projects.open(project.projectId)).rejects.toThrow(
      'NOT_FOUND: Project was not found.',
    );
  });
});

function successResponse(operation: string, result: unknown): unknown {
  return {
    ok: true,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    result,
  };
}
