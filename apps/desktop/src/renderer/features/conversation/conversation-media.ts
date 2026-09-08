import type { MediaGenerationJob, MediaGenerationWorkspace } from '@narrativeos/contracts';

export interface ConversationMediaItem {
  readonly kind: string;
  readonly name?: string | undefined;
  readonly input?: Readonly<Record<string, unknown>> | undefined;
  readonly output?: string | undefined;
  readonly status?: string | undefined;
}

function operation(name: string | undefined): string | null {
  if (name === undefined) return null;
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
