import type {
  DeliveryBriefRelease,
  ProductionCreativeSource,
  StructuredScriptVersion,
  VisualBibleVersion,
  WorldStateSnapshot,
  ProjectVisualProfile,
  ProductionSceneDesign,
} from '@narrativeos/contracts';

type Script = StructuredScriptVersion;
type Look = VisualBibleVersion['looks'][number];
type Entity = WorldStateSnapshot['entities'][number];

export interface ProductionScript {
  readonly scenes: (Pick<
    Script['scenes'][number],
    | 'scriptSceneId'
    | 'version'
    | 'heading'
    | 'order'
    | 'entryText'
    | 'exitText'
    | 'summary'
    | 'productionNotes'
  > & {
    readonly objective?: string;
    readonly obstacle?: string;
    readonly turn?: string;
    readonly outcome?: string;
    readonly storyEntityIds?: readonly string[];
    readonly productionDesign?: ProductionSceneDesign;
  })[];
  readonly scriptBeats: Pick<
    Script['scriptBeats'][number],
    'scriptBeatId' | 'scriptSceneId' | 'order' | 'realizationSummary'
  >[];
  readonly actionBlocks: (Pick<
    Script['actionBlocks'][number],
    'scriptActionBlockId' | 'scriptBeatId' | 'order' | 'text'
  > & {
    readonly elementKind?: 'action' | 'performance';
    readonly audibility?: string;
    readonly characterIds?: readonly string[];
  })[];
  readonly dialogueLines: Pick<
    Script['dialogueLines'][number],
    | 'dialogueLineId'
    | 'scriptBeatId'
    | 'order'
    | 'communicatedPropositionIds'
    | 'speakerCharacterId'
    | 'deliveryIntent'
    | 'emotionalIntent'
    | 'text'
  >[];
}

export interface ProductionWorld {
  readonly entities: (Pick<
    Entity,
    'storyEntityId' | 'displayName' | 'description' | 'entityTypeId'
  > & { readonly narrativeProfile: unknown | null })[];
}

export interface ProductionVisuals {
  readonly projectProfile?: ProjectVisualProfile;
  readonly looks: Pick<
    Look,
    | 'storyEntityId'
    | 'visualLookVersionId'
    | 'designIntent'
    | 'kind'
    | 'label'
    | 'negativeConstraints'
    | 'silhouette'
  >[];
  readonly lookBindings: Pick<
    VisualBibleVersion['lookBindings'][number],
    'storyEntityId' | 'sceneRef' | 'visualLookVersionId' | 'lookBindingVersionId'
  >[];
  readonly styleBible: Pick<
    VisualBibleVersion['styleBible'],
    'compositionPrinciples' | 'lightingPrinciples' | 'negativeConstraints' | 'palette'
  >;
}

export type ProductionDelivery = Pick<
  DeliveryBriefRelease,
  'deliveryClassification' | 'deliverySpecification'
>;

export interface CreativeProductionContext {
  readonly source: ProductionCreativeSource;
  readonly script: ProductionScript;
  readonly world: ProductionWorld;
  readonly visuals: ProductionVisuals;
  readonly delivery: ProductionDelivery;
}

export interface CreativeProductionReader {
  read(projectId: string): Promise<CreativeProductionContext | null>;
}
