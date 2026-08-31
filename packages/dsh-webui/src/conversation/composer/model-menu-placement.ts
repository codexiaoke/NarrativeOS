export type ModelSubmenuSide = 'left' | 'right';

export interface ModelSubmenuPlacement {
  readonly boundaryLeft: number;
  readonly boundaryRight: number;
  readonly gap: number;
  readonly menuLeft: number;
  readonly menuRight: number;
  readonly submenuWidth: number;
}

/** Keep the nested model menu inside the composer's visible horizontal boundary. */
export function resolveModelSubmenuSide({
  boundaryLeft,
  boundaryRight,
  gap,
  menuLeft,
  menuRight,
  submenuWidth,
}: ModelSubmenuPlacement): ModelSubmenuSide {
  const requiredSpace = submenuWidth + gap;
  const leftSpace = Math.max(0, menuLeft - boundaryLeft);
  const rightSpace = Math.max(0, boundaryRight - menuRight);

  if (rightSpace >= requiredSpace) return 'right';
  if (leftSpace >= requiredSpace) return 'left';
  return rightSpace > leftSpace ? 'right' : 'left';
}
