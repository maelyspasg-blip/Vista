import { ReactNode, useState } from "react";
import { StyleSheet, View, ViewProps, ViewStyle } from "react-native";
import { Text } from "../app/Texte";

// RÈGLE À NE JAMAIS CASSER — LIGNE D'EXPLICATION AU SURVOL, BUREAU WEB
// UNIQUEMENT (2026-11-29, demande explicite) : survoler une ligne (critère
// du score, objectif) révèle JUSTE EN DESSOUS une phrase de détail —
// inline, dans le flux (pousse le contenu, jamais une bulle flottante),
// 11px italique, fondu + repli par transition de max-height 150ms. Le texte
// est calculé par l'écran appelant à partir de données RÉELLES. `actif`
// faux (mobile, tablette) : rend les enfants tels quels, aucun wrapper.
// Présentation pure : aucune écriture Supabase autorisée dans ce fichier.
export function LigneSurvolInline({
  actif,
  texte,
  couleur,
  children,
}: {
  actif: boolean;
  texte: string | null;
  couleur: string;
  children: ReactNode;
}) {
  const [survole, setSurvole] = useState(false);
  if (!actif || !texte) return <>{children}</>;
  return (
    <View
      {...({
        onMouseEnter: () => setSurvole(true),
        onMouseLeave: () => setSurvole(false),
      } as unknown as ViewProps)}
    >
      {children}
      <View
        style={[
          styles.repli,
          { maxHeight: survole ? 60 : 0, opacity: survole ? 1 : 0 },
          STYLE_TRANSITION_WEB,
        ]}
      >
        <Text style={[styles.texte, { color: couleur }]}>{texte}</Text>
      </View>
    </View>
  );
}

const STYLE_TRANSITION_WEB = {
  transitionProperty: "max-height, opacity",
  transitionDuration: "150ms",
  transitionTimingFunction: "ease",
} as unknown as ViewStyle;

const styles = StyleSheet.create({
  repli: { overflow: "hidden" },
  texte: { fontSize: 11, fontStyle: "italic", lineHeight: 16, paddingTop: 2, paddingBottom: 4 },
});
