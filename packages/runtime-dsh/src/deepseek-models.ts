import type { AiProviderProfile } from '@narrativeos/contracts';

/** Repair an older capability snapshot without changing saved model preferences. */
export function prepareDeepSeekProfile(profile: AiProviderProfile): AiProviderProfile {
  const endpoint = new URL(profile.baseUrl);
  // Only the verified official Flash endpoint. Proxies and other model versions
  // retain their own declared capabilities.
  if (
    profile.protocol !== 'openai-completions' ||
    endpoint.protocol !== 'https:' ||
    endpoint.hostname !== 'api.deepseek.com'
  )
    return profile;
  let changed = false;
  const models = profile.models.map((model) => {
    if (model.id !== 'deepseek-v4-flash' || model.reasoningEfforts.includes('low')) return model;
    changed = true;
    return { ...model, reasoningEfforts: [...model.reasoningEfforts, 'low' as const] };
  });
  return changed ? { ...profile, models } : profile;
}
