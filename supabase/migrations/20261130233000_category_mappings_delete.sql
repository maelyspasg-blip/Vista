-- Suppression d'une liaison de catégories (category_mappings) par son
-- AUTEUR uniquement, membre de l'espace. Policy appliquée en production par
-- Maëlys le 2026-11-30 ; ce fichier en garde la trace à l'identique
-- (lue dans pg_policies). Additive : drop policy if exists + create policy.
-- Côté client : utils/espacePartage.ts::supprimerMappingCategorie (filtre
-- user_id explicite, confirmation dans l'UI, journal audit_operations).

drop policy if exists category_mappings_delete_auteur on public.category_mappings;
create policy category_mappings_delete_auteur on public.category_mappings
  for delete using (
    user_id = auth.uid()
    and public.est_membre_espace(espace_id)
  );
