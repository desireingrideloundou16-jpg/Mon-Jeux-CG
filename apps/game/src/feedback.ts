import type { GameEvent, Moment } from './experience';

/**
 * Canal d'événements d'immersion : les écrans signalent ce qui se passe (moment, réponse juste,
 * récompense…) sans dépendre de l'audio ni de la 3D. Sans abonné (tests), rien ne se passe.
 */
type Listener = { moment?: (m: Moment) => void; event?: (e: GameEvent) => void };
const listeners = new Set<Listener>();

export const feedback = {
  moment(m: Moment) {
    listeners.forEach((l) => l.moment?.(m));
  },
  event(e: GameEvent) {
    listeners.forEach((l) => l.event?.(e));
  },
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
