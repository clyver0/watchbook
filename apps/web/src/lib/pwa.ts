import { Capacitor } from '@capacitor/core';

export function registerPwaServiceWorker(): void {
  if (Capacitor.isNativePlatform()) {
    return;
  }
  if (import.meta.env.MODE === 'capacitor') {
    return;
  }
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Non-fatal in dev or environments without sw.js
    });
  });
}
