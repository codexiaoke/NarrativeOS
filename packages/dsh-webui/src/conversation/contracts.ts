import type { ReactNode } from 'react';

/** DSH assistant content contract kept independent from its Cordis client runtime. */
export type AssistantBlock =
  | { kind: 'text'; text: string }
  | { kind: 'reasoning'; text: string }
  | { kind: 'image'; attachment: unknown }
  | { kind: 'tool-call'; callId: string; name: string; argsRaw: string }
  | { kind: 'other'; block: unknown };

export type ConversationTranslate = (
  key: string,
  variables?: Readonly<Record<string, number | string>>,
) => string;

export type RenderMessageImages = (owner: {
  images: readonly { readonly attachment: unknown }[];
  align: 'start' | 'end';
}) => ReactNode;

export interface CommandRowNode {
  name?: string;
  outcome: null | { kind: 'ok' | 'error'; text?: string };
}
