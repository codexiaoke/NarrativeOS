import { describe, it, expect } from 'vitest';
import { comfyUiUpstreamEndpointSchema } from './media-generation';
describe('ComfyUI upstream URLs', () => {
  it.each([
    'http://203.0.113.42:8188/',
    'http://comfy.example.test:8188/',
    'https://comfy.example.test/',
    'http://192.168.1.100:8288/',
  ])('accepts explicit HTTP or HTTPS upstream %s', (url) => {
    expect(comfyUiUpstreamEndpointSchema.parse(url)).toBe(url.slice(0, -1));
  });
  it.each([
    'ftp://comfy.example.test',
    'http://user:password@comfy.example.test',
    'http://comfy.example.test/#secret',
  ])('rejects invalid endpoint structure %s', (url) => {
    expect(comfyUiUpstreamEndpointSchema.safeParse(url).success).toBe(false);
  });
});
