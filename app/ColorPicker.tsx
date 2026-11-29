import { StyleSheet, TouchableOpacity, View } from "react-native";
import { trierParDistinction } from "../utils/couleurs";

// Palette "Terre & Lumière" (adoptée le 2026-11-29, demande de Maëlys) —
// 9 teintes dans cet ordre, pensé pour que deux couleurs consécutives ne se
// ressemblent jamais. Sert aux sélecteurs de couleur et à l'attribution
// automatique des NOUVELLES catégories/objectifs/événements ; une catégorie
// existante garde la couleur enregistrée sur elle (enveloppes.couleur), donc
// stable quel que soit son rang d'affichage. "Autre" garde son gris dédié
// (utils/regroupementCategories.ts::COULEUR_AUTRE, #A0A8B0). L'ancienne
// palette de 28 couleurs reste dans l'historique git.
export const PALETTE_COULEURS = [
  "#C17F4A", // Ocre
  "#7A9E7E", // Olive
  "#5B7FA6", // Ardoise
  "#C4604A", // Terracotta
  "#8B7355", // Bois
  "#6B9B8E", // Sauge
  "#A67BA0", // Prune
  "#C4A95A", // Doré
  "#7A6B8B", // Mauve
];

export function ColorPicker({
  value,
  onChange,
  borderColor,
  couleursUtilisees,
}: {
  value: string;
  onChange: (couleur: string) => void;
  borderColor: string;
  // Couleurs déjà prises par d'autres catégories — quand fourni, la palette
  // affichée est réordonnée pour proposer en premier les couleurs les plus
  // distinctes de celles-ci, plutôt que l'ordre fixe de PALETTE_COULEURS.
  couleursUtilisees?: string[];
}) {
  const palette = couleursUtilisees
    ? trierParDistinction(PALETTE_COULEURS, couleursUtilisees)
    : PALETTE_COULEURS;

  return (
    <View style={styles.grid}>
      {palette.map((c) => (
        <TouchableOpacity
          key={c}
          style={[
            styles.swatch,
            { backgroundColor: c },
            value === c && { borderWidth: 3, borderColor },
          ]}
          onPress={() => onChange(c)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Choisir la couleur ${c}`}
          accessibilityState={{ selected: value === c }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 11, marginBottom: 6 },
  swatch: { width: 36, height: 36, borderRadius: 18 },
});
