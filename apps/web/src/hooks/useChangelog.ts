import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANGELOG_RELEASES,
  LATEST_CHANGELOG_VERSION,
  getUnseenReleases,
  hasUnseenChangelog,
  type ChangelogRelease,
} from '../lib/changelog';
import {
  getLastSeenChangelogVersion,
  setLastSeenChangelogVersion,
} from '../lib/storage';

interface UseChangelogOptions {
  enabled?: boolean;
  releases?: readonly ChangelogRelease[];
}

export function useChangelog({
  enabled = true,
  releases = CHANGELOG_RELEASES,
}: UseChangelogOptions = {}) {
  const latestVersion = releases[0]?.version ?? LATEST_CHANGELOG_VERSION;
  const [isOpen, setIsOpen] = useState(false);
  const [openedAutomatically, setOpenedAutomatically] = useState(false);
  const [lastSeenVersion, setLastSeenVersion] = useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const hasAutoPromptedRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    void getLastSeenChangelogVersion().then((stored) => {
      if (!active) return;
      setLastSeenVersion(stored);
      setHasLoaded(true);

      if (
        !hasAutoPromptedRef.current &&
        hasUnseenChangelog(stored, releases)
      ) {
        hasAutoPromptedRef.current = true;
        setOpenedAutomatically(true);
        setIsOpen(true);
      }
    });

    return () => {
      active = false;
    };
  }, [enabled, releases]);

  const unseenVersions = useMemo(() => {
    if (!hasLoaded) return new Set<string>();
    return new Set(
      getUnseenReleases(lastSeenVersion, releases).map((r) => r.version),
    );
  }, [hasLoaded, lastSeenVersion, releases]);

  const hasUnseen = useMemo(
    () => hasLoaded && hasUnseenChangelog(lastSeenVersion, releases),
    [hasLoaded, lastSeenVersion, releases],
  );

  const markSeen = useCallback(() => {
    if (!latestVersion || latestVersion === '0.0.0') return;
    setLastSeenVersion(latestVersion);
    void setLastSeenChangelogVersion(latestVersion);
  }, [latestVersion]);

  const close = useCallback(() => {
    setIsOpen(false);
    setOpenedAutomatically(false);
    markSeen();
  }, [markSeen]);

  const openManual = useCallback(() => {
    setOpenedAutomatically(false);
    setIsOpen(true);
  }, []);

  return {
    isOpen,
    openedAutomatically,
    latestVersion,
    releases,
    unseenVersions,
    hasUnseen,
    openManual,
    close,
  };
}
