-- =============================================================================
-- 0027 — Médias éditoriaux privés : seuls les médias publiés et autorisés sont lisibles
-- =============================================================================
-- Avant : les compartiments « destinations », « questions » et « collections » étaient publics.
-- Une photo en brouillon (droits non vérifiés) restait lisible par quiconque connaissait son
-- adresse exacte, même si elle n'était listée nulle part.
--
-- Après :
--   * les trois compartiments deviennent PRIVÉS (aucun fichier déplacé ni supprimé : seule la
--     lecture publique par adresse directe cesse) ;
--   * l'équipe éditoriale (modérateur et au-delà) lit tous les fichiers de ces compartiments
--     (brouillons compris), par lien signé temporaire ;
--   * tout autre visiteur ou joueur ne peut obtenir un lien signé temporaire QUE pour un média
--     effectivement publié et dont les droits sont vérifiés :
--       - destinations : photo `published` avec `rights_verified` ;
--       - questions    : question `published` avec `media_rights_verified` ;
--       - collections  : carte d'une collection publiée avec `image_rights_verified`.
--   * l'envoi, la modification et la suppression restent régis par les politiques existantes
--     (administrateur, préfixe imposé, photo publiée intouchable).
-- Le compartiment « avatars » (fonction retirée en 0017, plus aucun envoi possible) est inchangé.
-- Les blocs Storage sont ignorés si le schéma storage est absent (comme les migrations précédentes).

-- Indique si un fichier Storage correspond à un média publié et autorisé. Ne renvoie qu'un booléen
-- pour un chemin donné : ne révèle aucune donnée de la question ni de la fiche.
create function public.media_is_public(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'destinations' then exists (
      select 1 from public.destination_photos p
      where p.storage_path = p_name and p.status = 'published' and p.rights_verified)
    when 'questions' then exists (
      select 1 from public.questions q
      where q.media_path = p_name and q.status = 'published' and q.media_rights_verified)
    when 'collections' then exists (
      select 1 from public.collection_cards c join public.collections k on k.key = c.collection_key
      where c.image_path = p_name and k.is_published and c.image_rights_verified)
    else false
  end
$$;
revoke execute on function public.media_is_public(text, text) from public;
grant execute on function public.media_is_public(text, text) to anon, authenticated;

do $storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'Schéma storage absent : compartiments médias inchangés (environnement de test).';
    return;
  end if;
  update storage.buckets set public = false where id in ('destinations', 'questions', 'collections');
  execute $p$
    create policy media_staff_read on storage.objects for select to authenticated
      using (bucket_id in ('destinations', 'questions', 'collections') and (select public.has_admin_role('moderator')))
  $p$;
  execute $p$
    create policy media_published_read on storage.objects for select to anon, authenticated
      using (bucket_id in ('destinations', 'questions', 'collections') and public.media_is_public(bucket_id, name))
  $p$;
end
$storage$;
