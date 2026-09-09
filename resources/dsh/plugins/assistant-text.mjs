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
