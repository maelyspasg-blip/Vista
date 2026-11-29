// RÈGLE À NE JAMAIS CASSER — SURVOL DES DONUTS, BUREAU WEB (2026-11-29) :
// le segment survolé est retrouvé par GÉOMÉTRIE (angle + distance au centre
// du curseur), jamais par des événements souris posés sur les <Circle> —
// react-native-svg web ne transmet pas fiablement pointerEvents/onMouse*
// aux éléments SVG. Même convention d'angles que DonutChart /
// GraphiqueDonutCouple : segment i de cumuls[i] à cumuls[i] + parts[i]
// (fractions du tour), départ à midi, sens horaire. Calcul pur, aucune
// écriture Supabase autorisée dans ce fichier.
export const TRANSITION_SEGMENT_DONUT = {
  transitionProperty: "opacity, stroke-width",
  transitionDuration: "150ms",
  transitionTimingFunction: "ease",
} as const;

export function indexSegmentDonut(
  evenement: { nativeEvent: MouseEvent; currentTarget: unknown },
  taille: number,
  rayon: number,
  epaisseur: number,
  cumuls: number[],
  parts: number[],
): number | null {
  const el = evenement.currentTarget as { getBoundingClientRect?: () => DOMRect } | null;
  const rect = el?.getBoundingClientRect?.();
  if (!rect) return null;
  const dx = evenement.nativeEvent.clientX - rect.left - taille / 2;
  const dy = evenement.nativeEvent.clientY - rect.top - taille / 2;
  const distance = Math.sqrt(dx * dx + dy * dy);
  // Anneau seulement (+4px de tolérance de chaque côté).
  if (Math.abs(distance - rayon) > epaisseur / 2 + 4) return null;
  let angle = Math.atan2(dx, -dy) / (2 * Math.PI);
  if (angle < 0) angle += 1;
  for (let i = 0; i < cumuls.length; i++) {
    if (angle >= cumuls[i] && angle < cumuls[i] + parts[i]) return i;
  }
  return null;
}
