import { ReactNode, useState } from "react";
import { View } from "react-native";

// RÈGLE À NE JAMAIS CASSER — LARGEUR MESURÉE, BUREAU WEB UNIQUEMENT
// (2026-11-28) : `actif` = useEstBureauWeb() au site d'appel. En bureau web,
// mesure la largeur réelle disponible (onLayout, suit aussi le
// redimensionnement de la fenêtre) et la passe au graphique enfant — plus
// jamais une largeur calculée en dur qui laissait le graphique n'occuper
// qu'une fraction de sa carte. Rien n'est rendu avant la première mesure
// (évite un graphique dessiné à une mauvaise largeur puis redessiné).
// Hors bureau web : `children(undefined)` tel quel, AUCUNE vue ajoutée —
// le graphique garde sa largeur par défaut (CHART_W), arbre mobile
// strictement identique. Composant de mise en page pur : aucune écriture.
export function MesureLargeur({
  actif,
  etirer = false,
  children,
}: {
  actif: boolean;
  // Bureau web : le conteneur occupe toute la hauteur disponible de sa
  // carte (flex: 1), pour les cartes de même hauteur côte à côte.
  etirer?: boolean;
  children: (largeur: number | undefined) => ReactNode;
}) {
  const [largeur, setLargeur] = useState(0);
  if (!actif) return <>{children(undefined)}</>;
  return (
    <View
      style={[{ width: "100%" }, etirer && { flex: 1 }]}
      onLayout={(e) => {
        const mesure = Math.floor(e.nativeEvent.layout.width);
        if (mesure !== largeur) setLargeur(mesure);
      }}
    >
      {largeur > 0 ? children(largeur) : null}
    </View>
  );
}
