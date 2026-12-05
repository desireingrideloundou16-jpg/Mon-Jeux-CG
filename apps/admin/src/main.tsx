import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { pickLocale, type Locale } from '@jcc/shared';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { resolveAuthMode } from './auth/config';
import { SupabaseAuthAdapter } from './auth/supabaseAdapter';
import type { AuthAdapter } from './auth/types';
import { LocaleContext } from './i18n';
import { ConfigErrorPage } from './pages';
import './styles.css';

const env = import.meta.env;
const resolution = resolveAuthMode(
  {
    DEV: env.DEV,
    VITE_SUPABASE_URL: env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: env.VITE_SUPABASE_PUBLISHABLE_KEY,
  },
  location.hostname,
);

// Le module simulé n'est chargé qu'en développement : dans un build de production, cette
// branche est supprimée et le code simulé n'est pas livré (vérifié après chaque build).
const MockAuthAdapter =
  import.meta.env.DEV && resolution.mode === 'mock' ? (await import('./auth/mockAdapter')).MockAuthAdapter : null;

function Root() {
  const [locale, setLocale] = useState<Locale>(() => pickLocale(null, navigator.languages ?? []));
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const adapter = useMemo<AuthAdapter | null>(() => {
    if (resolution.mode === 'supabase' || resolution.mode === 'local') return new SupabaseAuthAdapter(env.VITE_SUPABASE_URL!, env.VITE_SUPABASE_PUBLISHABLE_KEY!);
    if (resolution.mode === 'mock' && MockAuthAdapter) return new MockAuthAdapter();
    return null;
  }, []);

  return (
    <LocaleContext.Provider value={{ locale, setLocale }}>
      {resolution.mode === 'misconfigured' || !adapter ? (
        <ConfigErrorPage reason={resolution.mode === 'misconfigured' ? resolution.reason : ''} />
      ) : (
        <AuthProvider adapter={adapter}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AuthProvider>
      )}
    </LocaleContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
