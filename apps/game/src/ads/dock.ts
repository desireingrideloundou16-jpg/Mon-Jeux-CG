/**
 * Emplacement publicitaire unique, ancré en bas de page, HORS des écrans de jeu redessinés :
 * une bannière (ou une native) par écran autorisé au plus, clairement étiquetée « Publicité »,
 * séparée des boutons du jeu, sans jamais couvrir le contenu (la page lui réserve sa hauteur).
 * Masqué et sans hauteur tant qu'aucune publicité n'est réellement affichée.
 */
import type { AdDisplayScreen } from '@jcc/shared';
import type { DisplayHandle } from './adProvider';
import type { AdService } from './adService';

export class AdDock {
  readonly element: HTMLElement;
  private screen: AdDisplayScreen | null = null;
  private handle: DisplayHandle | null = null;
  private seq = 0;

  constructor(doc: Document, label: string) {
    this.element = doc.createElement('aside');
    this.element.className = 'ad-dock';
    this.element.hidden = true;
    this.element.setAttribute('aria-label', label);
    this.element.dataset.adSlot = 'banner';
    this.element.innerHTML = `<span class="ad-label"></span><div class="ad-slot-content"></div>`;
    this.element.querySelector('.ad-label')!.textContent = label;
  }

  setLabel(label: string) {
    this.element.setAttribute('aria-label', label);
    this.element.querySelector('.ad-label')!.textContent = label;
  }

  private clear() {
    this.handle?.dispose();
    this.handle = null;
    this.element.hidden = true;
    const box = this.element.querySelector<HTMLElement>('.ad-slot-content')!;
    box.replaceChildren();
    box.style.minHeight = '';
    document.body.classList.remove('with-ad-dock');
  }

  /** Écran courant (null : quiz, duel, chargement… → aucune publicité). */
  async show(screen: AdDisplayScreen | null, ads: AdService | null) {
    if (screen === this.screen) return;
    this.screen = screen;
    const seq = ++this.seq;
    this.clear();
    if (!screen || !ads) return;
    const status = await ads.status();
    if (seq !== this.seq || !status) return;
    this.element.dataset.adSlot = status.native_screens.includes(screen) ? 'native' : 'banner';
    const [h] = await ads.mountDisplays(this.element.parentNode ?? document, screen);
    if (seq !== this.seq) {
      h?.dispose();
      return;
    }
    if (h) {
      this.handle = h;
      document.body.classList.add('with-ad-dock');
    }
  }
}
