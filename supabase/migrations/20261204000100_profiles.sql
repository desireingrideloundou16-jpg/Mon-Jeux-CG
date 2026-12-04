-- =============================================================================
-- Migration 0001 — Régions, paramètres, profils joueurs, pseudonymes
-- Cahier des charges : §5.1, §17.3, §19.3, §19.4, §19.7
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Utilitaire : horodatage de mise à jour
-- ---------------------------------------------------------------------------
create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Régions administratives (codes ISO 3166-2:CM) — données de référence publiques
-- ---------------------------------------------------------------------------
create table public.regions (
  code       text primary key check (code ~ '^[A-Z]{2}$'),
  name_fr    text not null,
  name_en    text not null,
  created_at timestamptz not null default now()
);
comment on table public.regions is 'Les 10 régions du Cameroun. Code = suffixe ISO 3166-2 (CM-XX).';

insert into public.regions (code, name_fr, name_en) values
  ('AD', 'Adamaoua',     'Adamawa'),
  ('CE', 'Centre',       'Centre'),
  ('ES', 'Est',          'East'),
  ('EN', 'Extrême-Nord', 'Far North'),
  ('LT', 'Littoral',     'Littoral'),
  ('NO', 'Nord',         'North'),
  ('NW', 'Nord-Ouest',   'North-West'),
  ('OU', 'Ouest',        'West'),
  ('SU', 'Sud',          'South'),
  ('SW', 'Sud-Ouest',    'South-West');

alter table public.regions enable row level security;
revoke all on table public.regions from anon, authenticated;
grant select on table public.regions to anon, authenticated;
create policy regions_public_read on public.regions for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- Paramètres de jeu configurables sans redéploiement (§14.2)
-- Lecture/écriture uniquement via des fonctions serveur.
-- ---------------------------------------------------------------------------
create table public.app_settings (
  key         text primary key check (key ~ '^[a-z0-9_]+$'),
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now()
);
create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

insert into public.app_settings (key, value, description) values
  ('pseudonym_change_cooldown_days', '30',
   'Délai minimal entre deux changements de pseudonyme. Valeur PROPOSÉE, à confirmer par le porteur du projet (§19.3).');

alter table public.app_settings enable row level security;
revoke all on table public.app_settings from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Pseudonymes réservés (prévention de l'usurpation, §19.3)
-- ---------------------------------------------------------------------------
create table public.reserved_pseudonyms (
  pseudonym_lower text primary key check (pseudonym_lower = lower(pseudonym_lower)),
  reason          text not null
);
insert into public.reserved_pseudonyms (pseudonym_lower, reason) values
  ('admin', 'staff'), ('administrateur', 'staff'), ('administrator', 'staff'),
  ('moderateur', 'staff'), ('modérateur', 'staff'), ('moderator', 'staff'),
  ('support', 'staff'), ('staff', 'staff'), ('equipe', 'staff'), ('équipe', 'staff'),
  ('officiel', 'staff'), ('official', 'staff'), ('system', 'staff'), ('systeme', 'staff'),
  ('système', 'staff'), ('root', 'staff');
alter table public.reserved_pseudonyms enable row level security;
revoke all on table public.reserved_pseudonyms from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Catalogue d'avatars (personnages de départ et cosmétiques, §19.4)
-- Le contenu réel sera géré depuis le back-office ; aucune donnée n'est insérée ici.
-- ---------------------------------------------------------------------------
create table public.avatar_catalog (
  key        text primary key check (key ~ '^[a-z0-9_-]{1,40}$'),
  is_starter boolean not null default false,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.avatar_catalog enable row level security;
revoke all on table public.avatar_catalog from anon, authenticated;
grant select on table public.avatar_catalog to anon, authenticated;
create policy avatar_catalog_public_read on public.avatar_catalog
  for select to anon, authenticated using (is_active);

-- ---------------------------------------------------------------------------
-- Profils joueurs
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                      uuid primary key references auth.users (id) on delete cascade,
  pseudonym               text not null,
  region_code             text not null references public.regions (code),
  locale                  text not null default 'fr' check (locale in ('fr', 'en')),
  avatar_key              text not null references public.avatar_catalog (key),
  pseudonym_changed_at    timestamptz,
  -- Marqueur d'idempotence : le pack de bienvenue n'est attribué qu'une fois.
  -- Son contenu (coins, vies, objets) sera crédité par le module inventaire (phase C/D).
  welcome_pack_granted_at timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  -- Règle PROPOSÉE (alignée avec packages/shared/src/pseudonym.ts) : 3 à 20 caractères,
  -- lettres (accents compris), chiffres, « _ », « - », « . » ; commence par une lettre ou un chiffre.
  constraint profiles_pseudonym_format check (pseudonym ~ '^[[:alnum:]][[:alnum:]_.-]{2,19}$')
);
comment on column public.profiles.region_code is
  'Région représentée, choisie par le joueur. Ne constitue pas une preuve de résidence.';

create unique index profiles_pseudonym_lower_key on public.profiles (lower(pseudonym));
create index profiles_region_code_idx on public.profiles (region_code);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
-- Le joueur lit son propre profil ; le profil public (avec confidentialité) viendra plus tard.
grant select on table public.profiles to authenticated;
create policy profiles_owner_read on public.profiles
  for select to authenticated using (id = (select auth.uid()));
-- Seule la langue est modifiable directement ; le reste passe par des fonctions contrôlées.
grant update (locale) on table public.profiles to authenticated;
create policy profiles_owner_update on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Historique des pseudonymes (traçabilité, modération)
-- ---------------------------------------------------------------------------
create table public.pseudonym_history (
  id            bigint generated always as identity primary key,
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  old_pseudonym text not null,
  new_pseudonym text not null,
  changed_at    timestamptz not null default now()
);
create index pseudonym_history_profile_idx on public.pseudonym_history (profile_id, changed_at desc);
alter table public.pseudonym_history enable row level security;
revoke all on table public.pseudonym_history from anon, authenticated;
grant select on table public.pseudonym_history to authenticated;
create policy pseudonym_history_owner_read on public.pseudonym_history
  for select to authenticated using (profile_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Fonctions serveur
-- ---------------------------------------------------------------------------

-- Contrôle commun d'un pseudonyme (privé : non appelable par les clients).
create function public._assert_pseudonym_allowed(p_pseudonym text, p_self uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_pseudonym is null or p_pseudonym !~ '^[[:alnum:]][[:alnum:]_.-]{2,19}$' then
    raise exception 'pseudonym_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from public.reserved_pseudonyms r where r.pseudonym_lower = lower(p_pseudonym)) then
    raise exception 'pseudonym_reserved' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p
             where lower(p.pseudonym) = lower(p_pseudonym) and p.id is distinct from p_self) then
    raise exception 'pseudonym_taken' using errcode = '23505';
  end if;
end $$;
revoke execute on function public._assert_pseudonym_allowed(text, uuid) from public, anon, authenticated;

-- Disponibilité d'un pseudonyme (retour immédiat dans le formulaire d'inscription).
create function public.is_pseudonym_available(p_pseudonym text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._assert_pseudonym_allowed(btrim(p_pseudonym), auth.uid());
  return true;
exception when others then
  return false;
end $$;
revoke execute on function public.is_pseudonym_available(text) from public, anon;
grant execute on function public.is_pseudonym_available(text) to authenticated;

-- Création du profil (une seule fois par compte) + marqueur du pack de bienvenue.
create function public.create_my_profile(
  p_pseudonym text, p_region_code text, p_locale text, p_avatar_key text
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  v_pseudo  text := btrim(p_pseudonym);
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile_already_exists' using errcode = '23505';
  end if;
  perform public._assert_pseudonym_allowed(v_pseudo, v_uid);
  if not exists (select 1 from public.regions where code = p_region_code) then
    raise exception 'invalid_region' using errcode = '22023';
  end if;
  if p_locale not in ('fr', 'en') then
    raise exception 'invalid_locale' using errcode = '22023';
  end if;
  if not exists (select 1 from public.avatar_catalog a
                 where a.key = p_avatar_key and a.is_starter and a.is_active) then
    raise exception 'invalid_avatar' using errcode = '22023';
  end if;

  insert into public.profiles (id, pseudonym, region_code, locale, avatar_key, welcome_pack_granted_at)
  values (v_uid, v_pseudo, p_region_code, p_locale, p_avatar_key, now())
  returning * into v_profile;
  return v_profile;
end $$;
revoke execute on function public.create_my_profile(text, text, text, text) from public, anon;
grant execute on function public.create_my_profile(text, text, text, text) to authenticated;

-- Changement de pseudonyme avec délai configurable entre deux changements.
create function public.change_my_pseudonym(p_new text)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := auth.uid();
  v_new      text := btrim(p_new);
  v_profile  public.profiles;
  v_cooldown integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  if v_new = v_profile.pseudonym then
    raise exception 'pseudonym_unchanged' using errcode = '22023';
  end if;

  select coalesce((value #>> '{}')::integer, 30) into v_cooldown
  from public.app_settings where key = 'pseudonym_change_cooldown_days';
  v_cooldown := coalesce(v_cooldown, 30);
  if v_profile.pseudonym_changed_at is not null
     and now() < v_profile.pseudonym_changed_at + make_interval(days => v_cooldown) then
    raise exception 'pseudonym_cooldown' using errcode = '22023';
  end if;

  perform public._assert_pseudonym_allowed(v_new, v_uid);

  insert into public.pseudonym_history (profile_id, old_pseudonym, new_pseudonym)
  values (v_uid, v_profile.pseudonym, v_new);
  update public.profiles set pseudonym = v_new, pseudonym_changed_at = now()
  where id = v_uid returning * into v_profile;
  return v_profile;
end $$;
revoke execute on function public.change_my_pseudonym(text) from public, anon;
grant execute on function public.change_my_pseudonym(text) to authenticated;
