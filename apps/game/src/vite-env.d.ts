interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** « production » seulement pour un build autorisé à servir de vraies annonces (voir docs). */
  readonly VITE_ADS_MODE?: string;
}
