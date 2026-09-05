import { z } from 'zod';

export const webAccessSettingsSchema = z
  .object({
    enabled: z.boolean().default(true),
    proxyMode: z.enum(['system', 'direct', 'custom']).default('system'),
    proxyUrl: z
      .string()
      .trim()
      .max(2000)
      .default('')
      .refine((value) => {
        if (!value) return true;
        return (
          z.url({ protocol: /^(https?|socks5h?)$/u }).safeParse(value).success &&
          /^[a-z0-9]+:\/\/[^/?#@\\]+\/?$/iu.test(value)
        );
      }, '代理地址应为 http://127.0.0.1:7897 等 HTTP(S) 或 SOCKS5 地址，不包含账号密码。'),
  })
  .strict()
  .refine((value) => value.proxyMode !== 'custom' || Boolean(value.proxyUrl), '请填写代理地址。');
export type WebAccessSettings = z.infer<typeof webAccessSettingsSchema>;
export const webAccessStatusSchema = z
  .object({
    settings: webAccessSettingsSchema,
    state: z.enum(['disabled', 'starting', 'ready', 'stopped', 'error']),
    message: z.string(),
    sourceAvailable: z.boolean(),
  })
  .strict();
export type WebAccessStatus = z.infer<typeof webAccessStatusSchema>;
export const webAccessTestSchema = z.object({
  search: z.object({ ok: z.boolean(), message: z.string() }),
  fetch: z.object({ ok: z.boolean(), message: z.string() }),
});
export type WebAccessTest = z.infer<typeof webAccessTestSchema>;
export interface WebAccessBridge {
  getStatus(): Promise<WebAccessStatus>;
  setSettings(input: WebAccessSettings): Promise<WebAccessStatus>;
  testConnection(): Promise<WebAccessTest>;
  openSources(): Promise<void>;
}
export const WEB_ACCESS_CHANNELS = {
  status: 'web-access:status',
  settings: 'web-access:settings',
  test: 'web-access:test',
  sources: 'web-access:sources',
} as const;
