import { createHash } from 'node:crypto';

import {
  characterDocumentContentSchema,
  episodeScreenplayCreativeDocumentSchema,
  productionDesignContentSchema,
  productionDesignContextSchema,
  productionDesignDocumentSchema,
  productionDesignRestoreInputSchema,
  productionDesignWriteInputSchema,
  productionLocationFieldsSchema,
  productionPropFieldsSchema,
  productionSceneStateFieldsSchema,
  type ProductionDesignContent,
  type ProductionDesignRestoreInput,
  type ProductionDesignWriteInput,
} from '@narrativeos/contracts';
import {
  canonicalJson,
  CreativeDocumentError,
  type CreativeDocument,
  type CreativeDocumentCommit,
  type JsonObject,
} from '../domain/creative-document';
import type { CreativeDocumentService } from './creative-document-service';

/** Reusable designs and scene conditions share the formal document/version store. */
export class ProductionDesignDocumentService {
  public constructor(private readonly documents: CreativeDocumentService) {}

  public async getContext(projectId: string) {
    const { current, screenplays, characters } = await this.#read(projectId);
    const document = current === undefined ? null : productionDesignDocumentSchema.parse(current);
    const versions =
      document === null ? [] : await this.documents.listVersions(projectId, document.documentId);
    return productionDesignContextSchema.parse({
      document,
      versions: versions.map(({ versionId, versionNumber, changeSummary, createdAt }) => ({
        versionId,
        versionNumber,
        changeSummary,
        createdAt,
      })),
      characters: characters.map(({ characterKey, name }) => ({ characterKey, name })),
      scenes: screenplays.flatMap((screenplay) =>
        screenplay.current.content.scenes.map((scene, index) => {
          const state = document?.current.content.sceneStates.find(
            (item) =>
              item.episodeNumber === screenplay.current.content.episodeNumber &&
              item.sceneKey === scene.sceneKey,
          );
          return {
            episodeNumber: screenplay.current.content.episodeNumber,
            sceneNumber: index + 1,
            sceneKey: scene.sceneKey,
            heading: scene.heading,
            locationName: scene.location,
            timeOfDay: scene.timeOfDay,
            stateFreshness:
              state === undefined
                ? 'missing'
                : state.sourceSceneFingerprint === sceneFingerprint(scene)
                  ? 'current'
                  : 'stale',
          };
        }),
      ),
    });
  }

  public async write(raw: ProductionDesignWriteInput) {
    const input = productionDesignWriteInputSchema.parse(raw);
    const [commit] = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: 'productionDesign.write',
        idempotencyKey: input.idempotencyKey,
        intent: input,
      },
      async () => {
        const { current, screenplays, characters, sourceDocuments } = await this.#read(
          input.projectId,
        );
        assertExpectedVersion(current, input.expectedCurrentVersionId);
        const content: ProductionDesignContent =
          current === undefined
            ? { locations: [], props: [], sceneStates: [] }
            : structuredClone(productionDesignDocumentSchema.parse(current).current.content);

        if (input.kind === 'location') {
          if (
            !screenplays.some((document) =>
              document.current.content.scenes.some(
                (scene) => scene.location === input.locationName,
              ),
            )
          )
            throw new CreativeDocumentError(
              'NOT_FOUND',
              '请使用正式剧本中的准确地点名称，先读取地点与场景上下文。',
            );
          const fields = productionLocationFieldsSchema.strip().parse(input);
          upsert(content.locations, (item) => item.locationKey === input.locationName, {
            ...fields,
            locationKey: input.locationName,
          });
        } else if (input.kind === 'prop') {
          const fields = productionPropFieldsSchema.strip().parse(input);
          upsert(content.props, (item) => item.propKey === input.propName, {
            ...fields,
            propKey: input.propName,
          });
        } else {
          const document = screenplays.find(
            (item) => item.current.content.episodeNumber === input.episodeNumber,
          );
          const scene = document?.current.content.scenes.find(
            (item) => item.sceneKey === input.sceneKey,
          );
          if (document === undefined || scene === undefined)
            throw new CreativeDocumentError(
              'NOT_FOUND',
              '这场不在当前正式剧本中，请重新读取上下文。',
            );
          const location = content.locations.find((item) => item.locationName === scene.location);
          if (location === undefined)
            throw new CreativeDocumentError(
              'DEPENDENCY_ERROR',
              `请先保存地点“${scene.location}”的独立设计。`,
            );
          const known = new Set(characters.map((character) => character.characterKey));
          const requested = [
            ...input.characterStates.map((character) => character.characterKey),
            ...input.propStates.flatMap((prop) =>
              [prop.entryHolderCharacterKey, prop.exitHolderCharacterKey].filter(
                (key): key is string => key !== null,
              ),
            ),
          ];
          const unknown = requested.filter((key) => !known.has(key));
          if (unknown.length > 0)
            throw new CreativeDocumentError(
              'VALIDATION_ERROR',
              `状态引用了未建立的正式人物：${[...new Set(unknown)].join('、')}。`,
            );
          const knownProps = new Set(content.props.map((prop) => prop.propName));
          const unknownProps = [...new Set(input.propStates.map((prop) => prop.propName))].filter(
            (name) => !knownProps.has(name),
          );
          if (unknownProps.length > 0)
            throw new CreativeDocumentError(
              'VALIDATION_ERROR',
              `状态引用了未建立的正式道具：${unknownProps.slice(0, 10).join('、')}${unknownProps.length > 10 ? `等，共${unknownProps.length}项` : ''}。请先保存这些道具的独立制作设计，再保存场景状态。`,
            );
          if (
            new Set(input.characterStates.map((item) => item.characterKey)).size !==
              input.characterStates.length ||
            new Set(input.propStates.map((item) => item.propName)).size !== input.propStates.length
          )
            throw new CreativeDocumentError(
              'VALIDATION_ERROR',
              '同一场中的每个人物和道具只能有一条场景状态，请合并重复项并保留完整变化链。',
            );
          const fields = productionSceneStateFieldsSchema.strip().parse(input);
          upsert(
            content.sceneStates,
            (item) =>
              item.episodeNumber === input.episodeNumber && item.sceneKey === input.sceneKey,
            {
              ...fields,
              locationKey: location.locationKey,
              sourceDocumentId: document.documentId,
              sourceVersionId: document.current.versionId,
              sourceSceneFingerprint: sceneFingerprint(scene),
            },
          );
        }
        return [
          {
            ...writeMetadata(input),
            changeSet: {
              kind: 'upsert-production-design',
              scope: input.kind,
              subject:
                input.kind === 'location'
                  ? input.locationName
                  : input.kind === 'prop'
                    ? input.propName
                    : `${input.episodeNumber}:${input.sceneKey}`,
            },
            content: productionDesignContentSchema.parse(content),
            dependencies: sourceDocuments.map((document) => ({
              dependencyKind: 'designed_from_formal_context',
              targetDocumentId: document.documentId,
              targetVersionId: document.current.versionId,
            })),
          },
        ];
      },
    );
    return result(commit);
  }

  public async restoreVersion(raw: ProductionDesignRestoreInput) {
    const input = productionDesignRestoreInputSchema.parse(raw);
    const [commit] = await this.documents.executeCommand(
      {
        projectId: input.projectId,
        operation: 'productionDesign.restoreVersion',
        idempotencyKey: input.idempotencyKey,
        intent: input,
      },
      async () => {
        const current = await this.documents.getCurrentByKey(
          input.projectId,
          'production_design',
          'main',
        );
        if (current === undefined)
          throw new CreativeDocumentError('NOT_FOUND', '项目尚未建立地点与道具设计。');
        assertExpectedVersion(current, input.expectedCurrentVersionId);
        const versions = await this.documents.listVersions(input.projectId, current.documentId);
        const version = versions.find((item) => item.versionNumber === input.sourceVersionNumber);
        if (version === undefined)
          throw new CreativeDocumentError('NOT_FOUND', '没有找到指定的制作设计版本。');
        return [
          {
            ...writeMetadata(input),
            changeSet: { kind: 'restore-production-design', sourceVersionId: version.versionId },
            content: productionDesignContentSchema.parse(version.content),
            dependencies: version.dependencies,
          },
        ];
      },
    );
    return result(commit);
  }

  async #read(projectId: string) {
    const [current, screenplayDocuments, characters, story] = await Promise.all([
      this.documents.getCurrentByKey(projectId, 'production_design', 'main'),
      this.documents.listCurrentByType(projectId, 'episode_screenplay'),
      this.documents.getCurrentByKey(projectId, 'character_design', 'main'),
      this.documents.getCurrentByKey(projectId, 'story_design', 'main'),
    ]);
    return {
      current,
      screenplays: screenplayDocuments.map((document) =>
        episodeScreenplayCreativeDocumentSchema.parse(document),
      ),
      characters:
        characters === undefined
          ? []
          : characterDocumentContentSchema.parse(characters.current.content).characters,
      sourceDocuments: [
        ...screenplayDocuments,
        ...[characters, story].filter(
          (document): document is CreativeDocument => document !== undefined,
        ),
      ],
    };
  }
}

export function sceneFingerprint(scene: unknown): string {
  return createHash('sha256')
    .update(canonicalJson(scene as JsonObject))
    .digest('hex');
}

function upsert<T>(items: T[], matches: (item: T) => boolean, value: T): void {
  const index = items.findIndex(matches);
  if (index < 0) items.push(value);
  else items[index] = value;
}

function assertExpectedVersion(
  current: CreativeDocument | undefined,
  expected: string | null,
): void {
  if ((current?.current.versionId ?? null) !== expected)
    throw new CreativeDocumentError('CONFLICT', '地点与道具设计已被更新，请先读取当前版本。');
}

function writeMetadata(input: ProductionDesignWriteInput | ProductionDesignRestoreInput) {
  return {
    authorType: 'agent' as const,
    documentKey: 'main',
    documentType: 'production_design' as const,
    expectedCurrentVersionId: input.expectedCurrentVersionId,
    expectedSourceVersions: input.expectedSourceVersions,
    idempotencyKey: input.idempotencyKey,
    projectId: input.projectId,
    changeSummary: input.changeSummary,
    modelId: input.modelId,
    providerId: input.providerId,
    skillName: input.skillName,
    skillVersion: input.skillVersion,
    skipIfUnchanged: true,
  };
}

function result(commit: CreativeDocumentCommit | undefined) {
  if (commit === undefined)
    throw new CreativeDocumentError('INTERNAL_ERROR', '制作设计保存没有返回结果。');
  return {
    document: productionDesignDocumentSchema.parse(commit.document),
    replayed: commit.replayed,
    changed: commit.event !== null,
  };
}
