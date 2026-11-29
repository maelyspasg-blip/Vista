import { createContext, ReactNode, useContext } from "react";

// RÈGLE À NE JAMAIS CASSER — TYPOGRAPHIE BUREAU WEB (2026-11-28) : courbe
// appliquée par app/Texte.tsx à fontSize (et lineHeight au même ratio), EN
// PLUS de l'échelle d'accessibilité (jamais à sa place). Fournie UNIQUEMENT
// par app/(tabs)/_layout.tsx, donc limitée aux 4 onglets (et aux modales
// qu'ils ouvrent) : Profil, onboarding et Correspondance des catégories
// gardent leur taille. Valeur par défaut `false` et toujours `false` hors
// bureau web : sur iPhone/iPad, Texte calcule exactement la même taille
// qu'avant. `actif` = useEstBureauWeb() passé par le layout (jamais importé
// ici : useTablette → SidebarWeb → Texte → ce fichier formerait un cycle).
//
// Courbe (mise à jour du 2026-11-28, remplace le facteur uniforme 0.8 qui
// rendait illisibles les petits libellés) :
//   - ≤ 13px : inchangé (libellés, légendes, titres de section 12.5px) ;
//   - 13–16px : ramené à 13px (texte courant, base bureau) ;
//   - > 16px : 13 + 55 % de l'excédent, plafonné à TAILLE_MAX_BUREAU
//     (18 → ~14, 28–32 → ~20–22 : chiffres clés à 22px max).
// <TaillesExactes> désactive la courbe pour un sous-arbre dont les tailles
// sont déjà choisies pour le bureau (en-têtes de page, tuiles KPI).
const TAILLE_BASE_BUREAU = 13;
const SEUIL_COMPRESSION = 16;
const RATIO_COMPRESSION = 0.55;
const TAILLE_MAX_BUREAU = 22;

export function tailleTexteBureau(taille: number): number {
  if (taille <= TAILLE_BASE_BUREAU) return taille;
  if (taille <= SEUIL_COMPRESSION) return TAILLE_BASE_BUREAU;
  return Math.min(
    TAILLE_MAX_BUREAU,
    TAILLE_BASE_BUREAU + (taille - SEUIL_COMPRESSION) * RATIO_COMPRESSION,
  );
}

const TypographieBureauContext = createContext(false);

export function EchelleBureauProvider({
  actif,
  children,
}: {
  actif: boolean;
  children: ReactNode;
}) {
  return (
    <TypographieBureauContext.Provider value={actif}>
      {children}
    </TypographieBureauContext.Provider>
  );
}

// Sous-arbre aux tailles déjà calibrées pour le bureau : courbe désactivée.
export function TaillesExactes({ children }: { children: ReactNode }) {
  return (
    <TypographieBureauContext.Provider value={false}>
      {children}
    </TypographieBureauContext.Provider>
  );
}

export function useTypographieBureau(): boolean {
  return useContext(TypographieBureauContext);
}
