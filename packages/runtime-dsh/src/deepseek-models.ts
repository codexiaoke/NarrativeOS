import type { AiProviderProfile } from '@narrativeos/contracts';

/** Repair an older capability snapshot without changing saved model preferences. */
export function prepareDeepSeekProfile(profile: AiProviderProfile): AiProviderProfile {
  const endpoint = new URL(profile.baseUrl);
  const officialProtocol =
    profile.protocol === 'openai-completions' ||
    (profile.protocol === 'dsh-catalog' &&
      profile.source === 'dsh-catalog' &&
      (profile.catalogProviderId ?? profile.id) === 'deepseek');
  // Only the verified official Flash endpoint. Proxies and other model versions
  // retain their own declared capabilities.
  if (
    !officialProtocol ||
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
