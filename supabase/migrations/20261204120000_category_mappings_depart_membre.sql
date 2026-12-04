-- Départ d'un membre d'un espace partagé : suppression en cascade des
-- liaisons de catégories (category_mappings) qui le concernent — décision
-- explicite de Maëlys du 2026-12-04.
--
-- Sans ce trigger, un membre qui quitte un espace (≥ 3 membres :
-- quitter_espace_partage() ne retire QUE sa ligne membres_espace) laisse
-- derrière lui des liaisons que plus personne ne peut supprimer : la policy
-- category_mappings_delete_auteur exige user_id = auth.uid() ET
-- est_membre_espace(espace_id), que l'auteur parti ne remplit plus et que
-- les membres restants ne remplissent pas (ils n'en sont pas l'auteur).
-- La dissolution d'un espace (2 membres) était déjà couverte par
-- `on delete cascade` sur category_mappings.espace_id.
--
-- Supprimées, DANS l'espace quitté uniquement (filtre espace_id étroit) :
--   - les liaisons créées par le membre parti (user_id = old.user_id) ;
--   - les liaisons des autres membres qui pointent vers une catégorie du
--     membre parti (partner_category_id ∈ ses enveloppes) — elles visent une
--     catégorie qui n'est plus visible dans l'espace.
-- Jamais aucune autre ligne : ni enveloppes, ni transactions, ni un autre
-- espace.
--
-- RÈGLE À NE JAMAIS CASSER — security definer SANS revalidation de
-- auth.uid() : fonction TRIGGER, jamais appelable en RPC (returns trigger),
-- sans aucun paramètre client — l'identité du membre vient de OLD, une ligne
-- dont la suppression a déjà été autorisée (RLS de membres_espace, ou
-- quitter_espace_partage() qui revalide auth.uid()). security definer est
-- nécessaire : au moment du trigger le membre n'est plus membre, la RLS
-- DELETE de category_mappings refuserait la suppression.
-- Journal audit_operations best-effort (bloc exception isolé : un échec du
-- log — ex. FK auth.users pendant une suppression de compte — n'annule
-- jamais la suppression elle-même).
--
-- Migration ADDITIVE : create or replace function + create or replace
-- trigger (Postgres ≥ 14), rejouable sans erreur. Aucune donnée existante
-- touchée à l'application de la migration.

create or replace function public.supprimer_category_mappings_depart_membre()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  if old.espace_id is null or old.user_id is null then
    return old;
  end if;

  with supprimees as (
    delete from public.category_mappings cm
    where cm.espace_id = old.espace_id
      and (
        cm.user_id = old.user_id
        or cm.partner_category_id in (
          select e.id from public.enveloppes e where e.user_id = old.user_id
        )
      )
    returning cm.id
  )
  select coalesce(array_agg(id), '{}') into v_ids from supprimees;

  if coalesce(array_length(v_ids, 1), 0) > 0 then
    begin
      insert into public.audit_operations (user_id, operation, details)
      values (
        old.user_id,
        'suppression_correspondances_depart_espace',
        jsonb_build_object(
          'espace_id', old.espace_id,
          'membre_parti', old.user_id,
          'declenche_par', auth.uid(),
          'nb', array_length(v_ids, 1),
          'mapping_ids', to_jsonb(v_ids)
        )
      );
    exception when others then
      null;
    end;
  end if;

  return old;
end;
$$;

revoke all on function public.supprimer_category_mappings_depart_membre()
  from public, anon, authenticated;

create or replace trigger membres_espace_depart_supprime_category_mappings
  after delete on public.membres_espace
  for each row
  execute function public.supprimer_category_mappings_depart_membre();
