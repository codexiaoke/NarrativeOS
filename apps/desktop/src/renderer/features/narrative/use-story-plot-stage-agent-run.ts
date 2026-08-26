import { useCallback, useRef, useState } from 'react';

import type {
  ExecutableStoryPlotStageId,
  StoryPlotStageAgentWorkspace,
} from '@narrativeos/contracts';

import {
  resolveGlobalTextModel,
  storyAgentRunFailureMessage,
  useGlobalTextModel,
} from './global-text-model';

export function useStoryPlotStageAgentRun(input: {
  readonly cloudAllowed: boolean;
  readonly onWorkspaceChange: (workspace: StoryPlotStageAgentWorkspace) => void;
  readonly projectId: string;
  readonly stageId: ExecutableStoryPlotStageId;
}): {
  readonly busy: boolean;
  readonly error: string | null;
  readonly sendInstruction: (instruction: string) => Promise<boolean>;
} {
  const { cloudAllowed, onWorkspaceChange, projectId, stageId } = input;
  const { configuration, loadError } = useGlobalTextModel();
  const inFlightRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  const sendInstruction = useCallback(
    async (instruction: string): Promise<boolean> => {
      const normalizedInstruction = instruction.trim();
      if (normalizedInstruction.length === 0 || inFlightRef.current) return false;
      const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
      if (!resolution.ok) {
        setRunError(resolution.message);
        return false;
      }
      inFlightRef.current = true;
      setBusy(true);
      setRunError(null);
      try {
        onWorkspaceChange(
          await window.narrativeOS.narrative.startStoryPlotStageAgentRun({
            idempotencyKey: crypto.randomUUID(),
            instruction: normalizedInstruction,
            projectId,
            provider: resolution.provider,
            stageId,
          }),
        );
        return true;
      } catch (error) {
        setRunError(storyAgentRunFailureMessage(error, configuration?.settings));
        return false;
      } finally {
        inFlightRef.current = false;
        setBusy(false);
      }
    },
    [cloudAllowed, configuration, onWorkspaceChange, projectId, stageId],
  );

  return { busy, error: runError ?? loadError, sendInstruction };
}
