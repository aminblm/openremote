import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, clearTokens, hasRefreshToken, refreshAccessToken, setTokens, subscribeAuth } from './api/client';
import type { AuthResponse, User } from './api/types';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  user: User | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<User>;
  register: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  /** Leave the current (possibly protected) page, then clear the local session once there. */
  endSession: (target?: string) => void;
  refreshUser: () => Promise<User | null>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [signOutTarget, setSignOutTarget] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const me = await api<User>('/v1/me');
      setUser(me);
      setStatus('authenticated');
      return me;
    } catch {
      setUser(null);
      setStatus('anonymous');
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!hasRefreshToken()) {
        if (active) setStatus('anonymous');
        return;
      }
      const token = await refreshAccessToken();
      if (!active) return;
      if (!token) {
        setUser(null);
        setStatus('anonymous');
        return;
      }
      const me = await refreshUser();
      if (active && !me) setStatus('anonymous');
    })();
    return () => {
      active = false;
    };
  }, [refreshUser]);

  useEffect(
    () =>
      subscribeAuth(() => {
        if (!hasRefreshToken()) {
          setUser(null);
          setStatus('anonymous');
        }
      }),
    [],
  );

  // Clear the local session only after navigation has reached a public page.
  // This keeps auth guards from bouncing a just-signed-out user to /login.
  useEffect(() => {
    if (signOutTarget === null || location.pathname !== signOutTarget) return;
    setSignOutTarget(null);
    clearTokens();
    setUser(null);
    setStatus('anonymous');
  }, [signOutTarget, location.pathname]);

  const endSession = useCallback(
    (target = '/') => {
      setSignOutTarget(target);
      navigate(target, { replace: true });
    },
    [navigate],
  );

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<AuthResponse>('/v1/auth/login', {
      method: 'POST',
      body: { email, password },
      token: null,
    });
    setTokens(res.tokens);
    setUser(res.user);
    setStatus('authenticated');
    return res.user;
  }, []);

  const register = useCallback(async (email: string, password: string) => {
    const res = await api<AuthResponse>('/v1/auth/register', {
      method: 'POST',
      body: { email, password },
      token: null,
    });
    setTokens(res.tokens);
    setUser(res.user);
    setStatus('authenticated');
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/v1/auth/logout', { method: 'POST' });
    } catch {
      // Logging out locally is always possible.
    }
    endSession('/');
  }, [endSession]);

  return (
    <AuthContext.Provider
      value={{ user, status, login, register, logout, endSession, refreshUser, setUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
