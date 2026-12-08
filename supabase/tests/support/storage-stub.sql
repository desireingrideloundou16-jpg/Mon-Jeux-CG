-- Émulation MINIMALE du schéma Supabase Storage (tests locaux PGlite), chargée seulement
-- par createTestDb({ storage: true }). Reprend la forme des tables réelles et les droits
-- que Supabase accorde aux rôles clients : ce sont les politiques RLS de nos migrations qui
-- doivent restreindre l'accès. (La taille maximale et les types de fichiers des compartiments
-- sont appliqués par l'API Storage elle-même, pas par la base : vérifiés séparément.)
create schema storage;
create table storage.buckets (
  id                 text primary key,
  name               text not null unique,
  owner              uuid,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);
create table storage.objects (
  id               uuid primary key default gen_random_uuid(),
  bucket_id        text references storage.buckets (id),
  name             text,
  owner            uuid,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata         jsonb,
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
