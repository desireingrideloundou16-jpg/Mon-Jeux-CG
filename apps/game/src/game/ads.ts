/**
 * Vie contre publicité récompensée : point d'intégration de la future régie.
 *
 * Règles (migration 0018) :
 * - le joueur ne déclare JAMAIS lui-même avoir vu une publicité ;
 * - la régie confirme la fin du visionnage à NOTRE serveur (rappel serveur à serveur, signé),
 *   qui enregistre une vérification (`ad_verifications`) ;
 * - le client ne reçoit que l'identifiant de cette vérification et le présente à
 *   `ad_life_claim`, qui accorde au plus une vie par vérification, dans la limite quotidienne.
 *
 * Tant qu'aucune régie n'est choisie (`ad_rules.provider` vide côté serveur et aucun module
 * client), la fonctionnalité reste désactivée : aucune publicité n'est simulée.
 */
export interface RewardedAdProvider {
  /** Identifiant de la régie : doit être égal à `ad_rules.provider` côté serveur. */
  readonly id: string;
  /**
   * Affiche une publicité récompensée. Résout avec l'identifiant de la vérification
   * enregistrée par le serveur après confirmation de la régie, ou null si la publicité
   * n'a pas été vue jusqu'au bout (ou n'a pas été confirmée).
   */
  showRewardedAd(): Promise<{ verificationId: string } | null>;
}

/**
 * Module client de la régie. Aucun n'est installé : renvoie null. À remplacer par
 * l'adaptateur du SDK retenu (et le rappel serveur correspondant) une fois la régie choisie.
 */
export function installedAdProvider(): RewardedAdProvider | null {
  return null;
}
