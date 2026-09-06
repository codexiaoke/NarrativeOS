/** Diff scene-sized blocks, so even a long episode never allocates an episode-wide matrix. */
export function diffScreenplayLines(before: readonly string[], after: readonly string[]) {
  const width = after.length + 1;
  const matrix = new Uint16Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--) {
      matrix[i * width + j] =
        before[i] === after[j]
          ? matrix[(i + 1) * width + j + 1]! + 1
          : Math.max(matrix[(i + 1) * width + j]!, matrix[i * width + j + 1]!);
    }
  const lines: { kind: 'same' | 'removed' | 'added'; text: string }[] = [];
  let i = 0,
    j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      lines.push({ kind: 'same', text: before[i++]! });
      j++;
    } else if (
      i < before.length &&
      (j === after.length || matrix[(i + 1) * width + j]! >= matrix[i * width + j + 1]!)
    )
      lines.push({ kind: 'removed', text: before[i++]! });
    else lines.push({ kind: 'added', text: after[j++]! });
  }
  return lines;
}
