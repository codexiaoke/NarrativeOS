import { asRecord } from './json-rpc-client.ts';
import { toolNameMatches } from './tool-names.ts';

/** Share the same terminal candidate evidence between live chat and JSONL recovery. */
export function candidateGenerationFailureFromResult(
  toolName: string,
  output: string,
  pendingScopes: Set<string>,
): string | undefined {
  const operation = [
    { start: 'directing.start_scene_design', query: 'directing.get_scene' },
    { start: 'storyboard.start_scene_shots', query: 'storyboard.get_shot_candidate' },
    { start: 'storyboard.start_scene_board', query: 'storyboard.get_panel_candidate' },
  ].find(
    ({ start, query }) => toolNameMatches(toolName, start) || toolNameMatches(toolName, query),
  );
  if (!operation) return undefined;
  let receipt: Readonly<Record<string, unknown>> | undefined;
  try {
    receipt = asRecord(JSON.parse(output));
  } catch {
    return undefined;
  }
  const scene = asRecord(receipt?.scene);
  const scope =
    Number.isInteger(scene?.episodeNumber) && Number.isInteger(scene?.sceneNumber)
      ? `${operation.start}:${scene!.episodeNumber}:${scene!.sceneNumber}`
      : undefined;
  const starts = toolNameMatches(toolName, operation.start);
  if (starts && receipt?.status === 'running' && scope) pendingScopes.add(scope);
  const failure = asRecord(receipt?.candidateGenerationFailure);
  // Reading an old failure must not prevent a new generation request.
  if (
    (starts || (scope !== undefined && pendingScopes.has(scope))) &&
    receipt?.status === 'failed' &&
    receipt.candidate === null &&
    typeof failure?.message === 'string' &&
    failure.message.trim() !== '' &&
    typeof failure.code === 'string' &&
    failure.code === receipt.issueCode
  )
    return failure.message;
  return undefined;
}
