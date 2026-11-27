import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

// RÈGLE À NE JAMAIS CASSER — BUREAU WEB UNIQUEMENT (2026-11-27) : en bureau
// web, plafonne le contenu d'un écran à LARGEUR_MAX_CONTENU_BUREAU px et le
// centre dans la colonne fluide (cf. RÈGLE "MODE BUREAU WEB",
// app/useTablette.ts). `actif` = useEstBureauWeb() au site d'appel. Hors
// bureau web (iPhone, iPad, web étroit) : simple fragment, AUCUNE vue native
// ajoutée — l'arbre mobile reste strictement identique.
// `etirer` : à passer quand le conteneur enveloppe un ScrollView (et non le
// contenu D'UN ScrollView) — sans flex: 1, le ScrollView n'aurait aucune
// hauteur et ne défilerait plus. Composant de mise en page pur : aucune
// écriture (ni store, ni Supabase).
export const LARGEUR_MAX_CONTENU_BUREAU = 1200;

export function ConteneurLargeurBureau({
  actif,
  etirer = false,
  children,
}: {
  actif: boolean;
  etirer?: boolean;
  children: ReactNode;
}) {
  if (!actif) return <>{children}</>;
  return (
    <View style={[styles.contenu, etirer && styles.etirer]}>{children}</View>
  );
}

const styles = StyleSheet.create({
  contenu: {
    width: "100%",
    maxWidth: LARGEUR_MAX_CONTENU_BUREAU,
    alignSelf: "center",
  },
  etirer: { flex: 1 },
});
