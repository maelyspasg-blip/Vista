import { ReactNode } from "react";
import { StyleSheet, View, ViewStyle } from "react-native";
import { Text } from "../app/Texte";
import { PortailWeb } from "./PortailWeb";

// RÈGLE À NE JAMAIS CASSER — INFOBULLE SOMBRE, BUREAU WEB UNIQUEMENT
// (2026-11-29, demande explicite) : un seul style d'infobulle pour tous les
// survols de données (tuiles KPI, courbe d'évolution, calendrier) — fond
// #1F3D36, texte #E8E4D8, rayon 10, padding 10/14, 12px, ombre douce,
// apparition en fondu 150ms. Rendue dans un portail document.body en
// position FIXE (jamais rognée par un overflow parent), z-index 9999,
// pointerEvents "none" (ne vole jamais le survol de l'élément visé).
// Toujours gardée au site d'appel par `estBureauWeb`. Présentation pure :
// aucune écriture Supabase autorisée dans ce fichier.
export const COULEUR_FOND_INFOBULLE = "#1F3D36";
export const COULEUR_TEXTE_INFOBULLE = "#E8E4D8";

export type PositionInfobulle = {
  left: number;
  top?: number;
  // Ancrage par le bas (infobulle AU-DESSUS d'un point) : distance au bas
  // de la fenêtre — évite d'avoir à mesurer la hauteur de la bulle.
  bottom?: number;
};

export function InfobulleSombre({
  visible,
  position,
  largeur,
  fleche,
  lignes,
  children,
}: {
  visible: boolean;
  position: PositionInfobulle | null;
  largeur?: number;
  // Flèche vers le bas, centrée (infobulle posée au-dessus d'une case).
  fleche?: "bas";
  lignes?: string[];
  children?: ReactNode;
}) {
  if (!position) return null;
  return (
    <PortailWeb>
      <View
        pointerEvents="none"
        style={[
          styles.bulle,
          {
            left: position.left,
            top: position.top,
            bottom: position.bottom,
            opacity: visible ? 1 : 0,
          },
          largeur ? { width: largeur } : styles.largeurAuto,
          STYLE_WEB,
        ]}
      >
        {lignes?.map((l, i) => (
          <Text key={i} style={styles.texte}>
            {l}
          </Text>
        ))}
        {children}
        {fleche === "bas" && <View style={styles.fleche} />}
      </View>
    </PortailWeb>
  );
}

// Position fixe, ombre et transition : CSS pur (cast).
const STYLE_WEB = {
  position: "fixed",
  zIndex: 9999,
  transitionProperty: "opacity",
  transitionDuration: "150ms",
  boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
} as unknown as ViewStyle;

// Garde la bulle dans la fenêtre : décale vers la gauche si elle déborde.
export function bornerGauche(left: number, largeur: number): number {
  const lf = typeof window !== "undefined" ? window.innerWidth : 1200;
  return Math.max(8, Math.min(left, lf - largeur - 8));
}

export const styleTexteInfobulle = {
  color: COULEUR_TEXTE_INFOBULLE,
  fontSize: 12,
  lineHeight: 19,
} as const;

const styles = StyleSheet.create({
  bulle: {
    backgroundColor: COULEUR_FOND_INFOBULLE,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  largeurAuto: { maxWidth: 300 },
  texte: styleTexteInfobulle,
  fleche: {
    position: "absolute",
    bottom: -6,
    left: "50%",
    marginLeft: -6,
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 6,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: COULEUR_FOND_INFOBULLE,
  },
});
