import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Value } from '@narrativeos/contracts/common';
import { WorkflowGraphSchema } from '@narrativeos/contracts/production';
import { RecommendedWorkflowManifestSchema, RecommendedWorkflowMappingSchema } from '@narrativeos/contracts/production/recommended-workflows';
import type { RecommendedWorkflowCatalog, RecommendedWorkflowBundle } from '@narrativeos/core/ports';
import { system } from '../system/index.js';

// Only release-owned resources are loaded. Neither clients nor configuration supply paths.
export function loadRecommendedWorkflows(root: string): RecommendedWorkflowCatalog {
  const bundles: RecommendedWorkflowBundle[] = [];
  const directories = (path: string) => readdirSync(path, { withFileTypes: true }).filter(row => row.isDirectory()).map(row => row.name).sort();
  const read = (path: string) => {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4_000_000) throw new Error('推荐工作流资源文件无效。');
    return readFileSync(path, 'utf8');
  };
  const hash = (content: string) => createHash('sha256').update(content).digest('hex');
  for (const presetRef of directories(root)) for (const version of directories(join(root, presetRef, 'versions'))) {
    const directory = join(root, presetRef, 'versions', version);
    const manifest: unknown = JSON.parse(read(join(directory, 'manifest.json')));
    if (!Value.Check(RecommendedWorkflowManifestSchema, manifest) || manifest.presetRef !== presetRef || manifest.version !== version) throw new Error('推荐工作流清单无效。');
    const apiJson = read(join(directory, 'workflow-api.json')), mappingJson = read(join(directory, 'input-mapping.json'));
    const graph: unknown = JSON.parse(apiJson), mapping: unknown = JSON.parse(mappingJson);
    if (hash(apiJson) !== manifest.apiSha256 || hash(mappingJson) !== manifest.mappingSha256 ||
      !Value.Check(WorkflowGraphSchema, graph) || system.fingerprint(graph) !== manifest.graphHash || !Value.Check(RecommendedWorkflowMappingSchema, mapping))
      throw new Error('推荐工作流原图或映射与发布指纹不一致。');
    bundles.push({ manifest, apiJson, mappingJson, mapping });
  }
  return { list: () => structuredClone(bundles.map(row => row.manifest)),
    get: (ref, version) => { const bundle = bundles.find(row => row.manifest.presetRef === ref && row.manifest.version === version); return bundle ? structuredClone(bundle) : undefined; } };
}
