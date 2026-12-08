/**
 * Bouton Retour d'Android : réutilise la navigation EXISTANTE du jeu (les boutons « Retour »
 * de chaque écran), sans logique parallèle. Ordre :
 * 1. une fenêtre ouverte (réglages) se ferme ;
 * 2. pendant une partie, jamais d'abandon silencieux : demande de confirmation existante ;
 * 3. sinon le bouton « Retour » de l'écran courant ;
 * 4. à l'accueil (ou écran sans retour) : rien n'est traité, l'application passe en arrière-plan.
 */
const SCREEN_BACK = ['#quiz-map', '#map-back', '#eco-back', '#modes-back', '#compet-back', '#player-back', '#rev-back', '#soc-report-cancel', '#soc-back', '#extras-back', '#back', '#cancel'];

export function handleBack(doc: Document, view: string): boolean {
  const dialog = doc.querySelector<HTMLDialogElement>('dialog[open]');
  if (dialog) {
    dialog.close();
    return true;
  }
  if (view === 'home') return false;
  for (const sel of SCREEN_BACK) {
    const b = doc.querySelector<HTMLButtonElement>(`#app ${sel}`);
    if (b && !b.disabled) {
      b.click();
      return true;
    }
  }
  if (view === 'quiz') {
    // Question en cours : confirmation d'abandon (même bouton que dans l'écran), sinon rien.
    doc.querySelector<HTMLButtonElement>('#app #quiz-abandon:not([disabled])')?.click();
    return true;
  }
  return false;
}
