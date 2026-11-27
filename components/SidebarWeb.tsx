import { Ionicons } from "@expo/vector-icons";
import { usePathname, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "../app/Texte";
import { useTheme } from "../app/ThemeContext";

// RÈGLE À NE JAMAIS CASSER — NAVIGATION BUREAU WEB UNIQUEMENT (2026-11-19) :
// affichée par app/_layout.tsx seulement si estBureauWeb (cf. RÈGLE dans
// app/useTablette.ts) ET si l'écran courant est un onglet — remplace alors
// la tab bar du bas, masquée dans app/(tabs)/_layout.tsx. Mêmes 4 onglets,
// même ordre, mêmes libellés et icônes que la tab bar : toute évolution de
// la tab bar doit être reportée ici. Composant de navigation pur : aucune
// écriture (ni store, ni Supabase).
const ONGLETS = [
  { chemin: "/", titre: "Aperçu", icone: "search-outline" },
  { chemin: "/budget", titre: "Budget", icone: "wallet-outline" },
  { chemin: "/planning", titre: "Planning", icone: "calendar-outline" },
  { chemin: "/analytics", titre: "Statistiques", icone: "bar-chart-outline" },
] as const;

export const LARGEUR_SIDEBAR_WEB = 220;

export function SidebarWeb() {
  const { couleurs: C } = useTheme();
  const chemin = usePathname();
  const router = useRouter();

  return (
    <View
      style={[
        styles.sidebar,
        { backgroundColor: C.carte, borderRightColor: C.carteBorder },
      ]}
      accessibilityRole="menu"
    >
      <Text style={[styles.marque, { color: C.texte }]}>Vista</Text>
      {ONGLETS.map((onglet) => {
        const actif = chemin === onglet.chemin;
        const couleur = actif ? C.tabActif : C.tabInactif;
        return (
          <Pressable
            key={onglet.chemin}
            onPress={() => router.navigate(onglet.chemin)}
            style={({ hovered }: { hovered?: boolean }) => [
              styles.item,
              (actif || hovered) && { backgroundColor: C.fondPage },
            ]}
            accessibilityRole="menuitem"
            accessibilityState={{ selected: actif }}
          >
            <Ionicons name={onglet.icone} size={20} color={couleur} />
            <Text
              style={[
                styles.itemTexte,
                { color: couleur, fontWeight: actif ? "700" : "500" },
              ]}
            >
              {onglet.titre}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    width: LARGEUR_SIDEBAR_WEB,
    borderRightWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 28,
    gap: 4,
  },
  marque: {
    fontSize: 22,
    fontWeight: "800",
    paddingHorizontal: 12,
    marginBottom: 20,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  itemTexte: { fontSize: 15 },
});
