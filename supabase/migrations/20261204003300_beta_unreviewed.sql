-- =============================================================================
-- Questions IA « jouables en bêta, non relues » (décision du 10/12/2026,
-- docs/decisions/2026-12-10-proposition-ia-non-relue.md, adoptée par le porteur du projet).
--
-- Principe : pendant la bêta fermée SEULEMENT, une question « ai_generated » peut être servie aux
-- joueurs sans avis humain, à condition que ce soit dit, enregistré et réversible.
--   * Aucun avis n'est créé : la base enregistre un état à part (beta_unreviewed_at / _by) et le
--     résultat du contrôle automatique (question_auto_checks), jamais un avis « favorable ».
--   * Réglage editorial_rules.beta_unreviewed_mode, DÉSACTIVÉ par défaut.
--   * Mise en bêta par le super-administrateur seulement (admin_beta_unreviewed_publish), à partir du
--     rapport du contrôle automatique (sources joignables, citation retrouvée) ; une question dont le
--     contrôle échoue n'est pas publiée.
--   * Le jeu reçoit « unreviewed » pour afficher une mention visible.
--   * Un signalement d'erreur d'un joueur retire immédiatement la question du jeu.
--   * Désactivation du mode : toutes les questions non relues quittent le jeu (retour en vérification).
--   * Toute modification du contenu efface l'état « non relue » (retour en vérification, comme avant).
-- Le circuit humain (0031, 0032) est inchangé et reste le seul valable pour la version publique.
-- Aucune question existante n'est modifiée par cette migration.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Réglage, marquage, contrôles automatiques
-- ---------------------------------------------------------------------------
update public.app_settings
set value = value || '{"beta_unreviewed_mode": false}'::jsonb,
    description = description || ' beta_unreviewed_mode (décision du 10/12/2026) : questions IA jouables sans relecture '
      'humaine pendant la bêta fermée, avec mention visible ; à désactiver (admin_set_beta_unreviewed_mode) avant toute ouverture publique.'
where key = 'editorial_rules' and not (value ? 'beta_unreviewed_mode');

create function public._beta_unreviewed_mode() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> 'beta_unreviewed_mode')::boolean from public.app_settings where key = 'editorial_rules'), false)
$$;
revoke execute on function public._beta_unreviewed_mode() from public, anon, authenticated;

alter table public.questions
  add column beta_unreviewed_at timestamptz,
  add column beta_unreviewed_by uuid references auth.users (id) on delete set null;
comment on column public.questions.beta_unreviewed_at is
  'Jouable en bêta SANS relecture humaine (décision du 10/12/2026). Posé uniquement par admin_beta_unreviewed_publish ; '
  'effacé dès que la question quitte l''état publié ou que son contenu change.';

-- Résultat du contrôle automatique (outil : scripts/content/auto-check.mjs). Ce n'est PAS un avis.
create table public.question_auto_checks (
  id          bigint generated always as identity primary key,
  question_id uuid not null references public.questions (id) on delete cascade,
  version     integer not null,
  ok          boolean not null,
  tool        text not null check (char_length(tool) between 1 and 80),
  checked_at  timestamptz not null,
  details     jsonb not null default '{}'::jsonb,
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now()
);
comment on table public.question_auto_checks is
  'Contrôle automatique (sources joignables, citation retrouvée sur la page). Ne vaut jamais avis humain.';
create index question_auto_checks_question_idx on public.question_auto_checks (question_id, version);
alter table public.question_auto_checks enable row level security;
revoke all on table public.question_auto_checks from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Transitions : brouillon / en vérification → publiée, UNIQUEMENT par la mise en bêta non relue
--    (reprise de _questions_rules de 0008, seule la liste des transitions change)
-- ---------------------------------------------------------------------------
create or replace function public._questions_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_changed boolean;
  v_beta    boolean := current_setting('jcc.beta_unreviewed', true) = 'on';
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
    new.beta_unreviewed_at := null;
    new.beta_unreviewed_by := null;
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
         ('archived', 'draft'), ('archived', 'in_review'))
       -- Mise en bêta non relue : seulement depuis admin_beta_unreviewed_publish, sans changer le contenu.
       or (v_beta and not v_changed and new.origin = 'ai_generated'
           and old.status in ('draft', 'in_review') and new.status = 'published')) then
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

  -- État « non relue » : posé seulement par la mise en bêta, effacé dès que la question quitte
  -- l'état publié ou que son contenu change ; jamais modifiable directement.
  if v_beta and new.status = 'published' and old.status in ('draft', 'in_review') then
    new.beta_unreviewed_at := now();
    new.beta_unreviewed_by := auth.uid();
  elsif new.status = 'published' and old.status = 'published' and not v_changed then
    new.beta_unreviewed_at := old.beta_unreviewed_at;
    new.beta_unreviewed_by := old.beta_unreviewed_by;
  else
    new.beta_unreviewed_at := null;
    new.beta_unreviewed_by := null;
  end if;

  if new.status in ('validated', 'published') then
    perform public._question_publishable(new);
  end if;
  return new;
end $$;
revoke execute on function public._questions_rules() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Mise en bêta non relue, à partir du rapport du contrôle automatique
-- ---------------------------------------------------------------------------
-- p_report : { "tool": "...", "generated_at": "...", "items": [ { "key", "prompt_fr", "ok", "checks": [...] } ] }
-- Une question n'est publiée que si : mode actif, origine IA, brouillon ou en vérification, contrôle
-- automatique réussi, et énoncé identique à celui contrôlé (sinon le contrôle porte sur un autre texte).
create function public.admin_beta_unreviewed_publish(p_report jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_items     jsonb := p_report -> 'items';
  v_tool      text := left(nullif(btrim(p_report ->> 'tool'), ''), 80);
  v_checked   timestamptz;
  v_item      jsonb;
  v_row       public.questions;
  v_reason    text;
  v_results   jsonb := '[]'::jsonb;
  v_published integer := 0;
begin
  perform public._require_role('super_admin');
  if not public._beta_unreviewed_mode() then
    raise exception 'beta_unreviewed_mode_off' using errcode = '55000';
  end if;
  begin
    v_checked := (p_report ->> 'generated_at')::timestamptz;
  exception when others then
    v_checked := null;
  end;
  if v_tool is null or v_checked is null or jsonb_typeof(v_items) <> 'array'
     or jsonb_array_length(v_items) = 0 or jsonb_array_length(v_items) > 500 then
    raise exception 'auto_check_report_invalid' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(v_items) loop
    v_reason := null;
    select * into v_row from public.questions where content_key = v_item ->> 'key' for update;
    if not found then
      v_reason := 'question_not_found';
    elsif v_row.origin <> 'ai_generated' then
      v_reason := 'beta_unreviewed_human_question';
    elsif v_row.status = 'published' and v_row.beta_unreviewed_at is not null then
      v_reason := 'beta_unreviewed_already';
    elsif v_row.status not in ('draft', 'in_review') then
      v_reason := 'beta_unreviewed_invalid_status';
    elsif coalesce((v_item ->> 'ok')::boolean, false) is not true then
      v_reason := 'auto_check_failed';
    elsif v_row.prompt_fr is distinct from (v_item ->> 'prompt_fr') then
      v_reason := 'auto_check_outdated';
    end if;

    if v_reason is null and not p_dry_run then
      perform set_config('jcc.beta_unreviewed', 'on', true);
      begin
        update public.questions set status = 'published' where id = v_row.id;
      exception when others then
        -- Ex. question incomplète ou sans source : refusée par _question_publishable, rien n'est écrit.
        v_reason := sqlerrm;
      end;
      perform set_config('jcc.beta_unreviewed', 'off', true);
      if v_reason is null then
        insert into public.question_auto_checks (question_id, version, ok, tool, checked_at, details, recorded_by)
        values (v_row.id, v_row.version, true, v_tool, v_checked, coalesce(v_item -> 'checks', '[]'::jsonb), auth.uid());
        v_published := v_published + 1;
      end if;
    end if;
    v_results := v_results || jsonb_build_object('key', v_item ->> 'key', 'ok', v_reason is null, 'reason', v_reason);
  end loop;

  if not p_dry_run then
    perform public._audit('question.beta_unreviewed', 'questions', null,
      jsonb_build_object('tool', v_tool, 'checked_at', v_checked, 'published', v_published));
  end if;
  return jsonb_build_object('dry_run', p_dry_run, 'published', v_published,
    'eligible', (select count(*) from jsonb_array_elements(v_results) r where (r ->> 'ok')::boolean),
    'items', v_results);
end $$;
revoke execute on function public.admin_beta_unreviewed_publish(jsonb, boolean) from public, anon;
grant execute on function public.admin_beta_unreviewed_publish(jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Mode : état (modérateur et plus) et bascule (super-administrateur)
-- ---------------------------------------------------------------------------
create function public.admin_beta_unreviewed_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return jsonb_build_object(
    'enabled', public._beta_unreviewed_mode(),
    'published', (select count(*) from public.questions q where q.status = 'published' and q.beta_unreviewed_at is not null));
end $$;
revoke execute on function public.admin_beta_unreviewed_status() from public, anon;
grant execute on function public.admin_beta_unreviewed_status() to authenticated;

-- Désactivation : toute question non relue quitte le jeu (retour en vérification).
create function public.admin_set_beta_unreviewed_mode(p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_withdrawn integer := 0;
begin
  perform public._require_role('super_admin');
  if p_enabled is null then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  update public.app_settings set value = jsonb_set(value, '{beta_unreviewed_mode}', to_jsonb(p_enabled))
  where key = 'editorial_rules';
  if not p_enabled then
    update public.questions set status = 'in_review'
    where status = 'published' and beta_unreviewed_at is not null;
    get diagnostics v_withdrawn = row_count;
  end if;
  perform public._audit('editorial.beta_unreviewed_mode', 'app_settings', 'editorial_rules',
    jsonb_build_object('enabled', p_enabled, 'withdrawn', v_withdrawn));
  return jsonb_build_object('enabled', p_enabled, 'withdrawn', v_withdrawn);
end $$;
revoke execute on function public.admin_set_beta_unreviewed_mode(boolean) from public, anon;
grant execute on function public.admin_set_beta_unreviewed_mode(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Jeu : mention « non relue » (reprise de _quiz_question_json de 0008, champ « unreviewed » ajouté)
-- ---------------------------------------------------------------------------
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
    'deadline_at', aq.deadline_at,
    -- Question IA jouable en bêta sans relecture humaine : le jeu affiche une mention.
    'unreviewed', exists (select 1 from public.questions q where q.id = aq.question_id and q.beta_unreviewed_at is not null))
  from public.quiz_attempt_questions aq
  cross join lateral (select public._question_version_snapshot(aq.question_id, aq.question_version) as snap) s
  where aq.attempt_id = p_attempt and aq.position = p_position
$$;
revoke execute on function public._quiz_question_json(uuid, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Signalement d'erreur : retrait immédiat d'une question non relue (en plus des questions solo, 0032)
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
    where q.id = p_question_id and q.status = 'published'
      and (public._question_solo_pending(q) or q.beta_unreviewed_at is not null);
    v_withdrawn := found;
  end if;
  return jsonb_build_object('id', v_id, 'status', 'open', 'question_withdrawn', v_withdrawn);
end $$;

-- ---------------------------------------------------------------------------
-- 7. Fiche d'une question : état « non relue » et contrôles automatiques (reste identique à 0032)
-- ---------------------------------------------------------------------------
create or replace function public.admin_get_question(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform public._require_role('moderator');
  select jsonb_build_object(
    'question', to_jsonb(q) - 'created_by' - 'updated_by' - 'reviewed_by' - 'author_id' - 'beta_unreviewed_by' || jsonb_build_object(
      'created_by_email', (select u.email from auth.users u where u.id = q.created_by),
      'updated_by_email', (select u.email from auth.users u where u.id = q.updated_by),
      'reviewed_by_email', (select u.email from auth.users u where u.id = q.reviewed_by),
      'author_email', (select u.email from auth.users u where u.id = q.author_id)),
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
                               where c.question_id = q.id and c.version = q.version)),
      'beta_unreviewed', jsonb_build_object(
        'mode', public._beta_unreviewed_mode(),
        'at', q.beta_unreviewed_at,
        'by_email', (select u.email from auth.users u where u.id = q.beta_unreviewed_by),
        'auto_check', (select jsonb_build_object('ok', c.ok, 'tool', c.tool, 'checked_at', c.checked_at, 'version', c.version)
                       from public.question_auto_checks c where c.question_id = q.id order by c.id desc limit 1))),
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
