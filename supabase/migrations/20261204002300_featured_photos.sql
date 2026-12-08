-- Migration complémentaire 0023 : photographies mises en avant (accueil, écrans de chargement,
-- présentation des régions, album, événements), choisies et remplacées depuis le back-office.
--
-- Une photo mise en avant est TOUJOURS une photo de destination existante (migration 0006) :
-- elle garde son crédit, sa licence, sa source et ses textes alternatifs FR/EN. Elle n'est servie
-- aux joueurs que si elle est publiée, si ses droits sont vérifiés et si sa destination est
-- publiée ; l'affectation d'une photo dont les droits ne sont pas vérifiés est refusée.

create table public.featured_photos (
  slot       text not null check (slot ~ '^(home|loading|album|event|region_(AD|CE|ES|EN|LT|NO|NW|OU|SU|SW))$'),
  photo_id   uuid not null references public.destination_photos (id) on delete cascade,
  sort_order integer not null default 0 check (sort_order between 0 and 99),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  primary key (slot, photo_id)
);
alter table public.featured_photos enable row level security;
-- Lecture directe : équipe éditoriale ; joueurs : uniquement par la fonction featured_photos().
create policy featured_photos_staff_read on public.featured_photos for select to authenticated
  using ((select public.has_admin_role('moderator')));

-- Photos servies aux joueurs pour un emplacement (droits vérifiés, tout publié).
create function public.featured_photos(p_slot text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'path', p.storage_path, 'alt_fr', p.alt_fr, 'alt_en', p.alt_en, 'caption_fr', p.caption_fr, 'caption_en', p.caption_en,
      'credit', p.credit, 'license', p.license,
      'destination', jsonb_build_object('slug', d.slug, 'name_fr', d.name_fr, 'name_en', d.name_en, 'region', d.region_code),
      'source', (select jsonb_build_object('title', c.title, 'url', c.url) from public.content_sources c where c.id = p.source_id))
    order by f.sort_order, p.id), '[]')
  from public.featured_photos f
  join public.destination_photos p on p.id = f.photo_id
  join public.destinations d on d.id = p.destination_id
  where f.slot = p_slot and p.status = 'published' and p.rights_verified and d.status = 'published'
    and p.alt_fr is not null and p.alt_en is not null and p.credit is not null and p.license is not null
$$;

-- Back-office : état de tous les emplacements (photos affectées et servies ou non, avec le motif).
create function public.admin_featured_photos() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'slot', f.slot, 'photo_id', p.id, 'path', p.storage_path, 'sort_order', f.sort_order,
      'alt_fr', p.alt_fr, 'credit', p.credit, 'license', p.license,
      'destination', d.name_fr, 'served', p.status = 'published' and p.rights_verified and d.status = 'published',
      'reason', case when not p.rights_verified then 'rights_unverified' when p.status <> 'published' then 'photo_unpublished'
                     when d.status <> 'published' then 'destination_unpublished' end)
    order by f.slot, f.sort_order, p.id)
    from public.featured_photos f join public.destination_photos p on p.id = f.photo_id join public.destinations d on d.id = p.destination_id), '[]');
end $$;

-- Remplace la liste d'un emplacement (ordre = ordre du tableau). Liste vide : emplacement vidé.
create function public.admin_featured_set(p_slot text, p_photo_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_i integer := 0;
begin
  if not public.has_admin_role('admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_slot is null or p_slot !~ '^(home|loading|album|event|region_(AD|CE|ES|EN|LT|NO|NW|OU|SU|SW))$' then
    raise exception 'invalid_slot' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_photo_ids), 0) > 20 then raise exception 'too_many_photos' using errcode = '22023'; end if;
  foreach v_id in array coalesce(p_photo_ids, '{}') loop
    if not exists (select 1 from public.destination_photos where id = v_id) then
      raise exception 'photo_not_found' using errcode = 'P0002';
    end if;
    if not exists (select 1 from public.destination_photos where id = v_id and rights_verified) then
      raise exception 'photo_rights_unverified' using errcode = '23514';
    end if;
  end loop;
  delete from public.featured_photos where slot = p_slot;
  foreach v_id in array coalesce(p_photo_ids, '{}') loop
    insert into public.featured_photos (slot, photo_id, sort_order, created_by) values (p_slot, v_id, v_i, auth.uid())
    on conflict do nothing;
    v_i := v_i + 1;
  end loop;
  return (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(public.admin_featured_photos()) x where x ->> 'slot' = p_slot);
end $$;

-- Back-office : photos éligibles (publiées, droits vérifiés, destination publiée) pour le choix.
create function public.admin_featured_candidates() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_role('moderator') then raise exception 'forbidden' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'photo_id', p.id, 'path', p.storage_path, 'alt_fr', p.alt_fr, 'credit', p.credit, 'license', p.license,
      'destination', d.name_fr, 'region', d.region_code)
    order by d.region_code, d.name_fr, p.sort_order, p.id)
    from public.destination_photos p join public.destinations d on d.id = p.destination_id
    where p.status = 'published' and p.rights_verified and d.status = 'published'), '[]');
end $$;

revoke all on function public.featured_photos(text), public.admin_featured_photos(), public.admin_featured_set(text, uuid[]),
  public.admin_featured_candidates() from public;
grant execute on function public.featured_photos(text) to anon, authenticated;
grant execute on function public.admin_featured_photos(), public.admin_featured_set(text, uuid[]), public.admin_featured_candidates() to authenticated;
