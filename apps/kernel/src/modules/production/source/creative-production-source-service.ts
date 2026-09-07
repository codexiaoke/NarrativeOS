import { createHash } from 'node:crypto';
import {
  characterDocumentContentSchema,
  characterVisualDocumentContentSchema,
  episodeScreenplayCreativeDocumentSchema,
  episodeStorylineDocumentContentSchema,
  productionCreativeSourceSchema,
  productionDesignDocumentSchema,
  productionSceneDesignSchema,
  type ProjectDetails,
} from '@narrativeos/contracts';
import type { CreativeDocumentService } from '../../creative-document/application/creative-document-service';
import { CreativeDocumentError } from '../../creative-document/domain/creative-document';
import { automaticDeliverySpecification } from '../../workspace-project/domain/automatic-delivery-specification';
import type { DeliveryBriefReader } from '../directing/application/ports';
import type {
  CreativeProductionContext,
  CreativeProductionReader,
  ProductionScript,
  ProductionVisuals,
  ProductionWorld,
} from './production-context';

/** Compiles current formal content in memory. No parallel screenplay, world or release is saved. */
export class CreativeProductionSourceService implements CreativeProductionReader {
  public constructor(
    private readonly options: {
      readonly documents: Pick<CreativeDocumentService, 'listCurrentByType'>;
      readonly projects: { openProject(projectId: string): Promise<ProjectDetails> };
      readonly deliveries?: DeliveryBriefReader;
    },
  ) {}

  public async read(projectId: string): Promise<CreativeProductionContext | null> {
    const [
      project,
      screenplays,
      designs,
      stories,
      visualDocuments,
      storylines,
      relationships,
      deliveries,
      productionDocuments,
    ] = await Promise.all([
      this.options.projects.openProject(projectId),
      this.options.documents.listCurrentByType(projectId, 'episode_screenplay'),
      this.options.documents.listCurrentByType(projectId, 'character_design'),
      this.options.documents.listCurrentByType(projectId, 'story_design'),
      this.options.documents.listCurrentByType(projectId, 'character_visual'),
      this.options.documents.listCurrentByType(projectId, 'episode_storyline'),
      this.options.documents.listCurrentByType(projectId, 'character_relationships'),
      this.options.deliveries?.get({ projectId, deliveryBriefReleaseId: null }),
      this.options.documents.listCurrentByType(projectId, 'production_design'),
    ]);
    if (screenplays.length === 0) return null;
    const design = designs.find((document) => document.documentKey === 'main');
    const story = stories.find((document) => document.documentKey === 'main');
    if (!design || !story)
      throw new CreativeDocumentError(
        'DEPENDENCY_ERROR',
        '正式剧本的故事或人物来源缺失，请先恢复正式内容。',
      );
    const allDocuments = [
      ...screenplays,
      design,
      story,
      ...storylines,
      ...relationships,
      ...visualDocuments,
      ...productionDocuments,
    ];
    const heads = new Map(allDocuments.map((document) => [document.documentId, document]));
    const checked = new Set<string>();
    const labels: Record<string, string> = {
      story_design: '正式故事',
      character_design: '人物资料',
      character_relationships: '人物关系',
      episode_storyline: '正式故事线',
      episode_screenplay: '正式剧本',
      character_visual: '人物视觉设定',
    };
    const checkSources = (document: (typeof allDocuments)[number]): void => {
      if (checked.has(document.documentId)) return;
      checked.add(document.documentId);
      for (const dependency of document.current.dependencies) {
        const target = heads.get(dependency.targetDocumentId);
        if (!target || target.current.versionId !== dependency.targetVersionId)
          throw new CreativeDocumentError(
            'DEPENDENCY_ERROR',
            `${labels[document.documentType] ?? document.documentType}（${document.documentKey}）的来源已经变化，请先核对并保存相应修订再设计分镜。`,
          );
        // A screenplay rebound to a current storyline must not conceal that storyline's
        // stale story/cast inputs. Follow only dependencies actually used by production.
        checkSources(target);
      }
    };
    for (const document of [...screenplays, ...visualDocuments]) checkSources(document);
    const characters = characterDocumentContentSchema.parse(design.current.content).characters;
    const visualDocument = visualDocuments.find((document) => document.documentKey === 'main');
    const visualContent =
      visualDocument === undefined
        ? undefined
        : characterVisualDocumentContentSchema.parse(visualDocument.current.content);
    const productionDocument = productionDocuments.find((item) => item.documentKey === 'main');
    const productionDesign =
      productionDocument === undefined
        ? undefined
        : productionDesignDocumentSchema.parse(productionDocument);
    const episodes = screenplays
      .map((document) => episodeScreenplayCreativeDocumentSchema.parse(document))
      .sort(
        (left, right) => left.current.content.episodeNumber - right.current.content.episodeNumber,
      );
    const events = storylines.map((document) =>
      episodeStorylineDocumentContentSchema.parse(document.current.content),
    );
    const characterIds = new Map(
      characters.map((character) => [
        character.characterKey,
        sourceUuid(`${projectId}:character:${character.characterKey}`),
      ]),
    );
    const world: ProductionWorld = {
      entities: characters.map((character) => ({
        storyEntityId: characterIds.get(character.characterKey)!,
        displayName: character.name,
        description: character.description,
        entityTypeId: 'nos.core.character',
        // Future episode knowledge, secrets and final arc outcomes are deliberately not
        // promoted into current scene facts. The screenplay supplies the dramatic state.
        narrativeProfile: {
          appearance: character.appearance,
          speechStyle: character.speechStyle,
          prohibitedBehaviors: character.prohibitedBehaviors,
        },
      })),
    };
    const visuals: ProductionVisuals = {
      ...(visualContent === undefined ? {} : { projectProfile: visualContent.projectProfile }),
      looks: characters.map((character) => {
        const visual = visualContent?.characters.find(
          (item) => item.characterKey === character.characterKey,
        );
        const identity = visual?.identity ?? character.appearance;
        const look = visual?.look ?? character.appearance;
        return {
          storyEntityId: characterIds.get(character.characterKey)!,
          visualLookVersionId: sourceUuid(
            `${projectId}:look:${character.characterKey}:${sourceHash({ identity, look })}`,
          ),
          kind: 'character' as const,
          label: visual?.look.label ?? `${character.name}的正式外观`,
          designIntent:
            visual === undefined
              ? `${character.appearance.everydayStyle}；${character.appearance.hairAndMakeup}`
              : `${visual.look.wardrobe.join('；')}；${visual.look.hair}；${visual.look.condition}`,
          negativeConstraints: visual?.identity.immutableConstraints ?? [],
          silhouette:
            visual?.identity.bodyProportions ??
            character.appearance.stablePhysicalTraits.join('；'),
        };
      }),
      lookBindings: [],
      styleBible: {
        compositionPrinciples: [],
        lightingPrinciples: [],
        negativeConstraints: [],
        palette: [],
      },
    };
    const script: ProductionScript = {
      scenes: [],
      scriptBeats: [],
      actionBlocks: [],
      dialogueLines: [],
    };
    const sceneSources: CreativeProductionContext['source']['scenes'] = [];
    for (const document of episodes) {
      const episode = document.current.content;
      for (const [sceneIndex, scene] of episode.scenes.entries()) {
        const scriptSceneId = sourceUuid(
          `${projectId}:episode:${episode.episodeNumber}:scene:${scene.sceneKey}`,
        );
        const participants = new Set(
          events
            .find((item) => item.episodeNumber === episode.episodeNumber)
            ?.events.filter((event) => scene.storylineEventKeys.includes(event.eventKey))
            .flatMap((event) =>
              event.participants.map((participant) => participant.characterKey),
            ) ?? [],
        );
        for (const element of scene.elements) {
          if (element.kind === 'dialogue') participants.add(element.characterKey);
          else if (element.kind === 'performance')
            element.characterKeys.forEach((key) => participants.add(key));
        }
        const subjectIds = [...participants].map((key) => {
          const id = characterIds.get(key);
          if (!id)
            throw new CreativeDocumentError(
              'DEPENDENCY_ERROR',
              `场景 ${scene.heading} 引用了不存在的正式人物 ${key}。`,
            );
          return id;
        });
        const locationDesign = productionDesign?.current.content.locations.find(
          (item) => item.locationName === scene.location,
        );
        const savedState = productionDesign?.current.content.sceneStates.find(
          (item) =>
            item.episodeNumber === episode.episodeNumber && item.sceneKey === scene.sceneKey,
        );
        const stateFreshness =
          savedState === undefined
            ? 'missing'
            : savedState.sourceDocumentId === document.documentId &&
                savedState.sourceSceneFingerprint === sourceHash(scene)
              ? 'current'
              : 'stale';
        const sceneState = stateFreshness === 'current' ? savedState : undefined;
        const propDesigns = (productionDesign?.current.content.props ?? []).filter((prop) =>
          sceneState?.propStates.some((state) => state.propName === prop.propName),
        );
        const sceneDesign =
          productionDesign === undefined
            ? undefined
            : productionSceneDesignSchema.parse({
                sourceDocumentId: productionDesign.documentId,
                sourceVersionId: productionDesign.current.versionId,
                location: locationDesign ?? null,
                props: propDesigns,
                sceneState: sceneState ?? null,
                stateFreshness,
                unresolvedFacts: [
                  ...(locationDesign === undefined
                    ? ['该地点尚未建立独立制作设计。']
                    : locationDesign.unresolvedFacts),
                  ...(stateFreshness === 'stale'
                    ? ['本场临时状态的剧本来源已变，旧状态未用于制作，请重新核对保存。']
                    : stateFreshness === 'missing'
                      ? ['该场尚无独立灯光、天气、装造及道具状态设计。']
                      : []),
                  ...(sceneState?.unresolvedFacts ?? []),
                  ...propDesigns.flatMap((prop) => prop.unresolvedFacts),
                ],
              });
        const locationId = sourceUuid(`${projectId}:location:${scene.location}`);
        if (!world.entities.some((entity) => entity.storyEntityId === locationId)) {
          world.entities.push({
            storyEntityId: locationId,
            displayName: scene.location,
            description:
              locationDesign?.description ??
              `${scene.interiorExterior}；${scene.location}。具体布局由场面调度设计，不能当作已确认场景参考。`,
            entityTypeId: 'nos.core.location',
            narrativeProfile: null,
          });
          visuals.looks.push({
            storyEntityId: locationId,
            visualLookVersionId: sourceUuid(
              locationDesign === undefined
                ? `${locationId}:text-location:v1`
                : `${locationId}:${sourceHash(locationDesign)}`,
            ),
            kind: 'location',
            label: scene.location,
            designIntent:
              locationDesign === undefined
                ? scene.location
                : `${locationDesign.architecture}；材质：${locationDesign.materials.join('、')}；色彩：${locationDesign.palette.join('、')}`.slice(
                    0,
                    8_000,
                  ),
            negativeConstraints: locationDesign?.immutableConstraints ?? [],
            silhouette: locationDesign?.spatialLayout ?? '尚未建立独立地点视觉设计。',
          });
        }
        subjectIds.push(locationId);
        for (const prop of propDesigns) {
          const propId = sourceUuid(`${projectId}:prop:${prop.propKey}`);
          subjectIds.push(propId);
          if (!world.entities.some((entity) => entity.storyEntityId === propId)) {
            world.entities.push({
              storyEntityId: propId,
              displayName: prop.propName,
              description: prop.description,
              entityTypeId: 'nos.core.prop',
              narrativeProfile: null,
            });
            visuals.looks.push({
              storyEntityId: propId,
              visualLookVersionId: sourceUuid(`${propId}:${sourceHash(prop)}`),
              kind: 'prop',
              label: prop.propName,
              designIntent:
                `${prop.form}；材质：${prop.materials.join('、')}；色彩：${prop.palette.join('、')}；特征：${prop.markings.join('、')}；尺度参照：${prop.scaleReference}`.slice(
                  0,
                  8_000,
                ),
              silhouette: prop.form,
              negativeConstraints: prop.immutableConstraints,
            });
          }
        }
        // Historical scenes have no independent revision. Their content fingerprint,
        // rather than an unrelated edit elsewhere in the episode, owns legacy anchors.
        const revision = scene.sceneRevision ?? 1;
        const sceneContentHash = sourceHash(scene);
        script.scenes.push({
          scriptSceneId,
          version: revision,
          order: script.scenes.length,
          heading: scene.heading,
          entryText: scene.entryText,
          exitText: scene.exitText,
          summary: scene.summary,
          productionNotes: scene.productionNotes,
          objective: scene.objective,
          obstacle: scene.obstacle,
          turn: scene.turn,
          outcome: scene.outcome,
          storyEntityIds: subjectIds,
          ...(sceneDesign === undefined ? {} : { productionDesign: sceneDesign }),
        });
        let beatId: string | undefined;
        for (const [index, element] of scene.elements.entries()) {
          // No write on read: identical historical scenes retain anchors across episode edits.
          const elementId =
            element.elementId ??
            sourceUuid(
              `${document.documentId}:${scene.sceneKey}:${sceneContentHash}:element:${index}`,
            );
          const text = element.kind === 'performance' ? element.note : element.text;
          if (beatId === undefined || element.kind === 'action') {
            beatId = sourceUuid(`${elementId}:beat`);
            script.scriptBeats.push({
              scriptSceneId,
              scriptBeatId: beatId,
              order: index,
              realizationSummary: text,
            });
          }
          if (element.kind === 'dialogue') {
            script.dialogueLines.push({
              dialogueLineId: elementId,
              scriptBeatId: beatId,
              order: index,
              text,
              speakerCharacterId: characterIds.get(element.characterKey)!,
              communicatedPropositionIds: [],
              deliveryIntent: element.deliveryIntent,
              emotionalIntent: element.emotionalIntent,
            });
          } else {
            script.actionBlocks.push({
              scriptActionBlockId: elementId,
              scriptBeatId: beatId,
              order: index,
              text,
              elementKind: element.kind,
              ...(element.kind === 'performance'
                ? {
                    audibility: element.audibility,
                    characterIds: element.characterKeys.map((key) => characterIds.get(key)!),
                  }
                : {}),
            });
          }
        }
        for (const subjectId of subjectIds) {
          let look = visuals.looks.find((look) => look.storyEntityId === subjectId)!;
          const characterState = sceneState?.characterStates.find(
            (state) => characterIds.get(state.characterKey) === subjectId,
          );
          if (characterState !== undefined) {
            // Costume/condition variants are scene-bound; they never change the shared identity.
            const variant = {
              ...look,
              visualLookVersionId: sourceUuid(
                `${look.visualLookVersionId}:${sourceHash({ costume: characterState.costumeNotes, condition: characterState.condition })}`,
              ),
              label: `${look.label} · ${scene.heading}`.slice(0, 500),
              designIntent:
                `${look.designIntent}；本场装造：${characterState.costumeNotes}；身体与服装状态：${characterState.condition}`.slice(
                  0,
                  8_000,
                ),
            };
            if (
              !visuals.looks.some(
                (item) => item.visualLookVersionId === variant.visualLookVersionId,
              )
            )
              visuals.looks.push(variant);
            look = variant;
          }
          visuals.lookBindings.push({
            storyEntityId: subjectId,
            sceneRef: { scriptSceneId, version: revision },
            visualLookVersionId: look.visualLookVersionId,
            lookBindingVersionId: sourceUuid(
              `${scriptSceneId}:${look.visualLookVersionId}:binding`,
            ),
          });
        }
        sceneSources.push({
          documentId: document.documentId,
          versionId: document.current.versionId,
          episodeNumber: episode.episodeNumber,
          episodeTitle: episode.title,
          sceneNumber: sceneIndex + 1,
          sceneKey: scene.sceneKey,
          scriptSceneId,
          revision,
          contentHash:
            locationDesign === undefined && savedState === undefined
              ? sceneContentHash
              : sourceHash({
                  scene,
                  location: locationDesign ?? null,
                  props: propDesigns,
                  // Document heads are provenance. Only this scene's effective design changes freshness.
                  state:
                    sceneState === undefined ? null : { ...sceneState, sourceVersionId: undefined },
                  stateFreshness,
                }),
        });
      }
    }
    const releasedDelivery = deliveries?.items.find(
      (delivery) =>
        delivery.deliveryBriefReleaseId === deliveries.currentReleaseId &&
        delivery.lifecycle === 'released' &&
        delivery.deliveryClassification.deliveryClassificationVersionId ===
          project.deliveryClassification.deliveryClassificationVersionId,
    );
    const delivery = releasedDelivery ?? {
      deliveryClassification: project.deliveryClassification,
      deliverySpecification: automaticDeliverySpecification(
        project.deliveryClassification.aspectRatio,
      ),
    };
    const designFingerprint = sourceHash({
      story: story.current.content,
      characters: design.current.content,
      visual: visualContent ?? null,
      delivery,
    });
    const documents = allDocuments
      .map((document) => ({
        documentId: document.documentId,
        documentType: document.documentType,
        versionId: document.current.versionId,
      }))
      .sort((left, right) => left.documentId.localeCompare(right.documentId));
    return {
      source: productionCreativeSourceSchema.parse({
        kind: 'creative_documents',
        documents,
        deliveryClassificationVersionId:
          project.deliveryClassification.deliveryClassificationVersionId,
        designFingerprint,
        fingerprint: sourceHash({ documents, designFingerprint, scenes: sceneSources }),
        scenes: sceneSources,
      }),
      script,
      world,
      visuals,
      delivery,
    };
  }
}

export function sourceHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}

export function sourceUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
