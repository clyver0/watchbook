import { getLocalIsoDate } from '@watchbook/shared';

export interface Clock {
  nowMs(): number;
  nowIso(): string;
  todayIso(): string;
}

export function createSystemClock(): Clock {
  return {
    nowMs: () => Date.now(),
    nowIso: () => new Date().toISOString(),
    todayIso: () => getLocalIsoDate(new Date()),
  };
}
