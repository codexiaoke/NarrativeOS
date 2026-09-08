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

function operation(name: string | undefined): string | null {
  if (name === undefined) return null;
  if (
    name === 'media_generation.crop_reference_image' ||
    /^mcp__narrativeos__media_generation_crop_reference_i_[a-f0-9]{12}$/u.test(name)
  )
    return 'crop_reference_image';
  const match =
    /^(?:media_generation\.|mcp__narrativeos__media_generation_)(create_job|retry_job|get_workspace|inspect_image|adopt_candidate)(?:_[a-f0-9]+)?$/u.exec(
      name,
    );
  return match?.[1] ?? null;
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
