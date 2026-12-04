-- =============================================================================
-- Migration 0008 — Gestion de la banque de questions dans le back-office (bloc S9)
-- Cahier des charges : §6.4, §6.7, §14 ; voir docs/decisions/2026-12-04-banque-de-questions-back-office.md.
--
-- Complète la migration 0007 (non modifiée) :
--   - référence lisible et définitive de chaque question (Q000001) ;
--   - légendes bilingues de l'image ; référence précise (page, section…) de chaque source ;
--   - enregistrement ATOMIQUE d'une question (texte + propositions + sources) : une seule
--     nouvelle version par enregistrement, refus si quelqu'un d'autre l'a modifiée entre-temps ;
--   - recherche, filtres et pagination côté serveur ; historique avec auteurs ; avis des
--     modérateurs (participation à la vérification) ;
--   - cohérence des parties : une partie affiche la VERSION de la question choisie au départ,
--     même si la question est corrigée pendant la partie.
-- Les protections de 0007 sont conservées (dont le refus définitif des questions d'origine IA).
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Nouvelles colonnes
-- ---------------------------------------------------------------------------
create sequence public.question_ref_seq;
revoke all on sequence public.question_ref_seq from public, anon, authenticated;

alter table public.questions
  add column ref text,
  add column media_caption_fr text check (public._opt_text_ok(media_caption_fr, 300)),
  add column media_caption_en text check (public._opt_text_ok(media_caption_en, 300));
update public.questions set ref = 'Q' || lpad(nextval('public.question_ref_seq')::text, 6, '0') where ref is null;
alter table public.questions
  alter column ref set not null,
  add constraint questions_ref_key unique (ref),
  add constraint questions_ref_format check (ref ~ '^Q[0-9]{6,}$');

-- Référence précise dans la source (page, chapitre, section, minute…).
alter table public.question_sources add column locator text check (public._opt_text_ok(locator, 200));

-- Référence attribuée par la base à la création, définitive ensuite.
create function public._questions_ref() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.ref := 'Q' || lpad(nextval('public.question_ref_seq')::text, 6, '0');
  elsif new.ref is distinct from old.ref then
    raise exception 'question_ref_immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public._questions_ref() from public, anon, authenticated;
create trigger questions_ref before insert or update on public.questions
  for each row execute function public._questions_ref();

-- ---------------------------------------------------------------------------
-- Règles éditoriales (remplacent celles de 0007 : légendes prises en compte dans les
-- versions ; catégorie active exigée pour valider). Mêmes transitions et mêmes protections.
-- ---------------------------------------------------------------------------
create or replace function public._question_publishable(q public.questions) returns void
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
  if not exists (select 1 from public.quiz_categories c where c.key = q.category_key and c.is_active)
     or (q.subcategory_key is not null and not exists (
           select 1 from public.quiz_categories c where c.key = q.subcategory_key and c.is_active)) then
    raise exception 'question_invalid_category' using errcode = '23514';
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

create or replace function public._questions_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_changed boolean;
begin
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

  v_changed := new.version is distinct from old.version
    or (new.format, new.difficulty, new.category_key, new.subcategory_key, new.region_code, new.destination_id,
        new.prompt_fr, new.prompt_en, new.explanation_fr, new.explanation_en, new.fact_fr, new.fact_en,
        new.hint_fr, new.hint_en, new.media_path, new.media_alt_fr, new.media_alt_en, new.media_caption_fr,
        new.media_caption_en, new.media_credit, new.media_license, new.media_source_id, new.media_rights_verified,
        new.valid_as_of)
       is distinct from
       (old.format, old.difficulty, old.category_key, old.subcategory_key, old.region_code, old.destination_id,
        old.prompt_fr, old.prompt_en, old.explanation_fr, old.explanation_en, old.fact_fr, old.fact_en,
        old.hint_fr, old.hint_en, old.media_path, old.media_alt_fr, old.media_alt_en, old.media_caption_fr,
        old.media_caption_en, old.media_credit, old.media_license, old.media_source_id, old.media_rights_verified,
        old.valid_as_of);
  if v_changed then
    new.version := old.version + 1;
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

-- Enregistrement groupé (admin_save_question) : les propositions et sources modifiées
-- n'incrémentent pas la version une par une ; la fonction l'incrémente une seule fois.
create or replace function public._question_child_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.question_id is distinct from old.question_id then
    raise exception 'question_option_moved' using errcode = '42501';
  end if;
  if current_setting('jcc.question_bulk_edit', true) = 'on' then
    return null;
  end if;
  update public.questions set version = version + 1
  where id = case when tg_op = 'DELETE' then old.question_id else new.question_id end;
  return null;
end $$;

-- Instantané complet (texte, propositions, sources avec références).
create function public._question_snapshot_of(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(q) || jsonb_build_object(
    'options', coalesce((select jsonb_agg(to_jsonb(o) - 'created_by' - 'updated_by' order by o.position)
                         from public.question_options o where o.question_id = q.id), '[]'::jsonb),
    'source_ids', coalesce((select jsonb_agg(s.source_id order by s.source_id)
                            from public.question_sources s where s.question_id = q.id), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source_id', s.source_id, 'locator', s.locator) order by s.source_id)
                         from public.question_sources s where s.question_id = q.id), '[]'::jsonb))
  from public.questions q where q.id = p_id
$$;
revoke execute on function public._question_snapshot_of(uuid) from public, anon, authenticated;

create or replace function public._question_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.version = old.version and new.status = old.status then
    return null;
  end if;
  insert into public.question_revisions (question_id, version, status, snapshot, changed_by)
  values (new.id, new.version, new.status, public._question_snapshot_of(new.id), auth.uid());
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- Cohérence des parties : contenu de la VERSION enregistrée dans la partie
-- ---------------------------------------------------------------------------
create function public._question_version_snapshot(p_question uuid, p_version integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.snapshot from public.question_revisions r
     where r.question_id = p_question and r.version = p_version order by r.id desc limit 1),
    public._question_snapshot_of(p_question))
$$;
revoke execute on function public._question_version_snapshot(uuid, integer) from public, anon, authenticated;

create or replace function public._quiz_question_json(p_attempt uuid, p_position integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'position', aq.position,
    'format', s.snap ->> 'format',
    'difficulty', aq.difficulty,
    'prompt', jsonb_build_object('fr', s.snap ->> 'prompt_fr', 'en', s.snap ->> 'prompt_en'),
    'media', case when s.snap ->> 'media_path' is null then null else jsonb_build_object(
               'path', s.snap ->> 'media_path',
               'alt', jsonb_build_object('fr', s.snap ->> 'media_alt_fr', 'en', s.snap ->> 'media_alt_en'),
               'caption', jsonb_build_object('fr', s.snap ->> 'media_caption_fr', 'en', s.snap ->> 'media_caption_en'),
               'credit', s.snap ->> 'media_credit') end,
    'options', (select jsonb_agg(jsonb_build_object('id', ord.id,
                  'label', jsonb_build_object('fr', o.value ->> 'label_fr', 'en', o.value ->> 'label_en')) order by ord.n)
                from unnest(aq.option_order) with ordinality as ord(id, n)
                join jsonb_array_elements(s.snap -> 'options') o on (o.value ->> 'id')::uuid = ord.id),
    'time_limit_ms', aq.time_limit_ms,
    'base_points', aq.base_points,
    'served_at', aq.served_at,
    'deadline_at', aq.deadline_at)
  from public.quiz_attempt_questions aq
  cross join lateral (select public._question_version_snapshot(aq.question_id, aq.question_version) as snap) s
  where aq.attempt_id = p_attempt and aq.position = p_position
$$;

create or replace function public._quiz_correction_json(p_attempt uuid, p_position integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'position', aq.position,
    'is_correct', aq.is_correct,
    'timed_out', aq.timed_out,
    'chosen_option_id', aq.chosen_option_id,
    'correct_option_id', aq.correct_option_id,
    'explanation', jsonb_build_object('fr', s.snap ->> 'explanation_fr', 'en', s.snap ->> 'explanation_en'),
    'fact', jsonb_build_object('fr', s.snap ->> 'fact_fr', 'en', s.snap ->> 'fact_en'),
    'points', aq.points, 'base_points', aq.base_points,
    'speed_bonus', aq.speed_bonus, 'streak_bonus', aq.streak_bonus,
    'response_ms', aq.response_ms, 'time_limit_ms', aq.time_limit_ms,
    'life_lost', aq.life_lost)
  from public.quiz_attempt_questions aq
  cross join lateral (select public._question_version_snapshot(aq.question_id, aq.question_version) as snap) s
  where aq.attempt_id = p_attempt and aq.position = p_position and aq.answered_at is not null
$$;

-- ---------------------------------------------------------------------------
-- Avis des modérateurs (participation à la vérification, sans changer le statut)
-- ---------------------------------------------------------------------------
create table public.question_reviews (
  id          bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id) on delete cascade,
  version     integer not null,
  reviewer_id uuid references auth.users (id) on delete set null,
  verdict     text not null check (verdict in ('approve', 'request_changes', 'comment')),
  comment     text check (public._opt_text_ok(comment, 2000)),
  created_at  timestamptz not null default now(),
  constraint question_reviews_comment_needed check (verdict = 'approve' or comment is not null)
);
create index question_reviews_question_idx on public.question_reviews (question_id, id);
alter table public.question_reviews enable row level security;
revoke all on table public.question_reviews from anon, authenticated;
grant select on public.question_reviews to authenticated;
create policy question_reviews_staff_read on public.question_reviews for select to authenticated
  using ((select public.has_admin_role('moderator')));

-- ---------------------------------------------------------------------------
-- Fonctions du back-office
-- ---------------------------------------------------------------------------
create function public._require_role(p_min public.admin_role) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role(p_min) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;
revoke execute on function public._require_role(public.admin_role) from public, anon, authenticated;

-- Fiche complète d'une question (modérateur et plus).
create function public.admin_get_question(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform public._require_role('moderator');
  select jsonb_build_object(
    'question', to_jsonb(q) - 'created_by' - 'updated_by' - 'reviewed_by' || jsonb_build_object(
      'created_by_email', (select u.email from auth.users u where u.id = q.created_by),
      'updated_by_email', (select u.email from auth.users u where u.id = q.updated_by),
      'reviewed_by_email', (select u.email from auth.users u where u.id = q.reviewed_by)),
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'position', o.position, 'label_fr', o.label_fr,
                           'label_en', o.label_en, 'is_correct', o.is_correct) order by o.position)
                         from public.question_options o where o.question_id = q.id), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source_id', s.source_id, 'locator', s.locator, 'title', c.title,
                           'kind', c.kind, 'url', c.url) order by c.title)
                         from public.question_sources s join public.content_sources c on c.id = s.source_id
                         where s.question_id = q.id), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'version', r.version, 'verdict', r.verdict,
                           'comment', r.comment, 'created_at', r.created_at,
                           'reviewer_email', (select u.email from auth.users u where u.id = r.reviewer_id)) order by r.id desc)
                         from public.question_reviews r where r.question_id = q.id), '[]'::jsonb),
    -- Conséquences d'une correction : parties qui utilisent déjà cette question.
    'usage', jsonb_build_object(
      'attempts', (select count(distinct aq.attempt_id) from public.quiz_attempt_questions aq where aq.question_id = q.id),
      'in_progress', (select count(distinct aq.attempt_id) from public.quiz_attempt_questions aq
                      join public.quiz_attempts a on a.id = aq.attempt_id
                      where aq.question_id = q.id and a.status = 'in_progress')))
  into v_result
  from public.questions q where q.id = p_id;
  if v_result is null then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
  return v_result;
end $$;

-- Recherche paginée (modérateur et plus). Langue : 'complete' (tout en FR et EN),
-- 'missing_fr', 'missing_en' (au moins un texte manquant dans cette langue).
create function public.admin_search_questions(
  p_query text default null, p_category text default null, p_region text default null, p_destination uuid default null,
  p_difficulty text default null, p_format text default null, p_status text default null, p_language text default null,
  p_origin text default null, p_limit integer default 25, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q      text := nullif(lower(btrim(coalesce(p_query, ''))), '');
  v_limit  integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  perform public._require_role('moderator');
  if p_language is not null and p_language not in ('complete', 'missing_fr', 'missing_en') then
    raise exception 'invalid_filter' using errcode = '22023';
  end if;
  with filtered as (
    select q.* from public.questions q
    where (v_q is null or strpos(lower(q.ref), v_q) > 0 or strpos(lower(coalesce(q.prompt_fr, '')), v_q) > 0
                       or strpos(lower(coalesce(q.prompt_en, '')), v_q) > 0)
      and (p_category is null or q.category_key = p_category or q.subcategory_key = p_category)
      and (p_region is null or q.region_code = p_region)
      and (p_destination is null or q.destination_id = p_destination)
      and (p_difficulty is null or q.difficulty = p_difficulty)
      and (p_format is null or q.format = p_format)
      and (p_status is null or q.status = p_status)
      and (p_origin is null or q.origin = p_origin)
      and (p_language is null
           or (p_language = 'complete' and q.prompt_fr is not null and q.prompt_en is not null and q.explanation_fr is not null
               and q.explanation_en is not null and q.fact_fr is not null and q.fact_en is not null)
           or (p_language = 'missing_fr' and (q.prompt_fr is null or q.explanation_fr is null or q.fact_fr is null))
           or (p_language = 'missing_en' and (q.prompt_en is null or q.explanation_en is null or q.fact_en is null)))
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'limit', v_limit,
    'offset', v_offset,
    'items', coalesce((select jsonb_agg(x.item order by x.updated_at desc, x.id) from (
        select f.id, f.updated_at, jsonb_build_object(
          'id', f.id, 'ref', f.ref, 'format', f.format, 'difficulty', f.difficulty, 'category_key', f.category_key,
          'subcategory_key', f.subcategory_key, 'region_code', f.region_code, 'destination_id', f.destination_id,
          'prompt_fr', f.prompt_fr, 'prompt_en', f.prompt_en, 'status', f.status, 'origin', f.origin, 'version', f.version,
          'created_at', f.created_at, 'updated_at', f.updated_at, 'published_at', f.published_at) as item
        from filtered f order by f.updated_at desc, f.id limit v_limit offset v_offset) x), '[]'::jsonb))
  into v_result;
  return v_result;
end $$;

-- Enregistrement atomique (administrateur et plus).
-- p_question : champs de la question, « options » [{position, label_fr, label_en, is_correct}],
-- « sources » [{source_id, locator}]. p_expected_version : version lue avant modification
-- (null pour une création). Une seule nouvelle version est produite.
create function public.admin_save_question(p_question jsonb, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id       uuid := nullif(p_question ->> 'id', '')::uuid;
  v_row      public.questions;
  v_options  jsonb := coalesce(p_question -> 'options', '[]'::jsonb);
  v_sources  jsonb := coalesce(p_question -> 'sources', '[]'::jsonb);
  v_children boolean := false;
  v_opt      jsonb;
  v_pos      integer;
  v_count    integer := jsonb_array_length(coalesce(p_question -> 'options', '[]'::jsonb));
  v_old_src  jsonb;
  v_new_src  jsonb;
begin
  perform public._require_role('admin');
  if jsonb_typeof(v_options) <> 'array' or jsonb_typeof(v_sources) <> 'array' or v_count > 4 then
    raise exception 'question_invalid_options' using errcode = '22023';
  end if;
  -- Positions 1..n sans trou ni doublon.
  if exists (select 1 from jsonb_array_elements(v_options) e
             where (e ->> 'position')::integer is null or (e ->> 'position')::integer not between 1 and v_count)
     or (select count(distinct (e ->> 'position')::integer) from jsonb_array_elements(v_options) e) <> v_count then
    raise exception 'question_invalid_options' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(v_options) e where coalesce((e ->> 'is_correct')::boolean, false)) > 1 then
    raise exception 'question_invalid_options' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.questions (format, difficulty, category_key, subcategory_key, region_code, destination_id, origin,
      prompt_fr, prompt_en, explanation_fr, explanation_en, fact_fr, fact_en, hint_fr, hint_en,
      media_path, media_alt_fr, media_alt_en, media_caption_fr, media_caption_en, media_credit, media_license,
      media_source_id, media_rights_verified, valid_as_of, editor_notes)
    values (p_question ->> 'format', p_question ->> 'difficulty', p_question ->> 'category_key',
      nullif(p_question ->> 'subcategory_key', ''), nullif(p_question ->> 'region_code', ''),
      nullif(p_question ->> 'destination_id', '')::uuid, coalesce(nullif(p_question ->> 'origin', ''), 'human'),
      nullif(btrim(p_question ->> 'prompt_fr'), ''), nullif(btrim(p_question ->> 'prompt_en'), ''),
      nullif(btrim(p_question ->> 'explanation_fr'), ''), nullif(btrim(p_question ->> 'explanation_en'), ''),
      nullif(btrim(p_question ->> 'fact_fr'), ''), nullif(btrim(p_question ->> 'fact_en'), ''),
      nullif(btrim(p_question ->> 'hint_fr'), ''), nullif(btrim(p_question ->> 'hint_en'), ''),
      nullif(p_question ->> 'media_path', ''), nullif(btrim(p_question ->> 'media_alt_fr'), ''),
      nullif(btrim(p_question ->> 'media_alt_en'), ''), nullif(btrim(p_question ->> 'media_caption_fr'), ''),
      nullif(btrim(p_question ->> 'media_caption_en'), ''), nullif(btrim(p_question ->> 'media_credit'), ''),
      nullif(btrim(p_question ->> 'media_license'), ''), nullif(p_question ->> 'media_source_id', '')::uuid,
      coalesce((p_question ->> 'media_rights_verified')::boolean, false), nullif(p_question ->> 'valid_as_of', '')::date,
      nullif(btrim(p_question ->> 'editor_notes'), ''))
    returning * into v_row;
  else
    select * into v_row from public.questions where id = v_id for update;
    if not found then
      raise exception 'question_not_found' using errcode = 'P0002';
    end if;
    if p_expected_version is null or v_row.version <> p_expected_version then
      -- Quelqu'un d'autre a enregistré une version entre-temps : rien n'est écrasé.
      raise exception 'question_version_conflict' using errcode = '40001';
    end if;
  end if;

  perform set_config('jcc.question_bulk_edit', 'on', true);
  -- Propositions : modifiées sur place (identifiants conservés, utiles à l'historique des parties).
  update public.question_options o set is_correct = false
  where o.question_id = v_row.id and o.is_correct and not exists (
    select 1 from jsonb_array_elements(v_options) e
    where (e ->> 'position')::integer = o.position and coalesce((e ->> 'is_correct')::boolean, false));
  if found then v_children := true; end if;
  for v_opt in select e from jsonb_array_elements(v_options) e order by (e ->> 'position')::integer loop
    v_pos := (v_opt ->> 'position')::integer;
    update public.question_options set
      label_fr = nullif(btrim(v_opt ->> 'label_fr'), ''), label_en = nullif(btrim(v_opt ->> 'label_en'), ''),
      is_correct = coalesce((v_opt ->> 'is_correct')::boolean, false)
    where question_id = v_row.id and position = v_pos
      and (label_fr, label_en, is_correct) is distinct from
          (nullif(btrim(v_opt ->> 'label_fr'), ''), nullif(btrim(v_opt ->> 'label_en'), ''), coalesce((v_opt ->> 'is_correct')::boolean, false));
    if found then
      v_children := true;
    elsif not exists (select 1 from public.question_options where question_id = v_row.id and position = v_pos) then
      insert into public.question_options (question_id, position, label_fr, label_en, is_correct)
      values (v_row.id, v_pos, nullif(btrim(v_opt ->> 'label_fr'), ''), nullif(btrim(v_opt ->> 'label_en'), ''),
              coalesce((v_opt ->> 'is_correct')::boolean, false));
      v_children := true;
    end if;
  end loop;
  -- Une proposition déjà présentée dans une partie ne disparaît pas : créer une nouvelle question.
  if exists (select 1 from public.question_options o
             join public.quiz_attempt_questions aq on aq.question_id = o.question_id and o.id = any (aq.option_order)
             where o.question_id = v_row.id and o.position > v_count) then
    raise exception 'question_in_use' using errcode = '23503';
  end if;
  begin
    delete from public.question_options where question_id = v_row.id and position > v_count;
    if found then v_children := true; end if;
  exception when foreign_key_violation then
    -- Une proposition déjà jouée ne disparaît pas : créer une nouvelle question.
    raise exception 'question_in_use' using errcode = '23503';
  end;
  -- Sources : remplacées si l'ensemble (source, référence) a changé.
  select coalesce(jsonb_agg(jsonb_build_object('source_id', source_id, 'locator', locator) order by source_id, locator), '[]'::jsonb)
    into v_old_src from public.question_sources where question_id = v_row.id;
  select coalesce(jsonb_agg(jsonb_build_object('source_id', (e ->> 'source_id')::uuid, 'locator', nullif(btrim(e ->> 'locator'), ''))
                            order by (e ->> 'source_id')::uuid, nullif(btrim(e ->> 'locator'), '')), '[]'::jsonb)
    into v_new_src from jsonb_array_elements(v_sources) e;
  if v_old_src <> v_new_src then
    delete from public.question_sources where question_id = v_row.id;
    insert into public.question_sources (question_id, source_id, locator)
    select v_row.id, (e ->> 'source_id')::uuid, nullif(btrim(e ->> 'locator'), '') from jsonb_array_elements(v_sources) e;
    v_children := true;
  end if;
  perform set_config('jcc.question_bulk_edit', 'off', true);

  if v_id is null then
    -- Instantané de la version 1 complète (propositions et sources comprises).
    -- (le déclencheur a déjà écrit la version 1 sans propositions ni sources : on la complète)
    update public.question_revisions set snapshot = public._question_snapshot_of(v_row.id)
    where question_id = v_row.id and version = 1;
  else
    -- L'origine déclarée à la création est définitive (une question IA ne devient jamais « humaine »).
    if nullif(p_question ->> 'origin', '') is not null and p_question ->> 'origin' <> v_row.origin then
      raise exception 'question_origin_immutable' using errcode = '42501';
    end if;
    -- Une seule nouvelle version : le déclencheur l'incrémente si le contenu ou les propositions ont changé.
    update public.questions set
      format = p_question ->> 'format', difficulty = p_question ->> 'difficulty', category_key = p_question ->> 'category_key',
      subcategory_key = nullif(p_question ->> 'subcategory_key', ''), region_code = nullif(p_question ->> 'region_code', ''),
      destination_id = nullif(p_question ->> 'destination_id', '')::uuid,
      prompt_fr = nullif(btrim(p_question ->> 'prompt_fr'), ''), prompt_en = nullif(btrim(p_question ->> 'prompt_en'), ''),
      explanation_fr = nullif(btrim(p_question ->> 'explanation_fr'), ''), explanation_en = nullif(btrim(p_question ->> 'explanation_en'), ''),
      fact_fr = nullif(btrim(p_question ->> 'fact_fr'), ''), fact_en = nullif(btrim(p_question ->> 'fact_en'), ''),
      hint_fr = nullif(btrim(p_question ->> 'hint_fr'), ''), hint_en = nullif(btrim(p_question ->> 'hint_en'), ''),
      media_path = nullif(p_question ->> 'media_path', ''),
      media_alt_fr = nullif(btrim(p_question ->> 'media_alt_fr'), ''), media_alt_en = nullif(btrim(p_question ->> 'media_alt_en'), ''),
      media_caption_fr = nullif(btrim(p_question ->> 'media_caption_fr'), ''), media_caption_en = nullif(btrim(p_question ->> 'media_caption_en'), ''),
      media_credit = nullif(btrim(p_question ->> 'media_credit'), ''), media_license = nullif(btrim(p_question ->> 'media_license'), ''),
      media_source_id = nullif(p_question ->> 'media_source_id', '')::uuid,
      media_rights_verified = coalesce((p_question ->> 'media_rights_verified')::boolean, false),
      valid_as_of = nullif(p_question ->> 'valid_as_of', '')::date,
      editor_notes = nullif(btrim(p_question ->> 'editor_notes'), ''),
      version = case when v_children then version + 1 else version end
    where id = v_row.id;
  end if;
  return public.admin_get_question(v_row.id);
end $$;

-- Changement de statut (administrateur et plus), avec contrôle de version.
create function public.admin_set_question_status(p_id uuid, p_status text, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.questions;
begin
  perform public._require_role('admin');
  select * into v_row from public.questions where id = p_id for update;
  if not found then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
  if p_expected_version is null or v_row.version <> p_expected_version then
    raise exception 'question_version_conflict' using errcode = '40001';
  end if;
  update public.questions set status = p_status where id = p_id;
  return public.admin_get_question(p_id);
end $$;

-- Suppression : uniquement un brouillon jamais joué ; sinon, archiver.
create function public.admin_delete_draft_question(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.questions;
begin
  perform public._require_role('admin');
  select * into v_row from public.questions where id = p_id for update;
  if not found then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'draft' or exists (select 1 from public.quiz_attempt_questions where question_id = p_id) then
    raise exception 'question_not_deletable' using errcode = '42501';
  end if;
  delete from public.questions where id = p_id;
end $$;

-- Historique (modérateur et plus) : chaque version et changement de statut, avec l'auteur.
create function public.admin_question_history(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'version', r.version, 'status', r.status, 'changed_at', r.changed_at,
      'changed_by_email', (select u.email from auth.users u where u.id = r.changed_by),
      'snapshot', r.snapshot - 'created_by' - 'updated_by' - 'reviewed_by') order by r.id desc)
    from public.question_revisions r where r.question_id = p_id), '[]'::jsonb);
end $$;

-- Avis de vérification (modérateur et plus) : n'agit pas sur le statut ; journalisé.
create function public.admin_add_question_review(p_id uuid, p_verdict text, p_comment text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.questions;
begin
  perform public._require_role('moderator');
  select * into v_row from public.questions where id = p_id;
  if not found then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
  insert into public.question_reviews (question_id, version, reviewer_id, verdict, comment)
  values (p_id, v_row.version, auth.uid(), p_verdict, nullif(btrim(p_comment), ''));
  perform public._audit('question.review', 'questions', p_id::text, jsonb_build_object('verdict', p_verdict, 'version', v_row.version));
  return public.admin_get_question(p_id);
end $$;

revoke execute on function public.admin_get_question(uuid) from public, anon;
revoke execute on function public.admin_search_questions(text, text, text, uuid, text, text, text, text, text, integer, integer) from public, anon;
revoke execute on function public.admin_save_question(jsonb, integer) from public, anon;
revoke execute on function public.admin_set_question_status(uuid, text, integer) from public, anon;
revoke execute on function public.admin_delete_draft_question(uuid) from public, anon;
revoke execute on function public.admin_question_history(uuid) from public, anon;
revoke execute on function public.admin_add_question_review(uuid, text, text) from public, anon;
grant execute on function public.admin_get_question(uuid) to authenticated;
grant execute on function public.admin_search_questions(text, text, text, uuid, text, text, text, text, text, integer, integer) to authenticated;
grant execute on function public.admin_save_question(jsonb, integer) to authenticated;
grant execute on function public.admin_set_question_status(uuid, text, integer) to authenticated;
grant execute on function public.admin_delete_draft_question(uuid) to authenticated;
grant execute on function public.admin_question_history(uuid) to authenticated;
grant execute on function public.admin_add_question_review(uuid, text, text) to authenticated;
