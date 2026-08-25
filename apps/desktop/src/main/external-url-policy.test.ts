import { describe, expect, it } from 'vitest';

import { isAllowedExternalUrl } from './external-url-policy';

describe('external URL policy', () => {
  it.each([
    'https://baike.baidu.com/item/档案',
    'https://www.gov.cn/zhengce/index.htm',
    'https://example.edu/research/story',
  ])('allows a public HTTPS research source: %s', (url) => {
    expect(isAllowedExternalUrl(url)).toBe(true);
  });

  it.each([
    'http://example.com/research',
    'https://user@example.com/',
    'https://localhost/private',
    'https://127.0.0.1/private',
    'https://192.168.1.1/private',
    'https://project.local/private',
    'file:///private/project.sqlite',
    'not-a-url',
  ])('rejects URLs outside the fixed research source policy: %s', (url) => {
    expect(isAllowedExternalUrl(url)).toBe(false);
  });
});
