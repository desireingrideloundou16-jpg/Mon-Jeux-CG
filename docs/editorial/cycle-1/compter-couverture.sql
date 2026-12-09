-- Comptage de la couverture d'un cycle — LECTURE SEULE (aucune écriture).
--
-- Usage : à lancer sur la base locale ou de préproduction avec un compte autorisé.
-- Les résultats se reportent dans tableau-couverture-cycle-1.xlsx, blocs RÉDIGÉES à PUBLIÉES.
--
-- Convention : les lots d'un cycle ont une clé préfixée par le cycle (`c01-`).
-- Une question saisie directement dans le back-office, sans lot, n'est pas comptée ici :
-- la passer par un lot ou la compter à la main.
--
-- Définitions (identiques à la feuille Synthèse) :
--   rédigée   = origine human, statut différent de archived ;
--   vérifiée  = rédigée avec un avis « approve » sur sa version courante, ou statut validated ou published ;
--   validée   = statut validated ou published ;
--   publiée   = statut published.
-- Une question ai_generated n'est jamais comptée.

with q as (
  select q.id,
         q.category_key,
         coalesce(q.region_code, 'NAT') as zone,
         q.status,
         q.version
  from public.questions q
  join public.content_batches b on b.id = q.batch_id
  where b.key like 'c01-%'          -- à adapter pour chaque cycle
    and q.origin = 'human'
    and q.status <> 'archived'
)
select q.category_key as categorie,
       q.zone,
       count(*) as redigees,
       count(*) filter (
         where q.status in ('validated', 'published')
            or exists (
              select 1
              from public.question_reviews r
              where r.question_id = q.id
                and r.version = q.version
                and r.verdict = 'approve'
            )
       ) as verifiees,
       count(*) filter (where q.status in ('validated', 'published')) as validees,
       count(*) filter (where q.status = 'published') as publiees
from q
group by 1, 2
order by 1, 2;
