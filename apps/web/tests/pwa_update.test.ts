// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import {
  applyAppUpdate,
  checkForAppUpdate,
  cleanupUpdateQueryParam,
  getAppUpdateState,
  registerPwaServiceWorker,
  resetAppUpdaterForTests,
} from '../src/lib/pwa';

const WEB_ROOT = path.resolve(import.meta.dirname, '..');

describe('PWA & Cross-Platform Update Flow', () => {
  beforeEach(() => {
    resetAppUpdaterForTests();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    delete (globalThis as Record<string, unknown>).__APP_BUILD_ID__;
    delete (globalThis as Record<string, unknown>).__APP_BUILT_AT__;
  });

  afterEach(() => {
    resetAppUpdaterForTests();
    vi.restoreAllMocks();
    delete (globalThis as Record<string, unknown>).__APP_BUILD_ID__;
    delete (globalThis as Record<string, unknown>).__APP_BUILT_AT__;
  });

  it('ships Cloudflare _headers with no-cache for entrypoints and immutable for hashed assets', () => {
    const headersPath = path.join(WEB_ROOT, 'public', '_headers');
    expect(fs.existsSync(headersPath)).toBe(true);
    const content = fs.readFileSync(headersPath, 'utf8');
    expect(content).toContain('/index.html');
    expect(content).toContain('/sw.js');
    expect(content).toContain('/version.json');
    expect(content).toContain('no-cache, no-store, must-revalidate');
    expect(content).toContain('/assets/*');
    expect(content).toContain('immutable');
  });

  it('configures Workbox prompt updates, NetworkFirst navigations, and version.json in vite.config.ts', () => {
    const viteConfig = fs.readFileSync(
      path.join(WEB_ROOT, 'vite.config.ts'),
      'utf8',
    );
    expect(viteConfig).toContain("registerType: 'prompt'");
    expect(viteConfig).toContain('skipWaiting: false');
    expect(viteConfig).toContain('cleanupOutdatedCaches: true');
    expect(viteConfig).toContain('navigateFallback: null');
    expect(viteConfig).toContain("handler: 'NetworkFirst'");
    expect(viteConfig).toContain('version.json');
    expect(viteConfig).toContain('__APP_BUILD_ID__');
  });

  it('registers SW with updateViaCache: none and surfaces waiting worker without auto-reloading', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);

    const postMessage = vi.fn();
    const registration = {
      waiting: { postMessage },
      installing: null,
      update: vi.fn().mockResolvedValue(undefined),
      addEventListener: vi.fn(),
    };
    const registerMock = vi.fn().mockResolvedValue(registration);

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: {},
        register: registerMock,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        getRegistrations: vi.fn().mockResolvedValue([registration]),
      },
    });

    registerPwaServiceWorker();

    await vi.waitFor(() => {
      expect(registerMock).toHaveBeenCalledWith('/sw.js', {
        updateViaCache: 'none',
      });
    });

    // Must NOT force SKIP_WAITING automatically on background deploy
    expect(postMessage).not.toHaveBeenCalled();
    expect(getAppUpdateState().updateAvailable).toBe(true);
    expect(getAppUpdateState().source).toBe('service-worker');
  });

  it('detects new buildId from /version.json and marks update available without forcing reload', async () => {
    (globalThis as Record<string, unknown>).__APP_BUILD_ID__ = '20261229-old';

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          buildId: '20261229-new',
          builtAt: '2026-12-29T16:00:00.000Z',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const result = await checkForAppUpdate({
      force: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.status).toBe('update-available');
    expect(getAppUpdateState().updateAvailable).toBe(true);
    expect(getAppUpdateState().remoteBuildId).toBe('20261229-new');
    expect(window.location.search).not.toContain('_app_update');
  });

  it('activates waiting SW and reloads cleanly without wiping caches or appending _app_update', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);

    const listeners: Record<string, Set<() => void>> = {};
    const postMessage = vi.fn(() => {
      // Simulate SW activating and firing controllerchange
      for (const cb of listeners.controllerchange ?? []) {
        cb();
      }
    });
    const registration = {
      waiting: { postMessage },
      installing: null,
      update: vi.fn().mockResolvedValue(undefined),
      addEventListener: vi.fn(),
    };

    const deleteMock = vi.fn().mockResolvedValue(true);
    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: {
        keys: vi.fn().mockResolvedValue(['workbox-precache-v2', 'watchbook-pages']),
        delete: deleteMock,
      },
    });

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: {},
        register: vi.fn().mockResolvedValue(registration),
        addEventListener: (event: string, cb: () => void) => {
          listeners[event] ??= new Set();
          listeners[event].add(cb);
        },
        removeEventListener: (event: string, cb: () => void) => {
          listeners[event]?.delete(cb);
        },
        getRegistrations: vi.fn().mockResolvedValue([registration]),
      },
    });

    registerPwaServiceWorker();
    await vi.waitFor(() => {
      expect(getAppUpdateState().updateAvailable).toBe(true);
    });

    const reloadUrls: string[] = [];
    const first = await applyAppUpdate({
      clearCaches: false,
      targetBuildId: '20261230-v2',
      controllerChangeTimeoutMs: 50,
      reloadFn: (url) => reloadUrls.push(url),
    });

    expect(first).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(deleteMock).not.toHaveBeenCalled();
    expect(reloadUrls).toHaveLength(1);
    expect(reloadUrls[0]).not.toContain('_app_update');

    // Reset in-memory flag (simulating after page reload) and verify sessionStorage loop guard blocks immediate auto-reload
    resetAppUpdaterForTests();
    const second = await applyAppUpdate({
      clearCaches: false,
      targetBuildId: '20261230-v2',
      reloadFn: (url) => reloadUrls.push(url),
    });
    expect(second).toBe(false);
    expect(reloadUrls).toHaveLength(1);
  });

  it('unregisters Service Workers BEFORE clearing caches on force clean reload', async () => {
    const callOrder: string[] = [];
    const unregisterMock = vi.fn(async () => {
      callOrder.push('unregister');
      return true;
    });
    const deleteMock = vi.fn(async (key: string) => {
      callOrder.push(`delete:${key}`);
      return true;
    });

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: {},
        getRegistrations: vi
          .fn()
          .mockResolvedValue([{ unregister: unregisterMock }]),
      },
    });

    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: {
        keys: vi.fn().mockResolvedValue(['workbox-precache-v2', 'watchbook-pages']),
        delete: deleteMock,
      },
    });

    const reloadUrls: string[] = [];
    const ok = await applyAppUpdate({
      clearCaches: true,
      force: true,
      targetBuildId: '20261230-clean',
      reloadFn: (url) => reloadUrls.push(url),
    });

    expect(ok).toBe(true);
    expect(unregisterMock).toHaveBeenCalledTimes(1);
    expect(deleteMock).toHaveBeenCalledTimes(2);
    expect(callOrder[0]).toBe('unregister');
    expect(callOrder.slice(1)).toEqual([
      'delete:workbox-precache-v2',
      'delete:watchbook-pages',
    ]);
    expect(reloadUrls).toHaveLength(1);
    expect(reloadUrls[0]).not.toContain('_app_update');
  });

  it('strips legacy _app_update query param cleanly on boot', () => {
    window.history.replaceState({}, '', '/?tab=queue&_app_update=12345#top');
    cleanupUpdateQueryParam();
    expect(window.location.search).toBe('?tab=queue');
    expect(window.location.hash).toBe('#top');
  });
});
