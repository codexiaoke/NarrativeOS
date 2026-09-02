import { randomUUID } from 'node:crypto';

import type { Logger } from '@narrativeos/diagnostics';
import type {
  CreativeBriefAgentWorkspace,
  DeliveryClassificationVersion,
} from '@narrativeos/contracts';

import type { ArtifactService } from '../artifact';
import type { DeliveryBriefService } from '../workspace-project';
import type { ProjectScopeResolver } from './application/ports';
import { NarrativeCognitionService } from './application/narrative-cognition-service';
import { NarrativePlotService } from './application/narrative-plot-service';
import { NarrativeService } from './application/narrative-service';
import { StructuredScriptService } from './application/structured-script-service';
import { ScriptReleaseService } from './application/script-release-service';
import { TemporalNarrativeGraphService } from './application/temporal-graph-service';
import { SqliteNarrativeRepositoryFactory } from './infrastructure/sqlite-narrative-repository';
import type { AgentRuntimePort } from '../../platform/agent-runtime/agent-runtime-port';
import { StoryAgentService } from './agent/story-agent-service';
import { StoryStageAgentService } from './stage-agent/story-stage-agent-service';
import { StoryPlotStageAgentService } from './plot-stage-agent/story-plot-stage-agent-service';
import { StoryWorkflowService } from './workflow/story-workflow-service';
import { CurrentStoryStageAgentService } from './workflow/current-story-stage-agent-service';
import { StoryFinalizationService } from './finalization/story-finalization-service';
import { ScreenplayAgentService } from './screenplay-agent/screenplay-agent-service';
import { CreativeBriefAgentService } from './creative-brief-agent/creative-brief-agent-service';
import { CreativeBriefResearchService } from './creative-brief-research/creative-brief-research-service';
import { AutonomousStoryCreationService } from './autonomous-creation/autonomous-story-creation-service';
import type { ResearchRuntimePort } from '../../platform/research-runtime/research-runtime-port';
import { MainAgentStoryService } from './main-agent-story/main-agent-story-service';
import { MainAgentCharacterService } from './main-agent-character/main-agent-character-service';
import { MainAgentStorylineService } from './main-agent-storyline/main-agent-storyline-service';
import { MainAgentScreenplayService } from './main-agent-screenplay/main-agent-screenplay-service';

export { NarrativeError } from './domain/narrative';

export function createNarrativeService(options: {
  readonly artifacts: ArtifactService;
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): NarrativeService {
  return new NarrativeService({
    artifacts: options.artifacts,
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger: options.logger,
    projectScopes: options.projectScopes,
    repositories: new SqliteNarrativeRepositoryFactory(),
  });
}

export function createMainAgentStoryService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): MainAgentStoryService {
  return new MainAgentStoryService(options);
}

export function createMainAgentCharacterService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): MainAgentCharacterService {
  return new MainAgentCharacterService(options);
}

export function createMainAgentStorylineService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): MainAgentStorylineService {
  return new MainAgentStorylineService(options);
}

export function createMainAgentScreenplayService(options: {
  readonly logger: Logger;
  readonly plots: NarrativePlotService;
  readonly projectScopes: ProjectScopeResolver;
  readonly scripts: StructuredScriptService;
}): MainAgentScreenplayService {
  return new MainAgentScreenplayService(options);
}

export function createTemporalNarrativeGraphService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): TemporalNarrativeGraphService {
  return new TemporalNarrativeGraphService(options);
}

export function createNarrativeCognitionService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): NarrativeCognitionService {
  return new NarrativeCognitionService(options);
}

export function createNarrativePlotService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): NarrativePlotService {
  return new NarrativePlotService(options);
}

export function createStructuredScriptService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): StructuredScriptService {
  return new StructuredScriptService(options);
}

export function createScriptReleaseService(options: {
  readonly deliveryBriefs: DeliveryBriefService;
  readonly logger: Logger;
  readonly narrative: NarrativeService;
  readonly plots: NarrativePlotService;
  readonly projectScopes: ProjectScopeResolver;
  readonly structuredScripts: StructuredScriptService;
}): ScriptReleaseService {
  return new ScriptReleaseService(options);
}

export function createStoryAgentService(options: {
  readonly creativeBriefs: {
    getWorkspace(projectId: string): Promise<CreativeBriefAgentWorkspace>;
  };
  readonly logger: Logger;
  readonly narrative: NarrativeService;
  readonly plots: NarrativePlotService;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: {
        readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
      };
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: AgentRuntimePort;
  readonly worldState: TemporalNarrativeGraphService;
  readonly workflows: StoryWorkflowService;
}): StoryAgentService {
  return new StoryAgentService(options);
}

export function createCreativeBriefAgentService(options: {
  readonly logger: Logger;
  readonly narrative: NarrativeService;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: DeliveryClassificationVersion;
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly research: CreativeBriefResearchService;
  readonly runtime: AgentRuntimePort;
  readonly workflows: StoryWorkflowService;
}): CreativeBriefAgentService {
  return new CreativeBriefAgentService(options);
}

export function createCreativeBriefResearchService(options: {
  readonly logger: Logger;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: DeliveryClassificationVersion;
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: ResearchRuntimePort;
}): CreativeBriefResearchService {
  return new CreativeBriefResearchService(options);
}

export function createStoryStageAgentService(options: {
  readonly logger: Logger;
  readonly narrative: NarrativeService;
  readonly plots: NarrativePlotService;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: {
        readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
      };
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: AgentRuntimePort;
  readonly worldState: TemporalNarrativeGraphService;
  readonly workflows: StoryWorkflowService;
}): StoryStageAgentService {
  return new StoryStageAgentService(options);
}

export function createStoryPlotStageAgentService(options: {
  readonly logger: Logger;
  readonly narrative: NarrativeService;
  readonly plots: NarrativePlotService;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: DeliveryClassificationVersion;
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: AgentRuntimePort;
  readonly worldState: TemporalNarrativeGraphService;
  readonly workflows: StoryWorkflowService;
}): StoryPlotStageAgentService {
  return new StoryPlotStageAgentService(options);
}

export function createStoryWorkflowService(options: {
  readonly logger: Logger;
  readonly projectScopes: ProjectScopeResolver;
}): StoryWorkflowService {
  return new StoryWorkflowService(options);
}

export function createCurrentStoryStageAgentService(
  options: ConstructorParameters<typeof CurrentStoryStageAgentService>[0],
): CurrentStoryStageAgentService {
  return new CurrentStoryStageAgentService(options);
}

export function createAutonomousStoryCreationService(
  options: ConstructorParameters<typeof AutonomousStoryCreationService>[0],
): AutonomousStoryCreationService {
  return new AutonomousStoryCreationService(options);
}

export function createStoryFinalizationService(options: {
  readonly logger: Logger;
  readonly narrative: NarrativeService;
  readonly plots: NarrativePlotService;
  readonly projectScopes: ProjectScopeResolver;
  readonly workflows: StoryWorkflowService;
  readonly worldState: TemporalNarrativeGraphService;
}): StoryFinalizationService {
  return new StoryFinalizationService(options);
}

export function createScreenplayAgentService(options: {
  readonly finalization: StoryFinalizationService;
  readonly logger: Logger;
  readonly narrative: NarrativeService;
  readonly plots: NarrativePlotService;
  readonly projectPolicy: {
    openProject(projectId: string): Promise<{
      readonly deliveryClassification: {
        readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
      };
    }>;
  };
  readonly projectScopes: ProjectScopeResolver;
  readonly runtime: AgentRuntimePort;
  readonly scripts: StructuredScriptService;
  readonly worldState: TemporalNarrativeGraphService;
}): ScreenplayAgentService {
  return new ScreenplayAgentService(options);
}

export type {
  NarrativeClassificationSnapshotData,
  NarrativeService,
} from './application/narrative-service';
export type { TemporalNarrativeGraphService } from './application/temporal-graph-service';
export type { NarrativeCognitionService } from './application/narrative-cognition-service';
export type { NarrativePlotService } from './application/narrative-plot-service';
export type { StructuredScriptService } from './application/structured-script-service';
export type { ScriptReleaseService } from './application/script-release-service';
export type { StoryAgentService } from './agent/story-agent-service';
export type { StoryStageAgentService } from './stage-agent/story-stage-agent-service';
export type { StoryPlotStageAgentService } from './plot-stage-agent/story-plot-stage-agent-service';
export type { StoryWorkflowService } from './workflow/story-workflow-service';
export type { CurrentStoryStageAgentService } from './workflow/current-story-stage-agent-service';
export type { AutonomousStoryCreationService } from './autonomous-creation/autonomous-story-creation-service';
export type { StoryFinalizationService } from './finalization/story-finalization-service';
export type { ScreenplayAgentService } from './screenplay-agent/screenplay-agent-service';
export type { CreativeBriefAgentService } from './creative-brief-agent/creative-brief-agent-service';
export type { CreativeBriefResearchService } from './creative-brief-research/creative-brief-research-service';
