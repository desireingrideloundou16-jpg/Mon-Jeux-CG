// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { MUSIC_TRACKS, NARRATIONS, missingAudio, pickNarration, pickTrack, playable, subtitleAt, type MusicTrack, type NarrationRecording } from './audio/manifest';
import { SFX, sfxDuration, type SfxName } from './audio/sfx';
import { planMoment } from './experience';
import { feedback } from './feedback';
import type { FeaturedPhoto } from './game/content';
import { createI18n } from './i18n';
import { ARRIVAL_SECONDS, arrivalDone, cameraPose, orbitSpeed } from './scene/camera';
import { BIOMES, DESTINATION_SCENES, HOME_ENVIRONMENT, REGION_ENVIRONMENTS, environmentFor, sameEnvironment } from './scene/environments';
import { ResolutionScaler, settingsFor } from './scene/quality';
import { WATER_LEVEL, canPlant, heightFn, mulberry32 } from './scene/terrain';
import { DEFAULT_PREFERENCES, PREFERENCES_KEY, PreferenceStore, effectiveVolume, parsePreferences, reducedMotion } from './settings/preferences';
import { LOADING_TIPS, loadingHtml, setLoadingPhotos } from './ui/loading';
import { MAP_VIEWS, regionBox } from './ui/map';
import { bindNarration, narrationHtml, type NarrationPlayer } from './ui/narration';
import { featuredPhotoHtml, pickPhoto } from './ui/photo';
import { attemptSucceeded } from './ui/quiz';
import { settingsHtml } from './ui/settingsPanel';

const REGIONS = Object.keys(REGION_ENVIRONMENTS) as (keyof typeof REGION_ENVIRONMENTS)[];

describe('préférences son et animations', () => {
  it('valeurs par défaut, lecture tolérante, bornes', () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences('{oops')).toEqual(DEFAULT_PREFERENCES);
    const p = parsePreferences(JSON.stringify({ music: 7, effects: -1, motion: 'wild', muted: 'yes' }));
    expect(p.music).toBe(1);
    expect(p.effects).toBe(0);
    expect(p.motion).toBe('system');
    expect(p.muted).toBe(false);
  });
  it('silence et volumes indépendants', () => {
    const p = { ...DEFAULT_PREFERENCES, music: 0.3, effects: 0.8 };
    expect(effectiveVolume(p, 'music')).toBeCloseTo(0.3);
    expect(effectiveVolume(p, 'effects')).toBeCloseTo(0.8);
    expect(effectiveVolume({ ...p, muted: true }, 'effects')).toBe(0);
    expect(effectiveVolume({ ...p, voiceEnabled: false }, 'voice')).toBe(0);
  });
  it('animations : système, réduites, complètes', () => {
    expect(reducedMotion({ motion: 'system' }, true)).toBe(true);
    expect(reducedMotion({ motion: 'system' }, false)).toBe(false);
    expect(reducedMotion({ motion: 'reduced' }, false)).toBe(true);
    expect(reducedMotion({ motion: 'full' }, true)).toBe(false);
  });
  it('enregistrées sur l’appareil et notifiées', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const store = new PreferenceStore(storage);
    const seen = vi.fn();
    store.subscribe(seen);
    store.set({ music: 0.2, motion: 'reduced' });
    expect(seen).toHaveBeenCalled();
    expect(JSON.parse(mem.get(PREFERENCES_KEY)!).music).toBe(0.2);
    expect(new PreferenceStore(storage).get().motion).toBe('reduced');
  });
});

describe('audio : manifeste et effets', () => {
  const rights = { title: 'T', author: 'A', license: 'CC BY 4.0', credit: 'A', rightsVerified: true };
  const track = (o: Partial<MusicTrack>): MusicTrack => ({ id: 'x', src: '/audio/music/x.ogg', contexts: ['menu'], loop: true, ...rights, ...o });
  it('aucune musique ni narration non vérifiée : manifestes vides, manques listés', () => {
    expect(MUSIC_TRACKS).toEqual([]);
    expect(NARRATIONS).toEqual([]);
    expect(JSON.stringify(missingAudio())).toContain('menu');
  });
  it('droits obligatoires, morceau régional en priorité', () => {
    expect(playable(track({ rightsVerified: false }))).toBe(false);
    expect(playable(track({ src: 'https://ailleurs.example/x.ogg' }))).toBe(false);
    expect(playable(track({ credit: ' ' }))).toBe(false);
    const list = [track({ id: 'gen' }), track({ id: 'ouest', region: 'OU' })];
    expect(pickTrack(list, 'menu', 'OU')!.id).toBe('ouest');
    expect(pickTrack(list, 'menu', 'CE')!.id).toBe('gen');
    expect(pickTrack(list, 'quiz')).toBeNull();
  });
  it('narration : même langue, prononciation vérifiée, sous-titres', () => {
    const rec: NarrationRecording = {
      id: 'n1', kind: 'region', key: 'CE', locale: 'fr', src: '/audio/voice/ce-fr.ogg', speaker: 'Voix', transcript: 'Texte complet.',
      cues: [{ start: 0, end: 2, text: 'Début' }, { start: 2, end: 4, text: 'Suite' }], pronunciationChecked: true, durationSeconds: 4, ...rights,
    };
    expect(pickNarration([rec], 'region', 'CE', 'fr')).toBe(rec);
    expect(pickNarration([rec], 'region', 'CE', 'en')).toBeNull();
    expect(pickNarration([{ ...rec, pronunciationChecked: false }], 'region', 'CE', 'fr')).toBeNull();
    expect(subtitleAt(rec, 2.5)).toBe('Suite');
    expect(subtitleAt({ transcript: 'Tout' }, 9)).toBe('Tout');
  });
  it('effets sonores courts et discrets', () => {
    for (const name of Object.keys(SFX) as SfxName[]) {
      expect(sfxDuration(name)).toBeLessThanOrEqual(1.6);
      for (const n of SFX[name]) expect(n.gain).toBeLessThanOrEqual(0.5); // gain relatif ; crête réelle = 0,22 × gain × volume
    }
  });
});

describe('décors 3D du Cameroun', () => {
  it('chaque région a un décor ; les destinations héritent de leur région', () => {
    expect(REGIONS).toHaveLength(10);
    for (const r of REGIONS) {
      const env = environmentFor({ regionCode: r });
      expect(BIOMES[env.biome]).toBeDefined();
      expect(env.landmarkModel).toBeNull();
    }
    expect(environmentFor({ regionCode: 'EN' }).biome).toBe('sahel');
    expect(environmentFor({ regionCode: 'LT' }).features).toContain('sea');
    expect(environmentFor({ regionCode: 'CE', slug: 'yaounde' }).features).toContain('city');
    expect(environmentFor(null)).toBe(HOME_ENVIRONMENT);
  });
  it('graine stable par lieu, décor différent entre lieux', () => {
    const a = environmentFor({ regionCode: 'OU', slug: 'dschang' });
    expect(sameEnvironment(a, environmentFor({ regionCode: 'OU', slug: 'dschang' }))).toBe(true);
    expect(sameEnvironment(a, environmentFor({ regionCode: 'OU', slug: 'bafoussam' }))).toBe(false);
  });
  it('aucun modèle de monument présenté sans fichier', () => {
    for (const s of Object.values(DESTINATION_SCENES)) expect(s.landmarkModel ?? null).toBeNull();
  });
  it('relief : mer sous le niveau de l’eau au littoral, pas d’arbres dans l’eau, aléatoire reproductible', () => {
    const env = environmentFor({ regionCode: 'LT' });
    const h = heightFn(env);
    const samples = Array.from({ length: 400 }, (_, i) => h(-55 + (i % 20) * 5.5, -55 + Math.floor(i / 20) * 5.5));
    expect(samples.some((v) => v < WATER_LEVEL)).toBe(true);
    expect(samples.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < 400; i++) {
      const x = -55 + (i % 20) * 5.5;
      const z = -55 + Math.floor(i / 20) * 5.5;
      if (h(x, z) < WATER_LEVEL) expect(canPlant(env, h, x, z)).toBe(false);
    }
    const r1 = mulberry32(42);
    const r2 = mulberry32(42);
    expect([r1(), r1()]).toEqual([r2(), r2()]);
  });
});

describe('caméra et performances', () => {
  it('arrivée cinématique, immédiate si animations réduites', () => {
    const start = cameraPose('arrival', 0, 0, false);
    const end = cameraPose('arrival', ARRIVAL_SECONDS, 0, false);
    expect(start.position[1]).toBeGreaterThan(end.position[1]);
    expect(cameraPose('arrival', 0, 0, true)).toEqual(cameraPose('arrival', 99, 0, true));
    expect(arrivalDone(ARRIVAL_SECONDS)).toBe(true);
    expect(orbitSpeed('quiz')).toBeLessThan(orbitSpeed('orbit'));
  });
  it('résolution réduite d’abord, puis signalée épuisée', () => {
    const s = new ResolutionScaler(45, 1000);
    const drops: number[] = [];
    for (let i = 0; i < 400; i++) {
      const r = s.sample(50); // 20 i/s
      if (r !== null) drops.push(r);
    }
    expect(drops).toEqual([0.85, 0.7]);
    expect(s.exhausted).toBe(true);
    s.reset();
    expect(s.scale).toBe(1);
    expect(settingsFor('low').treeCount).toBeLessThan(settingsFor('high').treeCount);
  });
});

describe('moments du jeu', () => {
  it('décor, caméra, musique et effet selon le moment', () => {
    expect(planMoment({ kind: 'home' }, HOME_ENVIRONMENT)).toMatchObject({ camera: 'orbit', music: 'menu', sfx: null });
    const arr = planMoment({ kind: 'destination', regionCode: 'NW', slug: 'x', arrival: true }, HOME_ENVIRONMENT);
    expect(arr).toMatchObject({ camera: 'arrival', sfx: 'arrival' });
    expect(arr.env.biome).toBe('highlands');
    const quiz = planMoment({ kind: 'quiz' }, arr.env);
    expect(quiz.env).toBe(arr.env); // pas de changement de décor sans lieu connu
    expect(quiz.camera).toBe('quiz');
    expect(planMoment({ kind: 'result', success: true, competition: true }, arr.env).sfx).toBe('competitionEnd');
  });
  it('bus de retours : abonnement et désabonnement', () => {
    const seen = vi.fn();
    const off = feedback.subscribe({ event: seen });
    feedback.event('correct');
    off();
    feedback.event('wrong');
    expect(seen).toHaveBeenCalledTimes(1);
  });
  it('fin de partie : réussite selon le mode', () => {
    expect(attemptSucceeded({ status: 'passed', mode: 'adventure', pass_threshold: 3 } as never)).toBe(true);
    expect(attemptSucceeded({ status: 'failed', mode: 'adventure', pass_threshold: 3 } as never)).toBe(false);
    expect(attemptSucceeded({ status: 'abandoned', mode: 'duel', pass_threshold: 0 } as never)).toBe(false);
  });
});

describe('carte : vues et cadrage', () => {
  it('trois vues, cadre de région dans la carte et sans déformation', () => {
    expect(MAP_VIEWS).toEqual(['general', 'isometric', 'close']);
    const [x, y, w, h] = regionBox([[100, 100], [200, 160]], 1000, 1200);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(w / h).toBeCloseTo(1000 / 1200, 5);
  });
});

describe('interfaces : réglages, narration, chargement, photos', () => {
  const i18n = createI18n('fr');
  const prefs = new PreferenceStore(null);
  it('réglages : 4 volumes, silence, sous-titres, animations, disponibilité honnête', () => {
    document.body.innerHTML = settingsHtml({ i18n, prefs, audioReady: () => false });
    expect(document.querySelectorAll('[data-volume]')).toHaveLength(4);
    expect(document.querySelector('#set-muted')).not.toBeNull();
    expect(document.querySelector('#set-subtitles')).not.toBeNull();
    expect(document.querySelectorAll('#set-motion option')).toHaveLength(3);
    expect(document.body.textContent).toContain('Pistes musicales disponibles : 0');
    i18n.setLocale('en');
    document.body.innerHTML = settingsHtml({ i18n, prefs, audioReady: () => true });
    expect(document.body.textContent).toContain('Mute all sound');
    i18n.setLocale('fr');
  });
  it('narration : rien sans enregistrement ; commandes et sous-titres sinon', () => {
    expect(narrationHtml(i18n, null)).toBe('');
    const rec = {
      id: 'n', kind: 'region', key: 'CE', locale: 'fr', src: '/audio/v.ogg', title: 't', author: 'a', license: 'l', credit: 'c', rightsVerified: true,
      speaker: 'Voix', transcript: 'Bonjour', pronunciationChecked: true, durationSeconds: 75,
    } as NarrationRecording;
    document.body.innerHTML = narrationHtml(i18n, rec);
    let sub: (t: string) => void = () => {};
    const player: NarrationPlayer = { playNarration: (_r, s) => (sub = s), pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), playing: true };
    bindNarration(document.body, rec, player);
    document.querySelector<HTMLButtonElement>('[data-narr="play"]')!.click();
    sub('Bonjour');
    expect(document.querySelector('.subtitles')!.textContent).toBe('Bonjour');
    expect(document.querySelector<HTMLButtonElement>('[data-narr="stop"]')!.hidden).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-narr="stop"]')!.click();
    expect(player.stop).toHaveBeenCalled();
  });
  const photo: FeaturedPhoto = {
    url: 'http://localhost/storage/destinations/x/a.webp', alt: { fr: 'Vue <test>', en: 'Test view' }, caption: { fr: null, en: null },
    credit: 'Autrice', license: 'CC BY 4.0', destination: { slug: 'x', name: { fr: 'Lieu', en: 'Place' }, regionCode: 'CE' },
    source: { title: 'Source', url: 'https://example.org/photo' },
  };
  it('photo réelle : texte alternatif, crédit, licence et lieu échappés', () => {
    document.body.innerHTML = featuredPhotoHtml(i18n, photo);
    expect(document.querySelector('img')!.getAttribute('alt')).toBe('Vue <test>');
    expect(document.querySelector('img')!.getAttribute('loading')).toBe('lazy');
    expect(document.body.textContent).toContain('Photo : Autrice — CC BY 4.0');
    expect(document.body.textContent).toContain('Lieu, Centre');
    expect(pickPhoto([], 3)).toBeNull();
    expect(pickPhoto([1, 2, 3], 4)).toBe(2);
  });
  it('chargement : astuce traduite, photo seulement si affectée', () => {
    expect(LOADING_TIPS.every((k) => i18n.t(k) !== k)).toBe(true);
    setLoadingPhotos([]);
    document.body.innerHTML = loadingHtml(i18n, 'Chargement', 0);
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).toContain('Astuce :');
    setLoadingPhotos([photo]);
    document.body.innerHTML = loadingHtml(i18n, 'Chargement', 0);
    expect(document.querySelector('img')).not.toBeNull();
    setLoadingPhotos([]);
  });
});
