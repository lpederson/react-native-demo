import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  currentServer,
  SERVERS,
  type ServerConfig,
  type ServerTarget,
  setServerTarget,
} from '../grocery/config';
import { clearUserCache, userStoragePrefix } from '../grocery/localState';
import {
  ApiError,
  deleteAccount as deleteAccountOnServer,
  fetchMe,
  signOutOnServer,
  updateName,
  type VerifyResult,
} from './api';
import {
  clearSession,
  loadSession,
  type Session,
  saveSession,
} from './sessionStore';

export interface Auth {
  server: ServerConfig;
  /** Still reading the saved session. */
  loading: boolean;
  session: Session | null;
  completeSignIn: (result: VerifyResult) => Promise<void>;
  /** Saves a new name on the server; throws ApiError if it cannot. */
  setName: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Deletes the account on the server, then signs out; throws if it cannot. */
  deleteAccount: () => Promise<void>;
  /** The server ended the session (expired, or signed out elsewhere). */
  sessionEnded: () => void;
  /** Debug builds: use another server (and its own session). */
  switchServer: (target: ServerTarget) => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return auth;
}

/**
 * Who is signed in, per server. Mount after loadServerTarget() so it reads
 * the right server's session.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [server, setServer] = useState<ServerConfig>(currentServer);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const forget = useCallback(
    async (target: ServerTarget, ended: Session | null) => {
      setSession(null);
      await clearSession(target).catch(() => {});
      if (ended) {
        // Remove this user's cached lists from the phone.
        await clearUserCache(
          userStoragePrefix(SERVERS[target], ended.user.id),
        ).catch(() => {});
      }
    },
    [],
  );

  // Read the saved session, then check it is still valid.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSession(null);
    loadSession(server.target)
      .then(async saved => {
        if (cancelled) {
          return;
        }
        setSession(saved);
        setLoading(false);
        if (!saved) {
          return;
        }
        try {
          const me = await fetchMe(server, saved.token);
          const updated = { ...saved, ...me };
          if (!cancelled) {
            setSession(updated);
            await saveSession(server.target, updated);
          }
        } catch (error) {
          // Offline: keep the saved session. Refused: sign out.
          if (!cancelled && error instanceof ApiError && error.status === 401) {
            await forget(server.target, saved);
          }
        }
      })
      .catch(error => {
        console.warn('Could not read the saved session', error);
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [server, forget]);

  const completeSignIn = useCallback(
    async ({ token, user, contactHint }: VerifyResult) => {
      const next = { token, user, contactHint };
      await saveSession(server.target, next);
      setSession(next);
    },
    [server],
  );

  const setName = useCallback(
    async (name: string) => {
      if (!session) {
        throw new ApiError(401, 'Sign in first');
      }
      const me = await updateName(server, session.token, name);
      const next = { ...session, ...me };
      await saveSession(server.target, next);
      setSession(next);
    },
    [server, session],
  );

  const signOut = useCallback(async () => {
    if (session) {
      // Best effort: the session ends on this phone either way.
      await signOutOnServer(server, session.token).catch(() => {});
    }
    await forget(server.target, session);
  }, [forget, server, session]);

  const deleteAccount = useCallback(async () => {
    if (!session) {
      throw new ApiError(401, 'Sign in first');
    }
    await deleteAccountOnServer(server, session.token);
    await forget(server.target, session);
  }, [forget, server, session]);

  const sessionEnded = useCallback(() => {
    forget(server.target, session);
  }, [forget, server, session]);

  const switchServer = useCallback(async (target: ServerTarget) => {
    await setServerTarget(target);
    setServer(SERVERS[target]);
  }, []);

  const value = useMemo<Auth>(
    () => ({
      server,
      loading,
      session,
      completeSignIn,
      setName,
      signOut,
      deleteAccount,
      sessionEnded,
      switchServer,
    }),
    [
      server,
      loading,
      session,
      completeSignIn,
      setName,
      signOut,
      deleteAccount,
      sessionEnded,
      switchServer,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
