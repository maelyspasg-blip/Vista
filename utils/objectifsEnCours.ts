// RÈGLE À NE JAMAIS CASSER — OBJECTIF "EN COURS" (2026-11-28, demande
// explicite) : un objectif clôturé (`ferme`) OU atteint (montant cible > 0
// et actuel ≥ cible) n'est plus AFFICHÉ dans les vues du mois en cours
// (Aperçu, Budget, Statistiques). Affichage uniquement : les calculs
// (score, épargne, contributions du mois) continuent de lire tous les
// objectifs, et la liste de gestion "TES OBJECTIFS" (Aperçu) les garde pour
// pouvoir les modifier/clôturer. Les vues d'historique (mois passés) ne
// sont pas concernées. Fonction pure, aucune écriture Supabase autorisée
// dans ce fichier.
export function estObjectifEnCours(o: {
  ferme?: boolean;
  cible: number;
  actuel: number;
}): boolean {
  if (o.ferme) return false;
  return !(o.cible > 0 && o.actuel >= o.cible);
}
