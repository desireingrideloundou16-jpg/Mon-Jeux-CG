// Visuels du jeu (apps/game/src/assets/icons/*.svg), intégrés au script : aucun fichier à charger,
// ce qui convient aussi au fichier unique publié sur Jouable.
const raw = import.meta.glob('../assets/icons/*.svg', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

const ICONS: Record<string, string> = {};
for (const [path, svg] of Object.entries(raw)) {
  const name = path.slice(path.lastIndexOf('/') + 1, -4);
  // Décoratif : le texte voisin porte le sens. Titre et taille fixe retirés, la taille vient du CSS.
  ICONS[name] = svg.replace(/<title>.*?<\/title>/, '').replace(/ width="\d+" height="\d+"/, '').replace(' role="img"', '').trim();
}

export type IconName = keyof typeof ICONS;

/** Icône décorative en ligne ; chaîne vide si le nom est inconnu. */
export function icon(name: string, cls = ''): string {
  const svg = ICONS[name];
  return svg ? `<span class="ico${cls ? ` ${cls}` : ''}" aria-hidden="true">${svg}</span>` : '';
}

const RARITIES = new Set(['common', 'rare', 'epic', 'legendary']);
const SPECIAL_BADGES: Record<string, string> = {
  serie_7_jours: 'badge-serie-7-jours',
  serie_15_jours: 'trophee-quinzaine',
  serie_30_jours: 'badge-fidele-du-mois',
};

/** Visuel d'un badge ou d'un trophée : dessin propre s'il existe, sinon médaille ou coupe de sa rareté. */
export function badgeIcon(key: string, kind: string, rarity: string, cls = ''): string {
  const r = RARITIES.has(rarity) ? rarity : 'common';
  return icon(SPECIAL_BADGES[key] ?? `${kind === 'trophy' ? 'trophee' : 'badge'}-${r}`, cls);
}

/** Visuel d'une carte de collection sans photo : dos de carte si verrouillée, cadre de sa rareté sinon. */
export function cardIcon(rarity: string, unlocked: boolean): string {
  return icon(unlocked ? `carte-${RARITIES.has(rarity) ? rarity : 'common'}` : 'carte-dos', 'ico-card');
}

export function hasIcon(name: string): boolean {
  return name in ICONS;
}
