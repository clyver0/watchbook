import { useCallback, useEffect, useState } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  applyAppUpdate,
  checkForAppUpdate,
  getAppUpdateState,
  getCurrentBuildId,
  getCurrentBuiltAt,
  subscribeAppUpdate,
  type AppUpdateState,
} from '../lib/pwa';

export type ManualCheckStatus = 'idle' | 'checking' | 'up-to-date' | 'update-available' | 'error';

const PERIODIC_UPDATE_CHECK_MS = 5 * 60 * 1000;

export function useAppUpdate() {
  const [updateState, setUpdateState] = useState<AppUpdateState>(() =>
    getAppUpdateState(),
  );
  const [manualStatus, setManualStatus] = useState<ManualCheckStatus>('idle');
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeAppUpdate((next) => {
      setUpdateState(next);
    });

    const triggerPassiveCheck = () => {
      void checkForAppUpdate({ force: false });
    };

    // Initial check shortly after mount
    triggerPassiveCheck();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerPassiveCheck();
      }
    };

    const handleOnline = () => {
      triggerPassiveCheck();
    };

    const handleFocus = () => {
      triggerPassiveCheck();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleFocus);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerPassiveCheck();
      }
    }, PERIODIC_UPDATE_CHECK_MS);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          triggerPassiveCheck();
        }
      }).then((handle) => {
        appStateHandle = handle;
      });
    }

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleFocus);
      window.clearInterval(intervalId);
      if (appStateHandle) {
        void appStateHandle.remove();
      }
    };
  }, []);

  const checkNow = useCallback(async () => {
    setManualStatus('checking');
    const result = await checkForAppUpdate({ force: true });
    if (result.status === 'update-available') {
      setManualStatus('update-available');
    } else if (result.status === 'up-to-date') {
      setManualStatus('up-to-date');
    } else {
      setManualStatus('error');
    }
    return result;
  }, []);

  const applyUpdateNow = useCallback(async (forceClear = false) => {
    setIsApplying(true);
    try {
      await applyAppUpdate({
        clearCaches: forceClear,
        force: true,
      });
    } finally {
      setIsApplying(false);
    }
  }, []);

  return {
    updateAvailable: updateState.updateAvailable,
    remoteBuildId: updateState.remoteBuildId,
    currentBuildId: getCurrentBuildId(),
    currentBuiltAt: getCurrentBuiltAt(),
    manualStatus,
    isApplying,
    checkNow,
    applyUpdateNow,
  };
}
