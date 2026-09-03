import type { JsonObject } from '../../creative-document';
import type { PromptCompilation, PromptTemplateSource } from './prompt-dsl';

export type CreativeAssetScope = 'project' | 'system' | 'user';

export interface CreativeAssetVersion {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly body: string;
  readonly changeSummary: string;
  readonly createdAt: string;
  readonly metadata: JsonObject;
  readonly parentVersionId: string | null;
  readonly versionNumber: number;
}

export interface CreativeAsset {
  readonly assetId: string;
  readonly assetKey: string;
  readonly assetType: string;
  readonly createdAt: string;
  readonly current: CreativeAssetVersion;
  readonly scope: CreativeAssetScope;
  readonly scopeOwnerId: string;
  readonly updatedAt: string;
}

export interface PromptTemplateVersion extends PromptTemplateSource {
  readonly changeSummary: string;
  readonly createdAt: string;
  readonly parentVersionId: string | null;
  readonly templateId: string;
  readonly templateVersionId: string;
  readonly versionNumber: number;
}

export interface PromptTemplate {
  readonly createdAt: string;
  readonly current: PromptTemplateVersion;
  readonly scope: CreativeAssetScope;
  readonly scopeOwnerId: string;
  readonly templateId: string;
  readonly templateKey: string;
  readonly updatedAt: string;
}

export interface PromptTemplateBinding {
  readonly boundAt: string;
  readonly bindingId: string;
  readonly projectId: string;
  readonly purpose: string;
  readonly templateId: string;
  readonly templateVersionId: string;
}

export interface StoredPromptCompilation extends PromptCompilation {
  readonly compilationId: string;
  readonly createdAt: string;
  readonly modelParameters: JsonObject;
  readonly outputRef: string | null;
  readonly projectId: string;
  readonly targetModelId: string;
  readonly templateVersionId: string;
}

export type PromptAssetErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class PromptAssetError extends Error {
  public readonly retryable = false;

  public constructor(
    public readonly code: PromptAssetErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PromptAssetError';
  }
}
