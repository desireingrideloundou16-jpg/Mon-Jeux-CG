import { pickLocale, resolveBackendMode, type AttemptSummary, type LivesState, type Locale, type PlayerProgression } from '@jcc/shared';
import { hasAuthParams } from './account/authRedirect';
import { errorMessageKey } from './account/errors';
import { SupabaseAccountAdapter } from './account/supabaseAdapter';
import type { AccountAdapter, PlayerProfile, StarterCharacter } from './account/types';
import { createI18n, type MessageKey } from './i18n';
import { createScene, isWebGLAvailable, type SceneHandle } from './scene/createScene';
import { initialTier, type QualityTier } from './scene/quality';
import { renderAuth, initialAuthState, type AuthState } from './ui/auth';
import { escapeHtml } from './ui/chrome';
import { initialProfileState, renderCreateProfile, type ProfileState } from './ui/createProfile';
import { characterName } from './ui/characterPicker';
import { initialChooseCharacterState, loadCharacters, renderChooseCharacter, type ChooseCharacterContext, type ChooseCharacterState } from './ui/chooseCharacter';
import { SupabaseContentApi, type ContentApi, type GameDestination } from './game/content';
import { SupabaseQuizApi, type QuizApi } from './quiz/quizApi';
import { renderHome } from './ui/home';
import { MapScreen } from './ui/map';
import { QuizScreen } from './ui/quiz';
import { initialResetPasswordState, renderResetPassword, type ResetPasswordState } from './ui/resetPassword';
import './styles.css';

const LOCALE_KEY = 'jcc.locale';

function readSavedLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null; // stockage indisponible (navigation privée, iframe restreinte…)
  }
}

const i18n = createI18n(pickLocale(readSavedLocale(), navigator.languages ?? [navigator.language]));
const app = document.getElementById('app')!;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
let scene: SceneHandle | null = null;

// --- Backend : Supabase réel, ou mode simulé signalé (développement uniquement) ---
const env = import.meta.env;
const backend = resolveBackendMode(
  {
    DEV: env.DEV,
    VITE_SUPABASE_URL: env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: env.VITE_SUPABASE_PUBLISHABLE_KEY,
  },
  location.hostname,
);
// Le module simulé n'est chargé qu'en développement : dans un build de production, cette
// branche est supprimée et son code n'est pas livré (vérifié après chaque build).
// Mode « local » : mêmes adaptateurs Supabase, pointés vers le backend local partagé avec le
// back-office (scripts/local-backend) ; refusé en production par resolveBackendMode.
let account: AccountAdapter | null = null;
/** Moteur de quiz et contenu : absents en mode simulé (aucune base, aucune règle serveur). */
let quizApi: QuizApi | null = null;
let content: ContentApi | null = null;
let startupError: string | null = null;
if (backend.mode === 'supabase' || backend.mode === 'local') {
  const supa = new SupabaseAccountAdapter(env.VITE_SUPABASE_URL!, env.VITE_SUPABASE_PUBLISHABLE_KEY!);
  account = supa;
  quizApi = new SupabaseQuizApi(supa.client);
  content = new SupabaseContentApi(supa.client);
} else if (import.meta.env.DEV && backend.mode === 'mock') {
  account = new (await import('./account/mockAdapter')).MockAccountAdapter();
}
if (backend.mode === 'local') {
  // Le serveur local doit tourner : message clair plutôt qu'une erreur réseau à la connexion.
  try {
    const r = await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY! } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  } catch (e) {
    account = null;
    startupError = e instanceof Error ? e.message : String(e);
  }
}

// --- État de l'application ---
type View = 'loading' | 'home' | 'auth' | 'profile' | 'recovery' | 'character' | 'map' | 'quiz';
let view: View = 'loading';
let profile: PlayerProfile | null = null;
let homeNotice: MessageKey | null = null;
let authState: AuthState = initialAuthState();
let profileState: ProfileState = initialProfileState(i18n.locale);
let resetState: ResetPasswordState = initialResetPasswordState();
let characterState: ChooseCharacterState = initialChooseCharacterState('');
/** Personnages actifs (pour afficher le personnage du joueur sur l'accueil). null = inconnu. */
let starters: StarterCharacter[] | null = null;
/** Partie en cours (reprise) et vies, lues sur le serveur pour l'accueil. */
let activeAttempt: AttemptSummary | null = null;
let lives: LivesState | null = null;
let progression: PlayerProgression | null = null;
let mapScreen: MapScreen | null = null;
let quizScreen: QuizScreen | null = null;

async function loadAdventureStatus() {
  if (!quizApi || !profile) {
    activeAttempt = null;
    lives = null;
    progression = null;
    return;
  }
  // Lectures indépendantes : un échec n'efface pas les autres (l'accueil reste utilisable).
  const [a, l, p] = await Promise.allSettled([quizApi.activeAttempt(), quizApi.lives(), quizApi.progression()]);
  activeAttempt = a.status === 'fulfilled' ? a.value : null;
  lives = l.status === 'fulfilled' ? l.value : null;
  progression = p.status === 'fulfilled' ? p.value : null;
  if (view === 'home') render();
}

function openMap() {
  if (!quizApi || !content) return;
  quizScreen?.dispose();
  quizScreen = null;
  mapScreen = new MapScreen({
    i18n,
    mode: account!.mode,
    content,
    quiz: quizApi,
    canPlay: () => !!profile,
    onLocaleChange: setLocale,
    onBack: () => {
      view = 'home';
      homeNotice = null;
      void loadAdventureStatus();
      render();
    },
    onPlay: (d: GameDestination) => openQuiz((q) => q.start(d.id)),
    onResume: (a) => openQuiz((q) => q.resume(a.id)),
    rerender: () => view === 'map' && render(),
  });
  view = 'map';
  void mapScreen.load();
}

function openQuiz(begin: (q: QuizScreen) => Promise<void>) {
  if (!quizApi) return;
  quizScreen?.dispose();
  quizScreen = new QuizScreen({
    i18n,
    mode: account!.mode,
    quiz: quizApi,
    onLocaleChange: setLocale,
    onExit: (replay) => {
      if (replay) openQuiz((q) => q.start(replay));
      else openMap();
    },
    rerender: () => view === 'quiz' && render(),
  });
  view = 'quiz';
  render();
  void begin(quizScreen);
}

async function loadStarters() {
  if (!account) return;
  try {
    starters = await account.listStarterAvatars();
  } catch {
    starters = null; // l'accueil reste utilisable ; rien n'est affiché sur le personnage
  }
  if (view === 'home') render();
}

/** Contexte de l'écran de changement de personnage (aussi utilisé pour son chargement). */
function characterContext(current: PlayerProfile): ChooseCharacterContext {
  return {
    i18n,
    account: account!,
    state: characterState,
    profile: current,
    onLocaleChange: setLocale,
    onSaved: (saved) => {
      profile = saved;
      homeNotice = 'character.saved';
      view = 'home';
      void loadStarters();
      render();
    },
    onBack: () => {
      view = 'home';
      render();
    },
    rerender: render,
  };
}

function showQuality(tier: QualityTier | null) {
  const el = document.getElementById('quality');
  if (!el) return;
  el.textContent = tier ? i18n.t('scene.quality', { tier }) : i18n.t('scene.unsupported');
}

const setLocale = (l: Locale) => i18n.setLocale(l);

async function loadAvatars() {
  if (!account) return;
  try {
    profileState.avatars = await account.listStarterAvatars();
  } catch {
    profileState.avatars = [];
    profileState.formError = 'error.unknown';
  }
  render();
}

/** Recharge session + profil et choisit l'écran : sans profil, création obligatoire. */
async function refreshAccount() {
  if (!account) return;
  try {
    const session = await account.getSession();
    // Retour par le lien de réinitialisation : le nouveau mot de passe passe avant tout le reste.
    if (session && account.isPasswordRecovery()) {
      if (view !== 'recovery') {
        resetState = initialResetPasswordState();
        view = 'recovery';
      }
      render();
      return;
    }
    profile = session ? await account.getMyProfile() : null;
    if (profile) void loadStarters();
    void loadAdventureStatus();
    if (session && !profile) {
      if (view !== 'profile') {
        profileState = initialProfileState(i18n.locale);
        view = 'profile';
        void loadAvatars();
      }
    } else if ((view === 'character' || view === 'quiz') && !profile) {
      quizScreen?.dispose();
      view = 'home';
    } else if (view === 'loading' || view === 'profile' || view === 'recovery' || (view === 'auth' && session)) {
      view = 'home';
    }
  } catch {
    profile = null;
    if (view === 'loading') view = 'home';
    homeNotice = 'error.unknown';
  }
  render();
}

async function signOut() {
  await account?.signOut();
  quizScreen?.dispose();
  quizScreen = null;
  activeAttempt = null;
  lives = null;
  progression = null;
  profile = null;
  homeNotice = null;
  view = 'home';
  render();
}

function render() {
  document.documentElement.lang = i18n.locale;
  document.title = `${i18n.t('app.title')} — ${i18n.t('app.prototype')}`;

  if (!account) {
    if (startupError) {
      app.innerHTML = `<main class="form-page"><p class="card form-error" role="alert">${escapeHtml(i18n.t('local.error', { reason: startupError }))}</p></main>`;
      return;
    }
    const reason = backend.mode === 'misconfigured' ? backend.reason : '';
    app.innerHTML = `<main class="form-page"><p class="card form-error" role="alert">${escapeHtml(i18n.t('config.error', { reason }))}</p></main>`;
    return;
  }

  switch (view) {
    case 'loading':
      app.innerHTML = `<main class="form-page"><p class="card" role="status">${i18n.t('common.loading')}</p></main>`;
      break;
    case 'auth':
      renderAuth(app, {
        i18n,
        account,
        state: authState,
        onLocaleChange: setLocale,
        onBack: () => {
          view = 'home';
          render();
        },
        onSignedIn: () => void refreshAccount(),
        rerender: render,
      });
      break;
    case 'profile':
      renderCreateProfile(app, {
        i18n,
        account,
        state: profileState,
        onLocaleChange: setLocale,
        onCreated: (created) => {
          profile = created;
          void loadAdventureStatus();
          homeNotice = 'profile.welcome';
          view = 'home';
          if (created.locale !== i18n.locale) i18n.setLocale(created.locale); // déclenche render()
          else render();
        },
        onSignOut: () => void signOut(),
        rerender: render,
      });
      break;
    case 'recovery':
      renderResetPassword(app, {
        i18n,
        account,
        state: resetState,
        onLocaleChange: setLocale,
        onDone: () => {
          homeNotice = 'reset.done';
          void refreshAccount();
        },
        onCancel: () => void signOut(),
        rerender: render,
      });
      break;
    case 'character':
      if (!profile) {
        view = 'home';
        render();
        return;
      }
      renderChooseCharacter(app, characterContext(profile));
      break;
    case 'map':
      mapScreen?.render(app);
      break;
    case 'quiz':
      quizScreen?.render(app);
      break;
    case 'home': {
      const index = profile && starters ? starters.findIndex((c) => c.key === profile!.avatarKey) : -1;
      renderHome(app, {
        i18n,
        mode: account.mode,
        profile,
        notice: homeNotice,
        onLocaleChange: setLocale,
        onSignIn: () => {
          authState = initialAuthState();
          view = 'auth';
          render();
        },
        onSignOut: () => void signOut(),
        character:
          profile && starters
            ? { name: index >= 0 ? characterName(i18n, starters[index]!, index) : null, unavailable: index < 0 }
            : null,
        onChangeCharacter: () => {
          if (!profile) return;
          characterState = initialChooseCharacterState(profile.avatarKey);
          homeNotice = null;
          view = 'character';
          void loadCharacters(characterContext(profile));
        },
        adventure: { available: !!quizApi && !!content, resume: !!activeAttempt, lives, progression },
        onContinue: () => {
          if (!profile) return;
          homeNotice = null;
          if (activeAttempt) {
            const id = activeAttempt.id;
            openQuiz((q) => q.resume(id));
          } else openMap();
        },
      });
      showQuality(scene ? scene.tier : null);
      break;
    }
  }
}

i18n.subscribe((l) => {
  try {
    localStorage.setItem(LOCALE_KEY, l);
  } catch {
    /* ignoré : la langue reste valable pour la session */
  }
  render();
});

if (isWebGLAvailable()) {
  const nav = navigator as Navigator & { deviceMemory?: number };
  scene = createScene({
    canvas,
    tier: initialTier({
      deviceMemoryGb: nav.deviceMemory,
      cores: navigator.hardwareConcurrency,
      devicePixelRatio: window.devicePixelRatio,
      isMobile: matchMedia('(pointer: coarse)').matches,
    }),
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    onTierChange: showQuality,
  });
} else {
  canvas.hidden = true;
}

if (account) {
  // Lien expiré ou déjà utilisé : on propose directement d'en demander un nouveau.
  const redirectError = account.takeRedirectError();
  if (redirectError) {
    authState = { ...initialAuthState(), kind: 'forgot', error: errorMessageKey({ message: redirectError }) };
    view = 'auth';
    if (hasAuthParams(location.hash, location.search)) history.replaceState(null, '', location.pathname);
  }
}
render();
if (account) {
  // Retour de Google ou du lien de vérification e-mail : Supabase signale le changement de session.
  account.onChange(() => void refreshAccount());
  void refreshAccount();
}

if (import.meta.hot) import.meta.hot.dispose(() => scene?.dispose());
