import { Platform } from "react-native";

// RÈGLE À NE JAMAIS CASSER — TYPOGRAPHIE DES GRAPHIQUES (2026-11-28,
// demande explicite de Maëlys) : mêmes famille et graisses que les tuiles
// KPI (components/BandeauKpiBureau.tsx, rendues par app/Texte.tsx), pour
// les textes SVG des graphiques (axes, valeurs) — les légendes, rendues par
// Texte, ont déjà la même famille. Web : pile "System" de react-native-web
// (celle des <Text>) — sans elle, un <SvgText> hérite de la police par
// défaut du document. Natif : undefined = police système, comme Texte.
// Aucune écriture Supabase autorisée dans ce fichier (constantes pures).
export const POLICE_GRAPHIQUE: string | undefined =
  Platform.OS === "web"
    ? '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
    : undefined;
// Libellés (axes, légendes) = graisse des libellés de tuile ; valeurs
// (au-dessus/dans les barres, points) = graisse des valeurs de tuile.
export const GRAISSE_LIBELLE_GRAPHIQUE = "600" as const;
export const GRAISSE_VALEUR_GRAPHIQUE = "700" as const;
