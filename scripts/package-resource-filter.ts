import { relative, resolve, sep } from 'node:path';

export const COMFY_COMPANION_FILES = ['__init__.py', 'nodes.py', 'latent-files.py', 'continuation.py', 'routes.py', 'README.md'] as const;

export function packageResourceFilter(sourceRoot: string, candidate: string): boolean {
  const path = relative(resolve(sourceRoot), resolve(candidate)).split(sep).join('/');
  if (path.split('/').includes('__pycache__') || /\.(?:pyc|pyo)$/.test(path)) return false;
  const companion = 'comfyui/narrativeos-h3-continuation/';
  if (!path.startsWith(companion)) return true;
  const filename = path.slice(companion.length);
  return COMFY_COMPANION_FILES.some(allowed => allowed === filename);
}
