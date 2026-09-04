import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AppFrame,
  type AppFrameLayoutActions,
  type AppFrameLayoutState,
  type AppFrameSessionState,
  type AppFrameSidebarProps,
} from './AppFrame.tsx';
import {
  clampWidth,
  DETAILS_DEFAULT,
  DETAILS_MAX,
  DETAILS_MIN,
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
} from './columns.ts';

export interface DshAppFrameProps {
  sessionId?: string | undefined;
  sessionBlank?: boolean | undefined;
  detailsAvailable?: boolean | undefined;
  detailsOwnerId?: string | undefined;
  detailsOpen?: boolean | undefined;
  detailsExpanded?: boolean | undefined;
  renderSidebar(props: AppFrameSidebarProps & { toggleSidebar(): void }): ReactNode;
  conversation: ReactNode;
  details?: ReactNode;
  overlay?: ReactNode;
}

/** Mount the imported official DSH AppFrame with an NarrativeOS-owned state and slot adapter. */
export function DshAppFrame(props: DshAppFrameProps) {
  const [panels, setPanels] = useState<AppFrameLayoutState>({
    sidebar: SIDEBAR_DEFAULT,
    details: 0,
    narrow: false,
    narrowExpanded: false,
  });
  const actions = useMemo<AppFrameLayoutActions>(
    () => ({
      setSidebar: (px) =>
        setPanels((current) => ({
          ...current,
          sidebar: clampWidth(px, SIDEBAR_MIN, SIDEBAR_MAX),
        })),
      setDetails: (px) =>
        setPanels((current) => ({
          ...current,
          details: clampWidth(px, DETAILS_MIN, DETAILS_MAX),
        })),
      setNarrow: (narrow) =>
        setPanels((current) =>
          current.narrow === narrow ? current : { ...current, narrow, narrowExpanded: false },
        ),
      closeDetails: () =>
        setPanels((current) => (current.details === 0 ? current : { ...current, details: 0 })),
    }),
    [],
  );

  const toggleSidebar = (): void => {
    setPanels((current) =>
      current.narrow
        ? { ...current, narrowExpanded: !current.narrowExpanded }
        : { ...current, sidebar: current.sidebar === 0 ? SIDEBAR_DEFAULT : 0 },
    );
  };

  useEffect(() => {
    setPanels((current) => {
      const details = props.detailsOpen === true ? DETAILS_DEFAULT : 0;
      return current.details === details ? current : { ...current, details };
    });
  }, [props.detailsOpen]);

  const sessions = useMemo<AppFrameSessionState>(() => {
    const ownerId = props.detailsOwnerId ?? props.sessionId;
    if (ownerId === undefined) return { current: undefined, byId: {} };
    const blank =
      props.detailsAvailable === undefined
        ? (props.sessionBlank ?? false)
        : !props.detailsAvailable;
    return {
      current: ownerId,
      byId: { [ownerId]: { blank } },
    };
  }, [props.detailsAvailable, props.detailsOwnerId, props.sessionBlank, props.sessionId]);

  const useStore = <S,>(selector: (state: AppFrameLayoutState) => S): S => selector(panels);
  const useSessions = <S,>(selector: (state: AppFrameSessionState) => S): S => selector(sessions);

  return (
    <AppFrame
      actions={actions}
      detailsExpanded={props.detailsExpanded}
      renderSlot={(key, ownerProps) => {
        if (key === 'sidebar') {
          return props.renderSidebar({
            ...(ownerProps as AppFrameSidebarProps),
            toggleSidebar,
          });
        }
        if (key === 'conversation') return props.conversation;
        if (key === 'details') return props.details;
        return props.overlay;
      }}
      useSessions={useSessions}
      useStore={useStore}
    />
  );
}
