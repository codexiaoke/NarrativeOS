import { BusinessError } from '@narrativeos/contracts/common';
import type { GuidanceReadInput, GuidanceReadOutput } from '@narrativeos/contracts/guidance';
import type { GuidanceCatalog } from '../../ports/guidance.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { inCapabilityProfile } from '../capabilities/profiles.js';

export function createGuidance(catalog?: GuidanceCatalog) {
  return { read(input: GuidanceReadInput, ctx: ExecutionContext): GuidanceReadOutput {
    authorize(ctx, 'read');
    if (!catalog) throw new BusinessError({ code: 'NOT_FOUND', message: '当前安装缺少创作指导资源，请修复或更新安装。', retryable: false });
    if (input.resourceVersion !== undefined && input.resourceVersion !== catalog.catalog.resourceVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '创作指导已经更新，请从开头读取新版本。', retryable: false });
    const topic = catalog.catalog.topics.find(row => row.topic === input.topic);
    const guide = topic && catalog.read(input.guideRef ?? topic.guideRef);
    if (!topic || !guide) throw new BusinessError({ code: 'NOT_FOUND', message: '未找到这份发行指导，请使用本次返回的 guideRef。', retryable: false });
    const offset = input.offset ?? 0, limit = input.limit ?? 10000;
    if (offset > guide.content.length) throw new BusinessError({ code: 'INVALID_INPUT', message: '指导读取位置已超出正文，请重新从开头读取。', retryable: false });
    let end = Math.min(offset + limit, guide.content.length);
    if (end < guide.content.length && /[\uD800-\uDBFF]/.test(guide.content[end - 1] ?? '')) end--;
    const profile = ctx.capabilityProfile ?? 'full';
    return { resourceVersion: catalog.catalog.resourceVersion, topic: input.topic, profile, guideRef: guide.guideRef, title: guide.title,
      content: guide.content.slice(offset, end), offset, totalCharacters: guide.content.length, nextOffset: end < guide.content.length ? end : null,
      relatedGuides: structuredClone(guide.relatedGuides), topics: input.topic === 'start' ? structuredClone(catalog.catalog.topics) : [],
      actions: topic.actions.map(name => ({ name, inCurrentProfile: inCapabilityProfile(name, profile) })),
      message: '这是当前任务的方法指导，不是已执行回执。正文中的 narrativeos-guide: 引用用本工具的 guideRef 按需读取；nextOffset 非空时带 resourceVersion 继续本份指导。任务由当前客户端模型理解，软件不按关键词分派创作。actions 仅标明固定集合，实际权限与启用状态以工具发现为准；不在集合的管理操作可在网页完成，完整接入使用 --profile full。' };
  } };
}
