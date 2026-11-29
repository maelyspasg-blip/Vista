import type { ColonneFlux, LienFlux, NoeudFlux } from "../app/GraphiqueFlux";

// RÈGLE À NE JAMAIS CASSER — UN SEUL NŒUD PAR LIBELLÉ ET PAR COLONNE
// (2026-11-28, demande explicite) : avant d'être passées à GraphiqueFlux,
// les colonnes sont dédoublonnées par libellé (trim + casse ignorée) —
// ex. plusieurs "Autres" (reste de détail de différentes catégories) en
// colonne Destination ne forment plus qu'un nœud. Montants additionnés,
// liens redirigés vers le nœud conservé (le 1er rencontré) puis fusionnés
// quand ils relient les mêmes nœuds (montants additionnés). Un nœud issu
// de plusieurs groupes perd son groupeId (singleton) : il n'appartient
// plus à une seule catégorie. Calcul pur, aucune écriture Supabase
// autorisée dans ce fichier. GraphiqueFlux lui-même n'est pas modifié.
export type DonneesFlux = {
  colonnes: ColonneFlux[];
  liens: LienFlux[];
  idsNoeudsDirects?: string[];
  variationParNoeud?: Record<string, number | null>;
};

const cleLibelle = (label: string) => label.trim().toLowerCase();

export function fusionnerNoeudsFluxParLibelle(d: DonneesFlux): DonneesFlux {
  const remplacement = new Map<string, string>();
  const fusionnes = new Set<string>();

  const colonnes = d.colonnes.map((col) => {
    const parLibelle = new Map<string, NoeudFlux>();
    const ordre: string[] = [];
    col.noeuds.forEach((n) => {
      const cle = cleLibelle(n.label);
      const existant = parLibelle.get(cle);
      if (!existant) {
        parLibelle.set(cle, { ...n });
        ordre.push(cle);
        remplacement.set(n.id, n.id);
        return;
      }
      existant.montant += n.montant;
      if (existant.groupeId !== n.groupeId) existant.groupeId = undefined;
      remplacement.set(n.id, existant.id);
      fusionnes.add(existant.id);
    });
    return { ...col, noeuds: ordre.map((c) => parLibelle.get(c)!) };
  });

  const versId = (id: string) => remplacement.get(id) ?? id;
  const liensParPaire = new Map<string, LienFlux>();
  d.liens.forEach((l) => {
    const sourceId = versId(l.sourceId);
    const destId = versId(l.destId);
    const cle = `${sourceId}→${destId}`;
    const existant = liensParPaire.get(cle);
    if (existant) existant.montant += l.montant;
    else liensParPaire.set(cle, { sourceId, destId, montant: l.montant });
  });

  const idsNoeudsDirects = d.idsNoeudsDirects
    ? [...new Set(d.idsNoeudsDirects.map(versId))]
    : undefined;

  let variationParNoeud: Record<string, number | null> | undefined;
  if (d.variationParNoeud) {
    variationParNoeud = {};
    for (const [id, v] of Object.entries(d.variationParNoeud)) {
      const cible = versId(id);
      // Variation d'un nœud fusionné : non significative (mélange de
      // catégories) — retirée plutôt qu'à moitié juste.
      variationParNoeud[cible] = fusionnes.has(cible) ? null : v;
    }
  }

  return {
    colonnes,
    liens: [...liensParPaire.values()],
    idsNoeudsDirects,
    variationParNoeud,
  };
}
