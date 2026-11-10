-- STATS COUPLE — RATIO PERSONNALISÉ SANS AMBIGUÏTÉ (P088, 2026-11-10,
-- validé par Maëlys). Additive uniquement : une colonne, une fonction, un
-- trigger — rien n'est supprimé ni réécrit dans les données existantes.
--
-- RÈGLE À NE JAMAIS CASSER — ratio_personnalise EST RELATIF À CELUI QUI
-- L'ÉCRIT ("part de MON partenaire"), ratio_part_invite EST ABSOLU ("part du
-- membre invité", role <> 'proprietaire') : la seule source fiable pour
-- traduire l'un en l'autre est l'identité de l'auteur de l'écriture,
-- connue UNIQUEMENT au moment de l'UPDATE (auth.uid()). D'où ce trigger,
-- plutôt qu'une conversion côté client ou une RPC v2 :
--   - il se déclenche à CHAQUE appel de modifier_mode_balance_espace (la
--     RPC liste toujours ratio_personnalise dans son SET — "UPDATE OF"
--     tire même si la valeur ne change pas), donc aussi depuis une
--     ANCIENNE version de l'app : le dernier réglage gagne toujours, quelle
--     que soit la version qui l'a fait ;
--   - auth.uid() nul (SQL lancé depuis le dashboard) ou appelant non
--     membre de CET espace → ratio_part_invite laissé tel quel.
-- Lecture côté app (app/EspacePartageContext.tsx) : ratio_part_invite s'il
-- est renseigné, sinon ratio_personnalise lu comme avant P080.
alter table public.espaces_partages
  add column if not exists ratio_part_invite numeric;

create or replace function public.maj_ratio_part_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_ratio numeric;
begin
  if auth.uid() is null then
    return new;
  end if;

  select m.role into v_role
  from public.membres_espace m
  where m.espace_id = new.id
    and m.user_id = auth.uid()
  limit 1;

  if v_role is null then
    return new;
  end if;

  v_ratio := greatest(0, least(1, coalesce(new.ratio_personnalise, 0.5)));
  new.ratio_part_invite := case
    when v_role = 'proprietaire' then v_ratio
    else 1 - v_ratio
  end;
  return new;
end;
$$;

create or replace trigger trg_maj_ratio_part_invite
  before update of ratio_personnalise on public.espaces_partages
  for each row
  execute function public.maj_ratio_part_invite();
