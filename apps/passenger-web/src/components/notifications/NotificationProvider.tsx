'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNav } from '@/components/nav/NavProvider';
import type { NotificationPrefs } from '@/lib/alerts';
import {
  disablePush,
  enablePush,
  playChime,
  pushPermission,
  registerServiceWorker,
  type PushPermission,
} from '@/lib/push-client';
import { request } from '@/lib/request';

export type AlightingBannerData = {
  id: string;
  threshold: 5 | 1;
  title: string;
  body: string;
  url: string;
};

type SettingsState = { open: boolean; subtitle: string | null };

type NotificationApi = {
  prefs: NotificationPrefs;
  notifyAny: boolean;
  /** The last change did not reach the server, so the switch went back. */
  saveFailed: boolean;
  permission: PushPermission;
  banner: AlightingBannerData | null;
  bannerVisible: boolean;
  settings: SettingsState;
  setPref: (key: keyof NotificationPrefs, value: boolean) => void;
  /** The single "İniş bildirimleri" switch used at checkout: both distances at once. */
  setNotify: (value: boolean) => void;
  /** Asks the phone for permission, so that alerts also reach the lock screen. */
  allowDevice: () => void;
  openSettings: (subtitle?: string) => void;
  closeSettings: () => void;
  dismissBanner: () => void;
  /** Asks the server right away whether an alert is waiting (used when the map crosses 5 km / 1 km). */
  checkBanners: () => void;
};

const DEFAULT_PREFS: NotificationPrefs = { km5: true, km1: true, sound: true };
/** The 5 km banner leaves by itself; the 1 km one stays until it is touched. */
const BANNER_MS = 12_000;
/** Alerts can only be waiting while the passenger's bus is on the road. */
const LIVE_POLL_MS = 12_000;
const IDLE_POLL_MS = 120_000;

const NotificationContext = createContext<NotificationApi | null>(null);

/**
 * Owns alighting-notification state for the whole app: the passenger's 5 km / 1 km / sound
 * switches, the push subscription, the settings sheet and the in-app banner. Alerts are decided on
 * the server; this only displays them, from a service-worker message while the app is open or by
 * asking the server when the device has no push delivery.
 */
export function NotificationProvider({
  authenticated,
  children,
}: {
  authenticated: boolean;
  children: React.ReactNode;
}) {
  const nav = useNav();
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const [saveFailed, setSaveFailed] = useState(false);
  const [permission, setPermission] = useState<PushPermission>('default');
  const [banner, setBanner] = useState<AlightingBannerData | null>(null);
  const [bannerVisible, setBannerVisible] = useState(false);
  const [settings, setSettings] = useState<SettingsState>({ open: false, subtitle: null });
  const seen = useRef(new Set<string>());
  const hideTimer = useRef<number | undefined>(undefined);
  const pollNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    setPermission(pushPermission());
    void registerServiceWorker();
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;
    void request<NotificationPrefs>('notifications/preferences')
      .then((stored) => {
        if (cancelled) return;
        setPrefs(stored);
        // A subscription can expire or belong to whoever used this phone before.
        if ((stored.km5 || stored.km1) && pushPermission() === 'granted') void enablePush();
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [authenticated]);

  const show = useCallback((next: AlightingBannerData) => {
    if (seen.current.has(next.id)) return;
    seen.current.add(next.id);
    window.clearTimeout(hideTimer.current);
    setBanner(next);
    setBannerVisible(true);
    if (prefsRef.current.sound) {
      playChime();
      // Browsers refuse vibration before the first tap; skipping it keeps the console clean.
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([200, 100, 200]);
    }
    if (next.threshold === 5) {
      hideTimer.current = window.setTimeout(() => setBannerVisible(false), BANNER_MS);
    }
    void request('notifications/alighting/ack', 'POST', { ids: [next.id] }).catch(() => undefined);
  }, []);

  // Push delivered while a window is visible: the service worker hands it to us.
  useEffect(() => {
    if (!authenticated || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        payload?: Omit<AlightingBannerData, 'id'> & { dispatchId: string };
      };
      if (data?.type !== 'alighting-push' || !data.payload) return;
      const { dispatchId, threshold, title, body, url } = data.payload;
      show({ id: dispatchId, threshold, title, body, url });
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [authenticated, show]);

  // Alerts that had no push delivery arrive as banners from the server's dispatch log.
  useEffect(() => {
    if (!authenticated) return;
    let stopped = false;
    let live = false;
    let timer: number | undefined;
    const poll = async () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== 'visible') return; // Coming back asks again.
      try {
        const answer = await request<{
          live: boolean;
          banners: Array<Omit<AlightingBannerData, 'url'> & { tripId: string; ticketId: string }>;
        }>('notifications/alighting');
        if (stopped) return;
        live = answer.live;
        for (const { tripId, ticketId, ...alert } of answer.banners) {
          show({ ...alert, url: `/trips/${tripId}/live?ticketId=${ticketId}` });
        }
      } catch {
        // Offline or signed out; the next turn asks again.
      }
      if (stopped) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(poll, live ? LIVE_POLL_MS : IDLE_POLL_MS);
    };
    pollNow.current = () => void poll();
    void poll();
    document.addEventListener('visibilitychange', poll);
    return () => {
      stopped = true;
      pollNow.current = () => undefined;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [authenticated, show]);

  const allowDevice = useCallback(() => void enablePush().then(setPermission), []);

  const applyPrefs = useCallback(
    (patch: Partial<NotificationPrefs>) => {
      const before = prefsRef.current;
      const next = { ...before, ...patch };
      prefsRef.current = next;
      setPrefs(next);
      setSaveFailed(false);
      // The permission question must start inside the tap that caused it. Saving does not wait for
      // the answer: banners in the open app work without it.
      if (patch.km5 || patch.km1) allowDevice();
      else if (!next.km5 && !next.km1) void disablePush();
      saving.current = saving.current
        .then(() => request('notifications/preferences', 'PUT', patch))
        .catch(() => {
          const undo = Object.keys(patch).map((key) => [
            key,
            before[key as keyof NotificationPrefs],
          ]);
          setPrefs((current) => ({ ...current, ...Object.fromEntries(undo) }));
          setSaveFailed(true);
        });
    },
    [allowDevice],
  );

  const openSettings = useCallback(
    (subtitle?: string) => {
      if (!authenticated) {
        const here = `${window.location.pathname}${window.location.search}`;
        nav.push(`/login?returnTo=${encodeURIComponent(here)}`);
        return;
      }
      setSaveFailed(false);
      setSettings({ open: true, subtitle: subtitle ?? null });
    },
    [authenticated, nav],
  );

  const checkBanners = useCallback(() => pollNow.current(), []);

  const value = useMemo<NotificationApi>(
    () => ({
      prefs,
      notifyAny: prefs.km5 || prefs.km1,
      saveFailed,
      permission,
      banner,
      bannerVisible,
      settings,
      setPref: (key, next) => applyPrefs({ [key]: next }),
      setNotify: (next) => applyPrefs({ km5: next, km1: next }),
      allowDevice,
      openSettings,
      closeSettings: () => setSettings((current) => ({ ...current, open: false })),
      dismissBanner: () => {
        window.clearTimeout(hideTimer.current);
        setBannerVisible(false);
      },
      checkBanners,
    }),
    [
      allowDevice,
      applyPrefs,
      banner,
      bannerVisible,
      checkBanners,
      openSettings,
      permission,
      prefs,
      saveFailed,
      settings,
    ],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications() {
  const api = useContext(NotificationContext);
  if (!api) throw new Error('useNotifications must be used inside NotificationProvider');
  return api;
}
