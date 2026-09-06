import { describe, expect, it } from 'vitest';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import { narrativeCallableToolName } from '@narrativeos/runtime-dsh';
import { savedEpisodeQualityAccepted } from './saved-quality';

const current = {
  versionId: 'saved-v2',
  versionNumber: 2,
  content: { episodeNumber: 1 },
};
const accepted = {
  episodeAccepted: true,
  acceptanceScope: 'literary_draft',
  editorial: { durationSupport: 'supported' },
  episodeNumber: 1,
  currentEpisode: { episodeNumber: 1, version: 2, versionId: 'saved-v2' },
};

function review(
  output: unknown = accepted,
  {
    callId = 'quality-call',
    toolName = narrativeCallableToolName('screenplay.check_quality'),
    failed = false,
  } = {},
): RuntimeEvent[] {
  const identity = { callId, runId: 'writing-run', sessionId: 'writing-session' };
  return [
    { ...identity, type: 'tool.started', toolName },
    { ...identity, type: 'tool.completed', failed, output: JSON.stringify(output) },
  ];
}

describe('saved screenplay quality acceptance', () => {
  it('rejects a legacy or uncertain duration claim even when it carries episodeAccepted=true', () => {
    for (const editorial of [
      undefined,
      { durationSupport: 'uncertain' },
      { durationSupport: 'insufficient' },
    ]) {
      expect(savedEpisodeQualityAccepted(review({ ...accepted, editorial }), current)).toBe(false);
    }
    expect(
      savedEpisodeQualityAccepted(review({ ...accepted, acceptanceScope: undefined }), current),
    ).toBe(false);
  });
  it('requires a real quality check for the exact saved episode and version', () => {
    expect(savedEpisodeQualityAccepted(review(), current)).toBe(true);
    expect(savedEpisodeQualityAccepted(review(), undefined)).toBe(false);
    expect(savedEpisodeQualityAccepted([], current)).toBe(false);
    for (const currentEpisode of [
      { ...accepted.currentEpisode, versionId: 'saved-v1' },
      { ...accepted.currentEpisode, version: 1 },
      { ...accepted.currentEpisode, episodeNumber: 2 },
    ])
      expect(savedEpisodeQualityAccepted(review({ ...accepted, currentEpisode }), current)).toBe(
        false,
      );
    expect(savedEpisodeQualityAccepted(review({ ...accepted, episodeNumber: 2 }), current)).toBe(
      false,
    );
  });

  it('does not reuse an earlier acceptance after a later rejection, failure or unfinished check', () => {
    for (const latest of [
      review({ ...accepted, episodeAccepted: false }, { callId: 'latest' }),
      review(accepted, { callId: 'latest', failed: true }),
      review(accepted, { callId: 'latest' }).slice(0, 1),
    ])
      expect(savedEpisodeQualityAccepted([...review(), ...latest], current)).toBe(false);
  });

  it('ignores unrelated tool outputs and correlates completions by run and session', () => {
    const unrelated = review(accepted, {
      callId: 'other',
      toolName: narrativeCallableToolName('screenplay.read_draft'),
    });
    expect(savedEpisodeQualityAccepted(unrelated, current)).toBe(false);
    expect(savedEpisodeQualityAccepted([...review(), ...unrelated], current)).toBe(true);
    const [started, completed] = review();
    for (const identity of [{ runId: 'another-run' }, { sessionId: 'another-session' }])
      expect(savedEpisodeQualityAccepted([started!, { ...completed!, ...identity }], current)).toBe(
        false,
      );
  });

  it('treats missing or malformed receipts as incomplete rather than crashing or accepting them', () => {
    for (const output of ['not json', undefined, '{}', '{"episodeAccepted":true}', 'null']) {
      const [started, completed] = review();
      if (completed?.type !== 'tool.completed') throw new Error('Missing test completion');
      expect(savedEpisodeQualityAccepted([started!, { ...completed, output }], current)).toBe(
        false,
      );
    }
  });
});
