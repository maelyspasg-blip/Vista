// RÈGLE À NE JAMAIS CASSER — PROJECTION D'UN OBJECTIF (2026-11-29, survol
// bureau web) : phrase d'estimation affichée au survol d'un objectif.
// Calcul pur, aucune écriture Supabase autorisée dans ce fichier.
//
// Un objectif n'a PAS d'échéance en base (pas de date cible) : "en retard"
// ne peut donc se mesurer que contre son versement mensuel prévu
// (`recurrent` + `montantMensuel`) — en retard = le jour de versement de ce
// mois est passé, aucun versement n'est enregistré pour ce mois
// (`dernierVersement`) et la contribution du mois reste sous le montant
// prévu. Rythme mensuel = montant mensuel prévu s'il existe, sinon
// moyenne réelle (montant actuel / nombre de mois depuis la première
// apparition dans les snapshots, mois en cours compris), sinon la
// contribution du mois. Sans rythme : aucune date inventée.
export type EtatProjectionObjectif = "atteint" | "en-route" | "en-retard" | "inconnu";

type ObjectifProjection = {
  id: string;
  cible: number;
  actuel: number;
  recurrent?: boolean;
  montantMensuel?: number;
  jourDuMois?: number;
  dernierVersement?: { mois: number; annee: number } | null;
  contributionMois: number;
};

type SnapshotProjection = {
  mois: number;
  annee: number;
  objectifs: { id: string; actuel: number }[];
};

const indexMois = (annee: number, mois: number) => annee * 12 + mois;

// Nombre de mois (mois en cours compris) depuis la première apparition de
// l'objectif avec un montant > 0 dans les mois archivés ; 1 si jamais vu.
function nbMoisDepuisDebut(
  id: string,
  historiques: SnapshotProjection[],
  aujourdhui: Date,
): number {
  const premiers = historiques
    .filter((s) => s.objectifs.some((o) => o.id === id && o.actuel > 0))
    .map((s) => indexMois(s.annee, s.mois));
  if (premiers.length === 0) return 1;
  const debut = Math.min(...premiers);
  return Math.max(1, indexMois(aujourdhui.getFullYear(), aujourdhui.getMonth()) - debut + 1);
}

export function projectionObjectif(
  o: ObjectifProjection,
  historiques: SnapshotProjection[],
  aujourdhui: Date,
  formater: (v: number) => string | number,
): { etat: EtatProjectionObjectif; texte: string } | null {
  if (o.cible <= 0) return null;
  const nbMois = nbMoisDepuisDebut(o.id, historiques, aujourdhui);
  if (o.actuel >= o.cible) {
    // Durée jusqu'au mois où l'objectif a été ATTEINT (premier mois archivé
    // où actuel ≥ cible), jamais jusqu'à aujourd'hui — sinon le chiffre
    // grossissait chaque mois après l'atteinte. Jamais atteint dans un mois
    // archivé : atteint ce mois-ci (nbMois, mois en cours compris).
    const moisAtteinte = historiques
      .filter((s) => s.objectifs.some((x) => x.id === o.id && x.actuel >= o.cible))
      .map((s) => indexMois(s.annee, s.mois));
    const debuts = historiques
      .filter((s) => s.objectifs.some((x) => x.id === o.id && x.actuel > 0))
      .map((s) => indexMois(s.annee, s.mois));
    const duree =
      moisAtteinte.length > 0 && debuts.length > 0
        ? Math.max(1, Math.min(...moisAtteinte) - Math.min(...debuts) + 1)
        : nbMois;
    return {
      etat: "atteint",
      texte: `Objectif atteint ! Mis de côté en ${duree} mois.`,
    };
  }
  const restant = o.cible - o.actuel;
  const mensuelPrevu = o.recurrent && (o.montantMensuel ?? 0) > 0 ? o.montantMensuel! : 0;
  if (mensuelPrevu > 0) {
    const verseCeMois =
      o.dernierVersement?.mois === aujourdhui.getMonth() &&
      o.dernierVersement?.annee === aujourdhui.getFullYear();
    const echeancePassee = (o.jourDuMois ?? 1) <= aujourdhui.getDate();
    const manque = Math.min(mensuelPrevu - o.contributionMois, restant);
    if (echeancePassee && !verseCeMois && manque > 0) {
      return {
        etat: "en-retard",
        texte: `Il te faut ${formater(manque)}\u00A0€ de plus ce mois pour rester dans les temps`,
      };
    }
  }
  const rythme =
    mensuelPrevu > 0
      ? mensuelPrevu
      : nbMois > 1 && o.actuel > 0
        ? o.actuel / nbMois
        : o.contributionMois;
  if (rythme <= 0) {
    return {
      etat: "inconnu",
      texte: "Pas encore de versement régulier : impossible d'estimer une date",
    };
  }
  const mois = Math.max(1, Math.ceil(restant / rythme));
  return {
    etat: "en-route",
    texte: `À ce rythme, objectif atteint dans ~${mois} mois 🎯`,
  };
}
