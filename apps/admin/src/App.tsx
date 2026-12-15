import type { ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { LOCALES, roleAtLeast, type AdminRole, type Locale } from '@jcc/shared';
import { useAuth } from './auth/AuthContext';
import { routeAccess } from './auth/guard';
import { useT, LocaleContext } from './i18n';
import { Suspense, lazy, useContext } from 'react';
// Chargée à la demande : la banque de questions est la section la plus lourde.
const DestinationsPage = lazy(() => import('./destinations/DestinationsPage').then((m) => ({ default: m.DestinationsPage })));
const QuestionsPage = lazy(() => import('./questions/QuestionsPage').then((m) => ({ default: m.QuestionsPage })));
const GeographyPage = lazy(() => import('./geography/GeographyPage').then((m) => ({ default: m.GeographyPage })));
const ModerationPage = lazy(() => import('./moderation/ModerationPage').then((m) => ({ default: m.ModerationPage })));
const CompetitionPage = lazy(() => import('./competition/CompetitionPage').then((m) => ({ default: m.CompetitionPage })));
const ModesPage = lazy(() => import('./modes/ModesPage').then((m) => ({ default: m.ModesPage })));
const ExtrasPage = lazy(() => import('./extras/ExtrasPage').then((m) => ({ default: m.ExtrasPage })));
const ContentPage = lazy(() => import('./content/ContentPage').then((m) => ({ default: m.ContentPage })));
const AnalyticsPage = lazy(() => import('./analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const QuickReviewPage = lazy(() => import('./review/QuickReviewPage').then((m) => ({ default: m.QuickReviewPage })));
const MissionsPage = lazy(() => import('./missions/MissionsPage').then((m) => ({ default: m.MissionsPage })));
import { AdminsPage, DashboardPage, ForbiddenPage, InvitationPage, LoginPage } from './pages';

function RequireRole({ role, children }: { role: AdminRole; children: ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  const t = useT();
  if (loading) return <p className="card">{t('common.loading')}</p>;
  const access = routeAccess(session, role);
  if (access === 'login') return <Navigate to="/connexion" state={{ from: location.pathname }} replace />;
  if (access === 'forbidden') return <ForbiddenPage />;
  return <>{children}</>;
}

function LazyPage({ children }: { children: ReactNode }) {
  const t = useT();
  return <Suspense fallback={<p className="card">{t('common.loading')}</p>}>{children}</Suspense>;
}

function MockBanner() {
  const t = useT();
  const { adapter, session } = useAuth();
  if (adapter.mode === 'local') {
    return (
      <div className="mock-banner local-banner" role="status">
        <strong>{t('local.banner')}</strong>
      </div>
    );
  }
  // Outil du mode simulé uniquement : l'adaptateur réel n'expose pas setRole.
  if (adapter.mode !== 'mock' || !adapter.setRole) return null;
  const setRole = adapter.setRole.bind(adapter);
  return (
    <div className="mock-banner" role="alert">
      <strong>{t('mock.banner')}</strong>
      {session && (
        <label>
          {t('mock.role')}{' '}
          <select value={session.role ?? ''} onChange={(e) => setRole((e.target.value || null) as AdminRole | null)}>
            <option value="">{t('mock.none')}</option>
            <option value="moderator">{t('role.moderator')}</option>
            <option value="admin">{t('role.admin')}</option>
            <option value="super_admin">{t('role.super_admin')}</option>
          </select>
        </label>
      )}
    </div>
  );
}

function Header() {
  const t = useT();
  const { session, adapter } = useAuth();
  const { locale, setLocale } = useContext(LocaleContext);
  return (
    <header className="header">
      <span className="brand">{t('app.title')}</span>
      {session && (
        <nav aria-label="Navigation principale">
          <NavLink to="/" end>{t('nav.dashboard')}</NavLink>
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/relecture">{t('nav.quick')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/moderation">{t('nav.moderation')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/destinations">{t('nav.destinations')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/questions">{t('nav.questions')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/contenu">{t('nav.content')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/geographie">{t('nav.geography')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/missions">{t('nav.missions')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/modes">{t('nav.modes')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/competition">{t('nav.competition')}</NavLink>}
          {roleAtLeast(session.role, 'moderator') && <NavLink to="/extras">{t('nav.extras')}</NavLink>}
          {roleAtLeast(session.role, 'admin') && <NavLink to="/statistiques">{t('nav.analytics')}</NavLink>}
          {roleAtLeast(session.role, 'super_admin') && <NavLink to="/administrateurs">{t('nav.admins')}</NavLink>}
        </nav>
      )}
      <div className="header-end">
        <label>
          <span className="sr-only">{t('common.language')}</span>
          <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)} aria-label={t('common.language')}>
            {LOCALES.map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
          </select>
        </label>
        {session && <button onClick={() => void adapter.signOut()}>{t('nav.signOut')}</button>}
      </div>
    </header>
  );
}

export function App() {
  return (
    <>
      <MockBanner />
      <Header />
      <Routes>
        <Route path="/connexion" element={<LoginPage />} />
        <Route path="/invitation" element={<InvitationPage />} />
        <Route path="/" element={<RequireRole role="moderator"><DashboardPage /></RequireRole>} />
        <Route path="/moderation" element={<RequireRole role="moderator"><LazyPage><ModerationPage /></LazyPage></RequireRole>} />
        <Route path="/destinations" element={<RequireRole role="moderator"><LazyPage><DestinationsPage /></LazyPage></RequireRole>} />
        <Route path="/relecture" element={<RequireRole role="moderator"><LazyPage><QuickReviewPage /></LazyPage></RequireRole>} />
        <Route path="/questions" element={<RequireRole role="moderator"><LazyPage><QuestionsPage /></LazyPage></RequireRole>} />
        <Route path="/contenu" element={<RequireRole role="moderator"><LazyPage><ContentPage /></LazyPage></RequireRole>} />
        <Route path="/geographie" element={<RequireRole role="moderator"><LazyPage><GeographyPage /></LazyPage></RequireRole>} />
        <Route path="/missions" element={<RequireRole role="moderator"><LazyPage><MissionsPage /></LazyPage></RequireRole>} />
        <Route path="/modes" element={<RequireRole role="moderator"><LazyPage><ModesPage /></LazyPage></RequireRole>} />
        <Route path="/competition" element={<RequireRole role="moderator"><LazyPage><CompetitionPage /></LazyPage></RequireRole>} />
        <Route path="/extras" element={<RequireRole role="moderator"><LazyPage><ExtrasPage /></LazyPage></RequireRole>} />
        <Route path="/statistiques" element={<RequireRole role="admin"><LazyPage><AnalyticsPage /></LazyPage></RequireRole>} />
        <Route path="/administrateurs" element={<RequireRole role="super_admin"><AdminsPage /></RequireRole>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
