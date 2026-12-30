import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Client } from '@libsql/client';
import {
  AddWatchItemResponseSchema,
  AuthResponseSchema,
  CreateInviteResponseSchema,
  RefreshDailyResponseSchema,
  TeamResponseSchema,
  WatchlistResponseSchema,
  type AddWatchItemRequest,
  type AddWatchItemResponse,
  type AuthResponse,
  type CreateInviteResponse,
  type RefreshDailyRequest,
  type RefreshDailyResponse,
  type TeamKind,
  type TeamSummary,
  type UpdateWatchItemRequest,
  type WatchlistResponse,
} from '@watchbook/shared';
import { expect } from 'vitest';
import { createApp } from '../../apps/server/src/app.js';
import { createDbClient } from '../../apps/server/src/db/client.js';
import { initSchema } from '../../apps/server/src/db/schema.js';

export const TEST_JWT_SECRET = 'watchbook-acceptance-test-jwt-secret-32chars';

export class FakeClock {
  private currentMs: number;

  constructor(initialIso = '2026-12-28T10:00:00.000Z') {
    this.currentMs = Date.parse(initialIso);
  }

  nowMs = (): number => this.currentMs;

  nowIso = (): string => new Date(this.currentMs).toISOString();

  todayIso = (): string => this.nowIso().slice(0, 10);

  setIso(iso: string): void {
    this.currentMs = Date.parse(iso);
  }

  advanceMs(ms: number): void {
    this.currentMs += ms;
  }

  advanceHours(hours: number): void {
    this.advanceMs(hours * 3600 * 1000);
  }

  advanceDays(days: number): void {
    this.advanceMs(days * 24 * 3600 * 1000);
  }
}

/**
 * Offline stub fetch that prevents accidental real-internet requests during
 * queue/auth/sync acceptance tests.
 */
export const offlineStubFetch: typeof fetch = async (input) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (url.includes('v3-cinemeta.strem.io/catalog/')) {
    return new Response(JSON.stringify({ metas: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.includes('apis.justwatch.com/graphql')) {
    return new Response(JSON.stringify({ data: { popularTitles: { edges: [] } } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.includes('watchhub.strem.io/stream/')) {
    return new Response(JSON.stringify({ streams: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({ error: 'Offline test stub' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });
};

export type AppInstance = ReturnType<typeof createApp>;

export interface TestAppContext {
  db: Client;
  app: AppInstance;
  clock: FakeClock;
  close: () => Promise<void>;
}

export async function createMemoryContext(options?: {
  clock?: FakeClock;
  httpFetch?: typeof fetch;
}): Promise<TestAppContext> {
  const clock = options?.clock ?? new FakeClock();
  const httpFetch = options?.httpFetch ?? offlineStubFetch;
  const db = createDbClient(':memory:');
  await initSchema(db);
  const app = createApp({
    db,
    clock,
    httpFetch,
    config: {
      jwtSecret: TEST_JWT_SECRET,
      defaultCountry: 'BR',
      serveStatic: false,
    },
  });

  return {
    db,
    app,
    clock,
    close: async () => {
      db.close();
    },
  };
}

export function createTempDbFile(): { dir: string; dbPath: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watchbook-acceptance-'));
  const dbPath = path.join(dir, 'watchbook.db');
  return {
    dir,
    dbPath,
    cleanup: () => {
      try {
        fs.rmSync(dir, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 50,
        });
      } catch {
        // Windows SQLite file handles can linger briefly after close()
      }
    },
  };
}

export async function createFileContext(
  dbPath: string,
  options?: {
    clock?: FakeClock;
    httpFetch?: typeof fetch;
  },
): Promise<TestAppContext> {
  const clock = options?.clock ?? new FakeClock();
  const httpFetch = options?.httpFetch ?? offlineStubFetch;
  const db = createDbClient(`file:${dbPath}`);
  await initSchema(db);
  const app = createApp({
    db,
    clock,
    httpFetch,
    config: {
      jwtSecret: TEST_JWT_SECRET,
      defaultCountry: 'BR',
      serveStatic: false,
    },
  });

  return {
    db,
    app,
    clock,
    close: async () => {
      db.close();
    },
  };
}

export async function requestJson<T = unknown>(
  app: AppInstance,
  method: string,
  reqPath: string,
  options?: {
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  },
): Promise<{ status: number; data: T; res: Response }> {
  const headers: Record<string, string> = {
    ...(options?.headers ?? {}),
  };
  if (options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  let body: string | undefined;
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const res = await app.request(reqPath, {
    method,
    headers,
    body,
  });

  const text = await res.text();
  let data: T;
  try {
    data = (text ? JSON.parse(text) : {}) as T;
  } catch {
    data = text as unknown as T;
  }

  return { status: res.status, data, res };
}

export async function registerUser(
  app: AppInstance,
  input: {
    email: string;
    password: string;
    displayName: string;
    personalListName?: string;
    preferredCountry?: string;
  },
): Promise<AuthResponse> {
  const { status, data } = await requestJson(app, 'POST', '/api/auth/register', {
    body: input,
  });
  expect(status).toBe(201);
  return AuthResponseSchema.parse(data);
}

export async function loginUser(
  app: AppInstance,
  input: { email: string; password: string },
): Promise<AuthResponse> {
  const { status, data } = await requestJson(app, 'POST', '/api/auth/login', {
    body: input,
  });
  expect(status).toBe(200);
  return AuthResponseSchema.parse(data);
}

export async function createTeam(
  app: AppInstance,
  token: string,
  input: { name: string; kind?: TeamKind; preferredCountry?: string },
): Promise<TeamSummary> {
  const { status, data } = await requestJson(app, 'POST', '/api/teams', {
    token,
    body: input,
  });
  expect(status).toBe(201);
  return TeamResponseSchema.parse(data).team;
}

export async function createInvite(
  app: AppInstance,
  token: string,
  input: { teamId: string; expiresInHours?: number },
): Promise<CreateInviteResponse['invite']> {
  const { status, data } = await requestJson(app, 'POST', '/api/teams/invites', {
    token,
    body: input,
  });
  expect(status).toBe(201);
  return CreateInviteResponseSchema.parse(data).invite;
}

export async function addWatchItem(
  app: AppInstance,
  token: string,
  input: AddWatchItemRequest,
): Promise<AddWatchItemResponse> {
  const { status, data } = await requestJson(app, 'POST', '/api/watchlist', {
    token,
    body: input,
  });
  expect(status).toBe(201);
  return AddWatchItemResponseSchema.parse(data);
}

export async function getWatchlist(
  app: AppInstance,
  token: string,
  teamId: string,
  query?: { country?: string; ifVersionAfter?: number },
): Promise<WatchlistResponse> {
  const params = new URLSearchParams({ teamId });
  if (query?.country) params.set('country', query.country);
  if (query?.ifVersionAfter !== undefined) {
    params.set('ifVersionAfter', String(query.ifVersionAfter));
  }
  const { status, data } = await requestJson(
    app,
    'GET',
    `/api/watchlist?${params.toString()}`,
    { token },
  );
  expect(status).toBe(200);
  return WatchlistResponseSchema.parse(data);
}

export async function reorderWatchlist(
  app: AppInstance,
  token: string,
  input: {
    teamId: string;
    itemId: string;
    toPosition: number;
    expectedQueueVersion?: number;
  },
) {
  return requestJson(app, 'PATCH', '/api/watchlist/reorder', {
    token,
    body: input,
  });
}

export async function patchWatchItem(
  app: AppInstance,
  token: string,
  itemId: string,
  input: UpdateWatchItemRequest,
) {
  return requestJson(app, 'PATCH', `/api/watchlist/${itemId}`, {
    token,
    body: input,
  });
}

export async function deleteWatchItem(
  app: AppInstance,
  token: string,
  itemId: string,
) {
  return requestJson(app, 'DELETE', `/api/watchlist/${itemId}`, {
    token,
  });
}

export async function refreshDaily(
  app: AppInstance,
  token: string,
  input: RefreshDailyRequest,
): Promise<RefreshDailyResponse> {
  const { status, data } = await requestJson(
    app,
    'POST',
    '/api/watchlist/refresh-daily',
    {
      token,
      body: input,
    },
  );
  expect(status).toBe(200);
  return RefreshDailyResponseSchema.parse(data);
}
