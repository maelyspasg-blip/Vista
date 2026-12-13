import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useEspacePartage } from "./EspacePartageContext";
import { Text } from "./Texte";
import { useTheme } from "./ThemeContext";

// RÈGLE À NE JAMAIS CASSER — CONTEXTE TOUJOURS VISIBLE (2026-12-13, demande
// explicite) : sur Aperçu, Budget, Planning et Statistiques, la vue (Moi /
// Partagé) et le mois restent visibles pendant le défilement.
// - Budget et Planning ont déjà leur en-tête HORS du ScrollView : il reste
//   fixe tel quel, seul le repère "Partagé" leur est ajouté (`visible`
//   toujours false).
// - Aperçu et Statistiques ont leur en-tête DANS le ScrollView (tutoriel,
//   tirer-pour-rafraîchir) : plutôt que de le déplacer, ce bandeau compact
//   se superpose en haut dès que l'en-tête est sorti de l'écran (`visible`).
// - Mode Partagé : un liseré du vert "Commun" (#1D9E75, même couleur que le
//   switcher actif et le badge Commun) reste affiché EN PERMANENCE en haut
//   de l'écran, défilement ou non — repère visuel que l'on regarde les
//   données à deux.
// Affichage seul : ne modifie jamais vueActive (le SEUL point d'entrée reste
// SwitcherEspacePartage) et ne fait aucun calcul.
export const COULEUR_REPERE_PARTAGE = "#1D9E75";

// Hauteur approximative d'un en-tête dans le ScrollView (marge de barre de
// statut comprise) au-delà de laquelle il est hors écran.
export function enTeteHorsEcran(offsetY: number, estBureauWeb: boolean): boolean {
  return offsetY > (estBureauWeb ? 56 : 100);
}

export function BandeauContexteFixe({
  visible,
  libelleMois,
}: {
  visible: boolean;
  // Requis seulement quand `visible` peut être vrai (Aperçu, Statistiques).
  libelleMois?: string;
}) {
  const { estDansUnEspace, vueActive } = useEspacePartage();
  const { couleurs: C } = useTheme();
  const insets = useSafeAreaInsets();
  const enPartage = estDansUnEspace && vueActive === "partage";

  if (!visible && !enPartage) return null;

  return (
    <View
      pointerEvents="none"
      style={[styles.conteneur, { paddingTop: insets.top }]}
    >
      {visible && (
        <View
          style={[
            styles.bandeau,
            { backgroundColor: C.fondPage, borderBottomColor: C.carteBorder },
          ]}
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${libelleMois ?? ""}${
            estDansUnEspace ? `, vue ${enPartage ? "partagée" : "personnelle"}` : ""
          }`}
        >
          <Text style={[styles.mois, { color: C.texte }]} numberOfLines={1}>
            {libelleMois}
          </Text>
          {estDansUnEspace && (
            <View
              style={[
                styles.pastille,
                enPartage
                  ? { backgroundColor: COULEUR_REPERE_PARTAGE }
                  : { backgroundColor: C.fondSecondaire },
              ]}
            >
              <Ionicons
                name={enPartage ? "people-outline" : "person-outline"}
                size={13}
                color={enPartage ? "#FFFFFF" : C.texte}
              />
              <Text
                style={[
                  styles.pastilleTexte,
                  { color: enPartage ? "#FFFFFF" : C.texte },
                ]}
              >
                {enPartage ? "Partagé" : "Moi"}
              </Text>
            </View>
          )}
        </View>
      )}
      {enPartage && <View style={styles.liserePartage} />}
    </View>
  );
}

const styles = StyleSheet.create({
  conteneur: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  bandeau: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  mois: { fontSize: 14, fontWeight: "700", flexShrink: 1 },
  pastille: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  pastilleTexte: { fontSize: 12, fontWeight: "700" },
  liserePartage: { height: 3, backgroundColor: COULEUR_REPERE_PARTAGE },
});
