import { useRouter } from "expo-router";
import { StyleSheet, TouchableOpacity } from "react-native";
import Settings from "lucide-react-native/icons/settings";
import { useTheme } from "./ThemeContext";
import { useCouleursTexteVista } from "./couleursTexteVista";

// RÈGLE À NE JAMAIS CASSER — RÉGLAGES DE L'ESPACE PARTAGÉ, BUREAU WEB
// UNIQUEMENT (recréé le 2026-11-29, demande explicite) : roue crantée de
// l'en-tête des 4 onglets, juste avant BoutonThemeBureau, TOUJOURS gardée
// au site d'appel par `estBureauWeb` (jamais rendue sur iPhone/iPad).
// Toujours affichée sur bureau (solo comme vue partagée). Ouvre Profil et
// fait défiler jusqu'à la section "ESPACE PARTAGÉ" (`/profil?section=
// espace`) : réglages d'un espace actif, ou création/adhésion. N'ouvre
// JAMAIS directement la modale de création : elle passe obligatoirement
// par la confirmation Alert de Profil (confirmerOuvertureEspacePartage,
// RÈGLE "première des 2 confirmations"). Même gabarit que
// BoutonThemeBureau. Composant de navigation pur : aucune écriture.
export function BoutonReglagesBureau() {
  const { theme } = useTheme();
  const { texte } = useCouleursTexteVista();
  const router = useRouter();
  const sombre = theme === "sombre";
  return (
    <TouchableOpacity
      onPress={() => router.push({ pathname: "/profil", params: { section: "espace" } })}
      activeOpacity={0.7}
      style={[
        styles.bouton,
        { backgroundColor: sombre ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Réglages de l'espace partagé"
    >
      <Settings size={18} color={texte} strokeWidth={2} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bouton: { borderRadius: 8, padding: 7 },
});
