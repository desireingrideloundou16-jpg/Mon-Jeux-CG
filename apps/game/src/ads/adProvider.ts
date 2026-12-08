/**
 * Interface d'intégration d'une régie publicitaire, indépendante du fournisseur.
 *
 * Le jeu ne décide JAMAIS qu'une publicité a été vue : il ouvre une séance serveur
 * (`ad_session_start`), confie son identifiant à la régie, puis demande la récompense
 * (`ad_reward_claim`). Le serveur ne l'accorde qu'après le rappel signé de la régie.
 * Tant qu'aucune régie n'est choisie, `NO_AD_PROVIDER` est utilisé : rien n'est affiché.
 */
export type AdPlacement = 'rewarded_life' | 'rewarded_coins' | 'rewarded_aid' | 'interstitial';
/** Issue de l'affichage selon la régie (indicatif : seule la vérification serveur compte). */
export type AdOutcome = 'shown' | 'dismissed' | 'unavailable';

export interface AdProvider {
  readonly id: string | null;
  /** Affiche la publicité de la séance donnée ; la régie transmettra `sessionId` à son rappel. */
  show(placement: AdPlacement, sessionId: string): Promise<AdOutcome>;
  /** Publicité native pour un emplacement autorisé (null si aucune). */
  native(slot: string): Promise<HTMLElement | null>;
}

/** Aucune régie configurée : aucune publicité, jamais de récompense. */
export const NO_AD_PROVIDER: AdProvider = {
  id: null,
  show: async () => 'unavailable',
  native: async () => null,
};
