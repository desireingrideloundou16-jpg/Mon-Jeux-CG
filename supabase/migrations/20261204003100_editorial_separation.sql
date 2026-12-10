-- =============================================================================
-- 0031 — Séparation des responsabilités éditoriales (cycle 1, lot 01)
--
-- Additive : aucune colonne, table ni protection existante n'est supprimée ; aucune donnée
-- existante n'est réécrite (pas de rattachement rétroactif d'auteur, origine inchangée).
--
--   * questions.author_id / author_declared_at : AUTEUR RÉEL, distinct de l'importateur
--     (questions.created_by et content_batches.created_by restent l'importateur).
--       - écriture directe d'un client : auteur = auth.uid(), toute autre valeur refusée ;
--       - fonctions serveur (admin_save_question) : auth.uid() par défaut ;
--       - import d'un lot « human » : auteur déclaré (authorEmail), membre actif du back-office,
--         enregistré dès la création ;
--       - question « ai_generated » : aucun auteur humain ;
--       - jamais modifiable par un client ensuite.
--   * question_reviews.kind : avis OBLIGATOIRES « factual » (vérification factuelle et
--     documentaire) et « bilingual » (relecture bilingue), enregistrés séparément, sur une
--     version précise, par admin_add_editorial_review ; jamais par l'auteur ; non modifiables.
--     Les avis libres existants (kind nul) ne comptent jamais pour la validation.
--   * Passage à « validated », quel que soit le chemin (fonction, lot, écriture directe) :
--     déclencheur exécuté après questions_rules, qui exige origine humaine, auteur identifié,
--     validateur administrateur actif distinct de l'auteur, avis factuel ET bilingue favorables
--     sur la version courante par une autre personne que l'auteur, aucune demande de
--     correction sur cette version.
--   * Le validateur final est distinct de l'auteur ET des personnes ayant produit les avis
--     obligatoires de la version courante (vérificateur et relecteur bilingue peuvent être la
--     même personne).
--   * Import : la question est créée directement avec son auteur réel (_question_save), la
--     révision 1 est exacte ; l'historique distingue auteur, créateur/importateur et modificateur.
--   * Publication refusée si la même écriture modifie le contenu (version non contrôlée).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Auteur réel
-- ---------------------------------------------------------------------------
alter table public.questions
  add column author_id uuid references auth.users (id) on delete set null,
  add column author_declared_at timestamptz;
create index questions_author_idx on public.questions (author_id) where author_id is not null;

-- Fonction SANS « security definer » : current_user distingue un client (authenticated, anon)
-- d'une fonction serveur ou du propriétaire de la base.
create function public._question_author_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_client boolean := current_user in ('authenticated', 'anon');
begin
  if tg_op = 'INSERT' then
    if new.origin = 'ai_generated' then
      -- Contenu IA : aucun auteur humain.
      new.author_id := null;
      new.author_declared_at := null;
      return new;
    end if;
    if v_client then
      if new.author_id is not null and new.author_id is distinct from auth.uid() then
        raise exception 'question_author_forged' using errcode = '42501';
      end if;
      new.author_id := auth.uid();
    else
      new.author_id := coalesce(new.author_id, auth.uid());
    end if;
    new.author_declared_at := case when new.author_id is not null then now() end;
    return new;
  end if;

  if (new.author_id, new.author_declared_at) is distinct from (old.author_id, old.author_declared_at) then
    if v_client then
      raise exception 'question_author_immutable' using errcode = '42501';
    end if;
    -- Fonctions serveur : l'auteur se déclare à la création (_question_save) ; ensuite, seule
    -- la suppression du compte (clé étrangère « on delete set null ») peut l'effacer.
    if new.author_id is not null or new.author_declared_at is distinct from old.author_declared_at then
      raise exception 'question_author_immutable' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public._question_author_guard() from public, anon, authenticated;
create trigger questions_author_guard before insert or update on public.questions
  for each row execute function public._question_author_guard();

-- ---------------------------------------------------------------------------
-- 2. Avis obligatoires
-- ---------------------------------------------------------------------------
alter table public.question_reviews
  add column kind text check (kind in ('factual', 'bilingual')),
  add constraint question_reviews_kind_decision check (kind is null or verdict in ('approve', 'request_changes'));
create index question_reviews_editorial_idx on public.question_reviews (question_id, version, kind) where kind is not null;

-- Avis non modifiables (seule exception : effacement du relecteur quand son compte est supprimé).
create function public._question_reviews_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.reviewer_id is null and old.reviewer_id is not null
     and (new.id, new.question_id, new.version, new.verdict, new.comment, new.kind, new.created_at)
         is not distinct from (old.id, old.question_id, old.version, old.verdict, old.comment, old.kind, old.created_at) then
    return new;
  end if;
  raise exception 'question_review_immutable' using errcode = '42501';
end $$;
revoke execute on function public._question_reviews_immutable() from public, anon, authenticated;
create trigger question_reviews_immutable before update on public.question_reviews
  for each row execute function public._question_reviews_immutable();

-- État d'un contrôle obligatoire sur la version courante : approved, changes_requested ou missing.
create function public._question_review_state(q public.questions, p_kind text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.question_reviews r
                 where r.question_id = q.id and r.version = q.version and r.kind = p_kind and r.verdict = 'request_changes')
      then 'changes_requested'
    when exists (select 1 from public.question_reviews r
                 where r.question_id = q.id and r.version = q.version and r.kind = p_kind and r.verdict = 'approve'
                   and r.reviewer_id is not null and r.reviewer_id is distinct from q.author_id)
      then 'approved'
    else 'missing' end
$$;
revoke execute on function public._question_review_state(public.questions, text) from public, anon, authenticated;

-- Motifs qui empêchent p_validator de valider q (vide = validation possible). Ordre = priorité
-- du code d'erreur renvoyé. Source unique : déclencheur ET affichage du back-office.
create function public._question_validation_blockers(q public.questions, p_validator uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when q.origin <> 'human' then 'question_ai_not_allowed' end,
    case when q.author_id is null then 'question_author_missing' end,
    case when p_validator is null or not exists (
           select 1 from public.admin_members m
           where m.user_id = p_validator and m.status = 'active' and m.role >= 'admin'::public.admin_role)
      then 'question_validator_not_allowed' end,
    case when p_validator is not null and p_validator = q.author_id then 'question_self_validation_forbidden' end,
    -- Le validateur final n'a produit aucun avis obligatoire sur la version courante.
    case when p_validator is not null and exists (
           select 1 from public.question_reviews r
           where r.question_id = q.id and r.version = q.version and r.kind is not null and r.reviewer_id = p_validator)
      then 'question_validator_is_reviewer' end,
    case public._question_review_state(q, 'factual')
      when 'changes_requested' then 'question_factual_changes_requested'
      when 'missing' then 'question_factual_review_missing' end,
    case public._question_review_state(q, 'bilingual')
      when 'changes_requested' then 'question_bilingual_changes_requested'
      when 'missing' then 'question_bilingual_review_missing' end
  ], null)
$$;
revoke execute on function public._question_validation_blockers(public.questions, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Validation finale et publication (tous les chemins passent par ce déclencheur)
-- ---------------------------------------------------------------------------
-- Nom choisi pour s'exécuter APRÈS questions_rules (ordre alphabétique des déclencheurs) :
-- version et statut sont alors définitifs, contrôles de complétude déjà passés.
create function public._questions_editorial_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_blockers text[];
begin
  if new.status = 'validated' and old.status is distinct from 'validated' then
    v_blockers := public._question_validation_blockers(new, auth.uid());
    if cardinality(v_blockers) > 0 then
      raise exception '%', v_blockers[1] using errcode =
        case when v_blockers[1] in ('question_validator_not_allowed', 'question_self_validation_forbidden', 'question_validator_is_reviewer')
             then '42501' else '23514' end;
    end if;
  elsif new.status = 'published' and old.status is distinct from 'published' and new.version is distinct from old.version then
    -- Le contenu change dans la même écriture que la publication : cette version n'a pas été contrôlée.
    raise exception 'question_changed_needs_review' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public._questions_editorial_rules() from public, anon, authenticated;
create trigger questions_rules_editorial before update on public.questions
  for each row execute function public._questions_editorial_rules();

-- ---------------------------------------------------------------------------
-- 4. Avis obligatoire (modérateur et plus ; jamais l'auteur ; version exacte)
-- ---------------------------------------------------------------------------
create function public.admin_add_editorial_review(p_id uuid, p_version integer, p_kind text, p_decision text, p_comment text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row     public.questions;
  v_verdict text;
begin
  perform public._require_role('moderator');
  if p_kind is null or p_kind not in ('factual', 'bilingual') then
    raise exception 'review_invalid_kind' using errcode = '22023';
  end if;
  v_verdict := case p_decision when 'approved' then 'approve' when 'changes_requested' then 'request_changes' end;
  if v_verdict is null then
    raise exception 'review_invalid_decision' using errcode = '22023';
  end if;
  -- Verrou : aucune modification ni validation ne peut s'intercaler.
  select * into v_row from public.questions where id = p_id for update;
  if not found then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
  if p_version is null or v_row.version <> p_version then
    raise exception 'question_version_conflict' using errcode = '40001';
  end if;
  if v_row.origin <> 'human' then
    raise exception 'question_ai_not_allowed' using errcode = '23514';
  end if;
  if v_row.status <> 'in_review' then
    raise exception 'review_question_not_in_review' using errcode = '22023';
  end if;
  if v_row.author_id is null then
    raise exception 'question_author_missing' using errcode = '23514';
  end if;
  if v_row.author_id = auth.uid() then
    raise exception 'review_by_author_forbidden' using errcode = '42501';
  end if;
  if v_verdict = 'request_changes' and nullif(btrim(p_comment), '') is null then
    raise exception 'question_reviews_comment_needed' using errcode = '23514';
  end if;
  insert into public.question_reviews (question_id, version, reviewer_id, verdict, comment, kind)
  values (p_id, v_row.version, auth.uid(), v_verdict, nullif(btrim(p_comment), ''), p_kind);
  perform public._audit('question.editorial_review', 'questions', p_id::text,
    jsonb_build_object('kind', p_kind, 'decision', p_decision, 'version', v_row.version));
  return public.admin_get_question(p_id);
end $$;
revoke execute on function public.admin_add_editorial_review(uuid, integer, text, text, text) from public, anon;
grant execute on function public.admin_add_editorial_review(uuid, integer, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Fiche d'une question : auteur réel, type des avis, état éditorial (version courante)
-- ---------------------------------------------------------------------------
create or replace function public.admin_get_question(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform public._require_role('moderator');
  select jsonb_build_object(
    'question', to_jsonb(q) - 'created_by' - 'updated_by' - 'reviewed_by' - 'author_id' || jsonb_build_object(
      'created_by_email', (select u.email from auth.users u where u.id = q.created_by),
      'updated_by_email', (select u.email from auth.users u where u.id = q.updated_by),
      'reviewed_by_email', (select u.email from auth.users u where u.id = q.reviewed_by),
      'author_email', (select u.email from auth.users u where u.id = q.author_id)),
    -- Contrôles obligatoires de la VERSION COURANTE et motifs de refus pour la personne connectée.
    'editorial', jsonb_build_object(
      'version', q.version,
      'factual', public._question_review_state(q, 'factual'),
      'bilingual', public._question_review_state(q, 'bilingual'),
      'blockers', to_jsonb(public._question_validation_blockers(q, auth.uid()))),
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'position', o.position, 'label_fr', o.label_fr,
                           'label_en', o.label_en, 'is_correct', o.is_correct) order by o.position)
                         from public.question_options o where o.question_id = q.id), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source_id', s.source_id, 'locator', s.locator, 'title', c.title,
                           'kind', c.kind, 'url', c.url) order by c.title)
                         from public.question_sources s join public.content_sources c on c.id = s.source_id
                         where s.question_id = q.id), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'version', r.version, 'verdict', r.verdict, 'kind', r.kind,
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

-- ---------------------------------------------------------------------------
-- 5 bis. Enregistrement : version interne avec auteur déclaré (import), sans changer l'API
-- ---------------------------------------------------------------------------
-- _question_save : corps de admin_save_question (0008), plus p_author. p_author nul : l'auteur
-- est la personne connectée (déclencheur questions_author_guard). Réservée aux fonctions serveur :
-- seul admin_import_questions passe un auteur, après avoir vérifié qu'il est membre actif. La
-- question est ainsi CRÉÉE avec son auteur réel : la révision 1 est exacte dès l'origine.
create function public._question_save(p_question jsonb, p_expected_version integer, p_author uuid) returns jsonb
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
  if p_author is not null and v_id is not null then
    -- L'auteur ne se déclare qu'à la création.
    raise exception 'question_author_immutable' using errcode = '42501';
  end if;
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
      media_source_id, media_rights_verified, valid_as_of, editor_notes, author_id)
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
      nullif(btrim(p_question ->> 'editor_notes'), ''), p_author)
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
revoke execute on function public._question_save(jsonb, integer, uuid) from public, anon, authenticated;

create or replace function public.admin_save_question(p_question jsonb, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_role('admin');
  -- Jamais d'auteur fourni par le client : la personne connectée est l'auteur d'une création.
  return public._question_save(p_question, p_expected_version, null);
end $$;

-- Historique : auteur réel, créateur (importateur pour un lot) et auteur de chaque changement,
-- distingués explicitement (les identifiants internes restent masqués).
create or replace function public.admin_question_history(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', r.id, 'version', r.version, 'status', r.status, 'changed_at', r.changed_at,
      'changed_by_email', (select u.email from auth.users u where u.id = r.changed_by),
      'author_email', (select u.email from auth.users u where u.id = (r.snapshot ->> 'author_id')::uuid),
      'created_by_email', (select u.email from auth.users u where u.id = (r.snapshot ->> 'created_by')::uuid),
      'snapshot', r.snapshot - 'created_by' - 'updated_by' - 'reviewed_by' - 'author_id') order by r.id desc)
    from public.question_revisions r where r.question_id = p_id), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Import (repris de 0022) : auteur réel déclaré pour un lot « human »
-- ---------------------------------------------------------------------------
-- p_batch : { key, titleFr, titleEn, origin, authorEmail, region, destination, category, difficulty, notes,
--             sources: { clé: { kind, title, author, publisher, url, publishedOn, accessedOn, notes } } }
-- p_items : [ { key, format, difficulty, category, subcategory, region, destination, promptFr, promptEn,
--               options: [{ fr, en, correct }], explanationFr, explanationEn, factFr, factEn, hintFr, hintEn,
--               sources: [clé | { key, locator }], evidence, reviewNote, validAsOf } ]
-- authorEmail : obligatoire pour un lot « human » (membre actif du back-office, auteur réel de
-- toutes les questions du lot) ; interdit pour un lot « ai_generated ». L'importateur reste
-- conservé à part (questions.created_by, content_batches.created_by).
-- Les questions sont créées en BROUILLON avec l'origine déclarée du lot. Doublons exacts (texte
-- normalisé) et clés déjà prises : refusés. Questions proches (similarité ≥ 0,6) : signalées.
create or replace function public.admin_import_questions(p_batch jsonb, p_items jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sources  jsonb := coalesce(p_batch -> 'sources', '{}');
  v_items    jsonb := '[]';
  v_item     jsonb;
  v_errors   text[];
  v_warn     text[];
  v_similar  jsonb;
  v_words    text[];
  v_norm     text;
  v_blocking integer := 0;
  v_batch    uuid;
  v_q        jsonb;
  v_qid      uuid;
  v_src      jsonb;
  v_src_ids  jsonb;
  v_opts     jsonb;
  v_k        text;
  v_dest     uuid;
  v_i        integer := 0;
  v_author   uuid;
begin
  perform public._require_role('admin');
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 500 then
    raise exception 'import_invalid_items' using errcode = '22023';
  end if;
  if coalesce(p_batch ->> 'key', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_batch ->> 'key') not between 3 and 80
     or coalesce(btrim(p_batch ->> 'titleFr'), '') = '' then
    raise exception 'import_invalid_batch' using errcode = '22023';
  end if;
  -- Origine obligatoirement déclarée : aucune valeur par défaut, et jamais modifiable ensuite.
  if (p_batch ->> 'origin') is null or (p_batch ->> 'origin') not in ('human', 'ai_generated') then
    raise exception 'import_origin_required' using errcode = '22023';
  end if;
  -- Auteur réel : déclaré explicitement, membre actif du back-office.
  if p_batch ->> 'origin' = 'human' then
    if coalesce(btrim(p_batch ->> 'authorEmail'), '') = '' then
      raise exception 'import_author_required' using errcode = '22023';
    end if;
    select u.id into v_author
    from auth.users u join public.admin_members m on m.user_id = u.id and m.status = 'active'
    where lower(u.email) = lower(btrim(p_batch ->> 'authorEmail'));
    if v_author is null then
      raise exception 'import_author_invalid' using errcode = '22023';
    end if;
  elsif coalesce(btrim(p_batch ->> 'authorEmail'), '') <> '' then
    -- Un lot d'origine IA n'a pas d'auteur humain.
    raise exception 'import_author_invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(v_sources) <> 'object' then
    raise exception 'import_invalid_batch' using errcode = '22023';
  end if;

  for v_item in select e from jsonb_array_elements(p_items) e loop
    v_i := v_i + 1;
    -- Valeurs du lot par défaut (région, destination, catégorie, difficulté).
    v_item := jsonb_strip_nulls(jsonb_build_object('region', p_batch ->> 'region', 'destination', p_batch ->> 'destination',
                'category', p_batch ->> 'category', 'difficulty', p_batch ->> 'difficulty')) || v_item;
    v_errors := public._content_item_errors(v_item, v_sources);
    v_warn := public._content_item_warnings(v_item);
    if exists (select 1 from public.questions q where q.content_key = v_item ->> 'key') then
      v_errors := array_append(v_errors, 'key_exists'::text);
    end if;
    if (select count(*) from jsonb_array_elements(p_items) e where e ->> 'key' = v_item ->> 'key') > 1 then
      v_errors := array_append(v_errors, 'key_duplicated_in_batch'::text);
    end if;
    v_norm := public._content_norm(v_item ->> 'promptFr');
    if v_norm <> '' and exists (select 1 from public.questions q where q.status <> 'archived' and public._content_norm(q.prompt_fr) = v_norm) then
      v_errors := array_append(v_errors, 'duplicate_exact'::text);
    end if;
    if v_norm <> '' and (select count(*) from jsonb_array_elements(p_items) e where public._content_norm(e ->> 'promptFr') = v_norm) > 1 then
      v_errors := array_append(v_errors, 'duplicate_in_batch'::text);
    end if;
    v_words := public._content_words(v_item ->> 'promptFr');
    select coalesce(jsonb_agg(x order by x ->> 'score' desc), '[]') into v_similar from (
      select jsonb_build_object('id', q.id, 'key', q.content_key, 'prompt', q.prompt_fr, 'status', q.status,
                                'score', public._content_similarity(v_words, public._content_words(q.prompt_fr))) x
      from public.questions q
      where q.status <> 'archived' and public._content_norm(q.prompt_fr) <> v_norm
        and public._content_similarity(v_words, public._content_words(q.prompt_fr)) >= 0.6
      union all
      select jsonb_build_object('id', null, 'key', e ->> 'key', 'prompt', e ->> 'promptFr', 'status', 'batch',
                                'score', public._content_similarity(v_words, public._content_words(e ->> 'promptFr')))
      from jsonb_array_elements(p_items) e
      where e ->> 'key' is distinct from v_item ->> 'key' and public._content_norm(e ->> 'promptFr') <> v_norm
        and public._content_similarity(v_words, public._content_words(e ->> 'promptFr')) >= 0.6
      limit 5) s;
    if jsonb_array_length(v_similar) > 0 then v_warn := array_append(v_warn, 'similar'::text); end if;
    v_errors := (select coalesce(array_agg(distinct e order by e), '{}') from unnest(v_errors) e);
    if cardinality(v_errors) > 0 then v_blocking := v_blocking + 1; end if;
    v_items := v_items || jsonb_build_object('index', v_i, 'key', v_item ->> 'key', 'prompt_fr', v_item ->> 'promptFr',
      'category', v_item ->> 'category', 'difficulty', v_item ->> 'difficulty', 'format', v_item ->> 'format',
      'errors', to_jsonb(v_errors), 'warnings', to_jsonb(v_warn), 'similar', v_similar);
  end loop;

  if exists (select 1 from public.content_batches b where b.key = p_batch ->> 'key') then
    v_blocking := v_blocking + 1;
  end if;

  if p_dry_run or v_blocking > 0 then
    return jsonb_build_object('dry_run', p_dry_run, 'ok', v_blocking = 0, 'imported', 0,
      'batch_exists', exists (select 1 from public.content_batches b where b.key = p_batch ->> 'key'),
      'origin', p_batch ->> 'origin', 'total', jsonb_array_length(p_items), 'blocking', v_blocking,
      'warnings', (select count(*) from jsonb_array_elements(v_items) e where jsonb_array_length(e -> 'warnings') > 0),
      'items', v_items);
  end if;

  -- Écriture : sources (réutilisées par adresse), lot, questions en brouillon.
  v_src_ids := '{}';
  for v_k, v_src in select key, value from jsonb_each(v_sources) loop
    select id into v_qid from public.content_sources where url = v_src ->> 'url' order by created_at, id limit 1;
    if v_qid is null then
      insert into public.content_sources (kind, title, author, publisher, url, published_on, accessed_on, notes)
      values (coalesce(nullif(v_src ->> 'kind', ''), 'website'), btrim(v_src ->> 'title'), nullif(btrim(v_src ->> 'author'), ''),
              nullif(btrim(v_src ->> 'publisher'), ''), v_src ->> 'url', nullif(btrim(v_src ->> 'publishedOn'), ''),
              nullif(v_src ->> 'accessedOn', '')::date, nullif(btrim(v_src ->> 'notes'), ''))
      returning id into v_qid;
    end if;
    v_src_ids := v_src_ids || jsonb_build_object(v_k, v_qid);
    v_qid := null;
  end loop;

  select id into v_dest from public.destinations where slug = nullif(p_batch ->> 'destination', '');
  insert into public.content_batches (key, title_fr, title_en, origin, region_code, destination_id, category_key, difficulty, notes, created_by)
  values (p_batch ->> 'key', btrim(p_batch ->> 'titleFr'), nullif(btrim(p_batch ->> 'titleEn'), ''), p_batch ->> 'origin',
          nullif(p_batch ->> 'region', ''), v_dest, nullif(p_batch ->> 'category', ''), nullif(p_batch ->> 'difficulty', ''),
          nullif(btrim(p_batch ->> 'notes'), ''), auth.uid())
  returning id into v_batch;

  for v_item in select e from jsonb_array_elements(p_items) e loop
    v_item := jsonb_strip_nulls(jsonb_build_object('region', p_batch ->> 'region', 'destination', p_batch ->> 'destination',
                'category', p_batch ->> 'category', 'difficulty', p_batch ->> 'difficulty')) || v_item;
    select coalesce(jsonb_agg(jsonb_build_object('position', o.n, 'label_fr', o.v ->> 'fr', 'label_en', o.v ->> 'en',
                                                 'is_correct', coalesce((o.v ->> 'correct')::boolean, false)) order by o.n), '[]')
      into v_opts from jsonb_array_elements(v_item -> 'options') with ordinality o(v, n);
    v_q := jsonb_build_object(
      'format', v_item ->> 'format', 'difficulty', v_item ->> 'difficulty', 'category_key', v_item ->> 'category',
      'subcategory_key', v_item ->> 'subcategory', 'region_code', v_item ->> 'region',
      'destination_id', (select id from public.destinations where slug = v_item ->> 'destination'),
      'origin', p_batch ->> 'origin',
      'prompt_fr', v_item ->> 'promptFr', 'prompt_en', v_item ->> 'promptEn',
      'explanation_fr', v_item ->> 'explanationFr', 'explanation_en', v_item ->> 'explanationEn',
      'fact_fr', v_item ->> 'factFr', 'fact_en', v_item ->> 'factEn', 'hint_fr', v_item ->> 'hintFr', 'hint_en', v_item ->> 'hintEn',
      'valid_as_of', v_item ->> 'validAsOf',
      'editor_notes', left(format('[%s] Preuve : %s%s', v_item ->> 'key', v_item ->> 'evidence',
                                  coalesce(' — À vérifier : ' || nullif(v_item ->> 'reviewNote', ''), '')), 2000),
      'options', v_opts,
      'sources', (select coalesce(jsonb_agg(distinct jsonb_build_object(
                    'source_id', v_src_ids ->> (case jsonb_typeof(s) when 'string' then s #>> '{}' else s ->> 'key' end),
                    'locator', case jsonb_typeof(s) when 'object' then left(s ->> 'locator', 200) end)), '[]')
                  from jsonb_array_elements(v_item -> 'sources') s));
    -- Créée directement avec l'auteur réel (lot « human ») ; IA : aucun auteur.
    v_qid := (public._question_save(v_q, null, v_author) #>> '{question,id}')::uuid;
    -- Identifiant stable et lot : colonnes hors contenu (pas de nouvelle version).
    -- Identifiant stable et lot : colonnes hors contenu (pas de nouvelle version).
    update public.questions set content_key = v_item ->> 'key', batch_id = v_batch where id = v_qid;
  end loop;

  return jsonb_build_object('dry_run', false, 'ok', true, 'imported', jsonb_array_length(p_items), 'batch_id', v_batch,
    'origin', p_batch ->> 'origin', 'total', jsonb_array_length(p_items), 'blocking', 0,
    'warnings', (select count(*) from jsonb_array_elements(v_items) e where jsonb_array_length(e -> 'warnings') > 0),
    'items', v_items);
end $$;

