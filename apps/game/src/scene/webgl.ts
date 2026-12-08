/** Détection WebGL sans charger Three.js (le moteur 3D est chargé ensuite, en parallèle de l'interface). */
export function isWebGLAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}
