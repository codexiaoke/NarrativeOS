import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { format, resolveConfig } from 'prettier';

const projectRoot = path.resolve(import.meta.dirname, '../..');
const sourceRoot = await resolveSourceRoot(projectRoot);
const piAiRoot = await resolvePiAiRoot(sourceRoot);
const piAi = await import(path.join(piAiRoot, 'dist', 'compat.js'));
const packageMetadata = JSON.parse(await readFile(path.join(piAiRoot, 'package.json'), 'utf8'));

const excludedProviders = new Set([
  'amazon-bedrock',
  'azure-openai-responses',
  'cloudflare-ai-gateway',
  'cloudflare-workers-ai',
  'github-copilot',
  'google-vertex',
  'openai-codex',
]);

const displayNames = {
  'ant-ling': '蚂蚁 Ling',
  anthropic: 'Anthropic',
  cerebras: 'Cerebras',
  deepseek: 'DeepSeek',
  fireworks: 'Fireworks AI',
  google: 'Google Gemini',
  groq: 'Groq',
  huggingface: 'Hugging Face',
  'kimi-coding': 'Kimi Coding',
  minimax: 'MiniMax',
  'minimax-cn': 'MiniMax 中国',
  mistral: 'Mistral AI',
  moonshotai: 'Moonshot AI',
  'moonshotai-cn': '月之暗面',
  nvidia: 'NVIDIA',
  openai: 'OpenAI',
  opencode: 'OpenCode Zen',
  'opencode-go': 'OpenCode Go',
  openrouter: 'OpenRouter',
  'qwen-token-plan': 'Qwen Token Plan',
  'qwen-token-plan-cn': '通义千问 Token Plan',
  together: 'Together AI',
  'vercel-ai-gateway': 'Vercel AI Gateway',
  xai: 'xAI',
  xiaomi: 'Xiaomi MiMo',
  'xiaomi-token-plan-ams': 'Xiaomi MiMo Amsterdam',
  'xiaomi-token-plan-cn': 'Xiaomi MiMo 中国',
  'xiaomi-token-plan-sgp': 'Xiaomi MiMo Singapore',
  zai: 'Z.AI',
  'zai-coding-cn': '智谱 Coding',
};

const presets = piAi
  .getProviders()
  .filter((providerId) => !excludedProviders.has(providerId))
  .map((providerId) => {
    const models = piAi.getModels(providerId);
    const firstModel = models[0];
    if (firstModel === undefined || !isSupportedBaseUrl(firstModel.baseUrl)) return undefined;
    const displayName = displayNames[providerId] ?? titleCase(providerId);
    return {
      api: firstModel.api,
      baseUrl: firstModel.baseUrl.replace(/\/$/u, ''),
      catalogProviderId: providerId,
      displayName,
      models: models.map((model) => ({
        contextWindow: model.contextWindow,
        description: `${displayName} · ${model.api}`,
        id: model.id,
        input: model.input,
        maxOutputTokens: model.maxTokens,
        name: model.name,
        reasoningEfforts: piAi.getSupportedThinkingLevels(model),
      })),
      requiresApiKey: true,
    };
  })
  .filter((preset) => preset !== undefined);

const output = {
  catalog: 'dsh-pi-ai',
  presets,
  sourceVersion: packageMetadata.version,
};
const outputPath = path.join(projectRoot, 'resources', 'dsh', 'model-catalog.json');
await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(
  outputPath,
  await format(JSON.stringify(output), {
    ...(await resolveConfig(outputPath)),
    parser: 'json',
  }),
  'utf8',
);
console.log(
  `DSH model catalog generated: ${presets.length} providers, ${presets.reduce((sum, preset) => sum + preset.models.length, 0)} models`,
);

async function resolveSourceRoot(root) {
  const explicit = process.env.NARRATIVEOS_DSH_SOURCE_ROOT;
  const candidates = [
    ...(explicit === undefined ? [] : [path.resolve(explicit)]),
    path.join(root, 'third_party', 'deepseek-harness'),
    path.join(path.dirname(root), 'opc-desktop', 'third_party', 'deepseek-harness'),
  ];
  for (const candidate of candidates) {
    try {
      await access(path.join(candidate, 'pnpm-lock.yaml'));
      return candidate;
    } catch {
      // Try the next supported local source location.
    }
  }
  throw new Error('DeepSeek Harness source is required to generate the model catalog.');
}

async function resolvePiAiRoot(root) {
  const store = path.join(root, 'node_modules', '.pnpm');
  const entries = await readdir(store);
  const packageDirectory = entries
    .filter((entry) => entry.startsWith('@earendil-works+pi-ai@'))
    .sort()
    .at(-1);
  if (packageDirectory === undefined) {
    throw new Error('The pinned @earendil-works/pi-ai package is not installed.');
  }
  return path.join(store, packageDirectory, 'node_modules', '@earendil-works', 'pi-ai');
}

function isSupportedBaseUrl(value) {
  return typeof value === 'string' && /^https:\/\/[^{}]+/iu.test(value);
}

function titleCase(value) {
  return value
    .split('-')
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(' ');
}
