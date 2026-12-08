-- Migration complémentaire 0025.
-- Correctif de droits (migration 0023) : les fonctions du back-office des photos mises en avant
-- refusaient déjà tout visiteur non administrateur, mais restaient exécutables par « anon ».
-- Elles sont désormais fermées aux visiteurs anonymes, comme toutes les fonctions d'administration.
revoke execute on function public.admin_featured_photos(), public.admin_featured_set(text, uuid[]),
  public.admin_featured_candidates() from anon;
