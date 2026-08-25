export type TextModelSelection =
  | {
      readonly modelId: string;
      readonly providerId: 'deepseek';
    }
  | {
      readonly baseUrl: string;
      readonly modelId: string;
      readonly providerId: 'loopback_openai';
    };

export type TextModelSettings = TextModelSelection & {
  readonly revision: number;
  readonly updatedAt: string;
};

export function normalizeTextModelSelection(selection: TextModelSelection): TextModelSelection {
  const modelId = selection.modelId.trim();
  if (modelId.length === 0 || modelId.length > 120) {
    throw new Error('Text model ID is invalid.');
  }

  if (selection.providerId === 'deepseek') {
    return { modelId, providerId: 'deepseek' };
  }

  const url = new URL(selection.baseUrl);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['127.0.0.1', '::1', 'localhost'].includes(url.hostname)
  ) {
    throw new Error('Local text model endpoint must use a loopback address.');
  }
  return {
    baseUrl: url.toString().replace(/\/$/, ''),
    modelId,
    providerId: 'loopback_openai',
  };
}
