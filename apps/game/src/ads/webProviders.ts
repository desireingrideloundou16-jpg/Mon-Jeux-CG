/**
 * Adaptateurs publicitaires du NAVIGATEUR. Registre VIDE : aucune régie web n'est choisie.
 *
 * Quand le porteur du projet aura choisi la régie web, ajouter ICI un seul module qui :
 * - charge le script officiel de la régie uniquement après le choix et le consentement ;
 * - utilise les identifiants de TEST tant que `mode` vaut « test » ;
 * - transmet `sessionId` au rappel serveur signé de la régie, si elle en propose un. Une régie
 *   web SANS rappel serveur signé ne peut servir qu'aux interstitielles, bannières et natives :
 *   le serveur n'accorde jamais une récompense sur la seule parole du navigateur ;
 * - applique le traitement « enfant » (non personnalisé, contenu tous publics) fourni par le serveur.
 */
import type { AdProvider } from './adProvider';
import { noAdProvider } from './adProvider';

export type WebProviderFactory = () => Promise<AdProvider>;

/** Régies web prises en charge (identifiant = régie web configurée côté serveur). */
export const WEB_PROVIDERS: Readonly<Record<string, WebProviderFactory>> = {};

/** Adaptateur web de la régie configurée côté serveur, ou adaptateur nul. */
export async function createWebAdProvider(serverProvider: string | null,
                                          registry: Readonly<Record<string, WebProviderFactory>> = WEB_PROVIDERS): Promise<AdProvider> {
  const factory = serverProvider ? registry[serverProvider] : undefined;
  if (!factory) return noAdProvider('web');
  try {
    const provider = await factory();
    return provider.id === serverProvider && provider.platform === 'web' ? provider : noAdProvider('web');
  } catch {
    return noAdProvider('web');
  }
}
