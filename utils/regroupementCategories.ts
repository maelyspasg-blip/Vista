// RÈGLE À NE JAMAIS CASSER — AFFICHAGE UNIQUEMENT, AUCUNE ÉCRITURE
// SUPABASE AUTORISÉE (2026-11-28, demande explicite de Maëlys) : les
// graphiques par catégorie (donut, barres empilées, jauges, barres par
// personne) n'affichent que les 3 catégories les plus importantes + une
// entrée "Autre" (gris neutre COULEUR_AUTRE) qui regroupe tout le reste —
// 4 entrées de légende au maximum. À appliquer AU SITE D'APPEL du
// graphique, jamais aux données sources : totaux, flux, conseils et score
// continuent de lire les catégories réelles. Une liste de 4 entrées ou
// moins est rendue telle quelle (un "Autre" ne regrouperait qu'une seule
// catégorie, sans rien apporter) — mais toujours triée.

export const COULEUR_AUTRE = "#A0A8B0";
export const LIBELLE_AUTRE = "Autre";
// Clé technique de l'entrée "Autre" — préfixe réservé, jamais un id
// d'enveloppe réel.
export const CLE_AUTRE = "__autre__";
export const NB_CATEGORIES_GRAPHIQUE = 3;

// `fusionnerReste` reçoit aussi le libellé à utiliser pour l'entrée
// regroupée (cf. libelleAutre), calculé d'après les noms du top affiché.
export function regrouperTopCategories<T>(
  elements: T[],
  valeur: (element: T) => number,
  nom: (element: T) => string,
  fusionnerReste: (reste: T[], libelle: string) => T,
  nbMax: number = NB_CATEGORIES_GRAPHIQUE,
): T[] {
  // Tri décroissant TOUJOURS appliqué (2026-11-28, demande explicite : plus
  // grande valeur en premier), même sans regroupement ; l'entrée "Autre",
  // quand elle existe, est TOUJOURS la dernière, quelle que soit sa valeur.
  const tries = [...elements].sort((a, b) => valeur(b) - valeur(a));
  if (tries.length <= nbMax + 1) return tries;
  const top = tries.slice(0, nbMax);
  return [
    ...top,
    fusionnerReste(tries.slice(nbMax), libelleAutre(top.map(nom))),
  ];
}

// Une vraie catégorie nommée "Autre" peut figurer dans le top : l'entrée
// regroupée prend alors un libellé distinct, jamais deux "Autre" identiques
// dans une même légende (ni deux clés React identiques).
export function libelleAutre(nomsAffiches: string[]): string {
  return nomsAffiches.some(
    (n) => n.trim().toLowerCase() === LIBELLE_AUTRE.toLowerCase(),
  )
    ? "Autres catégories"
    : LIBELLE_AUTRE;
}

// Somme index par index de séries mensuelles (même longueur attendue ;
// une valeur absente compte pour 0).
export function sommerSeries(series: number[][]): number[] {
  const longueur = Math.max(0, ...series.map((s) => s.length));
  return Array.from({ length: longueur }, (_, i) =>
    series.reduce((acc, s) => acc + (s[i] ?? 0), 0),
  );
}
