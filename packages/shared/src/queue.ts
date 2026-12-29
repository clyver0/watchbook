import type { WatchStatus } from './types.js';

export interface QueuePositionable {
  id: string;
  status: WatchStatus;
  position: number | null;
  createdAt: string;
}

function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function compactActivePositions<T extends QueuePositionable>(
  items: readonly T[],
): T[] {
  const active: T[] = [];
  const completed: T[] = [];

  for (const item of items) {
    if (item.status === 'completed') {
      completed.push(
        item.position === null ? { ...item } : { ...item, position: null },
      );
    } else {
      active.push({ ...item });
    }
  }

  active.sort((a, b) => {
    const posA = a.position ?? Number.MAX_SAFE_INTEGER;
    const posB = b.position ?? Number.MAX_SAFE_INTEGER;
    if (posA !== posB) return posA - posB;

    const createdCmp = compareStrings(a.createdAt, b.createdAt);
    if (createdCmp !== 0) return createdCmp;

    return compareStrings(a.id, b.id);
  });

  const normalizedActive = active.map((item, index) => ({
    ...item,
    position: index,
  }));

  return [...normalizedActive, ...completed];
}

export function reorderActiveItems<T extends QueuePositionable>(
  items: readonly T[],
  itemId: string,
  toPosition: number,
): T[] {
  const compacted = compactActivePositions(items);
  const active = compacted.filter((item) => item.status !== 'completed');
  const completed = compacted.filter((item) => item.status === 'completed');

  if (!Number.isInteger(toPosition) || toPosition < 0 || toPosition >= active.length) {
    throw new RangeError(
      `Invalid target position ${toPosition}; expected integer in [0, ${Math.max(0, active.length - 1)}]`,
    );
  }

  const fromIndex = active.findIndex((item) => item.id === itemId);
  if (fromIndex === -1) {
    throw new Error(
      `Active item "${itemId}" not found (missing or already completed)`,
    );
  }

  const reordered = [...active];
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toPosition, 0, moved);

  const normalizedActive = reordered.map((item, index) => ({
    ...item,
    position: index,
  }));

  return [...normalizedActive, ...completed];
}
