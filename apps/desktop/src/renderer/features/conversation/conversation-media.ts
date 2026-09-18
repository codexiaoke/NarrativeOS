import {
  characterReferenceSnapshotSchema,
  comfyUiImageBindingsSchema,
  imageCropReceiptSchema,
  type MediaGenerationJob,
  type MediaGenerationWorkspace,
} from '@narrativeos/contracts';

export interface ConversationMediaItem {
  readonly kind: string;
  readonly name?: string | undefined;
  readonly input?: Readonly<Record<string, unknown>> | undefined;
  readonly output?: string | undefined;
  readonly status?: string | undefined;
}

export interface ConversationMediaCandidateEntry {
  readonly candidate: MediaGenerationJob['candidates'][number];
  readonly job: MediaGenerationJob;
}

const MEDIA_GENERATION_OPERATIONS = [
  'crop_reference_image',
  'create_job',
  'retry_job',
  'get_workspace',
  'inspect_image',
  'adopt_candidate',
  'present_candidates',
] as const;

function operation(name: string | undefined): string | null {
  if (name === undefined) return null;
  for (const candidate of MEDIA_GENERATION_OPERATIONS) {
    if (name === `media_generation.${candidate}`) return candidate;
    const wirePrefix = `mcp__narrativeos__media_generation_${candidate}`.slice(0, 51);
    if (
      name.startsWith(`${wirePrefix}_`) &&
      /^[a-f0-9]{12}$/u.test(name.slice(wirePrefix.length + 1))
    )
      return candidate;
  }
  return null;
}

export function hasConversationMedia(items: readonly ConversationMediaItem[]) {
  return items.some((item) => item.kind === 'tool' && operation(item.name) !== null);
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function output(item: ConversationMediaItem): Record<string, unknown> {
  try {
    return record(JSON.parse(item.output ?? '{}'));
  } catch {
    return {};
  }
}

function presentationReceipt(item: ConversationMediaItem): {
  readonly candidateIds: readonly string[];
  readonly title: string | null;
} | null {
  if (
    item.kind !== 'tool' ||
    item.status === 'error' ||
    operation(item.name) !== 'present_candidates'
  )
    return null;
  const presentation = record(output(item).presentation);
  if (
    !Array.isArray(presentation.candidateIds) ||
    presentation.candidateIds.length < 1 ||
    presentation.candidateIds.length > 6 ||
    presentation.candidateIds.some((candidateId) => typeof candidateId !== 'string') ||
    new Set(presentation.candidateIds).size !== presentation.candidateIds.length
  )
    return null;
  if (presentation.title !== undefined && typeof presentation.title !== 'string') return null;
  return {
    candidateIds: presentation.candidateIds as string[],
    title: typeof presentation.title === 'string' ? presentation.title : null,
  };
}

export function hasConversationMediaPresentation(items: readonly ConversationMediaItem[]) {
  return items.some((item) => presentationReceipt(item) !== null);
}

export function conversationMediaPresentation(
  item: ConversationMediaItem,
  workspace: MediaGenerationWorkspace,
): {
  readonly entries: readonly ConversationMediaCandidateEntry[];
  readonly title: string | null;
} | null {
  const receipt = presentationReceipt(item);
  if (receipt === null) return null;
  const entries: ConversationMediaCandidateEntry[] = [];
  for (const candidateId of receipt.candidateIds) {
    const job = workspace.jobs.find(
      (entry) =>
        entry.projectId === workspace.projectId &&
        entry.candidates.some((candidate) => candidate.id === candidateId),
    );
    const candidate = job?.candidates.find((entry) => entry.id === candidateId);
    if (job === undefined || candidate === undefined) return null;
    entries.push({ candidate, job });
  }
  return { entries, title: receipt.title };
}

// Resolve persisted tool receipts against the current project's verified workspace.
// Never turn arbitrary model prose, URLs, or cross-project artifact IDs into media.
export function conversationMediaJobs(
  items: readonly ConversationMediaItem[],
  workspace: MediaGenerationWorkspace,
): MediaGenerationJob[] {
  const explicitIds = new Set<string>();
  const workspaceIds = new Set<string>();
  const add = (set: Set<string>, value: unknown) => {
    if (typeof value === 'string') set.add(value);
  };
  for (const item of items) {
    if (item.kind !== 'tool' || item.status === 'error') continue;
    const op = operation(item.name);
    if (op === null) continue;
    const result = output(item);
    if (op === 'create_job' || op === 'retry_job') {
      add(explicitIds, record(result.job).id);
      add(explicitIds, result.id);
      add(explicitIds, item.input?.jobId);
    } else if (op === 'get_workspace') {
      if (typeof item.input?.jobId === 'string') add(explicitIds, item.input.jobId);
      else if (Array.isArray(result.jobs))
        for (const job of result.jobs) add(workspaceIds, record(job).id);
    } else if (op === 'present_candidates') {
      const receipt = presentationReceipt(item);
      if (receipt === null) continue;
      for (const candidateId of receipt.candidateIds) {
        const job = workspace.jobs.find((entry) =>
          entry.candidates.some((candidate) => candidate.id === candidateId),
        );
        if (job !== undefined) explicitIds.add(job.id);
      }
    } else {
      for (const job of workspace.jobs) {
        if (
          job.candidates.some((candidate) =>
            op === 'inspect_image'
              ? candidate.artifactId === item.input?.artifactId
              : candidate.id === item.input?.candidateId,
          )
        )
          explicitIds.add(job.id);
      }
    }
  }
  const ids = explicitIds.size > 0 ? explicitIds : workspaceIds;
  return workspace.jobs.filter((job) => job.projectId === workspace.projectId && ids.has(job.id));
}

/** Resolve only the persisted, physically bound reference for this character job. */
export function conversationMediaReference(
  job: MediaGenerationJob,
  workspace: MediaGenerationWorkspace,
) {
  if (job.projectId !== workspace.projectId || job.targetType !== 'character') return null;
  const parsed = characterReferenceSnapshotSchema.safeParse(job.contextSnapshot.characterReference);
  const bindings = comfyUiImageBindingsSchema.safeParse(job.contextSnapshot.workflowInputArtifacts);
  if (!parsed.success || !bindings.success) return null;
  const ref = parsed.data;
  if (
    ref.targetId !== job.targetId ||
    ref.lookId !== job.contextSnapshot.lookId ||
    ref.visualVersionId !== job.contextSnapshot.visualVersionId
  )
    return null;
  const source = workspace.jobs.find(
    (entry) => entry.id === ref.sourceJobId && entry.projectId === workspace.projectId,
  );
  if (
    !source?.candidates.some(
      (candidate) =>
        candidate.id === ref.candidateId &&
        candidate.artifactId === ref.artifactId &&
        candidate.sha256 === ref.sha256,
    )
  )
    return null;
  if (
    !bindings.data.some(
      (binding) =>
        binding.artifactId === ref.artifactId &&
        binding.expectedSha256 === ref.sha256 &&
        JSON.stringify(binding.crop) === JSON.stringify(ref.crop),
    )
  )
    return null;
  return {
    artifactId: ref.crop?.artifactId ?? ref.artifactId,
    sha256: ref.crop?.sha256 ?? ref.sha256,
    label: ref.crop === undefined ? '参考原图' : '实际使用的裁切参考图',
  };
}

/** A crop receipt previews only the project-scoped bytes and digest returned by the tool. */
export function conversationMediaCrops(items: readonly ConversationMediaItem[]) {
  const crops = new Map<string, { artifactId: string; sha256: string }>();
  for (const item of items) {
    if (
      item.kind !== 'tool' ||
      item.status === 'error' ||
      operation(item.name) !== 'crop_reference_image'
    )
      continue;
    const result = output(item);
    const crop = imageCropReceiptSchema.safeParse(result.crop);
    if (
      !crop.success ||
      result.sourceArtifactId !== item.input?.artifactId ||
      result.sourceSha256 !== item.input?.expectedSha256
    )
      continue;
    crops.set(crop.data.artifactId, { artifactId: crop.data.artifactId, sha256: crop.data.sha256 });
  }
  return [...crops.values()];
}
