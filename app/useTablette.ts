import { Dimensions, Platform, useWindowDimensions } from "react-native";
import { LARGEUR_SIDEBAR_WEB } from "../components/SidebarWeb";

// RÈGLE À NE JAMAIS CASSER — SEUIL DE LARGEUR, PAS DE PLATEFORME : 768px est
// la largeur logique du plus petit iPad en portrait (iPad mini) — tout ce
// qui dépasse ce seuil est une tablette, quelle que soit la plateforme
// (fonctionne aussi pour un iPhone en mode Split View sur un Mac, ou le web
// dans une fenêtre large). useWindowDimensions() (jamais Dimensions.get,
// qui ne réagit PAS aux changements) pour suivre en direct une rotation
// d'écran ou un redimensionnement de fenêtre (iPad multitâche Split View).
const SEUIL_LARGEUR_TABLETTE = 768;

export function useEstTablette(): boolean {
  const { width } = useWindowDimensions();
  return width > SEUIL_LARGEUR_TABLETTE;
}

// RÈGLE : largeur confortable pour un formulaire/modale sur tablette — ni
// un mur de texte en pleine largeur d'iPad (illisible), ni aussi étriqué
// qu'un iPhone. 600px par défaut ; certaines modales plus riches en contenu
// (ex: "Ton bilan") passent une largeur plus généreuse en second argument.
export const LARGEUR_MODALE_TABLETTE = 600;

// À spreader dans le tableau de style du CONTENEUR DE CONTENU d'une modale
// déjà existante (jamais remplacer tout son style) — renvoie `null` sur
// iPhone (aucun effet, RN ignore les entrées null d'un tableau de style),
// donc jamais besoin d'un `if (estTablette)` séparé au site d'appel.
export function styleModaleTablette(
  estTablette: boolean,
  largeur: number = LARGEUR_MODALE_TABLETTE,
) {
  // Web : maxWidth "100%" (2026-11-19) — en bureau web, cette fonction est
  // aussi appelée DANS la colonne de contenu, désormais fluide (toute la
  // largeur restante à droite de la sidebar ; écrans d'onboarding : 560px),
  // où une largeur fixe débordait et rognait le contenu à gauche. Dans une
  // modale (rendue sur toute la fenêtre), "100%" ne change rien. Natif :
  // strictement inchangé.
  return estTablette
    ? {
        width: largeur,
        maxWidth: Platform.OS === "web" ? ("100%" as const) : largeur,
        alignSelf: "center" as const,
      }
    : null;
}

// RÈGLE À NE JAMAIS CASSER — MODE BUREAU WEB (ajouté le 2026-11-19, demande
// explicite "Vista sur ordinateur") : uniquement Platform.OS === "web" ET
// fenêtre plus large que le seuil tablette. Dans ce mode, app/_layout.tsx
// place TOUT le contenu dans une colonne fluide (toute la largeur à droite
// de la sidebar) et remplace la tab bar du bas par une sidebar à gauche
// (components/SidebarWeb.tsx). useEstTablette() reste vrai (les MODALES,
// rendues sur toute la fenêtre, gardent leur centrage/largeur tablette,
// c'est voulu). Mise en page À L'INTÉRIEUR des écrans (mise à jour du
// 2026-11-27) : chaque écran décide explicitement via useEstBureauWeb() et
// plafonne son contenu à 1200px (components/ConteneurLargeurBureau.tsx).
// Aperçu et Budget : 2 colonnes + grille de catégories ; Planning : vue
// Semaine par défaut, swipe désactivé ; Statistiques : tiroirs en 2
// colonnes (ses marges tablette restent désactivées en bureau web). Jamais sur iPad/iPhone natif : comportement natif
// strictement inchangé.

export function estBureauWeb(largeurFenetre: number): boolean {
  return Platform.OS === "web" && largeurFenetre > SEUIL_LARGEUR_TABLETTE;
}

export function useEstBureauWeb(): boolean {
  const { width } = useWindowDimensions();
  return estBureauWeb(width);
}

// Largeur réellement disponible pour le contenu d'un écran, figée au
// chargement du module — UNIQUEMENT pour les constantes de module qui
// utilisaient déjà Dimensions.get("window").width (ex. CHART_W dans
// app/(tabs)/analytics.tsx), pour qu'elles ne débordent pas de la colonne
// centrée en bureau web. Identique à Dimensions.get("window").width partout
// ailleurs (natif, web étroit).
export function largeurContenuInitiale(): number {
  const { width } = Dimensions.get("window");
  // Bureau web : plafonné à 1180 (2026-11-27) — colonne de contenu de 1200px
  // (components/ConteneurLargeurBureau.tsx) moins ses marges, pour qu'aucun
  // graphique dimensionné sur cette valeur ne déborde au-delà de ~1500px de
  // fenêtre.
  return estBureauWeb(width)
    ? Math.min(width - LARGEUR_SIDEBAR_WEB, 1180)
    : width;
}
