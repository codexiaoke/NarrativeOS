import type { DirectorShot, MediaGenerationWorkspace } from '@narrativeos/contracts';

/** Preview current pending candidates without turning them into adopted frames. */
export function pendingFrameCandidate(
  media: MediaGenerationWorkspace,
  shot: DirectorShot,
  kind: 'start' | 'end',
) {
  const panel = shot[kind];
  if (!panel || panel.artifact) return undefined;
  return media.jobs
    .filter((job) => {
      const binding = job.contextSnapshot.storyboardBinding as
        { expectedCurrentPanelVersionId?: string; unitId?: string } | undefined;
      return (
        job.targetType === 'storyboard_panel' &&
        job.targetId === panel.panelVersionId &&
        binding?.expectedCurrentPanelVersionId === panel.panelVersionId &&
        shot.units.some(
          (unit) =>
            unit.unitId === binding.unitId && unit.panelVersionIds.includes(panel.panelVersionId),
        )
      );
    })
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((job) => job.candidates)
    .find((candidate) => candidate.mediaKind === 'image' && candidate.status === 'pending');
}
