/**
 * Les dix régions administratives du Cameroun, codes ISO 3166-2:CM.
 * Doit rester aligné avec les données de la table `public.regions`
 * (migration 20261204000100_profiles.sql).
 */
export const REGION_CODES = ['AD', 'CE', 'ES', 'EN', 'LT', 'NO', 'NW', 'OU', 'SU', 'SW'] as const;
export type RegionCode = (typeof REGION_CODES)[number];
