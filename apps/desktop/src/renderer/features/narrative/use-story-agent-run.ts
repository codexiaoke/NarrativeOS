import { useCallback, useRef, useState } from 'react';

import type { StoryAgentWorkspace } from '@narrativeos/contracts';

import {
  resolveGlobalTextModel,
  storyAgentRunFailureMessage,
  useGlobalTextModel,
} from './global-text-model';

export function useStoryAgentRun(input: {
  readonly cloudAllowed: boolean;
  readonly onWorkspaceChange: (workspace: StoryAgentWorkspace) => void;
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
          await window.narrativeOS.narrative.startStoryAgentRun({
            idempotencyKey: crypto.randomUUID(),
            instruction: normalizedInstruction,
            projectId,
            provider: resolution.provider,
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
