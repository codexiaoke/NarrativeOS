import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { Value } from '@narrativeos/contracts/common';
import { GuidanceCatalogSchema, type GuidanceCatalogData, type GuideSummary } from '@narrativeos/contracts/guidance';
import type { GuidanceCatalog } from '@narrativeos/core/ports';

export function loadGuidanceCatalog(skillsRoot: string, catalogPath: string): GuidanceCatalog {
  const raw: unknown = JSON.parse(readFileSync(catalogPath, 'utf8'));
  if (!Value.Check(GuidanceCatalogSchema, raw)) throw new Error('创作指导目录不符合契约。');
  const catalog: GuidanceCatalogData = raw;
  if (new Set(catalog.topics.map(row => row.topic)).size !== catalog.topics.length) throw new Error('创作指导主题重复。');
  const root = resolve(skillsRoot), files = new Map<string, { path: string; text: string }>();
  function scan(directory: string) {
    for (const file of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, file.name);
      if (file.isSymbolicLink()) throw new Error('创作指导资源不允许符号链接。');
      if (file.isDirectory()) scan(path);
      else if (file.isFile() && file.name.endsWith('.md')) {
        const stat = lstatSync(path); if (stat.size > 2 * 1024 * 1024) throw new Error('创作指导资源超出大小限制。');
        const local = relative(root, path).split(sep).join('/');
        const ref = local.endsWith('/SKILL.md') ? local.slice(0, -9) : local.replace(/^_shared\//, 'shared/').replace(/\.md$/, '');
        if (files.has(ref)) throw new Error('创作指导引用重复。');
        files.set(ref, { path, text: readFileSync(path, 'utf8') });
      }
    }
  }
  scan(root);
  const byPath = new Map([...files].map(([ref, row]) => [resolve(row.path), ref]));
  const title = (ref: string) => /^#\s+(.+)$/m.exec(files.get(ref)!.text)?.[1] ?? ref;
  for (const topic of catalog.topics) if (!files.has(topic.guideRef)) throw new Error(`创作指导入口缺失：${topic.guideRef}`);
  return { catalog: structuredClone(catalog), read(ref) {
    const file = files.get(ref); if (!file) return undefined;
    const related = new Map<string, GuideSummary>();
    const body = file.text.replace(/^---\n[\s\S]*?\n---\n/, '');
    const content = body.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (original, label: string, target: string) => {
      if (/^https?:\/\//.test(target) || target.startsWith('#')) return original;
      const [local] = target.split('#');
      const targetRef = byPath.get(resolve(dirname(file.path), local!)) ?? (/^[a-z][a-z0-9-]*\.md$/.test(local!) ? byPath.get(join(root, '_shared', local!)) : undefined);
      if (!targetRef) {
        if (local === 'references/contracts.md') return `${label}（使用当前工具公开的输入 Schema；本地技能接入包另附逐项参数文件）`;
        throw new Error(`创作指导存在无效引用：${ref} → ${target}`);
      }
      related.set(targetRef, { guideRef: targetRef, title: title(targetRef), purpose: label });
      return `[${label}](narrativeos-guide:${targetRef})`;
    });
    return { guideRef: ref, title: title(ref), content, relatedGuides: [...related.values()] };
  } };
}
