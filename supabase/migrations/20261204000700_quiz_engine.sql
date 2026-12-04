-- =============================================================================
-- Migration 0007 — Banque de questions et moteur de quiz côté serveur (bloc S8)
-- Cahier des charges : §5.5, §6, §7, §8.2, §15, §19 ; voir docs/decisions/2026-12-04-moteur-de-quiz.md.
--
-- Banque de questions : catégories, questions (QCM à 4 propositions, vrai/faux, identification
-- photo), propositions, sources, médias, statut éditorial, version et historique.
-- Aucune question n'est insérée. Une question d'origine « ai_generated » ne peut JAMAIS être
-- validée ni publiée : les questions officielles sont rédigées et vérifiées par des humains.
--
-- Moteur : le serveur est la seule autorité (sélection des questions, chronomètre, correction,
-- score, vies, réussite, progression, récompenses). Les joueurs n'écrivent dans aucune table :
-- tout passe par des fonctions `security definer`. La bonne réponse n'est jamais envoyée avant
-- la réponse du joueur ou l'expiration du délai.
--
-- Valeurs validées (cahier) : 30/20/15 s ; 100/200/300 points ; 5 questions ; 4/5 pour réussir ;
-- 3 vies, +1 toutes les 30 min ; correction de 5 s.
-- Valeurs NON définies (§6.6, §21) : formules des bonus de rapidité, de série et de perfection,
-- montants d'XP et de coins. Elles sont paramétrables et valent 0 (désactivées) par défaut.
-- Les migrations 0001 à 0006 ne sont pas modifiées.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Paramètres (app_settings, illisibles par les clients ; exposés par quiz_rules())
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('quiz_rules', '{"questions_per_destination": 5, "pass_threshold": 4, "correction_seconds": 5}',
   'Règles validées du quiz (§5.5, §6.5).'),
  ('lives_rules', '{"max": 3, "regen_minutes": 30}',
   'Règles validées des vies (§8.2).'),
  ('quiz_bonus_rules', '{"speed_max_ratio": 0, "streak_step_points": 0, "streak_cap": 0, "perfect_points": 0}',
   'Bonus de rapidité, de série et de perfection : formules NON DÉFINIES (§6.6, §21 point 7). 0 = désactivé. '
   'Formes provisoires : rapidité = base × ratio × part du temps restant ; série = pas × min(série − 1, plafond) ; perfection = forfait.'),
  ('quiz_reward_rules', '{"destination_first_pass_xp": 0, "destination_first_pass_coins": 0}',
   'Récompenses de la première réussite d''une destination : montants NON DÉFINIS (§21 point 6). 0 = aucune récompense.'),
  ('quiz_technical', '{"network_grace_ms": 1500, "attempt_ttl_hours": 24}',
   'Valeurs techniques PROPOSÉES : tolérance réseau après le délai d''une question ; durée de vie d''une partie inactive.')
on conflict (key) do nothing;

-- Lecture d'un entier de paramètre (fonctions serveur uniquement).
create function public._cfg_int(p_key text, p_field text, p_default integer) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> p_field)::integer from public.app_settings where key = p_key), p_default)
$$;
create function public._cfg_num(p_key text, p_field text, p_default numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> p_field)::numeric from public.app_settings where key = p_key), p_default)
$$;
revoke execute on function public._cfg_int(text, text, integer) from public, anon, authenticated;
revoke execute on function public._cfg_num(text, text, numeric) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Catégories (domaines du §6.1) et sous-catégories
-- ---------------------------------------------------------------------------
create table public.quiz_categories (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  parent_key text references public.quiz_categories (key) on delete restrict,
  name_fr    text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 60 and public._text_ok(name_fr)),
  name_en    text not null check (btrim(name_en) <> '' and char_length(name_en) <= 60 and public._text_ok(name_en)),
  sort_order integer not null default 0 check (sort_order between 0 and 9999),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  constraint quiz_categories_not_self check (parent_key is distinct from key)
);

-- Deux niveaux seulement : catégorie → sous-catégorie.
create function public._quiz_categories_depth() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parent_key is not null and exists (
       select 1 from public.quiz_categories c where c.key = new.parent_key and c.parent_key is not null) then
    raise exception 'category_too_deep' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.key is distinct from old.key then
    raise exception 'category_key_immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public._quiz_categories_depth() from public, anon, authenticated;
create trigger quiz_categories_depth before insert or update on public.quiz_categories
  for each row execute function public._quiz_categories_depth();

-- Domaines listés au §6.1 du cahier des charges (référence, pas du contenu de quiz).
insert into public.quiz_categories (key, name_fr, name_en, sort_order) values
  ('geography',     'Géographie',                         'Geography',                    10),
  ('history',       'Histoire',                           'History',                      20),
  ('culture',       'Culture et traditions',              'Culture and traditions',       30),
  ('music',         'Musique',                            'Music',                        40),
  ('sport',         'Sport',                              'Sport',                        50),
  ('politics',      'Politique et institutions',          'Politics and institutions',    60),
  ('religion',      'Religion et faits religieux',        'Religion and religious history', 70),
  ('arts',          'Arts',                               'Arts',                         80),
  ('cinema',        'Cinéma',                             'Cinema',                       90),
  ('personalities', 'Personnalités',                      'Notable figures',             100),
  ('tourism',       'Tourisme et patrimoine',             'Tourism and heritage',        110),
  ('environment',   'Environnement et biodiversité',      'Environment and biodiversity', 120),
  ('science',       'Sciences et faits de société',       'Science and society',         130);

-- Difficultés : chronomètre et score de base validés (§6.3, §6.6).
create table public.quiz_difficulty_rules (
  difficulty         text primary key check (difficulty in ('easy', 'medium', 'hard')),
  time_limit_seconds integer not null check (time_limit_seconds between 5 and 120),
  base_points        integer not null check (base_points between 0 and 10000),
  sort_order         integer not null
);
insert into public.quiz_difficulty_rules values ('easy', 30, 100, 1), ('medium', 20, 200, 2), ('hard', 15, 300, 3);

-- ---------------------------------------------------------------------------
-- Questions
-- ---------------------------------------------------------------------------
create table public.questions (
  id              uuid primary key default gen_random_uuid(),
  -- Formats extensibles : ajouter une valeur ici et sa règle dans _question_publishable.
  format          text not null check (format in ('mcq', 'true_false', 'photo_id')),
  difficulty      text not null references public.quiz_difficulty_rules (difficulty),
  category_key    text not null references public.quiz_categories (key) on delete restrict,
  subcategory_key text references public.quiz_categories (key) on delete restrict,
  region_code     text references public.regions (code) on delete restrict,
  destination_id  uuid references public.destinations (id) on delete restrict,
  prompt_fr       text check (public._opt_text_ok(prompt_fr, 500)),
  prompt_en       text check (public._opt_text_ok(prompt_en, 500)),
  explanation_fr  text check (public._opt_text_ok(explanation_fr, 1000)),
  explanation_en  text check (public._opt_text_ok(explanation_en, 1000)),
  fact_fr         text check (public._opt_text_ok(fact_fr, 1000)),
  fact_en         text check (public._opt_text_ok(fact_en, 1000)),
  -- Indice (bonus « Indice », §8.4) : facultatif, ne doit pas révéler la réponse.
  hint_fr         text check (public._opt_text_ok(hint_fr, 300)),
  hint_en         text check (public._opt_text_ok(hint_en, 300)),
  -- Média : fichier du compartiment Storage « questions », jamais d'URL externe. Nom de fichier
  -- neutre (il ne doit pas révéler la réponse).
  media_path      text check (media_path is null or media_path ~ '^questions/[a-z0-9-]{1,60}/[a-z0-9_-]{1,64}\.(webp|jpg|png)$'),
  media_alt_fr    text check (public._opt_text_ok(media_alt_fr, 200)),
  media_alt_en    text check (public._opt_text_ok(media_alt_en, 200)),
  media_credit    text check (public._opt_text_ok(media_credit, 200)),
  media_license   text check (public._opt_text_ok(media_license, 100)),
  media_source_id uuid references public.content_sources (id) on delete restrict,
  media_rights_verified boolean not null default false,
  -- Questions sensibles ou susceptibles d'évoluer : date de validité de l'information (§6.1).
  valid_as_of     date,
  -- Statut éditorial (§6.4) ; transitions contrôlées par _questions_rules.
  status          text not null default 'draft'
                    check (status in ('draft', 'in_review', 'validated', 'published', 'archived')),
  -- Origine déclarée à la création, définitive. « ai_generated » ne peut jamais être validée.
  origin          text not null default 'human' check (origin in ('human', 'ai_generated')),
  -- Version : +1 à chaque modification du contenu (propositions et sources comprises).
  version         integer not null default 1,
  reviewed_by     uuid references auth.users (id) on delete set null,
  reviewed_at     timestamptz,
  published_at    timestamptz,
  editor_notes    text check (public._opt_text_ok(editor_notes, 2000)),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references auth.users (id) on delete set null,
  updated_by      uuid references auth.users (id) on delete set null,
  constraint questions_has_prompt check (prompt_fr is not null or prompt_en is not null)
);
create index questions_pool_idx on public.questions (destination_id, status);
create index questions_region_idx on public.questions (region_code, status) where destination_id is null;
create index questions_category_idx on public.questions (category_key, difficulty, status);

create table public.question_options (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  position    smallint not null check (position between 1 and 4),
  label_fr    text check (public._opt_text_ok(label_fr, 200)),
  label_en    text check (public._opt_text_ok(label_en, 200)),
  is_correct  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id) on delete set null,
  updated_by  uuid references auth.users (id) on delete set null,
  unique (question_id, position)
);
-- Une seule bonne réponse par question.
create unique index question_options_one_correct on public.question_options (question_id) where is_correct;

create table public.question_sources (
  question_id uuid not null references public.questions (id) on delete cascade,
  source_id   uuid not null references public.content_sources (id) on delete restrict,
  created_at  timestamptz not null default now(),
  primary key (question_id, source_id)
);
create index question_sources_source_idx on public.question_sources (source_id);

-- Historique des corrections : une ligne par version ou changement de statut (instantané complet).
create table public.question_revisions (
  id          bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id) on delete cascade,
  version     integer not null,
  status      text not null,
  snapshot    jsonb not null,
  changed_by  uuid references auth.users (id) on delete set null,
  changed_at  timestamptz not null default now()
);
create index question_revisions_question_idx on public.question_revisions (question_id, id);

-- Conditions pour valider ou publier une question (§6.4, §6.7).
create function public._question_publishable(q public.questions) returns void
language plpgsql set search_path = '' as $$
declare
  v_count   integer;
  v_correct integer;
  v_labels  boolean;
begin
  if q.origin <> 'human' then
    raise exception 'question_ai_not_allowed' using errcode = '23514';
  end if;
  if q.prompt_fr is null or q.prompt_en is null or q.explanation_fr is null or q.explanation_en is null
     or q.fact_fr is null or q.fact_en is null then
    raise exception 'question_incomplete' using errcode = '23514';
  end if;
  select count(*), count(*) filter (where is_correct), coalesce(bool_and(label_fr is not null and label_en is not null), false)
    into v_count, v_correct, v_labels
  from public.question_options where question_id = q.id;
  if v_correct <> 1 or not v_labels
     or (q.format in ('mcq', 'photo_id') and v_count <> 4)
     or (q.format = 'true_false' and v_count <> 2) then
    raise exception 'question_invalid_options' using errcode = '23514';
  end if;
  if (q.format = 'photo_id' and q.media_path is null)
     or (q.media_path is not null and (q.media_alt_fr is null or q.media_alt_en is null or q.media_credit is null
                                       or q.media_license is null or not q.media_rights_verified)) then
    raise exception 'question_media_incomplete' using errcode = '23514';
  end if;
  if not exists (select 1 from public.question_sources s where s.question_id = q.id) then
    raise exception 'question_unsourced' using errcode = '23514';
  end if;
end $$;
revoke execute on function public._question_publishable(public.questions) from public, anon, authenticated;

-- Cohérence, version, statut éditorial et relecture (valeurs du client ignorées).
create function public._questions_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_changed boolean;
begin
  -- Sous-catégorie rattachée à la catégorie ; destination ⊂ région.
  if new.subcategory_key is not null and not exists (
       select 1 from public.quiz_categories c where c.key = new.subcategory_key and c.parent_key = new.category_key) then
    raise exception 'question_invalid_category' using errcode = '23514';
  end if;
  if new.destination_id is not null then
    if new.region_code is null then
      select d.region_code into new.region_code from public.destinations d where d.id = new.destination_id;
    elsif not exists (select 1 from public.destinations d where d.id = new.destination_id and d.region_code = new.region_code) then
      raise exception 'geo_hierarchy_mismatch' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'question_invalid_status' using errcode = '22023';
    end if;
    new.version := 1;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.published_at := null;
    return new;
  end if;

  if new.origin is distinct from old.origin then
    raise exception 'question_origin_immutable' using errcode = '42501';
  end if;
  new.reviewed_by := old.reviewed_by;
  new.reviewed_at := old.reviewed_at;
  new.published_at := old.published_at;

  -- Modification du contenu (ou d'une proposition / source : version déjà incrémentée par le déclencheur enfant).
  v_changed := new.version is distinct from old.version
    or (new.format, new.difficulty, new.category_key, new.subcategory_key, new.region_code, new.destination_id,
        new.prompt_fr, new.prompt_en, new.explanation_fr, new.explanation_en, new.fact_fr, new.fact_en,
        new.hint_fr, new.hint_en, new.media_path, new.media_alt_fr, new.media_alt_en, new.media_credit,
        new.media_license, new.media_source_id, new.media_rights_verified, new.valid_as_of)
       is distinct from
       (old.format, old.difficulty, old.category_key, old.subcategory_key, old.region_code, old.destination_id,
        old.prompt_fr, old.prompt_en, old.explanation_fr, old.explanation_en, old.fact_fr, old.fact_en,
        old.hint_fr, old.hint_en, old.media_path, old.media_alt_fr, old.media_alt_en, old.media_credit,
        old.media_license, old.media_source_id, old.media_rights_verified, old.valid_as_of);
  if v_changed then
    new.version := old.version + 1;
    -- Toute correction d'une question validée ou publiée doit être revérifiée.
    if new.status = old.status and old.status in ('validated', 'published') then
      new.status := 'in_review';
    end if;
    if new.status not in ('validated', 'published') then
      new.reviewed_by := null;
      new.reviewed_at := null;
    end if;
  end if;

  if new.status is distinct from old.status then
    if not ((old.status, new.status) in (
         ('draft', 'in_review'), ('draft', 'archived'),
         ('in_review', 'draft'), ('in_review', 'validated'), ('in_review', 'archived'),
         ('validated', 'in_review'), ('validated', 'published'), ('validated', 'archived'),
         ('published', 'in_review'), ('published', 'archived'),
         ('archived', 'draft'), ('archived', 'in_review'))) then
      raise exception 'question_invalid_status' using errcode = '22023';
    end if;
    if new.status = 'validated' then
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    elsif new.status = 'published' then
      new.published_at := now();
    elsif new.status in ('draft', 'in_review', 'archived') then
      new.reviewed_by := null;
      new.reviewed_at := null;
    end if;
  end if;

  if new.status in ('validated', 'published') then
    perform public._question_publishable(new);
  end if;
  return new;
end $$;
revoke execute on function public._questions_rules() from public, anon, authenticated;
create trigger questions_rules before insert or update on public.questions
  for each row execute function public._questions_rules();

-- Une proposition ou une source modifiée = nouvelle version de la question.
create function public._question_child_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.questions set version = version + 1
  where id = case when tg_op = 'DELETE' then old.question_id else new.question_id end;
  if tg_op = 'UPDATE' and new.question_id is distinct from old.question_id then
    raise exception 'question_option_moved' using errcode = '42501';
  end if;
  return null;
end $$;
revoke execute on function public._question_child_changed() from public, anon, authenticated;
create trigger question_options_changed after insert or update or delete on public.question_options
  for each row execute function public._question_child_changed();
create trigger question_sources_changed after insert or delete on public.question_sources
  for each row execute function public._question_child_changed();

-- Instantané de chaque version et de chaque changement de statut.
create function public._question_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.version = old.version and new.status = old.status then
    return null;
  end if;
  insert into public.question_revisions (question_id, version, status, snapshot, changed_by)
  values (new.id, new.version, new.status,
    to_jsonb(new) || jsonb_build_object(
      'options', coalesce((select jsonb_agg(to_jsonb(o) - 'created_by' - 'updated_by' order by o.position)
                           from public.question_options o where o.question_id = new.id), '[]'::jsonb),
      'source_ids', coalesce((select jsonb_agg(s.source_id order by s.source_id)
                              from public.question_sources s where s.question_id = new.id), '[]'::jsonb)),
    auth.uid());
  return null;
end $$;
revoke execute on function public._question_snapshot() from public, anon, authenticated;
create trigger questions_snapshot after insert or update on public.questions
  for each row execute function public._question_snapshot();

-- Journal : la fonction du bloc S6 reconnaît aussi les clés textuelles (« key » des catégories).
-- Remplacement dans CETTE migration ; la migration 0006 n'est pas modifiée.
create or replace function public._audit_content_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_id  text  := coalesce(v_row ->> 'id', v_row ->> 'code', v_row ->> 'key',
                          concat_ws(':', v_row ->> 'destination_id', v_row ->> 'source_id', v_row ->> 'topic'));
  v_details jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' then
    v_details := jsonb_build_object('fields', coalesce((
      select jsonb_agg(k order by k) from jsonb_object_keys(v_new) k
      where k not in ('updated_at', 'updated_by') and v_new -> k is distinct from v_old -> k), '[]'::jsonb));
    if v_new ? 'status' and v_new -> 'status' is distinct from v_old -> 'status' then
      v_details := v_details || jsonb_build_object('from', v_old ->> 'status', 'to', v_new ->> 'status');
    end if;
  end if;
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op), tg_table_name, v_id, v_details);
  return null;
end $$;
revoke execute on function public._audit_content_change() from public, anon, authenticated;

-- Auteurs, dates et journal (fonctions du bloc S6).
create trigger quiz_categories_stamp before insert or update on public.quiz_categories for each row execute function public._stamp_content();
create trigger questions_stamp before insert or update on public.questions for each row execute function public._stamp_content();
create trigger question_options_stamp before insert or update on public.question_options for each row execute function public._stamp_content();
create trigger quiz_categories_audit after insert or update or delete on public.quiz_categories for each row execute function public._audit_content_change();
create trigger questions_audit after insert or update or delete on public.questions for each row execute function public._audit_content_change();
create trigger question_options_audit after insert or update or delete on public.question_options for each row execute function public._audit_content_change();

-- ---------------------------------------------------------------------------
-- Vies (§8.2) : régénération calculée à l'heure du serveur, jamais par le client
-- ---------------------------------------------------------------------------
create table public.player_lives (
  player_id    uuid primary key references public.profiles (id) on delete cascade,
  lives        smallint not null check (lives >= 0),
  -- Point de départ de la prochaine régénération (significatif seulement si lives < max).
  regen_anchor timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Met à jour les vies selon le temps écoulé (heure serveur) et verrouille la ligne.
create function public._lives_settle(p_player uuid) returns public.player_lives
language plpgsql security definer set search_path = '' as $$
declare
  v_max   integer := public._cfg_int('lives_rules', 'max', 3);
  v_regen interval := make_interval(mins => public._cfg_int('lives_rules', 'regen_minutes', 30));
  v_row   public.player_lives;
  v_k     integer;
begin
  insert into public.player_lives (player_id, lives, regen_anchor) values (p_player, v_max, now())
  on conflict (player_id) do nothing;
  select * into v_row from public.player_lives where player_id = p_player for update;
  if v_row.lives >= v_max then
    v_row.lives := v_max;
    v_row.regen_anchor := now();
  else
    v_k := floor(extract(epoch from (now() - v_row.regen_anchor)) / extract(epoch from v_regen))::integer;
    if v_k > 0 then
      v_row.lives := least(v_max, v_row.lives + v_k);
      v_row.regen_anchor := case when v_row.lives >= v_max then now() else v_row.regen_anchor + v_regen * v_k end;
    end if;
  end if;
  update public.player_lives set lives = v_row.lives, regen_anchor = v_row.regen_anchor, updated_at = now()
  where player_id = p_player;
  return v_row;
end $$;

create function public._lives_lose(p_player uuid) returns public.player_lives
language plpgsql security definer set search_path = '' as $$
declare
  v_max integer := public._cfg_int('lives_rules', 'max', 3);
  v_row public.player_lives := public._lives_settle(p_player);
begin
  if v_row.lives >= v_max then
    v_row.regen_anchor := now();  -- la régénération commence à la première vie perdue
  end if;
  v_row.lives := greatest(0, v_row.lives - 1);
  update public.player_lives set lives = v_row.lives, regen_anchor = v_row.regen_anchor, updated_at = now()
  where player_id = p_player;
  return v_row;
end $$;

create function public._lives_json(v_row public.player_lives) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'current', v_row.lives,
    'max', public._cfg_int('lives_rules', 'max', 3),
    'next_life_at', case when v_row.lives < public._cfg_int('lives_rules', 'max', 3)
                         then v_row.regen_anchor + make_interval(mins => public._cfg_int('lives_rules', 'regen_minutes', 30)) end,
    'server_now', now())
$$;
revoke execute on function public._lives_settle(uuid) from public, anon, authenticated;
revoke execute on function public._lives_lose(uuid) from public, anon, authenticated;
revoke execute on function public._lives_json(public.player_lives) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Parties, réponses, statistiques et récompenses
-- ---------------------------------------------------------------------------
create table public.quiz_attempts (
  id               uuid primary key default gen_random_uuid(),
  player_id        uuid not null references public.profiles (id) on delete cascade,
  -- Modes prévus (§7) ; seul « adventure » est ouvert par ce bloc.
  mode             text not null check (mode in ('adventure', 'daily_challenge', 'category', 'duel', 'tournament', 'event')),
  destination_id   uuid references public.destinations (id) on delete restrict,
  category_key     text references public.quiz_categories (key) on delete restrict,
  -- Identifiant de requête fourni par le client : un démarrage répété renvoie la même partie.
  request_id       uuid not null,
  status           text not null default 'in_progress'
                     check (status in ('in_progress', 'passed', 'failed', 'abandoned', 'expired')),
  question_count   smallint not null check (question_count between 1 and 50),
  pass_threshold   smallint not null check (pass_threshold between 0 and question_count),
  answered_count   smallint not null default 0,
  correct_count    smallint not null default 0,
  streak           smallint not null default 0,
  best_streak      smallint not null default 0,
  score            integer not null default 0,
  perfect_bonus    integer not null default 0,
  started_at       timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  finished_at      timestamptz,
  unique (player_id, request_id),
  constraint quiz_attempts_adventure_destination check (mode <> 'adventure' or destination_id is not null)
);
-- Une seule partie en cours par joueur.
create unique index quiz_attempts_one_active on public.quiz_attempts (player_id) where status = 'in_progress';
create index quiz_attempts_player_idx on public.quiz_attempts (player_id, started_at desc);
create index quiz_attempts_destination_idx on public.quiz_attempts (destination_id, status);

create table public.quiz_attempt_questions (
  attempt_id        uuid not null references public.quiz_attempts (id) on delete cascade,
  position          smallint not null check (position between 1 and 50),
  question_id       uuid not null references public.questions (id) on delete restrict,
  question_version  integer not null,
  difficulty        text not null,
  time_limit_ms     integer not null check (time_limit_ms > 0),
  base_points       integer not null,
  -- Ordre d'affichage des propositions, fixé par le serveur.
  option_order      uuid[] not null,
  -- Bonne réponse figée au moment de la sélection (jamais lisible par le joueur avant sa réponse).
  correct_option_id uuid not null references public.question_options (id) on delete restrict,
  served_at         timestamptz,
  deadline_at       timestamptz,
  answered_at       timestamptz,
  chosen_option_id  uuid references public.question_options (id) on delete restrict,
  is_correct        boolean,
  timed_out         boolean not null default false,
  response_ms       integer check (response_ms >= 0),
  points            integer not null default 0,
  speed_bonus       integer not null default 0,
  streak_bonus      integer not null default 0,
  life_lost         boolean not null default false,
  primary key (attempt_id, position),
  constraint quiz_attempt_questions_answer_after_serve check (answered_at is null or served_at is not null)
);
create index quiz_attempt_questions_question_idx on public.quiz_attempt_questions (question_id);

-- Statistiques cumulées (futurs classements et profils).
create table public.player_quiz_stats (
  player_id          uuid primary key references public.profiles (id) on delete cascade,
  attempts_total     integer not null default 0,
  attempts_passed    integer not null default 0,
  questions_answered integer not null default 0,
  correct_answers    integer not null default 0,
  total_score        bigint not null default 0,
  best_streak        integer not null default 0,
  total_response_ms  bigint not null default 0,
  updated_at         timestamptz not null default now()
);

-- Journal des récompenses : une clé d'idempotence unique empêche tout doublon.
-- Il servira de base au portefeuille et à l'inventaire (phase 6).
create table public.reward_ledger (
  id              bigint generated always as identity primary key,
  player_id       uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('xp', 'coins')),
  amount          integer not null check (amount <> 0),
  reason          text not null check (reason ~ '^[a-z_]{3,40}$'),
  source_type     text not null,
  source_id       text not null,
  idempotency_key text not null unique,
  created_at      timestamptz not null default now()
);
create index reward_ledger_player_idx on public.reward_ledger (player_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Fonctions internes du moteur
-- ---------------------------------------------------------------------------

-- Destination accessible (parcours principal + choix libre ; même règle que packages/shared).
create function public._destination_accessible(p_player uuid, p_destination uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with cur as (
    select min(x.main_path_stage) as stage from public.destinations x
    where x.status = 'published' and x.main_path_stage is not null
      and not exists (
        select 1 from public.destinations y
        join public.player_destination_progress p on p.destination_id = y.id
        where p.player_id = p_player and p.completed_at is not null and y.main_path_stage = x.main_path_stage)
  )
  select coalesce((
    select d.main_path_stage is null or (select stage from cur) is null or d.main_path_stage <= (select stage from cur)
    from public.destinations d where d.id = p_destination and d.status = 'published'), false)
$$;

-- Sélection serveur : questions publiées de la destination (puis de sa région), en privilégiant
-- celles que le joueur n'a jamais vues, puis les moins récemment vues.
create function public._quiz_select_questions(p_player uuid, p_destination uuid, p_count integer) returns setof uuid
language sql volatile security definer set search_path = '' as $$
  with dest as (select id, region_code from public.destinations where id = p_destination),
  seen as (
    select aq.question_id, count(*) as n, max(a.started_at) as last_seen
    from public.quiz_attempt_questions aq join public.quiz_attempts a on a.id = aq.attempt_id
    where a.player_id = p_player group by aq.question_id)
  select q.id from public.questions q
  cross join dest
  left join seen s on s.question_id = q.id
  where q.status = 'published'
    and (q.destination_id = dest.id or (q.destination_id is null and q.region_code = dest.region_code))
  order by coalesce(s.n, 0), s.last_seen nulls first, (q.destination_id is null), random()
  limit p_count
$$;

-- Points d'une bonne réponse (calcul centralisé ; bonus à 0 tant que les formules ne sont pas définies).
create function public._quiz_points(p_base integer, p_limit_ms integer, p_response_ms integer, p_streak integer, p_speed_enabled boolean)
returns table (speed_bonus integer, streak_bonus integer)
language sql stable security definer set search_path = '' as $$
  select
    case when p_speed_enabled then
      round(p_base * public._cfg_num('quiz_bonus_rules', 'speed_max_ratio', 0)
            * greatest(0, 1 - p_response_ms::numeric / p_limit_ms))::integer
    else 0 end,
    case when p_streak >= 2 then
      public._cfg_int('quiz_bonus_rules', 'streak_step_points', 0)
      * least(p_streak - 1, public._cfg_int('quiz_bonus_rules', 'streak_cap', 0))
    else 0 end
$$;

create function public._quiz_attempt_json(p_attempt uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'mode', a.mode, 'destination_id', a.destination_id, 'status', a.status,
    'question_count', a.question_count, 'pass_threshold', a.pass_threshold,
    'answered_count', a.answered_count, 'correct_count', a.correct_count,
    'score', a.score, 'perfect_bonus', a.perfect_bonus, 'best_streak', a.best_streak,
    'started_at', a.started_at, 'finished_at', a.finished_at)
  from public.quiz_attempts a where a.id = p_attempt
$$;

-- Question à afficher : JAMAIS la bonne réponse, ni l'explication.
create function public._quiz_question_json(p_attempt uuid, p_position integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'position', aq.position,
    'format', q.format,
    'difficulty', aq.difficulty,
    'prompt', jsonb_build_object('fr', q.prompt_fr, 'en', q.prompt_en),
    'media', case when q.media_path is null then null else jsonb_build_object(
               'path', q.media_path, 'alt', jsonb_build_object('fr', q.media_alt_fr, 'en', q.media_alt_en),
               'credit', q.media_credit) end,
    'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', jsonb_build_object('fr', o.label_fr, 'en', o.label_en))
                                 order by ord.n)
                from unnest(aq.option_order) with ordinality as ord(id, n)
                join public.question_options o on o.id = ord.id),
    'time_limit_ms', aq.time_limit_ms,
    'base_points', aq.base_points,
    'served_at', aq.served_at,
    'deadline_at', aq.deadline_at)
  from public.quiz_attempt_questions aq
  join public.questions q on q.id = aq.question_id
  where aq.attempt_id = p_attempt and aq.position = p_position
$$;

-- Correction (uniquement pour une question déjà répondue ou expirée).
create function public._quiz_correction_json(p_attempt uuid, p_position integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'position', aq.position,
    'is_correct', aq.is_correct,
    'timed_out', aq.timed_out,
    'chosen_option_id', aq.chosen_option_id,
    'correct_option_id', aq.correct_option_id,
    'explanation', jsonb_build_object('fr', q.explanation_fr, 'en', q.explanation_en),
    'fact', jsonb_build_object('fr', q.fact_fr, 'en', q.fact_en),
    'points', aq.points, 'base_points', aq.base_points,
    'speed_bonus', aq.speed_bonus, 'streak_bonus', aq.streak_bonus,
    'response_ms', aq.response_ms, 'time_limit_ms', aq.time_limit_ms,
    'life_lost', aq.life_lost)
  from public.quiz_attempt_questions aq
  join public.questions q on q.id = aq.question_id
  where aq.attempt_id = p_attempt and aq.position = p_position and aq.answered_at is not null
$$;

create function public._quiz_stats_bump(p_player uuid, p_answered integer, p_correct integer, p_response_ms integer,
                                        p_attempts integer, p_passed integer, p_score integer, p_streak integer) returns void
language sql security definer set search_path = '' as $$
  insert into public.player_quiz_stats as s (player_id, attempts_total, attempts_passed, questions_answered, correct_answers,
                                              total_score, best_streak, total_response_ms)
  values (p_player, p_attempts, p_passed, p_answered, p_correct, p_score, p_streak, p_response_ms)
  on conflict (player_id) do update set
    attempts_total = s.attempts_total + excluded.attempts_total,
    attempts_passed = s.attempts_passed + excluded.attempts_passed,
    questions_answered = s.questions_answered + excluded.questions_answered,
    correct_answers = s.correct_answers + excluded.correct_answers,
    total_score = s.total_score + excluded.total_score,
    best_streak = greatest(s.best_streak, excluded.best_streak),
    total_response_ms = s.total_response_ms + excluded.total_response_ms,
    updated_at = now()
$$;

-- Fin de partie : réussite (≥ seuil), progression, récompenses idempotentes, statistiques.
create function public._quiz_finalize(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_att    public.quiz_attempts;
  v_passed boolean;
  v_bonus  integer := 0;
  v_amount integer;
  v_kind   text;
begin
  select * into v_att from public.quiz_attempts where id = p_attempt;
  if v_att.status <> 'in_progress' then
    return;
  end if;
  v_passed := v_att.correct_count >= v_att.pass_threshold;
  if v_att.correct_count = v_att.question_count then
    v_bonus := public._cfg_int('quiz_bonus_rules', 'perfect_points', 0);
  end if;
  update public.quiz_attempts set
    status = case when v_passed then 'passed' else 'failed' end,
    perfect_bonus = v_bonus, score = score + v_bonus, finished_at = now(), last_activity_at = now()
  where id = p_attempt returning * into v_att;
  perform public._quiz_stats_bump(v_att.player_id, 0, 0, 0, 1, v_passed::integer, v_att.score, v_att.best_streak);

  if v_att.mode = 'adventure' and v_passed then
    insert into public.player_destination_progress as p (player_id, destination_id, completed_at, best_score)
    values (v_att.player_id, v_att.destination_id, now(), v_att.score)
    on conflict (player_id, destination_id) do update set
      completed_at = coalesce(p.completed_at, excluded.completed_at),
      best_score = greatest(coalesce(p.best_score, 0), excluded.best_score);
    -- Récompenses de la première réussite : une seule fois par joueur et par destination.
    foreach v_kind in array array['xp', 'coins'] loop
      v_amount := public._cfg_int('quiz_reward_rules', 'destination_first_pass_' || v_kind, 0);
      if v_amount > 0 then
        insert into public.reward_ledger (player_id, kind, amount, reason, source_type, source_id, idempotency_key)
        values (v_att.player_id, v_kind, v_amount, 'destination_first_pass', 'destination', v_att.destination_id::text,
                'destination_first_pass:' || v_kind || ':' || v_att.player_id || ':' || v_att.destination_id)
        on conflict (idempotency_key) do nothing;
      end if;
    end loop;
  end if;
end $$;

-- Enregistre une réponse (ou l'absence de réponse) ; l'appelant a verrouillé la partie.
create function public._quiz_record_answer(p_attempt uuid, p_position integer, p_option uuid, p_timed_out boolean, p_lose_life boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_att      public.quiz_attempts;
  v_q        public.quiz_attempt_questions;
  v_correct  boolean;
  v_response integer;
  v_streak   integer;
  v_speed    integer := 0;
  v_sbonus   integer := 0;
  v_points   integer := 0;
  v_life     boolean;
begin
  select * into v_att from public.quiz_attempts where id = p_attempt;
  select * into v_q from public.quiz_attempt_questions where attempt_id = p_attempt and position = p_position;
  if v_q.answered_at is not null then
    return;
  end if;
  v_correct := not p_timed_out and p_option = v_q.correct_option_id;
  v_response := case when p_timed_out then v_q.time_limit_ms
                     else least(v_q.time_limit_ms, greatest(0, floor(extract(epoch from (now() - v_q.served_at)) * 1000)::integer)) end;
  v_streak := case when v_correct then v_att.streak + 1 else 0 end;
  if v_correct then
    -- Rapidité : appliquée en aventure ; le duel asynchrone l'exclura (§7.2).
    select b.speed_bonus, b.streak_bonus into v_speed, v_sbonus
    from public._quiz_points(v_q.base_points, v_q.time_limit_ms, v_response, v_streak, v_att.mode = 'adventure') b;
    v_points := v_q.base_points + v_speed + v_sbonus;
  end if;
  v_life := not v_correct and v_att.mode = 'adventure' and p_lose_life;
  if v_life then
    perform public._lives_lose(v_att.player_id);
  end if;
  update public.quiz_attempt_questions set
    answered_at = now(), chosen_option_id = case when p_timed_out then null else p_option end,
    is_correct = v_correct, timed_out = p_timed_out, response_ms = v_response,
    points = v_points, speed_bonus = v_speed, streak_bonus = v_sbonus, life_lost = v_life
  where attempt_id = p_attempt and position = p_position;
  update public.quiz_attempts set
    answered_count = answered_count + 1, correct_count = correct_count + v_correct::integer,
    streak = v_streak, best_streak = greatest(best_streak, v_streak), score = score + v_points,
    last_activity_at = now()
  where id = p_attempt returning * into v_att;
  perform public._quiz_stats_bump(v_att.player_id, 1, v_correct::integer, v_response, 0, 0, 0, 0);
  if v_att.answered_count >= v_att.question_count then
    perform public._quiz_finalize(p_attempt);
  end if;
end $$;

-- Ferme une partie inactive depuis trop longtemps (sans retirer de vie : le joueur est absent).
create function public._quiz_expire_if_stale(p_attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_att public.quiz_attempts;
begin
  select * into v_att from public.quiz_attempts where id = p_attempt;
  if v_att.status <> 'in_progress'
     or v_att.last_activity_at >= now() - make_interval(hours => public._cfg_int('quiz_technical', 'attempt_ttl_hours', 24)) then
    return;
  end if;
  update public.quiz_attempt_questions set answered_at = now(), is_correct = false, timed_out = true,
    response_ms = time_limit_ms
  where attempt_id = p_attempt and served_at is not null and answered_at is null;
  update public.quiz_attempts set status = 'expired', finished_at = now(), streak = 0 where id = p_attempt;
  perform public._quiz_stats_bump(v_att.player_id, 0, 0, 0, 1, 0, v_att.score, v_att.best_streak);
end $$;

-- Verrouille la partie du joueur connecté (sérialise les requêtes concurrentes).
create function public._quiz_lock_attempt(p_attempt uuid) returns public.quiz_attempts
language plpgsql security definer set search_path = '' as $$
declare
  v_att public.quiz_attempts;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select * into v_att from public.quiz_attempts where id = p_attempt and player_id = auth.uid() for update;
  if not found then
    -- Partie inconnue ou d'un autre joueur : même réponse (aucune information divulguée).
    raise exception 'attempt_not_found' using errcode = 'P0002';
  end if;
  perform public._quiz_expire_if_stale(p_attempt);
  select * into v_att from public.quiz_attempts where id = p_attempt;
  return v_att;
end $$;

revoke execute on function public._destination_accessible(uuid, uuid) from public, anon, authenticated;
revoke execute on function public._quiz_select_questions(uuid, uuid, integer) from public, anon, authenticated;
revoke execute on function public._quiz_points(integer, integer, integer, integer, boolean) from public, anon, authenticated;
revoke execute on function public._quiz_attempt_json(uuid) from public, anon, authenticated;
revoke execute on function public._quiz_question_json(uuid, integer) from public, anon, authenticated;
revoke execute on function public._quiz_correction_json(uuid, integer) from public, anon, authenticated;
revoke execute on function public._quiz_stats_bump(uuid, integer, integer, integer, integer, integer, integer, integer) from public, anon, authenticated;
revoke execute on function public._quiz_finalize(uuid) from public, anon, authenticated;
revoke execute on function public._quiz_record_answer(uuid, integer, uuid, boolean, boolean) from public, anon, authenticated;
revoke execute on function public._quiz_expire_if_stale(uuid) from public, anon, authenticated;
revoke execute on function public._quiz_lock_attempt(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- API du jeu (seules fonctions appelables par les joueurs)
-- ---------------------------------------------------------------------------

-- Règles publiques (affichage) : aucune donnée secrète.
create function public.quiz_rules() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'difficulties', (select jsonb_agg(jsonb_build_object('difficulty', difficulty, 'time_limit_seconds', time_limit_seconds,
                                                         'base_points', base_points) order by sort_order)
                     from public.quiz_difficulty_rules),
    'questions_per_destination', public._cfg_int('quiz_rules', 'questions_per_destination', 5),
    'pass_threshold', public._cfg_int('quiz_rules', 'pass_threshold', 4),
    'correction_seconds', public._cfg_int('quiz_rules', 'correction_seconds', 5),
    'lives_max', public._cfg_int('lives_rules', 'max', 3),
    'life_regen_minutes', public._cfg_int('lives_rules', 'regen_minutes', 30),
    'bonuses', (select value from public.app_settings where key = 'quiz_bonus_rules'),
    'server_now', now())
$$;

create function public.get_my_lives() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  return public._lives_json(public._lives_settle(auth.uid()));
end $$;

-- Démarre (ou reprend) une partie d'aventure sur une destination. Idempotent par p_request_id.
create function public.quiz_start_adventure(p_destination_id uuid, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid       uuid := auth.uid();
  v_att       public.quiz_attempts;
  v_lives     public.player_lives;
  v_count     integer := public._cfg_int('quiz_rules', 'questions_per_destination', 5);
  v_threshold integer := public._cfg_int('quiz_rules', 'pass_threshold', 4);
  v_ids       uuid[];
  v_stale     uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_destination_id is null or p_request_id is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  -- Sérialise les démarrages concurrents d'un même joueur.
  perform 1 from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  -- Requête déjà traitée (répétition réseau) : même partie.
  select * into v_att from public.quiz_attempts where player_id = v_uid and request_id = p_request_id;
  if found then
    if v_att.destination_id is distinct from p_destination_id then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', true,
                              'lives', public._lives_json(public._lives_settle(v_uid)));
  end if;
  for v_stale in select id from public.quiz_attempts where player_id = v_uid and status = 'in_progress' loop
    perform public._quiz_expire_if_stale(v_stale);
  end loop;
  select * into v_att from public.quiz_attempts where player_id = v_uid and status = 'in_progress';
  if found then
    if v_att.mode = 'adventure' and v_att.destination_id = p_destination_id then
      return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', true,
                                'lives', public._lives_json(public._lives_settle(v_uid)));
    end if;
    raise exception 'attempt_in_progress' using errcode = '55000';
  end if;
  if not exists (select 1 from public.destinations where id = p_destination_id and status = 'published') then
    raise exception 'destination_not_available' using errcode = 'P0002';
  end if;
  if not public._destination_accessible(v_uid, p_destination_id) then
    raise exception 'destination_locked' using errcode = '42501';
  end if;
  v_lives := public._lives_settle(v_uid);
  if v_lives.lives <= 0 then
    raise exception 'no_lives' using errcode = '55000';
  end if;
  select array_agg(x) into v_ids from public._quiz_select_questions(v_uid, p_destination_id, v_count) as x;
  if coalesce(array_length(v_ids, 1), 0) < v_count then
    raise exception 'not_enough_questions' using errcode = 'P0002';
  end if;

  insert into public.quiz_attempts (player_id, mode, destination_id, request_id, question_count, pass_threshold)
  values (v_uid, 'adventure', p_destination_id, p_request_id, v_count, least(v_threshold, v_count))
  returning * into v_att;
  insert into public.quiz_attempt_questions (attempt_id, position, question_id, question_version, difficulty,
                                             time_limit_ms, base_points, option_order, correct_option_id)
  select v_att.id, s.n, q.id, q.version, q.difficulty, r.time_limit_seconds * 1000, r.base_points,
    (select array_agg(o.id order by case when q.format = 'true_false' then o.position end, random())
     from public.question_options o where o.question_id = q.id),
    (select o.id from public.question_options o where o.question_id = q.id and o.is_correct)
  from unnest(v_ids) with ordinality as s(qid, n)
  join public.questions q on q.id = s.qid
  join public.quiz_difficulty_rules r on r.difficulty = q.difficulty;
  -- La destination est découverte dès le départ du quiz.
  insert into public.player_destination_progress (player_id, destination_id) values (v_uid, p_destination_id)
  on conflict (player_id, destination_id) do nothing;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'resumed', false, 'lives', public._lives_json(v_lives));
end $$;

-- Question suivante. Une question déjà affichée est renvoyée telle quelle (même échéance :
-- le chronomètre n'est jamais remis à zéro par une reconnexion). Délai dépassé : réponse
-- considérée comme incorrecte, puis question suivante. Zéro vie : partie en pause.
create function public.quiz_next_question(p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_att     public.quiz_attempts := public._quiz_lock_attempt(p_attempt_id);
  v_q       public.quiz_attempt_questions;
  v_lives   public.player_lives;
  v_grace   interval := make_interval(secs => public._cfg_int('quiz_technical', 'network_grace_ms', 1500) / 1000.0);
  v_expired jsonb;
begin
  if v_att.status = 'in_progress' then
    select * into v_q from public.quiz_attempt_questions
    where attempt_id = v_att.id and served_at is not null and answered_at is null;
    if found then
      if now() <= v_q.deadline_at + v_grace then
        return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'question', public._quiz_question_json(v_att.id, v_q.position),
                                  'server_now', now(), 'lives', public._lives_json(public._lives_settle(v_att.player_id)));
      end if;
      perform public._quiz_record_answer(v_att.id, v_q.position, null, true, true);
      v_expired := public._quiz_correction_json(v_att.id, v_q.position);
      select * into v_att from public.quiz_attempts where id = v_att.id;
    end if;
  end if;

  v_lives := public._lives_settle(v_att.player_id);
  if v_att.status <> 'in_progress' then
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'expired_correction', v_expired,
                              'server_now', now(), 'lives', public._lives_json(v_lives));
  end if;
  if v_att.mode = 'adventure' and v_lives.lives <= 0 then
    -- Pause : l'état est conservé ; la partie reprendra à cette question après régénération.
    return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'paused', true, 'expired_correction', v_expired,
                              'server_now', now(), 'lives', public._lives_json(v_lives));
  end if;

  update public.quiz_attempt_questions set served_at = now(), deadline_at = now() + make_interval(secs => time_limit_ms / 1000.0)
  where attempt_id = v_att.id
    and position = (select min(position) from public.quiz_attempt_questions where attempt_id = v_att.id and served_at is null)
  returning * into v_q;
  update public.quiz_attempts set last_activity_at = now() where id = v_att.id;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'question', public._quiz_question_json(v_att.id, v_q.position),
                            'expired_correction', v_expired, 'server_now', now(), 'lives', public._lives_json(v_lives));
end $$;

-- Réponse du joueur. p_option_id null = aucune réponse (délai écoulé côté client).
-- Répétée, elle renvoie la même correction (aucune double perte de vie ni double score).
create function public.quiz_submit_answer(p_attempt_id uuid, p_position integer, p_option_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_att   public.quiz_attempts := public._quiz_lock_attempt(p_attempt_id);
  v_q     public.quiz_attempt_questions;
  v_grace interval := make_interval(secs => public._cfg_int('quiz_technical', 'network_grace_ms', 1500) / 1000.0);
  v_late  boolean;
begin
  select * into v_q from public.quiz_attempt_questions where attempt_id = v_att.id and position = p_position;
  if not found or v_q.served_at is null then
    raise exception 'question_not_served' using errcode = '55000';
  end if;
  if v_q.answered_at is null then
    if v_att.status <> 'in_progress' then
      raise exception 'attempt_closed' using errcode = '55000';
    end if;
    if p_option_id is not null and not (p_option_id = any (v_q.option_order)) then
      raise exception 'invalid_option' using errcode = '22023';
    end if;
    v_late := now() > v_q.deadline_at + v_grace;
    perform public._quiz_record_answer(v_att.id, p_position, case when v_late then null else p_option_id end,
                                       v_late or p_option_id is null, true);
  end if;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id), 'correction', public._quiz_correction_json(v_att.id, p_position),
                            'server_now', now(), 'lives', public._lives_json(public._lives_settle(v_att.player_id)));
end $$;

-- Abandon : la question affichée sans réponse compte comme une erreur (pas d'esquive d'une vie).
create function public.quiz_abandon_attempt(p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_att public.quiz_attempts := public._quiz_lock_attempt(p_attempt_id);
  v_pos integer;
begin
  if v_att.status = 'in_progress' then
    select position into v_pos from public.quiz_attempt_questions
    where attempt_id = v_att.id and served_at is not null and answered_at is null;
    if found then
      perform public._quiz_record_answer(v_att.id, v_pos, null, true, true);
    end if;
    select * into v_att from public.quiz_attempts where id = v_att.id;
    if v_att.status = 'in_progress' then
      update public.quiz_attempts set status = 'abandoned', finished_at = now(), streak = 0 where id = v_att.id;
      perform public._quiz_stats_bump(v_att.player_id, 0, 0, 0, 1, 0, v_att.score, v_att.best_streak);
    end if;
  end if;
  return jsonb_build_object('attempt', public._quiz_attempt_json(v_att.id),
                            'lives', public._lives_json(public._lives_settle(v_att.player_id)));
end $$;

-- État d'une partie (reprise après déconnexion) : corrections des questions répondues et
-- question en cours si son délai n'est pas écoulé.
create function public.quiz_attempt_state(p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_att   public.quiz_attempts := public._quiz_lock_attempt(p_attempt_id);
  v_grace interval := make_interval(secs => public._cfg_int('quiz_technical', 'network_grace_ms', 1500) / 1000.0);
  v_pos   integer;
begin
  select position into v_pos from public.quiz_attempt_questions
  where attempt_id = v_att.id and served_at is not null and answered_at is null and now() <= deadline_at + v_grace;
  return jsonb_build_object(
    'attempt', public._quiz_attempt_json(v_att.id),
    'answers', coalesce((select jsonb_agg(public._quiz_correction_json(v_att.id, aq.position) order by aq.position)
                         from public.quiz_attempt_questions aq where aq.attempt_id = v_att.id and aq.answered_at is not null), '[]'::jsonb),
    'question', case when v_pos is not null then public._quiz_question_json(v_att.id, v_pos) end,
    'server_now', now(),
    'lives', public._lives_json(public._lives_settle(v_att.player_id)));
end $$;

-- Partie en cours du joueur (reprise au lancement du jeu), ou null.
create function public.quiz_my_active_attempt() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select id into v_id from public.quiz_attempts where player_id = auth.uid() and status = 'in_progress';
  if v_id is null then
    return null;
  end if;
  perform public._quiz_expire_if_stale(v_id);
  return public._quiz_attempt_json(v_id);
end $$;

revoke execute on function public.quiz_rules() from public;
grant execute on function public.quiz_rules() to anon, authenticated;
revoke execute on function public.get_my_lives() from public, anon;
revoke execute on function public.quiz_start_adventure(uuid, uuid) from public, anon;
revoke execute on function public.quiz_next_question(uuid) from public, anon;
revoke execute on function public.quiz_submit_answer(uuid, integer, uuid) from public, anon;
revoke execute on function public.quiz_abandon_attempt(uuid) from public, anon;
revoke execute on function public.quiz_attempt_state(uuid) from public, anon;
revoke execute on function public.quiz_my_active_attempt() from public, anon;
grant execute on function public.get_my_lives() to authenticated;
grant execute on function public.quiz_start_adventure(uuid, uuid) to authenticated;
grant execute on function public.quiz_next_question(uuid) to authenticated;
grant execute on function public.quiz_submit_answer(uuid, integer, uuid) to authenticated;
grant execute on function public.quiz_abandon_attempt(uuid) to authenticated;
grant execute on function public.quiz_attempt_state(uuid) to authenticated;
grant execute on function public.quiz_my_active_attempt() to authenticated;

-- ---------------------------------------------------------------------------
-- Droits et RLS
-- ---------------------------------------------------------------------------
alter table public.quiz_categories enable row level security;
alter table public.quiz_difficulty_rules enable row level security;
alter table public.questions enable row level security;
alter table public.question_options enable row level security;
alter table public.question_sources enable row level security;
alter table public.question_revisions enable row level security;
alter table public.player_lives enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_attempt_questions enable row level security;
alter table public.player_quiz_stats enable row level security;
alter table public.reward_ledger enable row level security;

revoke all on table public.quiz_categories, public.quiz_difficulty_rules, public.questions, public.question_options,
  public.question_sources, public.question_revisions, public.player_lives, public.quiz_attempts,
  public.quiz_attempt_questions, public.player_quiz_stats, public.reward_ledger
  from anon, authenticated;

-- Référentiels publics.
grant select (key, parent_key, name_fr, name_en, sort_order, is_active) on public.quiz_categories to anon, authenticated;
grant select on public.quiz_difficulty_rules to anon, authenticated;
create policy quiz_categories_read_public on public.quiz_categories for select to anon using (is_active);
create policy quiz_categories_read on public.quiz_categories for select to authenticated
  using (is_active or (select public.has_admin_role('moderator')));
create policy quiz_difficulty_rules_read on public.quiz_difficulty_rules for select to anon, authenticated using (true);

-- Banque de questions : back-office uniquement (les joueurs ne lisent JAMAIS les réponses ;
-- ils reçoivent les questions par les fonctions du moteur).
grant select on public.questions, public.question_options, public.question_sources, public.question_revisions to authenticated;
grant insert, update, delete on public.questions, public.question_options, public.quiz_categories to authenticated;
grant insert, delete on public.question_sources to authenticated;
create policy questions_staff_read on public.questions for select to authenticated using ((select public.has_admin_role('moderator')));
create policy question_options_staff_read on public.question_options for select to authenticated using ((select public.has_admin_role('moderator')));
create policy question_sources_staff_read on public.question_sources for select to authenticated using ((select public.has_admin_role('moderator')));
create policy question_revisions_staff_read on public.question_revisions for select to authenticated using ((select public.has_admin_role('moderator')));
create policy questions_admin_insert on public.questions for insert to authenticated with check ((select public.has_admin_role('admin')));
create policy questions_admin_update on public.questions for update to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
-- Seul un brouillon se supprime ; une question publiée s'archive.
create policy questions_admin_delete on public.questions for delete to authenticated
  using ((select public.has_admin_role('admin')) and status = 'draft');
create policy question_options_admin_write on public.question_options for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
create policy question_sources_admin_write on public.question_sources for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));
create policy quiz_categories_admin_write on public.quiz_categories for all to authenticated
  using ((select public.has_admin_role('admin'))) with check ((select public.has_admin_role('admin')));

-- Données du joueur : lecture de ses propres parties, statistiques et récompenses ; aucune écriture.
-- Les réponses détaillées (quiz_attempt_questions) et les vies ne se lisent que par les fonctions.
grant select on public.quiz_attempts, public.player_quiz_stats, public.reward_ledger to authenticated;
grant select on public.quiz_attempt_questions, public.player_lives to authenticated;
create policy quiz_attempts_read on public.quiz_attempts for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));
create policy player_quiz_stats_read on public.player_quiz_stats for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));
create policy reward_ledger_read on public.reward_ledger for select to authenticated
  using (player_id = (select auth.uid()) or (select public.has_admin_role('moderator')));
create policy quiz_attempt_questions_staff_read on public.quiz_attempt_questions for select to authenticated
  using ((select public.has_admin_role('moderator')));
create policy player_lives_staff_read on public.player_lives for select to authenticated
  using ((select public.has_admin_role('moderator')));

-- ---------------------------------------------------------------------------
-- Stockage des images de questions. Ignoré si le schéma `storage` est absent (tests locaux).
-- ---------------------------------------------------------------------------
do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Schéma storage absent : compartiment « questions » non créé (environnement de test).';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('questions', 'questions', true, 524288, array['image/webp', 'image/jpeg', 'image/png'])
  on conflict (id) do nothing;
  execute $p$
    create policy questions_media_admin_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'questions' and name like 'questions/%' and (select public.has_admin_role('admin')))
  $p$;
  execute $p$
    create policy questions_media_admin_update on storage.objects for update to authenticated
      using (bucket_id = 'questions' and (select public.has_admin_role('admin')))
      with check (bucket_id = 'questions' and name like 'questions/%' and (select public.has_admin_role('admin')))
  $p$;
  execute $p$
    create policy questions_media_admin_delete on storage.objects for delete to authenticated
      using (bucket_id = 'questions' and (select public.has_admin_role('admin')))
  $p$;
end
$storage$;
