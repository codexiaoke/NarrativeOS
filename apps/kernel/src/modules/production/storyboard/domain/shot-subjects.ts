/** Formal staged subjects include participants, placed entities and explicitly referenced gaze/interaction targets. */
export function collectSceneShotSubjectEntityIds(staging: {
  readonly participants: readonly {
    readonly storyEntityId: string;
    readonly initialEyelineTargetEntityId?: string | null;
  }[];
  readonly movements?: readonly { readonly interactionEntityId: string | null }[];
  readonly spatialAnchors: readonly { readonly storyEntityId: string | null }[];
}): readonly string[] {
  return [
    ...new Set([
      ...staging.participants.map((participant) => participant.storyEntityId),
      ...staging.spatialAnchors.flatMap((anchor) =>
        anchor.storyEntityId === null ? [] : [anchor.storyEntityId],
      ),
      ...staging.participants.flatMap((participant) =>
        participant.initialEyelineTargetEntityId == null
          ? []
          : [participant.initialEyelineTargetEntityId],
      ),
      ...(staging.movements ?? []).flatMap((movement) =>
        movement.interactionEntityId === null ? [] : [movement.interactionEntityId],
      ),
    ]),
  ];
}
