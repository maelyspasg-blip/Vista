import { useTheme } from "./ThemeContext";

// RÈGLE À NE JAMAIS CASSER — TEXTE "VISTA" SELON LE THÈME (2026-11-29) :
// remplace tout #1F3D36 / #8A9490 codé en dur pour du TEXTE (et les icônes
// posées sur le fond de page/carte), invisibles en thème sombre.
// Clair : #1F3D36 / #8A9490 ; sombre : #E8E4D8 / #9AADA6. Toujours lire le
// thème courant (useTheme), jamais une couleur figée. Aucune écriture.
export const TEXTE_VISTA = { clair: "#1F3D36", sombre: "#E8E4D8" } as const;
export const TEXTE_ATTENUE_VISTA = { clair: "#8A9490", sombre: "#9AADA6" } as const;

export function useCouleursTexteVista() {
  const { theme } = useTheme();
  return {
    texte: TEXTE_VISTA[theme],
    attenue: TEXTE_ATTENUE_VISTA[theme],
  };
}
