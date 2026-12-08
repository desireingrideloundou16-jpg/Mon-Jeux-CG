/**
 * Choix de l'adaptateur selon la plateforme réelle : application Android (pont natif présent)
 * ou navigateur. Un seul service, une seule validation serveur.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdPlatform } from '@jcc/shared';
import { isNativeAndroid } from '../platform/native';
import { noAdProvider } from './adProvider';
import { createAndroidAdProvider, installedAndroidBridge } from './androidBridge';
import { AdService, SupabaseAdsApi, type AdsApi, type AdServiceOptions } from './adService';
import { createWebAdProvider } from './webProviders';

export function detectAdPlatform(w: Pick<Window, 'JccAndroidAds' | 'Capacitor'> | undefined = globalThis.window): AdPlatform {
  return installedAndroidBridge(w) || isNativeAndroid(w) ? 'android' : 'web';
}

/** Service publicitaire de l'appareil (adaptateur nul tant qu'aucune régie n'est intégrée). */
export async function createAdService(client: SupabaseClient, options: AdServiceOptions = {}, api: AdsApi = new SupabaseAdsApi(client)) {
  const bridge = installedAndroidBridge();
  if (bridge) return new AdService(api, createAndroidAdProvider(bridge), options);
  // Application Android sans régie intégrée : aucune publicité, et JAMAIS de code publicitaire web
  // dans la vue de l'application.
  if (isNativeAndroid()) return new AdService(api, noAdProvider('android'), options);
  let serverProvider: string | null = null;
  try {
    serverProvider = (await api.status('web')).provider;
  } catch {
    serverProvider = null;
  }
  return new AdService(api, await createWebAdProvider(serverProvider), options);
}

export { AdService, SupabaseAdsApi } from './adService';
export { AdDock } from './dock';
export type { AdsApi, RewardedResult } from './adService';
