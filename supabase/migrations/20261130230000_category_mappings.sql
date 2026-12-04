-- Correspondance des catégories entre les membres d'un espace partagé
-- (modale app/ModaleCartographieCategories.tsx, bureau web) — demande
-- explicite de Maëlys du 2026-11-30. Migration ADDITIVE uniquement
-- (if not exists, drop policy if exists + create policy, create or replace
-- function), rejouable sans erreur.
--
-- Une ligne = une paire (catégorie de l'auteur, catégorie du partenaire)
-- dans un espace, avec un nom de "foyer" optionnel. Écrite UNIQUEMENT par
-- utils/espacePartage.ts::enregistrerCorrespondancesCategories, en
-- INSERT ... ON CONFLICT DO NOTHING. Aucune policy UPDATE ni DELETE en V1.
-- [Note du 2026-12-04, commentaire seulement, SQL inchangé] : n'est plus
-- vrai pour DELETE — policy category_mappings_delete_auteur ajoutée le
-- 2026-11-30 (20261130233000_category_mappings_delete.sql), et suppression
-- au départ d'un membre par trigger (20261204120000_category_mappings_
-- depart_membre.sql). Toujours aucune policy UPDATE.

create table if not exists public.category_mappings (
  id uuid primary key default gen_random_uuid(),
  espace_id uuid not null references public.espaces_partages(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  user_category_id uuid not null references public.enveloppes(id) on delete cascade,
  partner_category_id uuid not null references public.enveloppes(id) on delete cascade,
  nom_foyer text,
  created_at timestamptz not null default now(),
  constraint category_mappings_paire_unique
    unique (espace_id, user_category_id, partner_category_id)
);

create index if not exists category_mappings_espace_idx
  on public.category_mappings (espace_id);

alter table public.category_mappings enable row level security;

drop policy if exists category_mappings_select_membres on public.category_mappings;
create policy category_mappings_select_membres on public.category_mappings
  for select using (public.est_membre_espace(espace_id));

-- security definer : les enveloppes du partenaire ne sont pas lisibles en
-- RLS directe par l'appelant. search_path figé (pas de substitution de
-- fonction/table). Revalide auth.uid() en interne : l'APPELANT doit être
-- membre de l'espace, et le PROPRIÉTAIRE de l'enveloppe doit être un AUTRE
-- membre de ce même espace (jamais l'enveloppe d'un utilisateur extérieur).
create or replace function public.enveloppe_du_partenaire_dans_espace(
  p_enveloppe_id uuid,
  p_espace_id uuid
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select user_id into v_owner from public.enveloppes where id = p_enveloppe_id;
  return v_owner is not null
    and auth.uid() is not null
    and v_owner <> auth.uid()
    and public.est_membre_espace(p_espace_id)
    and exists (
      select 1 from public.membres_espace m
      where m.espace_id = p_espace_id
        and m.user_id = v_owner
    );
end;
$$;

drop policy if exists category_mappings_insert_auteur on public.category_mappings;
create policy category_mappings_insert_auteur on public.category_mappings
  for insert with check (
    user_id = auth.uid()
    and public.est_membre_espace(espace_id)
    and (select e.user_id from public.enveloppes e where e.id = user_category_id) = auth.uid()
    and public.enveloppe_du_partenaire_dans_espace(partner_category_id, espace_id)
  );
