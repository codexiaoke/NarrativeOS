import { useCallback, useRef, useState } from 'react';

import type { StoryStageAgentWorkspace } from '@narrativeos/contracts';

import {
  resolveGlobalTextModel,
  storyAgentRunFailureMessage,
  useGlobalTextModel,
} from './global-text-model';

export function useWorldAgentRun(input: {
  readonly cloudAllowed: boolean;
  readonly onWorkspaceChange: (workspace: StoryStageAgentWorkspace) => void;
  readonly projectId: string;
}): {
  readonly busy: boolean;
  readonly error: string | null;
  readonly sendInstruction: (instruction: string) => Promise<boolean>;
} {
  const { cloudAllowed, onWorkspaceChange, projectId } = input;
  const { configuration, loadError } = useGlobalTextModel();
  const inFlightRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  const sendInstruction = useCallback(
    async (instruction: string): Promise<boolean> => {
      const normalized = instruction.trim();
      if (normalized.length === 0 || inFlightRef.current) return false;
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
          await window.narrativeOS.narrative.startStoryStageAgentRun({
            idempotencyKey: crypto.randomUUID(),
            instruction: normalized,
            projectId,
            provider: resolution.provider,
            stageId: 'world_building',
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
    [cloudAllowed, configuration, onWorkspaceChange, projectId],
  );

  return { busy, error: runError ?? loadError, sendInstruction };
}
