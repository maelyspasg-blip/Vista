import { cloneElement, ReactElement, useRef, useState } from "react";
import { StyleSheet, View, ViewProps, ViewStyle } from "react-native";
import { Text } from "../app/Texte";
import { useTheme } from "../app/ThemeContext";
import { PortailWeb } from "./PortailWeb";

// RÈGLE À NE JAMAIS CASSER — INFOBULLES AU SURVOL, BUREAU WEB UNIQUEMENT
// (2026-11-28) : `actif` = useEstBureauWeb() au site d'appel. En bureau web,
// l'icône ⓘ enfant affiche une petite bulle flottante SOUS elle au survol
// (onMouseEnter/onMouseLeave), sans clic — son onPress (modale InfoBulle,
// Alert…) est désactivé. Bulle rendue en portail dans document.body
// (components/PortailWeb.web.tsx), position fixe calculée depuis l'icône :
// jamais rognée par une carte. Hors bureau web : enfant rendu TEL QUEL
// (même onPress, aucune vue ajoutée) — comportement mobile inchangé.
// Présentation pure : aucune écriture.
const LARGEUR_BULLE = 260;

type Position = { haut: number; gauche: number };

export function BulleSurvol({
  actif,
  titre,
  texte,
  children,
}: {
  actif: boolean;
  titre: string;
  texte: string;
  children: ReactElement<{ onPress?: unknown }>;
}) {
  const { couleurs: C } = useTheme();
  const ancreRef = useRef<View>(null);
  const [position, setPosition] = useState<Position | null>(null);
  if (!actif) return children;

  const afficher = () => {
    const el = ancreRef.current as unknown as HTMLElement | null;
    if (!el || typeof el.getBoundingClientRect !== "function") return;
    const r = el.getBoundingClientRect();
    const largeurFenetre =
      typeof window !== "undefined" ? window.innerWidth : LARGEUR_BULLE + 16;
    const gauche = Math.min(
      Math.max(8, r.left + r.width / 2 - LARGEUR_BULLE / 2),
      largeurFenetre - LARGEUR_BULLE - 8,
    );
    setPosition({ haut: r.bottom + 6, gauche });
  };

  return (
    <View
      ref={ancreRef}
      {...({
        onMouseEnter: afficher,
        onMouseLeave: () => setPosition(null),
      } as unknown as ViewProps)}
    >
      {cloneElement(children, { onPress: undefined })}
      {position && (
        <PortailWeb>
          <View
            pointerEvents="none"
            style={[
              styles.bulle,
              {
                top: position.haut,
                left: position.gauche,
                backgroundColor: C.carte,
                borderColor: C.carteBorder,
              },
              POSITION_FIXE,
            ]}
          >
            <Text style={[styles.titre, { color: C.texte }]}>{titre}</Text>
            <Text style={[styles.texte, { color: C.texteMuted }]}>{texte}</Text>
          </View>
        </PortailWeb>
      )}
    </View>
  );
}

// `position: fixed` n'existe qu'en CSS (react-native-web le transmet tel
// quel) : absent des types RN, d'où le cast.
const POSITION_FIXE = { position: "fixed", zIndex: 9999 } as unknown as ViewStyle;

const styles = StyleSheet.create({
  bulle: {
    width: LARGEUR_BULLE,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
  },
  titre: { fontSize: 13, fontWeight: "700" },
  texte: { fontSize: 12, lineHeight: 17 },
});
