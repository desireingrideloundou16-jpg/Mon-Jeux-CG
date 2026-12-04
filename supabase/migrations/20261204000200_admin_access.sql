-- =============================================================================
-- Migration 0002 — Back-office : rôles, invitations, journal d'audit
-- Cahier des charges : §14.1, §19.5, §19.7
-- Accès uniquement sur invitation ; aucun compte privilégié codé en dur.
-- NE PAS appliquer à un projet distant sans l'accord du porteur du projet.
-- =============================================================================

-- L'ordre des valeurs définit la hiérarchie : moderator < admin < super_admin.
create type public.admin_role as enum ('moderator', 'admin', 'super_admin');

-- ---------------------------------------------------------------------------
-- Membres du back-office
-- ---------------------------------------------------------------------------
create table public.admin_members (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       public.admin_role not null,
  status     text not null default 'active' check (status in ('active', 'suspended')),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger admin_members_updated_at before update on public.admin_members
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Invitations personnelles, limitées dans le temps, révocables
-- Seul le hachage SHA-256 du jeton est conservé.
-- ---------------------------------------------------------------------------
create table public.admin_invitations (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role        public.admin_role not null,
  token_hash  bytea not null unique,
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at  timestamptz,
  constraint admin_invitations_expiry check (expires_at > created_at),
  constraint admin_invitations_single_outcome check (accepted_at is null or revoked_at is null)
);
create index admin_invitations_pending_email_idx on public.admin_invitations (email)
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------------
-- Journal d'audit (ajout uniquement)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,
  target_type text,
  target_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);

create function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_logs_are_append_only' using errcode = '42501';
end $$;
revoke execute on function public.audit_logs_immutable() from public, anon, authenticated;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

create function public._audit(p_action text, p_target_type text, p_target_id text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
$$;
revoke execute on function public._audit(text, text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Rôle courant (utilisé par les politiques RLS)
-- ---------------------------------------------------------------------------
create function public.current_admin_role() returns public.admin_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.admin_members m
  where m.user_id = auth.uid() and m.status = 'active';
$$;

create function public.has_admin_role(p_min public.admin_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_admin_role() >= p_min, false);
$$;

revoke execute on function public.current_admin_role() from public, anon;
revoke execute on function public.has_admin_role(public.admin_role) from public, anon;
grant execute on function public.current_admin_role() to authenticated;
grant execute on function public.has_admin_role(public.admin_role) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS : lecture seule pour les clients ; toute écriture passe par les fonctions.
-- ---------------------------------------------------------------------------
alter table public.admin_members enable row level security;
alter table public.admin_invitations enable row level security;
alter table public.audit_logs enable row level security;

revoke all on table public.admin_members, public.admin_invitations, public.audit_logs from anon, authenticated;
grant select on table public.admin_members, public.admin_invitations, public.audit_logs to authenticated;

create policy admin_members_read on public.admin_members for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_admin_role('super_admin')));
create policy admin_invitations_read on public.admin_invitations for select to authenticated
  using ((select public.has_admin_role('super_admin')));
create policy audit_logs_read on public.audit_logs for select to authenticated
  using ((select public.has_admin_role('admin')));

-- ---------------------------------------------------------------------------
-- Fonctions d'administration
-- ---------------------------------------------------------------------------

-- Création d'une invitation (super administrateur uniquement).
-- Renvoie le jeton en clair UNE seule fois.
create function public.admin_create_invitation(
  p_email text, p_role public.admin_role, p_ttl_hours integer default 72
) returns table (id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_email   text := lower(btrim(p_email));
  v_token   text;
  v_id      uuid;
  v_expires timestamptz;
begin
  if not public.has_admin_role('super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_ttl_hours is null or p_ttl_hours < 1 or p_ttl_hours > 168 then
    raise exception 'invalid_ttl' using errcode = '22023';
  end if;
  if exists (select 1 from public.admin_members m join auth.users u on u.id = m.user_id
             where lower(u.email) = v_email) then
    raise exception 'already_member' using errcode = '23505';
  end if;

  -- Une seule invitation en attente par adresse : les précédentes sont révoquées.
  update public.admin_invitations i set revoked_at = now()
  where i.email = v_email and i.accepted_at is null and i.revoked_at is null;

  -- 2 × UUID v4 = 244 bits aléatoires issus du générateur cryptographique de PostgreSQL.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(hours => p_ttl_hours);

  insert into public.admin_invitations (email, role, token_hash, invited_by, expires_at)
  values (v_email, p_role, sha256(convert_to(v_token, 'UTF8')), auth.uid(), v_expires)
  returning admin_invitations.id into v_id;

  perform public._audit('admin_invitation.created', 'admin_invitation', v_id::text,
                        jsonb_build_object('email', v_email, 'role', p_role, 'ttl_hours', p_ttl_hours));

  return query select v_id, v_token, v_expires;
end $$;

-- Révocation d'une invitation en attente.
create function public.admin_revoke_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_admin_role('super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.admin_invitations set revoked_at = now()
  where id = p_id and accepted_at is null and revoked_at is null;
  if not found then
    raise exception 'invitation_not_pending' using errcode = 'P0002';
  end if;
  perform public._audit('admin_invitation.revoked', 'admin_invitation', p_id::text, '{}'::jsonb);
end $$;

-- Acceptation par la personne invitée, connectée avec l'adresse invitée et vérifiée.
create function public.accept_admin_invitation(p_token text) returns public.admin_role
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_user record;
  v_inv  public.admin_invitations;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select u.email, u.email_confirmed_at into v_user from auth.users u where u.id = v_uid;
  if not found or v_user.email_confirmed_at is null then
    raise exception 'email_not_confirmed' using errcode = '42501';
  end if;

  select * into v_inv from public.admin_invitations
  where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
  for update;

  -- Message volontairement identique pour tous les cas, afin de ne rien révéler.
  if not found or v_inv.revoked_at is not null or v_inv.accepted_at is not null
     or v_inv.expires_at <= now() or v_inv.email <> lower(v_user.email) then
    raise exception 'invalid_invitation' using errcode = '42501';
  end if;
  if exists (select 1 from public.admin_members where user_id = v_uid) then
    raise exception 'already_member' using errcode = '23505';
  end if;

  insert into public.admin_members (user_id, role, invited_by)
  values (v_uid, v_inv.role, v_inv.invited_by);
  update public.admin_invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;

  perform public._audit('admin_invitation.accepted', 'admin_invitation', v_inv.id::text,
                        jsonb_build_object('role', v_inv.role));
  return v_inv.role;
end $$;

-- Suspension / réactivation d'un membre (super administrateur, jamais sur soi-même).
create function public.admin_set_member_status(p_user_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_admin_role('super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot_change_own_status' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.admin_members set status = p_status where user_id = p_user_id;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;
  perform public._audit('admin_member.status_changed', 'admin_member', p_user_id::text,
                        jsonb_build_object('status', p_status));
end $$;

revoke execute on function public.admin_create_invitation(text, public.admin_role, integer) from public, anon;
revoke execute on function public.admin_revoke_invitation(uuid) from public, anon;
revoke execute on function public.accept_admin_invitation(text) from public, anon;
revoke execute on function public.admin_set_member_status(uuid, text) from public, anon;
grant execute on function public.admin_create_invitation(text, public.admin_role, integer) to authenticated;
grant execute on function public.admin_revoke_invitation(uuid) to authenticated;
grant execute on function public.accept_admin_invitation(text) to authenticated;
grant execute on function public.admin_set_member_status(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Amorçage du PREMIER super administrateur.
-- Fonctionne une seule fois (tant qu'aucun super administrateur n'existe).
-- Non appelable par les clients : à exécuter par le propriétaire du projet depuis
-- l'éditeur SQL de Supabase, pour un compte déjà créé et dont l'e-mail est vérifié.
-- ---------------------------------------------------------------------------
create function public.bootstrap_super_admin(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
begin
  if exists (select 1 from public.admin_members where role = 'super_admin') then
    raise exception 'super_admin_already_exists' using errcode = '42501';
  end if;
  select id into v_uid from auth.users
  where lower(email) = lower(btrim(p_email)) and email_confirmed_at is not null;
  if v_uid is null then
    raise exception 'confirmed_user_not_found' using errcode = 'P0002';
  end if;
  insert into public.admin_members (user_id, role) values (v_uid, 'super_admin');
  insert into public.audit_logs (actor_id, action, target_type, target_id)
  values (null, 'admin_member.bootstrap_super_admin', 'admin_member', v_uid::text);
  return v_uid;
end $$;
revoke execute on function public.bootstrap_super_admin(text) from public, anon, authenticated, service_role;
