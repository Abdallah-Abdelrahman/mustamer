// D80 (F92): drag-to-swap geometry. Rows and the centre are in the timeline's content coordinates (pt).
export type RowBox = { y: number; h: number };

const inside = (r: RowBox | undefined, y: number) => !!r && y >= r.y && y <= r.y + r.h;

// The other movable row under the lifted row's centre; none while the centre is still in its own slot.
export function dropTarget(rows: Record<string, RowBox>, liftedId: string, centreY: number, movableIds: string[]): string | undefined {
  if (inside(rows[liftedId], centreY)) return undefined;
  return movableIds.find((id) => id !== liftedId && inside(rows[id], centreY));
}

export const EDGE = 60;
const MAX_STEP = 12;

// Points to scroll this frame while the finger is held within EDGE of the viewport's top or bottom: faster nearer
// the edge, never past the content ends. `fingerY` is in the viewport, `offset` the current scroll offset.
export function autoScrollStep(fingerY: number, viewport: number, contentH: number, offset: number): number {
  const near = (d: number) => Math.round(MAX_STEP * Math.min(1, (EDGE - d) / EDGE));
  if (fingerY < EDGE) return -Math.min(near(Math.max(0, fingerY)), offset) || 0;
  if (fingerY > viewport - EDGE) return Math.min(near(Math.max(0, viewport - fingerY)), Math.max(0, contentH - viewport - offset));
  return 0;
}
