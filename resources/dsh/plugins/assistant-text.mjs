/** Remove only a leading model reasoning envelope; quoted/fenced examples remain prose. */
export function stripLeadingThinking(input, streaming = false) {
  let text = input;
  for (;;) {
    const opening = /^\s*<think>/iu.exec(text);
    if (!opening) {
      const pending = text.trimStart().toLowerCase();
      return streaming && pending && '<think>'.startsWith(pending) ? '' : text;
    }
    const tags = /<\/?think>/giu;
    tags.lastIndex = opening[0].length;
    let depth = 1;
    let tag;
    while ((tag = tags.exec(text))) {
      depth += tag[0][1] === '/' ? -1 : 1;
      if (depth === 0) break;
    }
    if (depth !== 0) return '';
    text = text.slice(tags.lastIndex);
  }
}

/** Request-only projection. Original messages, tool calls and replay metadata stay intact. */
export function removeInlineThinkingFromReplay(options) {
  if (process.env.NARRATIVEOS_DSH_INLINE_REASONING !== 'strip-leading-think') return false;
  if (!Array.isArray(options.messages)) return false;
  let changed = false;
  const messages = options.messages.map((message) => {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) return message;
    let leadingText = '';
    let leadingCount = 0;
    for (const block of message.content) {
      if (block.type !== 'text' || typeof block.text !== 'string') break;
      leadingText += block.text;
      leadingCount += 1;
    }
    const visible = stripLeadingThinking(leadingText);
    let removed = leadingText.length - visible.length;
    if (removed === 0) return message;
    changed = true;
    return {
      ...message,
      content: message.content.map((block, index) => {
        if (index >= leadingCount || removed === 0) return block;
        const consumed = Math.min(removed, block.text.length);
        removed -= consumed;
        return { ...block, text: block.text.slice(consumed) };
      }),
    };
  });
  if (changed) options.messages = messages;
  return changed;
}
