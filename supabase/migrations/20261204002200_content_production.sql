-- =============================================================================
-- Migration 0022 — Production du contenu camerounais (étape 4) : lots, identifiants stables,
-- catalogue des destinations prévues, import contrôlé, contrôles de qualité, tableau de suivi.
--
-- Rien ne change dans les règles de publication (migrations 0007, 0008, 0010) :
--   - une question d'origine « ai_generated » ne peut toujours pas être validée ni publiée ;
--   - l'origine reste définitive ; l'import exige une origine DÉCLARÉE (pas de valeur par défaut) ;
--   - la validation reste individuelle (une personne autorisée, question par question) : une
--     action groupée ne peut pas valider un lot ; elle peut le soumettre en révision, publier ses
--     questions DÉJÀ validées, ou l'archiver — chaque ligne repasse par les contrôles existants ;
--   - une destination reste en brouillon tant qu'une personne ne l'a pas vérifiée et publiée.
--
-- Contenu de démonstration (préfixes « [DÉMO] », « demo-locale- ») : exclu des statistiques.
-- Les migrations 0001 à 0021 ne sont pas modifiées. NE PAS appliquer à un projet distant sans
-- l'accord du porteur du projet.
-- =============================================================================

-- Objectifs de production : 10 000 questions et environ 170 destinations (décidés) ; la
-- répartition par catégorie et par région reste une PROPOSITION (vide tant qu'elle n'est pas validée).
insert into public.app_settings (key, value, description) values
  ('content_targets', '{"questions_total": 10000, "destinations_total": 170, "by_category": {}, "by_region": {}}',
   'Objectifs de production : questions_total et destinations_total (décidés). by_category / by_region : objectifs '
   'par catégorie et par région (nombre de questions), NON DÉFINIS tant que la répartition proposée n''est pas validée.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Lots de production
-- ---------------------------------------------------------------------------
create table public.content_batches (
  id              uuid primary key default gen_random_uuid(),
  key             text not null unique check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(key) between 3 and 80),
  title_fr        text not null check (btrim(title_fr) <> '' and char_length(title_fr) <= 200 and public._text_ok(title_fr)),
  title_en        text check (public._opt_text_ok(title_en, 200)),
  -- Origine déclarée de TOUTES les questions du lot (reportée sur chaque question, définitive).
  origin          text not null check (origin in ('human', 'ai_generated')),
  region_code     text references public.regions (code) on delete restrict,
  destination_id  uuid references public.destinations (id) on delete restrict,
  category_key    text references public.quiz_categories (key) on delete restrict,
  difficulty      text check (difficulty in ('easy', 'medium', 'hard')),
  notes           text check (public._opt_text_ok(notes, 2000)),
  created_at      timestamptz not null default now(),
  created_by      uuid references auth.users (id) on delete set null
);
comment on table public.content_batches is 'Lot de questions importé ensemble (par région, destination, catégorie ou difficulté), contrôlable indépendamment.';

-- Identifiant stable (clé lisible des fichiers de contenu) et lot d'origine.
alter table public.questions
  add column content_key text check (content_key is null or (content_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(content_key) <= 80)),
  add column batch_id uuid references public.content_batches (id) on delete set null;
create unique index questions_content_key_key on public.questions (content_key) where content_key is not null;
create index questions_batch_idx on public.questions (batch_id) where batch_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Catalogue des destinations prévues (~170) : planification, pas des destinations
-- ---------------------------------------------------------------------------
-- Une ligne = une destination CANDIDATE, à documenter. Elle n'est jamais visible des joueurs ;
-- la destination réelle (table destinations) est créée et publiée selon les règles existantes.
create table public.destination_plan (
  key             text primary key check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(key) between 3 and 60),
  region_code     text not null references public.regions (code) on delete restrict,
  name_fr         text not null check (btrim(name_fr) <> '' and char_length(name_fr) <= 80 and public._text_ok(name_fr)),
  name_en         text not null check (btrim(name_en) <> '' and char_length(name_en) <= 80 and public._text_ok(name_en)),
  kind            text not null check (kind in ('regional_capital', 'department_capital', 'town', 'village',
                                               'natural_site', 'protected_area', 'heritage_site', 'cultural_site')),
  department_fr   text check (public._opt_text_ok(department_fr, 80)),
  -- Vague de production (1 = à documenter en premier).
  wave            integer not null default 3 check (wave between 1 and 9),
  -- Raison de l'inscription au catalogue (ex. chef-lieu de département, liste indicative UNESCO).
  basis           text not null check (btrim(basis) <> '' and char_length(basis) <= 300 and public._text_ok(basis)),
  basis_source_id uuid references public.content_sources (id) on delete restrict,
  -- candidate : à documenter ; rejected : écartée (doublon, intérêt insuffisant…), motif dans notes.
  status          text not null default 'candidate' check (status in ('candidate', 'rejected')),
  destination_id  uuid unique references public.destinations (id) on delete set null,
  notes           text check (public._opt_text_ok(notes, 1000)),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references auth.users (id) on delete set null
);
create unique index destination_plan_region_name_key on public.destination_plan (region_code, lower(name_fr));
comment on table public.destination_plan is 'Catalogue de planification des destinations (objectif ~170). Jamais exposé aux joueurs.';

alter table public.content_batches enable row level security;
alter table public.destination_plan enable row level security;
grant select on public.content_batches, public.destination_plan to authenticated;
create policy content_batches_read on public.content_batches for select to authenticated using ((select public.has_admin_role('moderator')));
create policy destination_plan_read on public.destination_plan for select to authenticated using ((select public.has_admin_role('moderator')));

-- ---------------------------------------------------------------------------
-- 3. Outils de comparaison des textes (doublons exacts et questions proches)
-- ---------------------------------------------------------------------------
-- Forme normalisée : minuscules, sans accents ni ponctuation, espaces réduits.
create function public._content_norm(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
    translate(replace(replace(lower(coalesce(p, '')), 'œ', 'oe'), 'æ', 'ae'),
              'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ’''',
              'aaaaaaceeeeiiiinooooouuuuyy  '),
    '[^a-z0-9]+', ' ', 'g'))
$$;

-- Mots porteurs de sens (sans les mots outils courants FR/EN).
create function public._content_words(p text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct w order by w), '{}')
  from unnest(string_to_array(public._content_norm(p), ' ')) w
  where char_length(w) >= 3 and w not in (
    'les', 'des', 'une', 'est', 'dans', 'par', 'pour', 'que', 'qui', 'quel', 'quelle', 'quels', 'quelles', 'sur', 'aux',
    'avec', 'son', 'ses', 'leur', 'cette', 'ces', 'plus', 'pas', 'elle', 'ils', 'combien', 'comment', 'parmi', 'entre',
    'the', 'and', 'which', 'what', 'who', 'how', 'many', 'its', 'for', 'with', 'from', 'that', 'this', 'are', 'was',
    'were', 'has', 'have', 'into', 'among', 'between', 'does', 'did')
$$;

-- Similarité de Jaccard entre deux ensembles de mots (0 à 1).
create function public._content_similarity(a text[], b text[]) returns numeric
language sql immutable set search_path = '' as $$
  select case when cardinality(a) = 0 or cardinality(b) = 0 then 0
    else round((select count(*) from (select unnest(a) intersect select unnest(b)) i)::numeric
               / (select count(*) from (select unnest(a) union select unnest(b)) u), 3) end
$$;

-- Nombres cités dans un texte (contrôle de cohérence FR / EN).
create function public._content_numbers(p text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct regexp_replace(m[1], '[  .,]', '', 'g') order by regexp_replace(m[1], '[  .,]', '', 'g')), '{}')
  from regexp_matches(coalesce(p, ''), '([0-9][0-9  .,]*[0-9]|[0-9])', 'g') m
$$;

create function public._content_is_demo(q public.questions) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(q.prompt_fr, '') ~ '^\[(DÉMO|DEMO)\]' or coalesce(q.prompt_en, '') ~ '^\[(DÉMO|DEMO)\]'
$$;

create function public._content_bilingual(q public.questions) returns boolean
language sql stable security definer set search_path = '' as $$
  select q.prompt_fr is not null and q.prompt_en is not null and q.explanation_fr is not null and q.explanation_en is not null
     and q.fact_fr is not null and q.fact_en is not null
     and exists (select 1 from public.question_options o where o.question_id = q.id)
     and not exists (select 1 from public.question_options o where o.question_id = q.id and (o.label_fr is null or o.label_en is null))
$$;

-- Rubriques d'une destination (12, FR et EN) : liste des rubriques incomplètes.
create function public._destination_missing_sections(d public.destinations) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(s.k order by s.n), '{}') from (values
    (1, 'overview', d.overview_fr, d.overview_en), (2, 'history', d.history_fr, d.history_en),
    (3, 'geography', d.geography_fr, d.geography_en), (4, 'relief', d.relief_fr, d.relief_en),
    (5, 'climate', d.climate_fr, d.climate_en), (6, 'environment', d.environment_fr, d.environment_en),
    (7, 'wildlife', d.wildlife_fr, d.wildlife_en), (8, 'culture', d.culture_fr, d.culture_en),
    (9, 'languages', d.languages_fr, d.languages_en), (10, 'heritage', d.heritage_fr, d.heritage_en),
    (11, 'tourism', d.tourism_fr, d.tourism_en), (12, 'places', d.places_fr, d.places_en)) s(n, k, fr, en)
  where s.fr is null or s.en is null or btrim(s.fr) = '' or btrim(s.en) = ''
$$;

revoke execute on function public._content_norm(text), public._content_words(text), public._content_similarity(text[], text[]),
  public._content_numbers(text), public._content_is_demo(public.questions), public._content_bilingual(public.questions),
  public._destination_missing_sections(public.destinations) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Contrôle d'une question (import et rapport de qualité)
-- ---------------------------------------------------------------------------
-- Problèmes bloquants d'un élément d'import (format des fichiers de contenu, clés camelCase).
create function public._content_item_errors(p_item jsonb, p_sources jsonb) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_err   text[] := '{}';
  v_opts  jsonb := coalesce(p_item -> 'options', '[]');
  v_need  integer;
  v_src   jsonb;
  v_k     text;
begin
  if coalesce(p_item ->> 'key', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_item ->> 'key') > 80 then v_err := array_append(v_err, 'invalid_key'::text); end if;
  if (p_item ->> 'format') = 'photo_id' then
    v_err := array_append(v_err, 'photo_requires_editor'::text);
  elsif (p_item ->> 'format') is distinct from 'mcq' and (p_item ->> 'format') is distinct from 'true_false' then
    v_err := array_append(v_err, 'invalid_format'::text);
  end if;
  if (p_item ->> 'difficulty') is null or (p_item ->> 'difficulty') not in ('easy', 'medium', 'hard') then v_err := array_append(v_err, 'invalid_difficulty'::text); end if;
  if not exists (select 1 from public.quiz_categories c where c.key = p_item ->> 'category' and c.parent_key is null) then
    v_err := array_append(v_err, 'invalid_category'::text);
  end if;
  if nullif(p_item ->> 'subcategory', '') is not null and not exists (
       select 1 from public.quiz_categories c where c.key = p_item ->> 'subcategory' and c.parent_key = p_item ->> 'category') then
    v_err := array_append(v_err, 'invalid_subcategory'::text);
  end if;
  if nullif(p_item ->> 'region', '') is not null and not exists (select 1 from public.regions r where r.code = p_item ->> 'region') then
    v_err := array_append(v_err, 'invalid_region'::text);
  end if;
  if nullif(p_item ->> 'destination', '') is not null then
    if not exists (select 1 from public.destinations d where d.slug = p_item ->> 'destination') then
      v_err := array_append(v_err, 'unknown_destination'::text);
    elsif nullif(p_item ->> 'region', '') is not null and not exists (
            select 1 from public.destinations d where d.slug = p_item ->> 'destination' and d.region_code = p_item ->> 'region') then
      v_err := array_append(v_err, 'region_mismatch'::text);
    end if;
  end if;
  foreach v_k in array array['promptFr', 'promptEn'] loop
    if coalesce(btrim(p_item ->> v_k), '') = '' or char_length(p_item ->> v_k) > 500 then v_err := v_err || ('missing_' || v_k); end if;
  end loop;
  foreach v_k in array array['explanationFr', 'explanationEn', 'factFr', 'factEn'] loop
    if coalesce(btrim(p_item ->> v_k), '') = '' or char_length(p_item ->> v_k) > 1000 then v_err := v_err || ('missing_' || v_k); end if;
  end loop;
  if coalesce(p_item ->> 'promptFr', '') ~ '^\[(DÉMO|DEMO)\]' or coalesce(p_item ->> 'promptEn', '') ~ '^\[(DÉMO|DEMO)\]' then
    v_err := array_append(v_err, 'demo_marker'::text);
  end if;
  v_need := case p_item ->> 'format' when 'mcq' then 4 when 'true_false' then 2 else null end;
  if jsonb_typeof(v_opts) <> 'array' or (v_need is not null and jsonb_array_length(v_opts) <> v_need) then
    v_err := array_append(v_err, 'options_count'::text);
  end if;
  if jsonb_typeof(v_opts) = 'array'
     and (select count(*) from jsonb_array_elements(v_opts) o where coalesce((o ->> 'correct')::boolean, false)) <> 1 then
    v_err := array_append(v_err, 'correct_count'::text);
  end if;
  if jsonb_typeof(v_opts) = 'array' then
    if exists (select 1 from jsonb_array_elements(v_opts) o
               where coalesce(btrim(o ->> 'fr'), '') = '' or coalesce(btrim(o ->> 'en'), '') = ''
                  or char_length(o ->> 'fr') > 200 or char_length(o ->> 'en') > 200) then
      v_err := array_append(v_err, 'option_translation'::text);
    end if;
    if (select count(distinct public._content_norm(o ->> 'fr')) from jsonb_array_elements(v_opts) o) <> jsonb_array_length(v_opts)
       or (select count(distinct public._content_norm(o ->> 'en')) from jsonb_array_elements(v_opts) o) <> jsonb_array_length(v_opts) then
      v_err := array_append(v_err, 'duplicate_option'::text);
    end if;
  end if;
  if jsonb_typeof(p_item -> 'sources') <> 'array' or jsonb_array_length(p_item -> 'sources') = 0 then
    v_err := array_append(v_err, 'unsourced'::text);
  else
    for v_src in select e from jsonb_array_elements(p_item -> 'sources') e loop
      v_k := case jsonb_typeof(v_src) when 'string' then v_src #>> '{}' else v_src ->> 'key' end;
      if v_k is null or p_sources -> v_k is null or coalesce(p_sources -> v_k ->> 'url', '') !~ '^https://[^[:space:]<>"]+$'
         or coalesce(btrim(p_sources -> v_k ->> 'title'), '') = '' then
        v_err := array_append(v_err, 'unknown_source'::text);
      end if;
    end loop;
  end if;
  if coalesce(btrim(p_item ->> 'evidence'), '') = '' then v_err := array_append(v_err, 'missing_evidence'::text); end if;
  return (select coalesce(array_agg(distinct e order by e), '{}') from unnest(v_err) e);
end $$;

-- Avertissements (non bloquants) : nombres différents entre FR et EN.
create function public._content_item_warnings(p_item jsonb) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when public._content_numbers(p_item ->> 'promptFr') <> public._content_numbers(p_item ->> 'promptEn') then 'numbers_mismatch_prompt' end,
    case when public._content_numbers(p_item ->> 'explanationFr') <> public._content_numbers(p_item ->> 'explanationEn') then 'numbers_mismatch_explanation' end,
    case when exists (select 1 from jsonb_array_elements(coalesce(p_item -> 'options', '[]')) o
                      where public._content_numbers(o ->> 'fr') <> public._content_numbers(o ->> 'en')) then 'numbers_mismatch_options' end
  ], null)
$$;
revoke execute on function public._content_item_errors(jsonb, jsonb), public._content_item_warnings(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Import d'un lot : vérification préalable (aperçu) puis écriture, tout ou rien
-- ---------------------------------------------------------------------------
-- p_batch : { key, titleFr, titleEn, origin, region, destination, category, difficulty, notes,
--             sources: { clé: { kind, title, author, publisher, url, publishedOn, accessedOn, notes } } }
-- p_items : [ { key, format, difficulty, category, subcategory, region, destination, promptFr, promptEn,
--               options: [{ fr, en, correct }], explanationFr, explanationEn, factFr, factEn, hintFr, hintEn,
--               sources: [clé | { key, locator }], evidence, reviewNote, validAsOf } ]
-- Les questions sont créées en BROUILLON avec l'origine déclarée du lot. Doublons exacts (texte
-- normalisé) et clés déjà prises : refusés. Questions proches (similarité ≥ 0,6) : signalées.
create function public.admin_import_questions(p_batch jsonb, p_items jsonb, p_dry_run boolean default true) returns jsonb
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
    v_qid := (public.admin_save_question(v_q) #>> '{question,id}')::uuid;
    -- Identifiant stable et lot : colonnes hors contenu (pas de nouvelle version).
    update public.questions set content_key = v_item ->> 'key', batch_id = v_batch where id = v_qid;
  end loop;

  return jsonb_build_object('dry_run', false, 'ok', true, 'imported', jsonb_array_length(p_items), 'batch_id', v_batch,
    'origin', p_batch ->> 'origin', 'total', jsonb_array_length(p_items), 'blocking', 0,
    'warnings', (select count(*) from jsonb_array_elements(v_items) e where jsonb_array_length(e -> 'warnings') > 0),
    'items', v_items);
end $$;

-- ---------------------------------------------------------------------------
-- 6. Actions groupées sur un lot (jamais de validation groupée)
-- ---------------------------------------------------------------------------
-- draft → in_review (soumettre le lot), validated → published (publier les questions DÉJÀ validées
-- une à une), * → archived. Chaque ligne repasse par _questions_rules (origine IA, complétude,
-- sources, médias) : une ligne refusée est rapportée avec son motif, les autres sont appliquées.
create function public.admin_batch_set_status(p_batch uuid, p_from text, p_to text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row    record;
  v_done   integer := 0;
  v_failed jsonb := '[]';
begin
  perform public._require_role('admin');
  if not exists (select 1 from public.content_batches where id = p_batch) then
    raise exception 'batch_not_found' using errcode = 'P0002';
  end if;
  if (p_from, p_to) not in (('draft', 'in_review'), ('validated', 'published'), ('draft', 'archived'), ('in_review', 'archived'),
                            ('validated', 'archived'), ('published', 'archived')) then
    -- La validation reste individuelle : une personne autorisée vérifie chaque question.
    raise exception 'batch_transition_forbidden' using errcode = '22023';
  end if;
  for v_row in select id, content_key from public.questions where batch_id = p_batch and status = p_from order by content_key, id loop
    begin
      update public.questions set status = p_to where id = v_row.id;
      v_done := v_done + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('id', v_row.id, 'key', v_row.content_key, 'reason', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('changed', v_done, 'failed', v_failed);
end $$;

-- ---------------------------------------------------------------------------
-- 7. Rapport de qualité (modérateur et plus)
-- ---------------------------------------------------------------------------
create function public.admin_content_quality(p_batch uuid default null, p_limit integer default 300) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 300), 1), 2000);
begin
  perform public._require_role('moderator');
  return (
    with q as (
      select q.*, public._content_norm(q.prompt_fr) as norm, public._content_words(q.prompt_fr) as words
      from public.questions q
      where q.status <> 'archived' and not public._content_is_demo(q) and (p_batch is null or q.batch_id = p_batch)
    ), pool as (
      select q.id, public._content_norm(q.prompt_fr) as norm, public._content_words(q.prompt_fr) as words, q.content_key, q.prompt_fr
      from public.questions q where q.status <> 'archived' and not public._content_is_demo(q)
    ), opt as (
      select o.question_id, count(*) n, count(*) filter (where o.is_correct) correct,
             bool_or(o.label_fr is null or o.label_en is null) missing,
             count(distinct public._content_norm(o.label_fr)) distinct_fr,
             bool_or(public._content_numbers(o.label_fr) <> public._content_numbers(o.label_en)) num_mismatch
      from public.question_options o group by o.question_id
    ), issues as (
      select q.id, q.content_key, q.prompt_fr, q.status, q.origin, i.kind, i.detail
      from q left join opt on opt.question_id = q.id
      cross join lateral (values
        ('missing_translation', case when q.prompt_fr is null or q.prompt_en is null or coalesce(opt.missing, true) then '' end),
        ('missing_explanation', case when q.explanation_fr is null or q.explanation_en is null then '' end),
        ('missing_fact', case when q.fact_fr is null or q.fact_en is null then '' end),
        ('options_count', case when coalesce(opt.n, 0) <> case q.format when 'true_false' then 2 else 4 end then coalesce(opt.n, 0)::text end),
        ('correct_count', case when coalesce(opt.correct, 0) <> 1 then coalesce(opt.correct, 0)::text end),
        ('duplicate_option', case when opt.n is not null and opt.distinct_fr <> opt.n then '' end),
        ('numbers_mismatch', case when public._content_numbers(q.prompt_fr) <> public._content_numbers(q.prompt_en)
                                    or public._content_numbers(q.explanation_fr) <> public._content_numbers(q.explanation_en)
                                    or coalesce(opt.num_mismatch, false) then '' end),
        ('unsourced', case when not exists (select 1 from public.question_sources s where s.question_id = q.id) then '' end),
        ('source_without_url', case when exists (select 1 from public.question_sources s join public.content_sources c on c.id = s.source_id
                                                 where s.question_id = q.id and c.url is null and c.kind in ('website', 'official')) then '' end),
        ('media_rights', case when (q.format = 'photo_id' and q.media_path is null)
                                or (q.media_path is not null and (not q.media_rights_verified or q.media_license is null or q.media_credit is null
                                                                  or q.media_alt_fr is null or q.media_alt_en is null)) then '' end),
        ('ai_origin', case when q.origin = 'ai_generated' then '' end),
        ('duplicate_exact', (select string_agg(coalesce(p.content_key, p.id::text), ', ') from pool p
                             where p.id <> q.id and p.norm = q.norm and q.norm <> '')),
        ('similar', (select string_agg(coalesce(p.content_key, p.id::text) || ' (' || public._content_similarity(q.words, p.words) || ')', ', ')
                     from pool p where p.id <> q.id and p.norm <> q.norm and p.words && q.words
                       and public._content_similarity(q.words, p.words) >= 0.6))
      ) i(kind, detail)
      where i.detail is not null
    )
    select jsonb_build_object(
      'checked', (select count(*) from q),
      'counts', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from issues group by kind) c), '{}'),
      'issues', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'key', content_key, 'prompt', prompt_fr, 'status', status,
                                                              'origin', origin, 'kind', kind, 'detail', nullif(detail, '')) order by kind, content_key, id)
                          from (select * from issues order by kind, content_key, id limit v_limit) x), '[]'))
  );
end $$;

-- ---------------------------------------------------------------------------
-- 8. Tableau de suivi de la production (modérateur et plus)
-- ---------------------------------------------------------------------------
create function public.admin_content_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_targets jsonb;
begin
  perform public._require_role('moderator');
  select coalesce((select value from public.app_settings where key = 'content_targets'), '{}'::jsonb) into v_targets;
  return (
    with q as (
      select q.*, public._content_bilingual(q) as bilingual from public.questions q where not public._content_is_demo(q)
    ), d as (
      select d.*, public._destination_missing_sections(d) as missing, public._destination_playable(d) as playable,
             exists (select 1 from public.destination_sources s where s.destination_id = d.id and s.topic <> 'coordinates') as sourced
      from public.destinations d where d.slug not like 'demo-locale-%'
    )
    select jsonb_build_object(
      'targets', v_targets,
      'questions', jsonb_build_object(
        'total', (select count(*) from q where status <> 'archived'),
        'bilingual', (select count(*) from q where status <> 'archived' and bilingual),
        'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from q group by status) s), '{}'),
        'by_origin', coalesce((select jsonb_object_agg(origin, n) from (select origin, count(*) n from q where status <> 'archived' group by origin) s), '{}'),
        'by_difficulty', coalesce((select jsonb_object_agg(difficulty, n) from (select difficulty, count(*) n from q where status <> 'archived' group by difficulty) s), '{}'),
        'by_format', coalesce((select jsonb_object_agg(format, n) from (select format, count(*) n from q where status <> 'archived' group by format) s), '{}'),
        'by_category', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name_fr', c.name_fr, 'name_en', c.name_en,
              'total', (select count(*) from q where q.category_key = c.key and q.status <> 'archived'),
              'validated', (select count(*) from q where q.category_key = c.key and q.status = 'validated'),
              'published', (select count(*) from q where q.category_key = c.key and q.status = 'published'),
              'target', (v_targets -> 'by_category' ->> c.key)::integer) order by c.sort_order)
            from public.quiz_categories c where c.parent_key is null), '[]'),
        'by_region', coalesce((select jsonb_agg(jsonb_build_object('code', r.code,
              'total', (select count(*) from q where q.region_code = r.code and q.status <> 'archived'),
              'validated', (select count(*) from q where q.region_code = r.code and q.status = 'validated'),
              'published', (select count(*) from q where q.region_code = r.code and q.status = 'published'),
              'target', (v_targets -> 'by_region' ->> r.code)::integer) order by r.code)
            from public.regions r), '[]'),
        'national', (select count(*) from q where q.region_code is null and q.status <> 'archived'),
        'demo_excluded', (select count(*) from public.questions x where public._content_is_demo(x))),
      'destinations', jsonb_build_object(
        'total', (select count(*) from d),
        'documented', (select count(*) from d where cardinality(missing) = 0 and summary_fr is not null and summary_en is not null),
        'ready_for_validation', (select count(*) from d where status = 'draft' and cardinality(missing) = 0 and summary_fr is not null
                                   and summary_en is not null and sourced and latitude is not null and coordinates_source_id is not null),
        'published', (select count(*) from d where status = 'published'),
        'playable', (select count(*) from d where playable),
        'incomplete', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'slug', slug, 'name_fr', name_fr, 'region', region_code,
              'status', status, 'missing', to_jsonb(missing), 'summary', summary_fr is not null and summary_en is not null,
              'sourced', sourced, 'coordinates_verified', coordinates_verified) order by region_code, slug)
            from d where cardinality(missing) > 0 or summary_fr is null or summary_en is null or not coordinates_verified), '[]'),
        'demo_excluded', (select count(*) from public.destinations x where x.slug like 'demo-locale-%')),
      'plan', jsonb_build_object(
        'total', (select count(*) from public.destination_plan where status = 'candidate'),
        'rejected', (select count(*) from public.destination_plan where status = 'rejected'),
        'linked', (select count(*) from public.destination_plan where destination_id is not null),
        'by_region', coalesce((select jsonb_agg(jsonb_build_object('code', r.code,
              'planned', (select count(*) from public.destination_plan p where p.region_code = r.code and p.status = 'candidate'),
              'linked', (select count(*) from public.destination_plan p where p.region_code = r.code and p.destination_id is not null),
              'playable', (select count(*) from public.destination_plan p join public.destinations x on x.id = p.destination_id
                           where p.region_code = r.code and public._destination_playable(x))) order by r.code)
            from public.regions r), '[]')),
      'batches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'key', b.key, 'title_fr', b.title_fr, 'title_en', b.title_en,
              'origin', b.origin, 'region', b.region_code, 'category', b.category_key, 'created_at', b.created_at,
              'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.questions x
                                     where x.batch_id = b.id group by status) s), '{}')) order by b.created_at desc)
            from public.content_batches b), '[]')));
end $$;

-- ---------------------------------------------------------------------------
-- 9. Catalogue : consultation et rattachement à une destination
-- ---------------------------------------------------------------------------
create function public.admin_destination_plan(p_region text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_role('moderator');
  return coalesce((
    select jsonb_agg(jsonb_build_object('key', p.key, 'region', p.region_code, 'name_fr', p.name_fr, 'name_en', p.name_en,
      'kind', p.kind, 'department', p.department_fr, 'wave', p.wave, 'basis', p.basis, 'status', p.status, 'notes', p.notes,
      'source', (select jsonb_build_object('title', c.title, 'url', c.url) from public.content_sources c where c.id = p.basis_source_id),
      'destination', (select jsonb_build_object('id', d.id, 'slug', d.slug, 'status', d.status,
                        'missing', to_jsonb(public._destination_missing_sections(d)), 'playable', public._destination_playable(d),
                        'questions', (select count(*) from public.questions q where q.destination_id = d.id and q.status <> 'archived'))
                      from public.destinations d where d.id = p.destination_id))
      order by p.region_code, p.wave, p.name_fr)
    from public.destination_plan p where p_region is null or p.region_code = p_region), '[]');
end $$;

create function public.admin_plan_update(p_key text, p_destination_slug text, p_status text, p_notes text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_dest uuid;
begin
  perform public._require_role('admin');
  if not exists (select 1 from public.destination_plan where key = p_key) then
    raise exception 'plan_not_found' using errcode = 'P0002';
  end if;
  if p_status not in ('candidate', 'rejected') then
    raise exception 'invalid_request' using errcode = '22023';
  end if;
  if nullif(p_destination_slug, '') is not null then
    select id into v_dest from public.destinations where slug = p_destination_slug;
    if v_dest is null then raise exception 'unknown_destination' using errcode = 'P0002'; end if;
    if not exists (select 1 from public.destinations d join public.destination_plan p on p.key = p_key
                   where d.id = v_dest and d.region_code = p.region_code) then
      raise exception 'region_mismatch' using errcode = '23514';
    end if;
  end if;
  if p_status = 'rejected' and coalesce(btrim(p_notes), '') = '' then
    raise exception 'plan_reason_required' using errcode = '22023';
  end if;
  update public.destination_plan set destination_id = v_dest, status = p_status, notes = nullif(btrim(p_notes), ''),
    updated_at = now(), updated_by = auth.uid()
  where key = p_key;
  return (select x from jsonb_array_elements(public.admin_destination_plan(null)) x where x ->> 'key' = p_key);
end $$;

-- ---------------------------------------------------------------------------
-- Droits
-- ---------------------------------------------------------------------------
revoke execute on function public.admin_import_questions(jsonb, jsonb, boolean), public.admin_batch_set_status(uuid, text, text),
  public.admin_content_quality(uuid, integer), public.admin_content_dashboard(), public.admin_destination_plan(text),
  public.admin_plan_update(text, text, text, text) from public, anon;
grant execute on function public.admin_import_questions(jsonb, jsonb, boolean), public.admin_batch_set_status(uuid, text, text),
  public.admin_content_quality(uuid, integer), public.admin_content_dashboard(), public.admin_destination_plan(text),
  public.admin_plan_update(text, text, text, text) to authenticated;
