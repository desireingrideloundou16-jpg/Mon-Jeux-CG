-- Données de DÉVELOPPEMENT uniquement (non sensibles, provisoires).
-- Les vrais personnages de départ seront définis avec le porteur du projet.
insert into public.avatar_catalog (key, is_starter) values
  ('dev_starter_a', true),
  ('dev_starter_b', true),
  ('dev_cosmetic_hat', false)
on conflict (key) do nothing;
