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

describe('PWA & Cross-Platform Auto-Update', () => {
  beforeEach(() => {
    resetAppUpdaterForTests();
    window.sessionStorage.clear();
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

  it('configures Workbox skipWaiting, clientsClaim, cleanupOutdatedCaches, and version.json in vite.config.ts', () => {
    const viteConfig = fs.readFileSync(
      path.join(WEB_ROOT, 'vite.config.ts'),
      'utf8',
    );
    expect(viteConfig).toContain('skipWaiting: true');
    expect(viteConfig).toContain('clientsClaim: true');
    expect(viteConfig).toContain('cleanupOutdatedCaches: true');
    expect(viteConfig).toContain('version.json');
    expect(viteConfig).toContain('__APP_BUILD_ID__');
  });

  it('registers SW with updateViaCache: none and activates waiting worker via SKIP_WAITING', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);

    const postMessage = vi.fn();
    const registration = {
      waiting: { postMessage },
      installing: null,
      update: vi.fn().mockResolvedValue(undefined),
      addEventListener: vi.fn(),
    };
    const registerMock = vi.fn().mockResolvedValue(registration);
    const swListeners: Record<string, () => void> = {};

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: {},
        register: registerMock,
        addEventListener: (event: string, cb: () => void) => {
          swListeners[event] = cb;
        },
      },
    });

    registerPwaServiceWorker();
    window.dispatchEvent(new Event('load'));

    await vi.waitFor(() => {
      expect(registerMock).toHaveBeenCalledWith('/sw.js', {
        updateViaCache: 'none',
      });
      expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    });

    expect(typeof swListeners.controllerchange).toBe('function');
  });

  it('detects new buildId from /version.json and marks update available when user has a dialog open', async () => {
    (globalThis as Record<string, unknown>).__APP_BUILD_ID__ = '20261229-old';

    // Simulate an open modal dialog so auto-reload waits instead of interrupting
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);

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

    dialog.remove();
  });

  it('clears browser caches, appends cache-busting query param, and guards against reload loops', async () => {
    const deleteMock = vi.fn().mockResolvedValue(true);
    Object.defineProperty(window, 'caches', {
      configurable: true,
      value: {
        keys: vi.fn().mockResolvedValue(['workbox-precache-v2', 'runtime']),
        delete: deleteMock,
      },
    });

    const reloadUrls: string[] = [];
    const first = await applyAppUpdate({
      targetBuildId: '20261229-v2',
      reloadFn: (url) => reloadUrls.push(url),
    });

    expect(first).toBe(true);
    expect(deleteMock).toHaveBeenCalledTimes(2);
    expect(reloadUrls).toHaveLength(1);
    expect(reloadUrls[0]).toContain('_app_update=20261229-v2');

    // Reset in-memory flag (simulating after page reload) and verify sessionStorage loop guard blocks immediate auto-reload
    resetAppUpdaterForTests();
    const second = await applyAppUpdate({
      targetBuildId: '20261229-v2',
      reloadFn: (url) => reloadUrls.push(url),
    });
    expect(second).toBe(false);
    expect(reloadUrls).toHaveLength(1);
  });

  it('strips _app_update query param cleanly on boot', () => {
    window.history.replaceState({}, '', '/?tab=queue&_app_update=12345#top');
    cleanupUpdateQueryParam();
    expect(window.location.search).toBe('?tab=queue');
    expect(window.location.hash).toBe('#top');
  });
});
