import { Capacitor } from '@capacitor/core';

export interface AppVersionManifest {
  buildId: string;
  builtAt?: string;
}

export type UpdateCheckResult =
  | { status: 'up-to-date'; currentBuildId: string }
  | {
      status: 'update-available';
      currentBuildId: string;
      remoteBuildId: string;
      remoteBuiltAt?: string;
      source: 'version-manifest' | 'service-worker';
    }
  | { status: 'skipped' }
  | { status: 'error' };

export interface AppUpdateState {
  updateAvailable: boolean;
  remoteBuildId: string | null;
  remoteBuiltAt: string | null;
  source: 'version-manifest' | 'service-worker' | null;
}

const UPDATE_QUERY_PARAM = '_app_update';
const LOOP_GUARD_KEY = 'watchbook_last_applied_build';
const LOOP_GUARD_WINDOW_MS = 60_000;
const PASSIVE_CHECK_COOLDOWN_MS = 30_000;
const CONTROLLER_CHANGE_TIMEOUT_MS = 1_500;

let activeRegistration: ServiceWorkerRegistration | null = null;
let preloadListenerAttached = false;
let lastPassiveCheckAt = 0;
let reloadInProgress = false;

let currentState: AppUpdateState = {
  updateAvailable: false,
  remoteBuildId: null,
  remoteBuiltAt: null,
  source: null,
};

type UpdateListener = (state: AppUpdateState) => void;
const listeners = new Set<UpdateListener>();

export function getCurrentBuildId(): string {
  return typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__.trim()
    : 'dev';
}

export function getCurrentBuiltAt(): string {
  return typeof __APP_BUILT_AT__ === 'string' ? __APP_BUILT_AT__.trim() : '';
}

export function getAppUpdateState(): AppUpdateState {
  return currentState;
}

export function subscribeAppUpdate(listener: UpdateListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setUpdateState(next: AppUpdateState): void {
  currentState = next;
  for (const listener of listeners) {
    listener(next);
  }
}

export function resetAppUpdaterForTests(): void {
  activeRegistration = null;
  preloadListenerAttached = false;
  lastPassiveCheckAt = 0;
  reloadInProgress = false;
  currentState = {
    updateAvailable: false,
    remoteBuildId: null,
    remoteBuiltAt: null,
    source: null,
  };
  listeners.clear();
}

export function cleanupUpdateQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(UPDATE_QUERY_PARAM)) return;
    url.searchParams.delete(UPDATE_QUERY_PARAM);
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', cleanUrl || '/');
  } catch {
    // Non-fatal in non-standard URL environments
  }
}

export function isUserActivelyEditing(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.querySelector('[role="dialog"]')) {
    return true;
  }
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  if ((active as HTMLElement).isContentEditable) {
    return true;
  }
  return false;
}

function canAutoReloadForBuild(targetKey: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(LOOP_GUARD_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as { key?: string; at?: number };
    if (
      parsed.key === targetKey &&
      typeof parsed.at === 'number' &&
      Date.now() - parsed.at < LOOP_GUARD_WINDOW_MS
    ) {
      return false;
    }
  } catch {
    // Ignore storage errors
  }
  return true;
}

function markReloadAttempt(targetKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      LOOP_GUARD_KEY,
      JSON.stringify({ key: targetKey, at: Date.now() }),
    );
  } catch {
    // Ignore storage errors
  }
}

function activateWaitingWorker(
  registration: ServiceWorkerRegistration | null,
): boolean {
  if (!registration?.waiting) return false;
  try {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  } catch {
    return false;
  }
}

function waitForControllerChange(timeoutMs: number): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    typeof navigator.serviceWorker.addEventListener !== 'function'
  ) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (typeof navigator.serviceWorker.removeEventListener === 'function') {
        navigator.serviceWorker.removeEventListener('controllerchange', finish);
      }
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    navigator.serviceWorker.addEventListener('controllerchange', finish);
  });
}

export async function unregisterServiceWorkers(): Promise<void> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    typeof navigator.serviceWorker.getRegistrations !== 'function'
  ) {
    return;
  }
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((reg) => reg.unregister()));
    activeRegistration = null;
  } catch {
    // Non-fatal if Service Worker API is restricted
  }
}

export async function clearBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(keys.map((key) => window.caches.delete(key)));
  } catch {
    // Non-fatal if CacheStorage is restricted
  }
}

export async function applyAppUpdate(options?: {
  clearCaches?: boolean;
  targetBuildId?: string | null;
  force?: boolean;
  controllerChangeTimeoutMs?: number;
  reloadFn?: (nextUrl: string) => void;
}): Promise<boolean> {
  if (typeof window === 'undefined' || reloadInProgress) {
    return false;
  }

  const targetKey =
    options?.targetBuildId ??
    currentState.remoteBuildId ??
    `sw-${getCurrentBuildId()}`;

  if (!options?.force && !canAutoReloadForBuild(targetKey)) {
    return false;
  }

  reloadInProgress = true;
  markReloadAttempt(targetKey);

  if (options?.clearCaches === true) {
    // Always unregister Service Workers BEFORE wiping CacheStorage.
    // Deleting Workbox's precache while the SW is still controlling the page
    // can cause navigation cache misses and broken fallback responses.
    await unregisterServiceWorkers();
    await clearBrowserCaches();
  } else if (activeRegistration?.waiting) {
    const timeoutMs =
      options?.controllerChangeTimeoutMs ?? CONTROLLER_CHANGE_TIMEOUT_MS;
    const controllerChanged = waitForControllerChange(timeoutMs);
    if (activateWaitingWorker(activeRegistration)) {
      await controllerChanged;
    }
  }

  cleanupUpdateQueryParam();

  if (options?.reloadFn) {
    options.reloadFn(window.location.href);
  } else {
    window.location.reload();
  }

  return true;
}

function handleUpdateDetected(
  source: 'version-manifest' | 'service-worker',
  remoteBuildId?: string | null,
  remoteBuiltAt?: string | null,
): void {
  setUpdateState({
    updateAvailable: true,
    remoteBuildId: remoteBuildId ?? currentState.remoteBuildId,
    remoteBuiltAt: remoteBuiltAt ?? currentState.remoteBuiltAt,
    source,
  });
}

export async function checkForAppUpdate(options?: {
  force?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<UpdateCheckResult> {
  if (typeof window === 'undefined') {
    return { status: 'skipped' };
  }

  const now = Date.now();
  if (!options?.force && now - lastPassiveCheckAt < PASSIVE_CHECK_COOLDOWN_MS) {
    return { status: 'skipped' };
  }
  lastPassiveCheckAt = now;

  let swWaiting = false;

  // 1. Ask Service Worker (if active) to check for a newer sw.js
  if (activeRegistration) {
    try {
      await activeRegistration.update();
      if (activeRegistration.waiting) {
        swWaiting = true;
        handleUpdateDetected('service-worker');
      }
    } catch {
      // Offline or transient SW check failure — continue to version.json check
    }
  }

  const currentBuildId = getCurrentBuildId();
  if (currentBuildId === 'dev' && !options?.force) {
    if (swWaiting) {
      return {
        status: 'update-available',
        currentBuildId,
        remoteBuildId: currentState.remoteBuildId ?? 'service-worker',
        source: 'service-worker',
      };
    }
    return { status: 'up-to-date', currentBuildId };
  }

  // 2. Fetch uncached version.json (works on PWA, Desktop, and Capacitor Android WebView)
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return swWaiting
      ? {
          status: 'update-available',
          currentBuildId,
          remoteBuildId: currentState.remoteBuildId ?? 'service-worker',
          source: 'service-worker',
        }
      : { status: 'skipped' };
  }

  try {
    const res = await fetchFn(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
      },
    });

    if (!res.ok) {
      return swWaiting
        ? {
            status: 'update-available',
            currentBuildId,
            remoteBuildId: currentState.remoteBuildId ?? 'service-worker',
            source: 'service-worker',
          }
        : { status: 'error' };
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return swWaiting
        ? {
            status: 'update-available',
            currentBuildId,
            remoteBuildId: currentState.remoteBuildId ?? 'service-worker',
            source: 'service-worker',
          }
        : { status: 'error' };
    }

    const manifest = (await res.json()) as Partial<AppVersionManifest>;
    const remoteBuildId =
      typeof manifest.buildId === 'string' ? manifest.buildId.trim() : '';
    const remoteBuiltAt =
      typeof manifest.builtAt === 'string' ? manifest.builtAt.trim() : undefined;

    if (!remoteBuildId) {
      return swWaiting
        ? {
            status: 'update-available',
            currentBuildId,
            remoteBuildId: currentState.remoteBuildId ?? 'service-worker',
            source: 'service-worker',
          }
        : { status: 'error' };
    }

    if (currentBuildId !== 'dev' && remoteBuildId !== currentBuildId) {
      handleUpdateDetected('version-manifest', remoteBuildId, remoteBuiltAt);
      return {
        status: 'update-available',
        currentBuildId,
        remoteBuildId,
        remoteBuiltAt,
        source: 'version-manifest',
      };
    }

    if (swWaiting) {
      return {
        status: 'update-available',
        currentBuildId,
        remoteBuildId: currentState.remoteBuildId ?? remoteBuildId,
        remoteBuiltAt,
        source: 'service-worker',
      };
    }

    return { status: 'up-to-date', currentBuildId };
  } catch {
    return swWaiting
      ? {
          status: 'update-available',
          currentBuildId,
          remoteBuildId: currentState.remoteBuildId ?? 'service-worker',
          source: 'service-worker',
        }
      : { status: 'error' };
  }
}

export function registerPwaServiceWorker(): void {
  cleanupUpdateQueryParam();

  if (typeof window !== 'undefined' && !preloadListenerAttached) {
    preloadListenerAttached = true;
    window.addEventListener('vite:preloadError', (event) => {
      event.preventDefault();
      void applyAppUpdate({
        clearCaches: true,
        targetBuildId: `preload-${getCurrentBuildId()}`,
      });
    });
  }

  if (Capacitor.isNativePlatform()) {
    return;
  }
  if (import.meta.env.MODE === 'capacitor') {
    return;
  }
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  const register = () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        if (!registration) return;
        activeRegistration = registration;

        if (registration.waiting) {
          handleUpdateDetected('service-worker');
        }

        if (typeof registration.addEventListener === 'function') {
          registration.addEventListener('updatefound', () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (
                installing.state === 'installed' &&
                navigator.serviceWorker.controller
              ) {
                handleUpdateDetected('service-worker');
              }
            });
          });
        }
      })
      .catch(() => {
        // Non-fatal in dev or environments without sw.js
      });
  };

  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}
