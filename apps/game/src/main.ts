import {
  economyErrorCode,
  type AdDisplayScreen,
  type AdTrigger,
  pickLocale,
  resolveBackendMode,
  type AttemptSummary,
  type ComebackStatus,
  type GameNotification,
  type LivesState,
  type Locale,
  type PlayerProgression,
  type RegionCode,
} from '@jcc/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hasAuthParams } from './account/authRedirect';
import { errorMessageKey } from './account/errors';
import { SupabaseAccountAdapter } from './account/supabaseAdapter';
import type { AccountAdapter, PlayerProfile } from './account/types';
import { createI18n, type MessageKey } from './i18n';
import type { SceneHandle } from './scene/createScene';
import { isWebGLAvailable } from './scene/webgl';
import { initialTier, type QualityTier } from './scene/quality';
import { renderAuth, initialAuthState, type AuthState } from './ui/auth';
import { escapeHtml } from './ui/chrome';
import { initialProfileState, renderCreateProfile, type ProfileState } from './ui/createProfile';
import { SupabaseContentApi, fetchFeaturedPhotos, type ContentApi, type FeaturedPhoto, type GameDestination } from './game/content';
import { loadingHtml, setLoadingPhotos } from './ui/loading';
import { pickPhoto } from './ui/photo';
import { SupabaseQuizApi, type QuizApi } from './quiz/quizApi';
import { SupabaseEconomyApi, type EconomyApi } from './game/economy';
import { EconomyScreen, type EconomyTab } from './ui/economy';
import { renderHome } from './ui/home';
import { ModesScreen, type ModesTab } from './ui/modes';
import { PlayerScreen } from './ui/player';
import { CompetitionScreen, type CompetitionTab } from './ui/competition';
import { SupabaseCompetitionApi, type CompetitionApi } from './game/competition';
import { MapScreen } from './ui/map';
import { SocialScreen, type SocialTab } from './ui/social';
import { ReviewScreen } from './ui/review';
import { SupabaseSocialApi, type SocialApi } from './game/social';
import { QuizScreen } from './ui/quiz';
import { SupabaseExtrasApi, type ExtrasApi } from './game/extras';
import { AdDock, createAdService, type AdService } from './ads';
import { handleBack } from './platform/back';
import { authRedirectUrl, closeExternal, hideSplash, installNative, isNativeAndroid, openExternal } from './platform/native';
import { ExtrasScreen, rewardText, type ExtrasTab } from './ui/extras';
import { initialResetPasswordState, renderResetPassword, type ResetPasswordState } from './ui/resetPassword';
import { PreferenceStore, reducedMotion } from './settings/preferences';
import { AudioEngine } from './audio/engine';
import { createExperience } from './experience';
import { feedback } from './feedback';
import { openSettings } from './ui/settingsPanel';
import './styles.css';

const LOCALE_KEY = 'jcc.locale';
const ONBOARDING_KEY = 'jcc.onboarding.v1';
/** Rappel des règles déjà lu sur cet appareil (une seule fois, jamais une fenêtre bloquante). */
let firstStepsSeen = (() => {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === 'seen';
  } catch {
    return false;
  }
})();

function readSavedLocale(): string | null {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null; // stockage indisponible (navigation privée, iframe restreinte…)
  }
}

const i18n = createI18n(pickLocale(readSavedLocale(), navigator.languages ?? [navigator.language]));
const app = document.getElementById('app')!;

// État du réseau : le jeu reste en ligne ; le joueur est prévenu et l'action interrompue reprend seule.
const netStatus = document.createElement('div');
netStatus.className = 'net-status';
netStatus.setAttribute('role', 'status');
netStatus.hidden = true;
document.body.append(netStatus);
let netState: 'online' | 'offline' | 'back' = navigator.onLine ? 'online' : 'offline';
let netTimer: ReturnType<typeof setTimeout> | null = null;
function updateNetStatus() {
  netStatus.hidden = netState === 'online';
  netStatus.classList.toggle('offline', netState === 'offline');
  if (netState !== 'online') netStatus.textContent = i18n.t(netState === 'offline' ? 'net.offline' : 'net.back');
}
window.addEventListener('offline', () => {
  if (netTimer) clearTimeout(netTimer);
  netState = 'offline';
  updateNetStatus();
});
window.addEventListener('online', () => {
  netState = 'back';
  updateNetStatus();
  quizScreen?.onOnline();
  netTimer = setTimeout(() => {
    netState = 'online';
    updateNetStatus();
  }, 3000);
});
const canvas = document.getElementById('scene') as HTMLCanvasElement;
let scene: SceneHandle | null = null;
const webglSupported = isWebGLAvailable();

// --- Expérience immersive : préférences (son, animations), audio, scène, retours de jeu ---
const prefs = new PreferenceStore();
const systemReducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
const audio = typeof AudioContext !== 'undefined' ? new AudioEngine(prefs) : null;
const experience = createExperience({ prefs, audio, scene: () => scene, systemReduced: () => systemReducedQuery.matches });
feedback.subscribe({ moment: (m) => experience.moment(m), event: (e) => experience.event(e) });
systemReducedQuery.addEventListener?.('change', () => prefs.set({}));
const dialogs = document.createElement('div');
dialogs.id = 'dialogs';
document.body.appendChild(dialogs);
window.addEventListener('jcc:settings', () =>
  openSettings(dialogs, { i18n, prefs, onTest: () => audio?.play('correct'), audioReady: () => !!audio?.unlocked }),
);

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
let homePhotos: FeaturedPhoto[] = [];
let supabaseClient: SupabaseClient | null = null;
let economy: EconomyApi | null = null;
let competition: CompetitionApi | null = null;
let social: SocialApi | null = null;
let extras: ExtrasApi | null = null;
let startupError: string | null = null;
if (backend.mode === 'supabase' || backend.mode === 'local') {
  // Application Android : liens de retour vers l'application, connexion Google hors de la vue du jeu.
  const supa = new SupabaseAccountAdapter(
    env.VITE_SUPABASE_URL!,
    env.VITE_SUPABASE_PUBLISHABLE_KEY!,
    isNativeAndroid() ? { redirectUrl: () => authRedirectUrl(), openExternal: (u) => openExternal(u), closeExternal: () => closeExternal() } : undefined,
  );
  account = supa;
  quizApi = new SupabaseQuizApi(supa.client);
  content = new SupabaseContentApi(supa.client);
  supabaseClient = supa.client;
  economy = new SupabaseEconomyApi(supa.client);
  competition = new SupabaseCompetitionApi(supa.client);
  social = new SupabaseSocialApi(supa.client);
  extras = new SupabaseExtrasApi(supa.client);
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

// --- Publicité (migration 0030) : désactivée tant que le serveur n'a pas de régie ---
// Un seul service par joueur connecté ; l'emplacement (bannière/native) est ancré hors de #app.
let adService: AdService | null = null;
let adServicePending: Promise<AdService | null> | null = null;
const adDock = new AdDock(document, i18n.t('ads.label'));
document.body.appendChild(adDock.element);
function ensureAds(): Promise<AdService | null> {
  if (!supabaseClient || !profile) return Promise.resolve(null);
  adServicePending ??= createAdService(supabaseClient, { build: { prod: env.PROD, adsMode: env.VITE_ADS_MODE } }).then(
    (s) => (adService = s),
    () => {
      adServicePending = null;
      return null;
    },
  );
  return adServicePending;
}

// --- État de l'application ---
type View = 'loading' | 'home' | 'auth' | 'profile' | 'recovery' | 'map' | 'quiz' | 'economy' | 'modes' | 'player' | 'competition' | 'social' | 'review' | 'extras';
let view: View = 'loading';
let profile: PlayerProfile | null = null;
let homeNotice: MessageKey | null = null;
let authState: AuthState = initialAuthState();
let profileState: ProfileState = initialProfileState(i18n.locale);
let resetState: ResetPasswordState = initialResetPasswordState();
/** Partie en cours (reprise) et vies, lues sur le serveur pour l'accueil. */
let activeAttempt: AttemptSummary | null = null;
let lives: LivesState | null = null;
let progression: PlayerProgression | null = null;
let mapScreen: MapScreen | null = null;
let quizScreen: QuizScreen | null = null;
let economyScreen: EconomyScreen | null = null;
let modesScreen: ModesScreen | null = null;
let playerScreen: PlayerScreen | null = null;
let competitionScreen: CompetitionScreen | null = null;
let socialScreen: SocialScreen | null = null;
let reviewScreen: ReviewScreen | null = null;
let extrasScreen: ExtrasScreen | null = null;
/** Récompense de retour (règles serveur) : offre, réclamation en cours, confirmation. */
let comeback: { status: ComebackStatus | null; busy: boolean; done: string | null; error: MessageKey | null } = { status: null, busy: false, done: null, error: null };
/** Notifications non lues (activité signalée au serveur toutes les 60 s ; jamais visible des autres). */
let unread = 0;
/** Notifications de progression non lues : montée de niveau, badge ou trophée, palier de série. */
const PROGRESS_KINDS = ['level_up', 'badge_earned', 'streak_milestone'];
let progressNotices: GameNotification[] = [];
let presenceTimer: ReturnType<typeof setInterval> | null = null;
// Dernier écran de la session précédente : envoyé une seule fois, au premier signal d'activité.
const LAST_SCREEN_KEY = 'jcc.lastScreen';
let pendingExitScreen: string | null = (() => {
  try {
    return localStorage.getItem(LAST_SCREEN_KEY);
  } catch {
    return null;
  }
})();

/** Erreur montrée au joueur : comptée (code seulement) pour le back-office ; sans effet si l'envoi échoue. */
function logError(code: string) {
  if (!social || !profile || code === 'network') return;
  void social.logError(code, view).catch(() => undefined);
}
// Plantages du jeu : seul un code générique est compté (aucun message, aucune pile d'appels).
let crashLogged = 0;
function logCrash(code: 'js_error' | 'js_unhandled') {
  if (crashLogged >= 5) return; // quelques signalements par session suffisent
  crashLogged++;
  logError(code);
}
window.addEventListener('error', () => logCrash('js_error'));
window.addEventListener('unhandledrejection', () => logCrash('js_unhandled'));

async function pingPresence() {
  if (!social || !profile) return;
  try {
    const p = await social.ping(pendingExitScreen);
    pendingExitScreen = null;
    const changed = p.unread_notifications !== unread;
    unread = p.unread_notifications;
    if (p.comeback && !comeback.status?.offer) void loadComeback();
    if (changed) void loadProgressNotices();
    if (changed && view === 'home') render();
  } catch {
    /* hors ligne : la présence reprendra au prochain essai */
  }
}

async function loadProgressNotices() {
  if (!social || !profile) return;
  try {
    const list = await social.notifications(30);
    progressNotices = list.items.filter((n) => !n.read && PROGRESS_KINDS.includes(n.kind));
  } catch {
    /* hors ligne : réessayé au prochain retour à l'accueil */
  }
  if (view === 'home') render();
}

async function dismissProgressNotices() {
  if (!social || !progressNotices.length) return;
  const ids = progressNotices.map((n) => n.id);
  progressNotices = [];
  render();
  try {
    unread = (await social.markRead(ids)).unread;
  } catch {
    /* reste non lu côté serveur : réaffiché plus tard */
  }
  render();
}

async function loadComeback() {
  if (!extras || !profile) return;
  try {
    comeback = { ...comeback, status: await extras.comeback(), error: null };
  } catch {
    comeback = { ...comeback, status: null };
  }
  if (view === 'home') render();
}

async function claimComeback() {
  if (!extras || comeback.busy || !comeback.status) return;
  const reward = rewardText(i18n, comeback.status.reward);
  comeback = { ...comeback, busy: true, error: null };
  render();
  try {
    await extras.claimComeback();
    comeback = { status: null, busy: false, done: reward, error: null };
    void loadAdventureStatus();
  } catch (e) {
    comeback = { ...comeback, busy: false, error: `eco.error.${economyErrorCode(e)}` as MessageKey };
    void loadComeback();
  }
  render();
}

function openExtras(tab: ExtrasTab) {
  if (!extras || !quizApi || !profile) return;
  quizScreen?.dispose();
  quizScreen = null;
  extrasScreen = new ExtrasScreen(
    {
      i18n,
      mode: account!.mode,
      extras,
      quiz: quizApi,
      onLocaleChange: setLocale,
      onBack: backHome,
      onPlay: (start) => openQuiz((q) => q.startWith(() => Promise.resolve(start))),
      onResume: (id) => openQuiz((q) => q.resume(id)),
      onChanged: () => void loadAdventureStatus(),
      rerender: () => view === 'extras' && render(),
    },
    tab,
  );
  view = 'extras';
  homeNotice = null;
  render();
  void extrasScreen.load();
}

function startPresence() {
  if (presenceTimer || !social) return;
  void pingPresence();
  presenceTimer = setInterval(() => void pingPresence(), 60_000);
}

function stopPresence() {
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = null;
  unread = 0;
  progressNotices = [];
  comeback = { status: null, busy: false, done: null, error: null };
}

function backHome() {
  view = 'home';
  homeNotice = null;
  void loadAdventureStatus();
  void pingPresence();
  void loadProgressNotices();
  render();
}

function openSocial(tab: SocialTab = 'players') {
  if (!social || !profile) return;
  socialScreen = new SocialScreen(
    {
      i18n,
      mode: account!.mode,
      social,
      onLocaleChange: setLocale,
      onBack: backHome,
      onChallenge: (pseudonym) => openModes('duels', pseudonym),
      onOpenDuels: () => openModes('duels'),
      onOpenCompetition: (tab) => openCompetition(tab),
      onPropose: () => openReview(null),
      rerender: () => view === 'social' && render(),
    },
    tab,
  );
  view = 'social';
  homeNotice = null;
  render();
  void socialScreen.load();
}

function openReview(attemptId: string | null) {
  if (!social || !quizApi || !profile) return;
  quizScreen?.dispose();
  quizScreen = null;
  reviewScreen = new ReviewScreen({
    i18n,
    mode: account!.mode,
    social,
    quiz: quizApi,
    attemptId,
    onLocaleChange: setLocale,
    onBack: backHome,
    rerender: () => view === 'review' && render(),
  });
  view = 'review';
  homeNotice = null;
  render();
  void reviewScreen.load();
}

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
    onPlay: (d: GameDestination) => openQuiz((q) => q.start(d.id), { regionCode: d.regionCode, slug: d.slug }),
    onResume: (a) => openQuiz((q) => q.resume(a.id)),
    narrator: () => (audio && prefs.get().voiceEnabled && !prefs.get().muted ? audio : null),
    rerender: () => view === 'map' && render(),
  });
  view = 'map';
  void mapScreen.load();
}

function openQuiz(begin: (q: QuizScreen) => Promise<void>, place?: { regionCode: RegionCode; slug: string }) {
  if (!quizApi) return;
  feedback.moment({ kind: 'quiz', regionCode: place?.regionCode, slug: place?.slug });
  quizScreen?.dispose();
  const screen = new QuizScreen({
    i18n,
    mode: account!.mode,
    quiz: quizApi,
    economy: economy ?? undefined,
    extras: extras ?? undefined,
    regions: content ? () => content!.regions() : undefined,
    progressNotices: social
      ? () => social!.notifications(30).then((l) => l.items.filter((n) => !n.read && PROGRESS_KINDS.includes(n.kind)))
      : undefined,
    onLocaleChange: setLocale,
    onReview: social ? (id) => openReview(id) : undefined,
    onExit: (replay) => {
      // Aventure : retour à la carte ; autres modes : retour à l'onglet du mode joué.
      const m = screen.mode;
      // Transition naturelle après des résultats : interstitielle éventuelle (règles locales
      // puis serveur ; jamais pendant une partie ou un duel en direct, refusés par le serveur).
      if (!replay) {
        const trigger: AdTrigger = m === 'adventure' || !m ? 'between_destinations' : m === 'minigame' ? 'sequence_end' : 'results';
        void adService?.transition(trigger, m === 'adventure' || !m ? 'map' : 'menu');
      }
      if (replay) openQuiz((q) => q.start(replay));
      else if (m === 'tournament') openCompetition('tournaments');
      else if (m === 'minigame') openExtras('minigames');
      else if (m && m !== 'adventure') openModes(m === 'daily_challenge' ? 'daily' : m === 'duel' ? 'duels' : 'category');
      else openMap();
    },
    onSignIn: () => {
      authState = initialAuthState();
      view = 'auth';
      render();
    },
    onError: logError,
    onShop: economy ? () => openEconomy('shop') : undefined,
    rerender: () => view === 'quiz' && render(),
  });
  quizScreen = screen;
  view = 'quiz';
  render();
  void begin(quizScreen);
}

async function openEconomy(tab: EconomyTab) {
  if (!economy || !profile) return;
  const ads = supabaseClient ? await ensureAds() : undefined;
  if (!economy || !profile) return;
  economyScreen = new EconomyScreen(
    {
      i18n,
      mode: account!.mode,
      economy,
      ads,
      onLocaleChange: setLocale,
      onBack: () => {
        view = 'home';
        homeNotice = null;
        void loadAdventureStatus();
        render();
      },
      onChanged: () => void loadAdventureStatus(),
      rerender: () => view === 'economy' && render(),
    },
    tab,
  );
  view = 'economy';
  homeNotice = null;
  render();
  void economyScreen.load();
}

function openModes(tab: ModesTab, opponent = '') {
  if (!quizApi || !profile) return;
  quizScreen?.dispose();
  quizScreen = null;
  modesScreen = new ModesScreen(
    {
      i18n,
      mode: account!.mode,
      quiz: quizApi,
      onLocaleChange: setLocale,
      onBack: () => {
        view = 'home';
        homeNotice = null;
        void loadAdventureStatus();
        render();
      },
      onPlay: (start) => openQuiz((q) => q.startWith(() => Promise.resolve(start))),
      onResume: (id) => openQuiz((q) => q.resume(id)),
      rerender: () => view === 'modes' && render(),
    },
    tab,
    opponent,
  );
  view = 'modes';
  homeNotice = null;
  render();
  void modesScreen.load();
}

function openCompetition(tab: CompetitionTab) {
  if (!quizApi || !competition || !profile) return;
  quizScreen?.dispose();
  quizScreen = null;
  competitionScreen = new CompetitionScreen(
    {
      i18n,
      mode: account!.mode,
      competition,
      quiz: quizApi,
      region: profile.regionCode,
      onLocaleChange: setLocale,
      onBack: () => {
        view = 'home';
        homeNotice = null;
        void loadAdventureStatus();
        render();
      },
      onPlay: (start) => openQuiz((q) => q.startWith(() => Promise.resolve(start))),
      onResume: (id) => openQuiz((q) => q.resume(id)),
      rerender: () => view === 'competition' && render(),
    },
    tab,
  );
  view = 'competition';
  homeNotice = null;
  render();
  void competitionScreen.load();
}

function openPlayer() {
  if (!quizApi || !profile) return;
  playerScreen = new PlayerScreen({
    i18n,
    mode: account!.mode,
    quiz: quizApi,
    profile,
    stats: social ? () => social!.profile(profile!.pseudonym) : undefined,
    economy: economy ?? undefined,
    onLocaleChange: setLocale,
    onBack: () => {
      view = 'home';
      homeNotice = null;
      void loadAdventureStatus();
      render();
    },
    rerender: () => view === 'player' && render(),
  });
  view = 'player';
  homeNotice = null;
  render();
  void playerScreen.load();
}

function showQuality(tier: QualityTier | null) {
  const el = document.getElementById('quality');
  if (!el) return;
  el.textContent = tier ? i18n.t('scene.quality', { tier: i18n.t(`scene.tier.${tier}`) }) : i18n.t('scene.unsupported');
}

const setLocale = (l: Locale) => i18n.setLocale(l);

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
    if (profile) {
      startPresence();
      void loadComeback();
    }
    else stopPresence();
    void loadAdventureStatus();
    if (session && !profile) {
      if (view !== 'profile') {
        profileState = initialProfileState(i18n.locale);
        view = 'profile';
      }
    } else if ((view === 'quiz' || view === 'economy' || view === 'modes' || view === 'player' || view === 'competition' || view === 'social' || view === 'review' || view === 'extras') && !profile) {
      stopPresence();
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
  stopPresence();
  await account?.signOut();
  quizScreen?.dispose();
  quizScreen = null;
  activeAttempt = null;
  lives = null;
  progression = null;
  profile = null;
  adService = null;
  adServicePending = null;
  homeNotice = null;
  view = 'home';
  render();
}

/** Écran publicitaire courant : jamais pendant un quiz, une question ou un duel. */
function adScreenFor(): AdDisplayScreen | null {
  if (!profile || !account) return null;
  switch (view) {
    case 'home':
      return 'home';
    case 'map':
      return 'map';
    case 'economy':
      return economyScreen?.tab === 'shop' ? 'shop' : 'menu';
    case 'modes':
    case 'competition':
    case 'extras':
    case 'player':
    case 'social':
      return 'menu';
    case 'quiz':
      return quizScreen && quizScreen.mode !== 'duel' ? quizScreen.adScreen : null;
    default:
      return null;
  }
}

function syncAdDock() {
  adDock.setLabel(i18n.t('ads.label'));
  const screen = adScreenFor();
  if (!screen) {
    void adDock.show(null, null);
    return;
  }
  void ensureAds().then((ads) => adDock.show(adScreenFor(), ads));
}

function render() {
  updateNetStatus();
  syncAdDock();
  if (view !== 'loading') {
    try {
      localStorage.setItem(LAST_SCREEN_KEY, view);
    } catch {
      /* stockage indisponible : écran de sortie non mesuré */
    }
  }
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
      app.innerHTML = `<main class="form-page"><div class="card">${loadingHtml(i18n, i18n.t('common.loading'))}</div></main>`;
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
    case 'map':
      mapScreen?.render(app);
      break;
    case 'quiz':
      quizScreen?.render(app);
      break;
    case 'economy':
      economyScreen?.render(app);
      break;
    case 'modes':
      modesScreen?.render(app);
      break;
    case 'player':
      playerScreen?.render(app);
      break;
    case 'competition':
      competitionScreen?.render(app);
      break;
    case 'social':
      socialScreen?.render(app);
      break;
    case 'review':
      reviewScreen?.render(app);
      break;
    case 'extras':
      extrasScreen?.render(app);
      break;
    case 'home': {
      renderHome(app, {
        i18n,
        mode: account.mode,
        profile,
        notice: homeNotice,
        heroPhoto: pickPhoto(homePhotos, Math.floor(Date.now() / 3_600_000)),
        onLocaleChange: setLocale,
        onSignIn: () => {
          authState = initialAuthState();
          view = 'auth';
          render();
        },
        onSignOut: () => void signOut(),
        adventure: { available: !!quizApi && !!content, resume: !!activeAttempt, lives, progression },
        firstSteps: {
          show: !firstStepsSeen,
          onDismiss: () => {
            firstStepsSeen = true;
            try {
              localStorage.setItem(ONBOARDING_KEY, 'seen');
            } catch {
              /* stockage indisponible : masqué pour la session */
            }
            render();
          },
        },
        economy: { available: !!economy, onOpen: openEconomy },
        modes: { available: !!quizApi, onOpen: openModes },
        player: { available: !!quizApi, onOpen: openPlayer },
        competition: { available: !!competition, onOpen: openCompetition },
        social: { available: !!social, unread, onOpen: () => openSocial(unread ? 'notifications' : 'players') },
        extras: { available: !!extras && !!quizApi, onOpen: openExtras },
        comeback: { ...comeback, onClaim: () => void claimComeback() },
        progress: { notices: progressNotices, onDismiss: () => void dismissProgressNotices() },
        onContinue: () => {
          if (!profile) return;
          homeNotice = null;
          if (activeAttempt) {
            const id = activeAttempt.id;
            openQuiz((q) => q.resume(id));
          } else openMap();
        },
      });
      if (scene || !webglSupported) showQuality(scene ? scene.tier : null);
      feedback.moment({ kind: 'home' });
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

if (webglSupported) {
  // Moteur 3D chargé à part (Three.js est la plus grosse dépendance) : l'interface s'affiche
  // sans l'attendre, puis le décor apparaît et reprend le moment de jeu en cours.
  const nav = navigator as Navigator & { deviceMemory?: number };
  void import('./scene/createScene').then(({ createScene }) => {
    scene = createScene({
      canvas,
      tier: initialTier({
        deviceMemoryGb: nav.deviceMemory,
        cores: navigator.hardwareConcurrency,
        devicePixelRatio: window.devicePixelRatio,
        isMobile: matchMedia('(pointer: coarse)').matches,
      }),
      reducedMotion: reducedMotion(prefs.get(), systemReducedQuery.matches),
      onTierChange: showQuality,
    });
    experience.sceneReady();
    showQuality(scene.tier);
  }, () => {
    canvas.hidden = true; // échec de chargement du moteur 3D : le jeu reste entièrement jouable
  });
  if (import.meta.env.DEV) (window as unknown as { __jccStats?: () => unknown }).__jccStats = () => ({ ...scene?.stats(), audioUnlocked: !!audio?.unlocked, music: audio?.currentMusic ?? null });
} else {
  canvas.hidden = true;
}

if (account) {
  // Lien e-mail expiré ou déjà utilisé : on propose directement d'en demander un nouveau.
  // Connexion Google annulée ou refusée : retour au formulaire de connexion, avec explication.
  const redirectError = account.takeRedirectError();
  if (redirectError) {
    authState = { ...initialAuthState(), kind: redirectError === 'oauth_failed' ? 'signIn' : 'forgot', error: errorMessageKey({ message: redirectError }) };
    view = 'auth';
    if (hasAuthParams(location.hash, location.search)) history.replaceState(null, '', location.pathname);
  }
}
render();
if (supabaseClient) {
  // Photos mises en avant (back-office) : chargées une fois, sans bloquer le démarrage. Lancées
  // après la déclaration de tout l'état de l'écran (le module contient un await de premier niveau).
  void fetchFeaturedPhotos(supabaseClient, 'home').then((l) => {
    homePhotos = l;
    if (view === 'home' && l.length) render();
  }, () => undefined);
  void fetchFeaturedPhotos(supabaseClient, 'loading').then(setLoadingPhotos, () => undefined);
}
if (account) {
  // Retour de Google ou du lien de vérification e-mail : Supabase signale le changement de session.
  account.onChange(() => void refreshAccount());
  void refreshAccount();
}

// Application Android (Capacitor) : bouton Retour, reprise au premier plan, liens profonds,
// réseau natif, liens externes et pont publicitaire. Sans effet dans un navigateur.
void installNative({
  onBack: () => handleBack(document, view),
  onResume: () => {
    // Retour au premier plan : vies, partie en cours et action interrompue relues sur le serveur.
    if (!profile) return;
    void loadAdventureStatus();
    quizScreen?.onOnline();
  },
  onUrlOpen: (url) => {
    if (!(account instanceof SupabaseAccountAdapter)) return;
    void account.handleAuthRedirect(url).then((handled) => {
      if (!handled || !account) return;
      const redirectError = account.takeRedirectError();
      if (redirectError) {
        authState = { ...initialAuthState(), kind: redirectError === 'oauth_failed' ? 'signIn' : 'forgot', error: errorMessageKey({ message: redirectError }) };
        view = 'auth';
        render();
      } else void refreshAccount();
    });
  },
}).finally(() => void hideSplash());

if (import.meta.hot) import.meta.hot.dispose(() => scene?.dispose());
