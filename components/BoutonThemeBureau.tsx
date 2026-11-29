import { StyleSheet, TouchableOpacity } from "react-native";
import Moon from "lucide-react-native/icons/moon";
import Sun from "lucide-react-native/icons/sun";
import { useCouleursTexteVista } from "../app/couleursTexteVista";
import { useTheme } from "../app/ThemeContext";

// RÈGLE À NE JAMAIS CASSER — BASCULE CLAIR/SOMBRE, BUREAU WEB UNIQUEMENT
// (2026-11-29, demande explicite) : dernier élément à droite de l'en-tête
// des 4 onglets, TOUJOURS gardé au site d'appel par `estBureauWeb`. Appelle
// le toggleTheme EXISTANT d'app/ThemeContext.tsx (même effet que l'option
// "Mode sombre" de Profil : préférence du compte + cache local) — jamais un
// second état de thème. Lune en thème clair, soleil en thème sombre.
export function BoutonThemeBureau() {
  const { theme, toggleTheme } = useTheme();
  const { texte } = useCouleursTexteVista();
  const sombre = theme === "sombre";
  const Icone = sombre ? Sun : Moon;
  return (
    <TouchableOpacity
      onPress={toggleTheme}
      activeOpacity={0.7}
      style={[
        styles.bouton,
        { backgroundColor: sombre ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)" },
      ]}
      accessibilityRole="button"
      accessibilityLabel={sombre ? "Passer en thème clair" : "Passer en thème sombre"}
    >
      <Icone size={18} color={texte} strokeWidth={2} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bouton: { borderRadius: 8, padding: 7 },
});
