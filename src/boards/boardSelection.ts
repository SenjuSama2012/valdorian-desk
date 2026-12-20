export interface SelectionAnchor {
  columnId: number;
  swimId: string;
  cardId: number;
}

export interface MarqueeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CardRectEntry {
  cardId: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const MARQUEE_DEADZONE_PX = 6;

export function normalizeMarqueeRect(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
): MarqueeRect {
  const x = Math.min(startX, currentX);
  const y = Math.min(startY, currentY);
  return {
    x,
    y,
    width: Math.abs(currentX - startX),
    height: Math.abs(currentY - startY),
  };
}

export function exceedsMarqueeDeadzone(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  deadzone = MARQUEE_DEADZONE_PX,
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) >= deadzone;
}

export function intersectMarqueeRect(
  marquee: MarqueeRect,
  cardRects: readonly CardRectEntry[],
): number[] {
  const mRight = marquee.x + marquee.width;
  const mBottom = marquee.y + marquee.height;
  const hits: number[] = [];
  const seen = new Set<number>();
  for (const rect of cardRects) {
    if (seen.has(rect.cardId)) {
      continue;
    }
    const overlaps =
      rect.left < mRight &&
      rect.right > marquee.x &&
      rect.top < mBottom &&
      rect.bottom > marquee.y;
    if (overlaps) {
      seen.add(rect.cardId);
      hits.push(rect.cardId);
    }
  }
  return hits;
}

export function toggleCardSelection(
  current: ReadonlySet<number>,
  cardId: number,
): Set<number> {
  const next = new Set(current);
  if (next.has(cardId)) {
    next.delete(cardId);
  } else {
    next.add(cardId);
  }
  return next;
}

export function applyRangeSelection(params: {
  current: ReadonlySet<number>;
  anchor: SelectionAnchor | null;
  columnId: number;
  swimId: string;
  clickedCardId: number;
  cellCardIds: readonly number[];
  additive: boolean;
}): { nextSelection: Set<number>; nextAnchor: SelectionAnchor } {
  const { current, anchor, columnId, swimId, clickedCardId, cellCardIds, additive } = params;
  const sameCell =
    anchor !== null && anchor.columnId === columnId && anchor.swimId === swimId;
  const anchorIdx = sameCell ? cellCardIds.indexOf(anchor.cardId) : -1;
  const clickedIdx = cellCardIds.indexOf(clickedCardId);

  if (sameCell && anchorIdx >= 0 && clickedIdx >= 0) {
    const start = Math.min(anchorIdx, clickedIdx);
    const end = Math.max(anchorIdx, clickedIdx);
    const next = additive ? new Set(current) : new Set<number>();
    for (let i = start; i <= end; i += 1) {
      const id = cellCardIds[i];
      if (id !== undefined) {
        next.add(id);
      }
    }
    return {
      nextSelection: next,
      nextAnchor: anchor,
    };
  }

  const next = additive ? new Set(current) : new Set<number>();
  next.add(clickedCardId);
  return {
    nextSelection: next,
    nextAnchor: { columnId, swimId, cardId: clickedCardId },
  };
}

export function pruneSelection(
  current: ReadonlySet<number>,
  validCardIds: ReadonlySet<number>,
): ReadonlySet<number> {
  if (current.size === 0) {
    return current;
  }
  let changed = false;
  const next = new Set<number>();
  for (const id of current) {
    if (validCardIds.has(id)) {
      next.add(id);
    } else {
      changed = true;
    }
  }
  return changed ? next : current;
}
