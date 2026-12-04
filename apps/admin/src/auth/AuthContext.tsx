import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AdminSession, AuthAdapter } from './types';

interface AuthState {
  adapter: AuthAdapter;
  session: AdminSession | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ adapter, children }: { adapter: AuthAdapter; children: ReactNode }) {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setSession(await adapter.getSession());
    setLoading(false);
  }, [adapter]);

  useEffect(() => {
    void refresh();
    return adapter.onChange(() => void refresh());
  }, [adapter, refresh]);

  return <Ctx.Provider value={{ adapter, session, loading, refresh }}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(Ctx);
  if (!value) throw new Error('useAuth doit être utilisé dans <AuthProvider>');
  return value;
}
