import { ReactNode } from "react";
import { StyleSheet, View, ViewStyle } from "react-native";

// RÈGLE À NE JAMAIS CASSER — DISPOSITION BUREAU WEB UNIQUEMENT (2026-11-28) :
// `actif` = useEstBureauWeb() au site d'appel. Hors bureau web : simple
// fragment, AUCUNE vue native ajoutée — l'arbre mobile reste strictement
// identique (même principe que ConteneurLargeurBureau). En bureau web :
// LigneBureau = rangée de colonnes égales (gap 12), CelluleBureau = une
// colonne (flex 1). Composant de mise en page pur : aucune écriture.
export function LigneBureau({
  actif,
  etirer = false,
  gap,
  children,
}: {
  actif: boolean;
  // Cellules de même hauteur (alignItems stretch) — à combiner avec un
  // enfant `flex: 1` dans chaque cellule pour que les cartes s'étirent.
  etirer?: boolean;
  gap?: number;
  children: ReactNode;
}) {
  if (!actif) return <>{children}</>;
  return (
    <View
      style={[
        styles.ligne,
        etirer && styles.ligneEtiree,
        gap !== undefined && { gap },
      ]}
    >
      {children}
    </View>
  );
}

export function CelluleBureau({
  actif,
  children,
}: {
  actif: boolean;
  children: ReactNode;
}) {
  if (!actif) return <>{children}</>;
  return <View style={styles.cellule}>{children}</View>;
}

// Grille CSS de `colonnes` colonnes égales (bureau web uniquement — `display:
// grid` n'existe qu'en CSS, transmis tel quel par react-native-web, d'où le
// cast). Hors bureau web : simple fragment.
export function GrilleBureau({
  actif,
  colonnes,
  children,
}: {
  actif: boolean;
  colonnes: number;
  children: ReactNode;
}) {
  if (!actif) return <>{children}</>;
  return (
    <View
      style={
        {
          display: "grid",
          gridTemplateColumns: `repeat(${colonnes}, minmax(0, 1fr))`,
          gap: 10,
        } as unknown as ViewStyle
      }
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  ligne: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  ligneEtiree: { alignItems: "stretch" },
  cellule: { flex: 1, minWidth: 0 },
});
