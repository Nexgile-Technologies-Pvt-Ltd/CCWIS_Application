import { createContext, use, useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import type { SyncStatus } from '@/core/sync/engine';
import { protectScreens } from '@/platform/privacy';
import { watchNetwork } from '@/platform/network';
import { setActivityListener } from './activity';
import type { SessionController, SessionState, UnlockedSession } from './session';

/**
 * React access to the session (src/runtime/session.ts). Screens under src/app/(app) use
 * useAppSession(); they mount only while the encrypted store is open.
 */
interface SessionContextValue {
  controller: SessionController;
  state: SessionState;
  /** The open store: unlocked, or locked behind the unlock screen with background sync running. */
  open: UnlockedSession | null;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ controller, children }: { controller: SessionController; children: ReactNode }) {
  const [value, setValue] = useState<SessionContextValue>(() => ({
    controller,
    state: controller.getState(),
    open: controller.backgroundSession(),
  }));

  useEffect(
    () => controller.subscribe((state) => setValue({ controller, state, open: controller.backgroundSession() })),
    [controller],
  );

  useEffect(() => {
    void protectScreens();
    void controller.start();
    setActivityListener(() => controller.activity());
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active' || s === 'background' || s === 'inactive') controller.appStateChanged(s);
      if (s === 'active') controller.backgroundEngine()?.trigger('foreground');
    });
    // A network change is only a hint to probe CCWIS now (Spec, tech §3.2).
    const stopNet = watchNetwork((connected) => {
      if (connected !== false) controller.backgroundEngine()?.trigger('network');
    });
    return () => {
      app.remove();
      stopNet();
      setActivityListener(null);
    };
  }, [controller]);

  return (
    <SessionContext value={value}>
      {/* Any touch counts as activity for the inactivity lock (MOB-AUTH-03). */}
      <View style={styles.fill} onTouchStart={() => controller.activity()}>
        {children}
      </View>
    </SessionContext>
  );
}

function useSessionContext(): SessionContextValue {
  const v = use(SessionContext);
  if (!v) throw new Error('useSession* must be used inside <SessionProvider>');
  return v;
}

export function useSessionController(): SessionController {
  return useSessionContext().controller;
}

export function useSessionState(): SessionState {
  return useSessionContext().state;
}

/** The open store and everything a screen needs. Only for screens under src/app/(app). */
export function useAppSession(): UnlockedSession {
  const { open } = useSessionContext();
  if (!open) throw new Error('useAppSession() needs an open store; use it only under src/app/(app)');
  return open;
}

/** Same as useAppSession, or null when no store is open. */
export function useOptionalAppSession(): UnlockedSession | null {
  return useSessionContext().open;
}

/** The sync engine's status (MOB-SYNC-01): reachability, counts, progress, warnings. */
export function useSyncStatus(): SyncStatus | null {
  const open = useOptionalAppSession();
  const subscribe = useCallback((onChange: () => void) => (open ? open.engine.subscribe(onChange) : () => undefined), [open]);
  return useSyncExternalStore(subscribe, () => open?.engine.getStatus() ?? null);
}

export interface LiveQuery<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Runs `query` now and again whenever one of `tables` changes (db.touch), so screens show local
 * saves and synced data at once. `deps` are the values the query reads (ids, filters).
 */
export function useLiveQuery<T>(query: (s: UnlockedSession) => Promise<T>, tables: readonly string[], deps: readonly unknown[]): LiveQuery<T> {
  const session = useAppSession();
  const [state, setState] = useState<{ data: T | undefined; error: Error | null }>({ data: undefined, error: null });
  const [tick, setTick] = useState(0);
  const tablesKey = tables.join(',');
  const run = useEffectEvent((s: UnlockedSession) => query(s));

  useEffect(() => {
    const watched = new Set(tablesKey.split(','));
    return session.db.onChange((changed) => {
      for (const t of changed) {
        if (watched.has(t)) {
          setTick((n) => n + 1);
          return;
        }
      }
    });
  }, [session, tablesKey]);

  useEffect(() => {
    let live = true;
    run(session).then(
      (data) => live && setState({ data, error: null }),
      (e: unknown) => live && setState((s) => ({ data: s.data, error: e instanceof Error ? e : new Error(String(e)) })),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tick, ...deps]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { ...state, loading: state.data === undefined && state.error === null, reload };
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
