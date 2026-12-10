-- =============================================================================
-- Publication de questions rédigées par IA après contrôle humain (décision du 10/12/2026,
-- docs/decisions/2026-12-10-proposition-regle-ia.md, option B adoptée par le porteur du projet).
--
-- Ce qui ne change pas :
--   * l'origine reste déclarée à la création et définitive (« ai_generated » ne devient jamais
--     « human ») ; une question IA n'a pas d'auteur humain ;
--   * circuit : brouillon → en vérification → validée → publiée ;
--   * avis OBLIGATOIRES factuel et bilingue favorables sur la version courante, par des humains
--     membres du back-office ; validation par un administrateur actif ;
--   * une question « human » garde exactement les règles de 0031 (validateur distinct de l'auteur
--     et des auteurs des avis obligatoires).
--
-- Ce qui change :
--   * une question « ai_generated » peut recevoir des avis obligatoires, être validée et publiée ;
--   * MODE SOLO (bêta fermée seulement, réglage editorial_rules.ai_solo_mode) : pour une question
--     « ai_generated », le validateur PEUT être l'auteur des avis obligatoires, à condition que son
--     dernier avis sur la version courante date d'au moins solo_min_delay_hours (24 h) ;
--     la question est alors marquée (solo_validated_at) jusqu'à la confirmation d'un second
--     administrateur, distinct du validateur et des auteurs des avis (question_solo_confirmations) ;
--   * une suggestion de correction d'un joueur sur une question publiée marquée « solo » et non
--     confirmée la retire du jeu (retour en vérification) ;
--   * fin du mode solo (admin_set_ai_solo_mode(false), super-administrateur) : les questions
--     validées ou publiées en solo et non confirmées repassent en vérification.
-- Aucune question existante n'est modifiée par cette migration.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Réglage et marquage
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('editorial_rules', '{"ai_solo_mode": true, "solo_min_delay_hours": 24}',
   'Mode solo de la bêta fermée (décision du 10/12/2026) : une même personne peut vérifier et valider une '
   'question rédigée par IA, après un délai minimal. À désactiver (admin_set_ai_solo_mode) avant toute ouverture publique.');

create function public._editorial_solo_mode() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> 'ai_solo_mode')::boolean from public.app_settings where key = 'editorial_rules'), false)
$$;
revoke execute on function public._editorial_solo_mode() from public, anon, authenticated;

create function public._editorial_solo_delay() returns interval
language sql stable security definer set search_path = '' as $$
  select make_interval(hours => greatest(coalesce(
    (select (value ->> 'solo_min_delay_hours')::integer from public.app_settings where key = 'editorial_rules'), 24), 0))
$$;
revoke execute on function public._editorial_solo_delay() from public, anon, authenticated;

alter table public.questions add column solo_validated_at timestamptz;

-- Seconde relecture d'une question validée en solo (une par version).
create table public.question_solo_confirmations (
  question_id  uuid not null references public.questions (id) on delete cascade,
  version      integer not null,
  confirmed_by uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (question_id, version)
);
alter table public.question_solo_confirmations enable row level security;
revoke all on table public.question_solo_confirmations from anon, authenticated;

-- Validée ou publiée en solo, sans seconde relecture de la version courante.
create function public._question_solo_pending(q public.questions) returns boolean
language sql stable security definer set search_path = '' as $$
  select q.status in ('validated', 'published') and q.solo_validated_at is not null
     and not exists (select 1 from public.question_solo_confirmations c where c.question_id = q.id and c.version = q.version)
$$;
revoke execute on function public._question_solo_pending(public.questions) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Conditions de publication : le refus de l'origine IA est retiré, le reste est inchangé (0008)
-- ---------------------------------------------------------------------------
create or replace function public._question_publishable(q public.questions) returns void
language plpgsql set search_path = '' as $$
declare
  v_count   integer;
  v_correct integer;
  v_labels  boolean;
begin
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

-- ---------------------------------------------------------------------------
-- 3. Motifs de refus de validation (source unique : déclencheur ET back-office)
-- ---------------------------------------------------------------------------
create or replace function public._question_validation_blockers(q public.questions, p_validator uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  with ctx as (
    select
      p_validator is not null and exists (
        select 1 from public.question_reviews r
        where r.question_id = q.id and r.version = q.version and r.kind is not null and r.reviewer_id = p_validator) as is_reviewer,
      q.origin = 'ai_generated' and public._editorial_solo_mode() as solo_allowed,
      (select max(r.created_at) from public.question_reviews r
        where r.question_id = q.id and r.version = q.version and r.kind is not null and r.reviewer_id = p_validator) as last_review_at
  )
  select array_remove(array[
    -- Une question humaine doit avoir son auteur ; une question IA n'en a jamais.
    case when q.origin = 'human' and q.author_id is null then 'question_author_missing' end,
    case when p_validator is null or not exists (
           select 1 from public.admin_members m
           where m.user_id = p_validator and m.status = 'active' and m.role >= 'admin'::public.admin_role)
      then 'question_validator_not_allowed' end,
    case when p_validator is not null and p_validator = q.author_id then 'question_self_validation_forbidden' end,
    -- Hors mode solo : le validateur n'a produit aucun avis obligatoire sur la version courante.
    case when ctx.is_reviewer and not ctx.solo_allowed then 'question_validator_is_reviewer' end,
    -- Mode solo : relecture à froid, délai minimal depuis son dernier avis sur cette version.
    case when ctx.is_reviewer and ctx.solo_allowed and ctx.last_review_at > now() - public._editorial_solo_delay()
      then 'question_solo_delay_not_elapsed' end,
    case public._question_review_state(q, 'factual')
      when 'changes_requested' then 'question_factual_changes_requested'
      when 'missing' then 'question_factual_review_missing' end,
    case public._question_review_state(q, 'bilingual')
      when 'changes_requested' then 'question_bilingual_changes_requested'
      when 'missing' then 'question_bilingual_review_missing' end
  ], null)
  from ctx
$$;

-- ---------------------------------------------------------------------------
-- 4. Validation finale : marquage « solo », jamais modifiable directement
-- ---------------------------------------------------------------------------
create or replace function public._questions_editorial_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_blockers text[];
begin
  if new.status = 'validated' and old.status is distinct from 'validated' then
    v_blockers := public._question_validation_blockers(new, auth.uid());
    if cardinality(v_blockers) > 0 then
      raise exception '%', v_blockers[1] using errcode =
        case when v_blockers[1] in ('question_validator_not_allowed', 'question_self_validation_forbidden', 'question_validator_is_reviewer')
               then '42501'
             when v_blockers[1] = 'question_solo_delay_not_elapsed' then '55000'
             else '23514' end;
    end if;
    -- Validée en solo : le validateur a aussi produit un avis obligatoire sur cette version.
    new.solo_validated_at := case when exists (
        select 1 from public.question_reviews r
        where r.question_id = new.id and r.version = new.version and r.kind is not null and r.reviewer_id = auth.uid())
      then now() end;
  else
    if new.status = 'published' and old.status is distinct from 'published' and new.version is distinct from old.version then
      -- Le contenu change dans la même écriture que la publication : cette version n'a pas été contrôlée.
      raise exception 'question_changed_needs_review' using errcode = '23514';
    end if;
    -- Le marquage suit la validation : conservé tant que la question reste validée ou publiée.
    new.solo_validated_at := case when new.status in ('validated', 'published') then old.solo_validated_at end;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Avis obligatoire : ouvert aux questions IA (jamais l'auteur d'une question humaine)
-- ---------------------------------------------------------------------------
create or replace function public.admin_add_editorial_review(p_id uuid, p_version integer, p_kind text, p_decision text, p_comment text default null)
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
  if v_row.status <> 'in_review' then
    raise exception 'review_question_not_in_review' using errcode = '22023';
  end if;
  if v_row.origin = 'human' and v_row.author_id is null then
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

-- ---------------------------------------------------------------------------
-- 6. Seconde relecture d'une question validée en solo (administrateur distinct)
-- ---------------------------------------------------------------------------
create function public.admin_confirm_solo_question(p_id uuid, p_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.questions;
begin
  perform public._require_role('admin');
  select * into v_row from public.questions where id = p_id for update;
  if not found then
    raise exception 'question_not_found' using errcode = 'P0002';
  end if;
  if p_version is null or v_row.version <> p_version then
    raise exception 'question_version_conflict' using errcode = '40001';
  end if;
  if not public._question_solo_pending(v_row) then
    raise exception 'question_not_solo_pending' using errcode = '22023';
  end if;
  if auth.uid() = v_row.reviewed_by or exists (
       select 1 from public.question_reviews r
       where r.question_id = v_row.id and r.version = v_row.version and r.kind is not null and r.reviewer_id = auth.uid()) then
    raise exception 'solo_confirm_same_person' using errcode = '42501';
  end if;
  insert into public.question_solo_confirmations (question_id, version, confirmed_by)
  values (v_row.id, v_row.version, auth.uid());
  perform public._audit('question.solo_confirmed', 'questions', p_id::text, jsonb_build_object('version', v_row.version));
  return public.admin_get_question(p_id);
end $$;
revoke execute on function public.admin_confirm_solo_question(uuid, integer) from public, anon;
grant execute on function public.admin_confirm_solo_question(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Mode solo : état (modérateur et plus) et bascule (super-administrateur)
-- ---------------------------------------------------------------------------
create function public.admin_editorial_solo_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return jsonb_build_object(
    'enabled', public._editorial_solo_mode(),
    'min_delay_hours', extract(epoch from public._editorial_solo_delay())::integer / 3600,
    'pending', (select count(*) from public.questions q where public._question_solo_pending(q)));
end $$;
revoke execute on function public.admin_editorial_solo_status() from public, anon;
grant execute on function public.admin_editorial_solo_status() to authenticated;

-- Désactivation : toute question validée ou publiée en solo et non confirmée repasse en vérification.
create function public.admin_set_ai_solo_mode(p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_withdrawn integer := 0;
begin
  perform public._require_role('super_admin');
  if p_enabled is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.app_settings set value = jsonb_set(value, '{ai_solo_mode}', to_jsonb(p_enabled))
  where key = 'editorial_rules';
  if not p_enabled then
    update public.questions q set status = 'in_review'
    where public._question_solo_pending(q);
    get diagnostics v_withdrawn = row_count;
  end if;
  perform public._audit('editorial.solo_mode', 'app_settings', 'editorial_rules',
    jsonb_build_object('enabled', p_enabled, 'withdrawn', v_withdrawn));
  return jsonb_build_object('enabled', p_enabled, 'withdrawn', v_withdrawn);
end $$;
revoke execute on function public.admin_set_ai_solo_mode(boolean) from public, anon;
grant execute on function public.admin_set_ai_solo_mode(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Signalement d'erreur par un joueur : retrait immédiat d'une question « solo » non confirmée
-- ---------------------------------------------------------------------------
create or replace function public.suggestion_create(p_kind text, p_question_id uuid, p_category_key text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me        uuid := public._me_social();
  v_id        uuid;
  v_withdrawn boolean := false;
begin
  if p_kind = 'correction' then
    if p_question_id is null or not public._has_answered(v_me, p_question_id) then
      raise exception 'question_not_answered' using errcode = '42501';
    end if;
  elsif p_kind = 'new_question' then
    if p_category_key is not null and not exists (select 1 from public.quiz_categories where key = p_category_key) then
      raise exception 'invalid_request' using errcode = '22023';
    end if;
  else
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 10 and 1000 then raise exception 'invalid_request' using errcode = '22023'; end if;
  if (select count(*) from public.question_suggestions where player_id = v_me and status = 'open') >= 10 then
    raise exception 'too_many_suggestions' using errcode = '55000';
  end if;
  insert into public.question_suggestions (player_id, kind, question_id, category_key, body)
  values (v_me, p_kind, case when p_kind = 'correction' then p_question_id end, case when p_kind = 'new_question' then p_category_key end, btrim(p_body))
  returning id into v_id;
  if p_kind = 'correction' then
    update public.questions q set status = 'in_review'
    where q.id = p_question_id and q.status = 'published' and public._question_solo_pending(q);
    v_withdrawn := found;
  end if;
  return jsonb_build_object('id', v_id, 'status', 'open', 'question_withdrawn', v_withdrawn);
end $$;

-- ---------------------------------------------------------------------------
-- 9. Fiche d'une question : état « solo » en plus (reste identique à 0031)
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
      'blockers', to_jsonb(public._question_validation_blockers(q, auth.uid())),
      'solo', jsonb_build_object(
        'mode', public._editorial_solo_mode() and q.origin = 'ai_generated',
        'validated_at', q.solo_validated_at,
        'pending', public._question_solo_pending(q),
        'confirmed_by_email', (select u.email from public.question_solo_confirmations c join auth.users u on u.id = c.confirmed_by
                               where c.question_id = q.id and c.version = q.version))),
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
