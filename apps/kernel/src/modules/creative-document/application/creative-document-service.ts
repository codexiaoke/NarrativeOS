import { createHash } from 'node:crypto';
import {
  creativeSourceVersionsSchema,
  type CreativeSourceVersions,
  textModelIdSchema,
} from '@narrativeos/contracts';

import {
  CreativeDocumentError,
  assertCreativeDocumentType,
  assertDocumentKey,
  assertIdentifier,
  canonicalJson,
  normalizeJsonObject,
  type CreativeDocument,
  type CreativeDocumentAuthorType,
  type CreativeDocumentCommit,
  type CreativeDocumentCommittedEvent,
  type CreativeDocumentDependency,
  type CreativeDocumentType,
  type CreativeDocumentVersion,
  type JsonObject,
} from '../domain/creative-document';
import type {
  Clock,
  CreativeDocumentRepositoryFactory,
  CreativeDocumentCommandReceiptKey,
  IdGenerator,
  ProjectScopeResolver,
} from './ports';

export interface WriteCreativeDocumentInput {
  readonly batchDependencies?: readonly {
    readonly inputIndex: number;
    readonly dependencyKind: string;
  }[];
  readonly authorType: CreativeDocumentAuthorType;
  readonly changeSet: unknown;
  readonly changeSummary: string;
  readonly content: unknown;
  readonly dependencies?: readonly CreativeDocumentDependency[];
  readonly documentId?: string;
  readonly documentKey: string;
  readonly documentType: CreativeDocumentType;
  readonly expectedCurrentVersionId: string | null;
  readonly idempotencyKey: string;
  readonly modelId?: string;
  readonly projectId: string;
  readonly providerId?: string;
  readonly skillName?: string;
  readonly skillVersion?: string;
  readonly expectedSourceVersions?: CreativeSourceVersions | undefined;
  readonly requireCurrentDependencies?: boolean;
  readonly skipIfUnchanged?: boolean;
}

export class CreativeDocumentService {
  public constructor(
    private readonly options: {
      readonly clock: Clock;
      readonly idGenerator: IdGenerator;
      readonly projectScopes: ProjectScopeResolver;
      readonly repositories: CreativeDocumentRepositoryFactory;
      readonly onCommitted?:
        ((events: readonly CreativeDocumentCommittedEvent[]) => void) | undefined;
    },
  ) {}

  public async write(input: WriteCreativeDocumentInput): Promise<CreativeDocument> {
    return (await this.commit(input)).document;
  }

  public async executeCommand(
    command: {
      readonly projectId: string;
      readonly operation: string;
      readonly idempotencyKey: string;
      readonly intent: unknown;
    },
    prepare: () => Promise<readonly WriteCreativeDocumentInput[]>,
  ): Promise<readonly CreativeDocumentCommit[]> {
    assertIdentifier(command.projectId, 'Project ID');
    assertIdentifier(command.operation, 'Operation');
    assertIdentifier(command.idempotencyKey, 'Idempotency key');
    const key: CreativeDocumentCommandReceiptKey = {
      projectId: command.projectId,
      operation: command.operation,
      idempotencyKey: command.idempotencyKey,
      intentHash: createHash('sha256')
        .update(canonicalJson(normalizeJsonObject(command.intent, 'Command intent')))
        .digest('hex'),
    };
    const scope = await this.options.projectScopes.resolveProjectScope(command.projectId);
    const repository = await this.options.repositories.open(scope);
    try {
      const replay = await repository.findCommand(key);
      if (replay !== undefined) return replay;
    } finally {
      await repository.close();
    }
    return this.commitBatch(await prepare(), key);
  }

  public async commit(input: WriteCreativeDocumentInput): Promise<CreativeDocumentCommit> {
    const normalized = normalizeWriteInput(input);
    const scope = await this.options.projectScopes.resolveProjectScope(normalized.projectId);
    const repository = await this.options.repositories.open(scope);
    try {
      const result = await repository.commit({
        ...normalized,
        createdAt: this.options.clock.now(),
        documentId: this.options.idGenerator.generate(),
        eventId: this.options.idGenerator.generate(),
        inputHash: hashWriteInput(normalized),
        requestedDocumentId: normalized.documentId ?? null,
        versionId: this.options.idGenerator.generate(),
      });
      this.notifyCommitted([result]);
      return result;
    } finally {
      await repository.close();
    }
  }

  public async commitBatch(
    inputs: readonly WriteCreativeDocumentInput[],
    command?: CreativeDocumentCommandReceiptKey,
  ): Promise<readonly CreativeDocumentCommit[]> {
    if (inputs.length === 0) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        'Creative document batch must not be empty.',
      );
    }
    const normalized = inputs.map(normalizeWriteInput);
    const projectId = normalized[0]?.projectId;
    if (projectId === undefined || normalized.some((input) => input.projectId !== projectId)) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        'Creative document batch must belong to one project.',
      );
    }
    if (command !== undefined && command.projectId !== projectId) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        'Command and documents must belong to one project.',
      );
    }
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await this.options.repositories.open(scope);
    const createdAt = this.options.clock.now();
    try {
      const result = await repository.commitBatch(
        normalized.map((input) => ({
          ...input,
          createdAt,
          documentId: this.options.idGenerator.generate(),
          eventId: this.options.idGenerator.generate(),
          inputHash: hashWriteInput(input),
          requestedDocumentId: input.documentId ?? null,
          versionId: this.options.idGenerator.generate(),
        })),
        command,
      );
      this.notifyCommitted(result);
      return result;
    } finally {
      await repository.close();
    }
  }

  private notifyCommitted(commits: readonly CreativeDocumentCommit[]): void {
    const events = commits.flatMap((commit) =>
      !commit.replayed && commit.event !== null ? [commit.event] : [],
    );
    if (events.length > 0) this.options.onCommitted?.(events);
  }

  public async getCurrentById(projectId: string, documentId: string): Promise<CreativeDocument> {
    assertIdentifier(projectId, 'Project ID');
    assertIdentifier(documentId, 'Document ID');
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await this.options.repositories.open(scope);
    try {
      const document = await repository.findCurrentById(documentId);
      if (document === undefined) {
        throw new CreativeDocumentError('NOT_FOUND', 'Creative document was not found.');
      }
      return document;
    } finally {
      await repository.close();
    }
  }

  public async getCurrentByKey(
    projectId: string,
    documentType: CreativeDocumentType,
    documentKey: string,
  ): Promise<CreativeDocument | undefined> {
    assertIdentifier(projectId, 'Project ID');
    assertCreativeDocumentType(documentType);
    assertDocumentKey(documentKey);
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await this.options.repositories.open(scope);
    try {
      return await repository.findCurrentByKey(documentType, documentKey);
    } finally {
      await repository.close();
    }
  }

  public async getVersion(projectId: string, versionId: string): Promise<CreativeDocumentVersion> {
    assertIdentifier(projectId, 'Project ID');
    assertIdentifier(versionId, 'Version ID');
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await this.options.repositories.open(scope);
    try {
      const version = await repository.findVersion(versionId);
      if (version === undefined) {
        throw new CreativeDocumentError('NOT_FOUND', 'Creative document version was not found.');
      }
      return version;
    } finally {
      await repository.close();
    }
  }

  public async listCurrentByType(
    projectId: string,
    documentType: CreativeDocumentType,
  ): Promise<readonly CreativeDocument[]> {
    assertIdentifier(projectId, 'Project ID');
    assertCreativeDocumentType(documentType);
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await this.options.repositories.open(scope);
    try {
      return await repository.listCurrentByType(documentType);
    } finally {
      await repository.close();
    }
  }

  public async listVersions(
    projectId: string,
    documentId: string,
  ): Promise<readonly CreativeDocumentVersion[]> {
    assertIdentifier(projectId, 'Project ID');
    assertIdentifier(documentId, 'Document ID');
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await this.options.repositories.open(scope);
    try {
      return await repository.listVersions(documentId);
    } finally {
      await repository.close();
    }
  }
}

function normalizeWriteInput(input: WriteCreativeDocumentInput): {
  readonly batchDependencies: readonly {
    readonly inputIndex: number;
    readonly dependencyKind: string;
  }[];
  readonly authorType: CreativeDocumentAuthorType;
  readonly changeSet: JsonObject;
  readonly changeSummary: string;
  readonly content: JsonObject;
  readonly dependencies: readonly CreativeDocumentDependency[];
  readonly documentId?: string;
  readonly documentKey: string;
  readonly documentType: CreativeDocumentType;
  readonly expectedCurrentVersionId: string | null;
  readonly idempotencyKey: string;
  readonly modelId: string | null;
  readonly projectId: string;
  readonly providerId: string | null;
  readonly skillName: string | null;
  readonly skillVersion: string | null;
  readonly expectedSourceVersions?: CreativeSourceVersions | undefined;
  readonly requireCurrentDependencies?: boolean;
  readonly skipIfUnchanged?: boolean;
} {
  assertIdentifier(input.projectId, 'Project ID');
  assertIdentifier(input.idempotencyKey, 'Idempotency key');
  assertCreativeDocumentType(input.documentType);
  assertDocumentKey(input.documentKey);
  if (input.documentId !== undefined) assertIdentifier(input.documentId, 'Document ID');
  if (input.expectedCurrentVersionId !== null) {
    assertIdentifier(input.expectedCurrentVersionId, 'Expected version ID');
  }
  const changeSummary = input.changeSummary.trim();
  if (changeSummary.length < 1 || changeSummary.length > 1_000) {
    throw new CreativeDocumentError(
      'VALIDATION_ERROR',
      'Change summary must contain from 1 to 1000 characters.',
    );
  }
  const authorType = input.authorType;
  const skillName = optionalIdentifier(input.skillName, 'Skill name');
  const skillVersion = optionalIdentifier(input.skillVersion, 'Skill version');
  const providerId = optionalIdentifier(input.providerId, 'Provider ID');
  const modelId = optionalModelId(input.modelId);
  if (authorType === 'agent' && (skillName === null || skillVersion === null)) {
    throw new CreativeDocumentError(
      'VALIDATION_ERROR',
      'Agent-authored versions require a skill name and version.',
    );
  }
  const dependencies = [...(input.dependencies ?? [])].map((dependency) => {
    assertIdentifier(dependency.targetDocumentId, 'Dependency document ID');
    assertIdentifier(dependency.targetVersionId, 'Dependency version ID');
    assertIdentifier(dependency.dependencyKind, 'Dependency kind');
    return { ...dependency };
  });
  const dependencyKeys = new Set<string>();
  for (const dependency of dependencies) {
    const key = `${dependency.targetDocumentId}:${dependency.dependencyKind}`;
    if (dependencyKeys.has(key)) {
      throw new CreativeDocumentError(
        'VALIDATION_ERROR',
        'Creative document dependency is duplicated.',
      );
    }
    dependencyKeys.add(key);
  }
  return {
    batchDependencies: [...(input.batchDependencies ?? [])],
    authorType,
    changeSet: normalizeJsonObject(input.changeSet, 'Change set'),
    changeSummary,
    content: normalizeJsonObject(input.content, 'Creative document content'),
    dependencies,
    ...(input.documentId === undefined ? {} : { documentId: input.documentId }),
    documentKey: input.documentKey,
    documentType: input.documentType,
    expectedCurrentVersionId: input.expectedCurrentVersionId,
    idempotencyKey: input.idempotencyKey,
    modelId,
    projectId: input.projectId,
    providerId,
    skillName,
    skillVersion,
    ...(input.expectedSourceVersions
      ? { expectedSourceVersions: creativeSourceVersionsSchema.parse(input.expectedSourceVersions) }
      : {}),
    ...(input.requireCurrentDependencies ? { requireCurrentDependencies: true } : {}),
    ...(input.skipIfUnchanged ? { skipIfUnchanged: true } : {}),
  };
}

function optionalIdentifier(value: string | undefined, label: string): string | null {
  if (value === undefined) return null;
  assertIdentifier(value, label);
  return value;
}

function optionalModelId(value: string | undefined): string | null {
  if (value === undefined) return null;
  // Provider model names are provenance metadata, not internal document IDs.
  // Match the public model contract, including vendor/model names and its length limit.
  const parsed = textModelIdSchema.safeParse(value);
  if (!parsed.success) throw new CreativeDocumentError('VALIDATION_ERROR', 'Model ID is invalid.');
  return parsed.data;
}

function hashWriteInput(input: ReturnType<typeof normalizeWriteInput>): string {
  return createHash('sha256')
    .update(
      canonicalJson(
        normalizeJsonObject(
          {
            authorType: input.authorType,
            batchDependencies: input.batchDependencies.map((dependency) => ({ ...dependency })),
            changeSet: input.changeSet,
            changeSummary: input.changeSummary,
            content: input.content,
            dependencies: input.dependencies.map((dependency) => ({ ...dependency })),
            documentId: input.documentId ?? null,
            documentKey: input.documentKey,
            documentType: input.documentType,
            expectedCurrentVersionId: input.expectedCurrentVersionId,
            modelId: input.modelId,
            projectId: input.projectId,
            providerId: input.providerId,
            skillName: input.skillName,
            skillVersion: input.skillVersion,
            ...(input.expectedSourceVersions
              ? {
                  expectedSourceVersions: creativeSourceVersionsSchema.parse(
                    input.expectedSourceVersions,
                  ),
                }
              : {}),
            ...(input.requireCurrentDependencies ? { requireCurrentDependencies: true } : {}),
            ...(input.skipIfUnchanged ? { skipIfUnchanged: true } : {}),
          },
          'Creative document write intent',
        ),
      ),
    )
    .digest('hex');
}
