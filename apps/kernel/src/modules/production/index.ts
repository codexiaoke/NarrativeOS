import type { CreativeProductionReader } from './source/production-context';
import { randomUUID } from 'node:crypto';

import type { DeliveryClassificationVersion } from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { AgentRuntimePort } from '../../platform/agent-runtime/agent-runtime-port';
import type { ImageGenerationRuntimePort } from '../../platform/image-generation-runtime/image-generation-runtime-port';
import type { ScriptReleaseService } from '../narrative';
import type { StructuredScriptService, TemporalNarrativeGraphService } from '../narrative';
import type { ArtifactService } from '../artifact';
import type { DeliveryBriefService } from '../workspace-project';
import type { DirectingKnowledgeBindingService } from '../workspace-project';
import type { DirectingKnowledgeLibraryService } from '../library';
import { SceneDirectingAgentService } from './directing/agent/scene-directing-agent-service';
import { DirectingPlansService } from './directing/application/directing-plans-service';
import { ShotContractsService } from './storyboard/application/shot-contracts-service';
import { SceneShotAgentService } from './storyboard/agent/scene-shot-agent-service';
import { StoryboardPanelAgentService } from './storyboard/agent/storyboard-panel-agent-service';
import { StoryboardPanelsService } from './storyboard/application/storyboard-panels-service';
import { StoryboardReleaseService } from './storyboard/application/storyboard-release-service';
import type { ProjectScopeResolver } from './visual-development/application/ports';
import { VisualClassificationService } from './visual-development/application/visual-classification-service';
import { VisualBibleService } from './visual-development/application/visual-bible-service';
import { SceneMediaGenerationHandoffService } from './media-generation/application/scene-media-generation-handoff-service';
import { ScenePanelImageGenerationService } from './media-generation/application/scene-panel-image-generation-service';
import { AutonomousSceneCreationService } from './autonomous-creation/autonomous-scene-creation-service';

export { ProductionVisualError } from './visual-development/domain/visual-classification';
export { ProductionDirectingError } from './directing/domain/directing-plans';
export { ProductionShotError } from './storyboard/domain/shot-contracts';
export { ProductionStoryboardError } from './storyboard/domain/storyboard-panels';
export { ProductionMediaGenerationError } from './media-generation/domain/scene-media-generation-handoff';

export function createSceneMediaGenerationHandoffService(options: {
  readonly logger: Logger;
  readonly panels: StoryboardPanelsService;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: DeliveryClassificationVersion;
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly releases: StoryboardReleaseService;
  readonly shots: ShotContractsService;
}): SceneMediaGenerationHandoffService {
  return new SceneMediaGenerationHandoffService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    panels: options.panels,
    projectPolicy: options.projectPolicy,
    projectScopes: options.projectScopes,
    promptContext: {
      async getContext(projectId, scriptSceneId) {
        const context = await options.shots.getSceneShotAgentContext(projectId, scriptSceneId);
        return {
          source: context.directing,
          shotSequenceVersionId:
            context.currentShotWorkspace.currentSequence?.shotSequenceVersionId ?? null,
        };
      },
    },
    releases: options.releases,
    shots: options.shots,
  });
}

export type { SceneMediaGenerationHandoffService } from './media-generation/application/scene-media-generation-handoff-service';

export function createScenePanelImageGenerationService(options: {
  readonly artifacts: ArtifactService;
  readonly handoffs: SceneMediaGenerationHandoffService;
  readonly logger: Logger;
  readonly panels: StoryboardPanelsService;
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: ImageGenerationRuntimePort;
}): ScenePanelImageGenerationService {
  return new ScenePanelImageGenerationService({
    artifacts: options.artifacts,
    clock: { now: () => new Date().toISOString() },
    handoffs: options.handoffs,
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    panels: options.panels,
    projectScopes: options.projectScopes,
    runtime: options.runtime,
  });
}

export type { ScenePanelImageGenerationService } from './media-generation/application/scene-panel-image-generation-service';

export function createDirectingPlansService(options: {
  readonly creativeSource?: CreativeProductionReader | undefined;
  readonly deliveryBriefs: DeliveryBriefService;
  readonly directingBindings: DirectingKnowledgeBindingService;
  readonly directingKnowledge: DirectingKnowledgeLibraryService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly scriptReleases: ScriptReleaseService;
  readonly structuredScripts: StructuredScriptService;
  readonly visualBibles: VisualBibleService;
  readonly worldState: TemporalNarrativeGraphService;
}): DirectingPlansService {
  return new DirectingPlansService({
    creativeSource: options.creativeSource,
    clock: { now: () => new Date().toISOString() },
    deliveryBriefs: options.deliveryBriefs,
    directingBindings: options.directingBindings,
    directingKnowledge: options.directingKnowledge,
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    scriptReleases: options.scriptReleases,
    structuredScripts: options.structuredScripts,
    visualBibles: options.visualBibles,
    worldState: options.worldState,
  });
}

export type { DirectingPlansService } from './directing/application/directing-plans-service';

export function createSceneDirectingAgentService(options: {
  readonly directingPlans: DirectingPlansService;
  readonly logger: Logger;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: {
        readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
      };
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: AgentRuntimePort;
}): SceneDirectingAgentService {
  return new SceneDirectingAgentService(options);
}

export type { SceneDirectingAgentService } from './directing/agent/scene-directing-agent-service';

export function createShotContractsService(options: {
  readonly creativeSource?: CreativeProductionReader | undefined;
  readonly deliveryBriefs: DeliveryBriefService;
  readonly directingKnowledge: DirectingKnowledgeLibraryService;
  readonly directingPlans: DirectingPlansService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly visualBibles: VisualBibleService;
}): ShotContractsService {
  return new ShotContractsService({
    creativeSource: options.creativeSource,
    clock: { now: () => new Date().toISOString() },
    deliveryBriefs: options.deliveryBriefs,
    directingKnowledge: options.directingKnowledge,
    directingPlans: options.directingPlans,
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    visualBibles: options.visualBibles,
  });
}

export type { ShotContractsService } from './storyboard/application/shot-contracts-service';

export function createSceneShotAgentService(options: {
  readonly logger: Logger;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: {
        readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
      };
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: AgentRuntimePort;
  readonly shots: ShotContractsService;
}): SceneShotAgentService {
  return new SceneShotAgentService(options);
}

export type { SceneShotAgentService } from './storyboard/agent/scene-shot-agent-service';

export function createStoryboardPanelsService(options: {
  readonly artifacts: ArtifactService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly shots: ShotContractsService;
}): StoryboardPanelsService {
  return new StoryboardPanelsService({
    artifacts: options.artifacts,
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    shots: options.shots,
  });
}

export type { StoryboardPanelsService } from './storyboard/application/storyboard-panels-service';

export function createStoryboardPanelAgentService(options: {
  readonly logger: Logger;
  readonly panels: StoryboardPanelsService;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: {
        readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
      };
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: AgentRuntimePort;
}): StoryboardPanelAgentService {
  return new StoryboardPanelAgentService(options);
}

export type { StoryboardPanelAgentService } from './storyboard/agent/storyboard-panel-agent-service';

export function createAutonomousSceneCreationService(options: {
  readonly formalDirecting: DirectingPlansService;
  readonly formalShots: ShotContractsService;
  readonly directing: SceneDirectingAgentService;
  readonly logger: Logger;
  readonly panels: StoryboardPanelAgentService;
  readonly projectScopes: ProjectScopeResolver;
  readonly releases: StoryboardReleaseService;
  readonly shots: SceneShotAgentService;
}): AutonomousSceneCreationService {
  return new AutonomousSceneCreationService(options);
}

export type { AutonomousSceneCreationService } from './autonomous-creation/autonomous-scene-creation-service';

export function createStoryboardReleaseService(options: {
  readonly artifacts: ArtifactService;
  readonly logger: Logger;
  readonly panels: StoryboardPanelsService;
  readonly projectScopes: ProjectScopeResolver;
  readonly shots: ShotContractsService;
}): StoryboardReleaseService {
  return new StoryboardReleaseService({
    artifacts: options.artifacts,
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    panels: options.panels,
    projectScopes: options.projectScopes,
    shots: options.shots,
  });
}

export type { StoryboardReleaseService } from './storyboard/application/storyboard-release-service';

export function createVisualClassificationService(options: {
  readonly deliveryBriefs: DeliveryBriefService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly scriptReleases: ScriptReleaseService;
}): VisualClassificationService {
  return new VisualClassificationService({
    clock: { now: () => new Date().toISOString() },
    deliveryBriefs: options.deliveryBriefs,
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    scriptReleases: options.scriptReleases,
  });
}

export type { VisualClassificationService } from './visual-development/application/visual-classification-service';

export function createVisualBibleService(options: {
  readonly artifacts: ArtifactService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
  readonly scriptReleases: ScriptReleaseService;
  readonly structuredScripts: StructuredScriptService;
  readonly visualClassifications: VisualClassificationService;
  readonly worldState: TemporalNarrativeGraphService;
}): VisualBibleService {
  return new VisualBibleService({
    artifacts: options.artifacts,
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    scriptReleases: options.scriptReleases,
    structuredScripts: options.structuredScripts,
    visualClassifications: options.visualClassifications,
    worldState: options.worldState,
  });
}

export type { VisualBibleService } from './visual-development/application/visual-bible-service';
