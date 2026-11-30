import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
// Import icône par icône (jamais la racine du paquet Lucide).
import Settings from "lucide-react-native/icons/settings";
import { useCouleursTexteVista } from "./couleursTexteVista";
import { useEspacePartage } from "./EspacePartageContext";
import { ModaleCartographieCategories } from "./ModaleCartographieCategories";
import { useTheme } from "./ThemeContext";
import { useEstBureauWeb } from "./useTablette";

// RÈGLE À NE JAMAIS CASSER — ROUE CRANTÉE DES CATÉGORIES PARTAGÉES, BUREAU
// WEB UNIQUEMENT (2026-11-30, demande explicite) : rendue juste après
// <SwitcherEspacePartage /> dans l'en-tête des 4 onglets. Visible seulement
// sur bureau web, en vue partagée active, dans un espace — sinon `null`
// (le garde est ICI, le site d'appel n'a rien à vérifier). Ouvre
// ModaleCartographieCategories (lecture seule). Icône et retour d'appui
// suivent le thème (useCouleursTexteVista, même motif que
// BoutonThemeBureau) — jamais #1F3D36 en dur sur le fond de page. Export
// NOMMÉ : dans app/, un export par défaut ferait de ce fichier une route
// Expo Router. Aucune écriture.
export function BoutonReglagesBureau() {
  const estBureau = useEstBureauWeb();
  const { vueActive, estDansUnEspace } = useEspacePartage();
  const { texte } = useCouleursTexteVista();
  const { theme } = useTheme();
  const [modaleVisible, setModaleVisible] = useState(false);

  if (!estBureau || vueActive !== "partage" || !estDansUnEspace) {
    return null;
  }

  return (
    <>
      <Pressable
        onPress={() => setModaleVisible(true)}
        style={({ pressed }) => [
          styles.bouton,
          pressed && {
            backgroundColor:
              theme === "sombre" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
          },
        ]}
        accessibilityLabel="Paramètres des catégories partagées"
        accessibilityRole="button"
      >
        <Settings size={20} color={texte} />
      </Pressable>

      <ModaleCartographieCategories
        visible={modaleVisible}
        onClose={() => setModaleVisible(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  bouton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "transparent",
  },
});
