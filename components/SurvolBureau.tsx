import {
  cloneElement,
  ReactElement,
  useState,
} from "react";
import { StyleProp, StyleSheet, ViewStyle } from "react-native";
import { useTheme } from "../app/ThemeContext";

// RÈGLE À NE JAMAIS CASSER — EFFETS DE SURVOL, BUREAU WEB UNIQUEMENT
// (2026-11-28) : `actif` = useEstBureauWeb() au site d'appel. Hors bureau
// web (iPhone, iPad, web étroit), renvoie son enfant TEL QUEL — aucune vue
// ajoutée, aucun style ni prop modifié : l'arbre mobile reste strictement
// identique. En bureau web, clone son UNIQUE enfant (View, TouchableOpacity,
// Animated.View... — tout composant qui transmet onMouseEnter/onMouseLeave à
// la vue DOM, ce que fait react-native-web) en lui ajoutant :
//   - "carte" : ombre renforcée + translateY(-2px) au survol ;
//   - "ligne" : fond légèrement surligné au survol.
// Jamais sur un enfant qui porte déjà son propre `transform` (le style de
// survol l'écraserait). Composant de présentation pur : aucune écriture.
// Densité bureau (2026-11-28), variante "carte" uniquement, calculée depuis
// le style aplati de l'enfant (jamais en modifiant les styles mobiles) :
// padding plafonné à PADDING_MAX_BUREAU (12px), marges verticales plafonnées
// à MARGE_MAX_BUREAU (espacement entre cartes), overflow hidden (aucun
// contenu ne déborde de sa carte — les bulles d'info passent par une Modal,
// jamais rognées), bordure 1px très légère + ombre minimale au repos
// (direction visuelle "web" du 2026-11-28). La bordure n'est jamais posée
// sur une carte dont la couleur de bordure est animée (Animated, ex. flash
// d'une catégorie Budget) : elle écraserait l'animation.
type Variante = "carte" | "ligne";

// Propriétés CSS (transition) absentes des types RN : react-native-web les
// transmet telles quelles.
const TRANSITION_WEB = {
  transitionProperty: "transform, box-shadow, background-color",
  transitionDuration: "150ms",
} as unknown as ViewStyle;

// Ombres volontairement discrètes (repos / survol).
const CARTE_REPOS: ViewStyle = {
  shadowColor: "#000000",
  shadowOffset: { width: 0, height: 1 },
  shadowOpacity: 0.04,
  shadowRadius: 3,
};
const CARTE_SURVOLEE: ViewStyle = {
  transform: [{ translateY: -2 }],
  shadowColor: "#000000",
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.08,
  shadowRadius: 12,
};
const BORDURE_CARTE_CLAIR = "rgba(31,61,54,0.08)";
const BORDURE_CARTE_SOMBRE = "rgba(255,255,255,0.08)";

// Gris semi-transparent : lisible sur fond clair comme sombre, et par-dessus
// les fonds teintés des catégories.
const LIGNE_SURVOLEE: ViewStyle = {
  backgroundColor: "rgba(127,127,127,0.10)",
  borderRadius: 8,
};

const PADDING_MAX_BUREAU = 12;
const MARGE_MAX_BUREAU = 12;
const CLES_MARGE = ["margin", "marginVertical", "marginTop", "marginBottom"] as const;
const CLES_PADDING = [
  "padding",
  "paddingHorizontal",
  "paddingVertical",
  "paddingTop",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
] as const;

function densiteCarteBureau(
  style: StyleProp<ViewStyle>,
  couleurBordure: string,
): ViewStyle {
  const aplati = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const reduit: Record<string, number | string> = { overflow: "hidden" };
  if (typeof aplati.borderColor !== "object" || aplati.borderColor === null) {
    reduit.borderWidth = 1;
    reduit.borderColor = couleurBordure;
  }
  for (const cle of CLES_PADDING) {
    const valeur = aplati[cle];
    if (typeof valeur === "number" && valeur > PADDING_MAX_BUREAU) {
      reduit[cle] = PADDING_MAX_BUREAU;
    }
  }
  for (const cle of CLES_MARGE) {
    const valeur = aplati[cle];
    if (typeof valeur === "number" && valeur > MARGE_MAX_BUREAU) {
      reduit[cle] = MARGE_MAX_BUREAU;
    }
  }
  return reduit as ViewStyle;
}

type ProprietesEnfant = {
  style?: StyleProp<ViewStyle>;
};

export function SurvolBureau({
  actif,
  variante = "carte",
  children,
}: {
  actif: boolean;
  variante?: Variante;
  children: ReactElement<ProprietesEnfant>;
}) {
  const [survole, setSurvole] = useState(false);
  const { theme } = useTheme();
  if (!actif) return children;

  const styleSurvol =
    variante === "carte"
      ? survole
        ? CARTE_SURVOLEE
        : CARTE_REPOS
      : survole
        ? LIGNE_SURVOLEE
        : null;

  return cloneElement(children, {
    onMouseEnter: () => setSurvole(true),
    onMouseLeave: () => setSurvole(false),
    style: [
      children.props.style,
      variante === "carte"
        ? densiteCarteBureau(
            children.props.style,
            theme === "sombre" ? BORDURE_CARTE_SOMBRE : BORDURE_CARTE_CLAIR,
          )
        : null,
      TRANSITION_WEB,
      styleSurvol,
    ],
  } as ProprietesEnfant);
}

// Séparateur sous un en-tête de section (bureau web uniquement) : à spreader
// dans le tableau de style du conteneur de l'en-tête (View) ou du titre
// lui-même (Text — type littéral étroit, assignable aux deux), `null` hors
// bureau web (RN ignore les entrées null d'un tableau de style).
export function styleSeparateurSectionBureau(
  actif: boolean,
  couleurBordure: string,
): {
  borderBottomWidth: number;
  borderBottomColor: string;
  paddingBottom: number;
} | null {
  return actif
    ? {
        borderBottomWidth: 1,
        borderBottomColor: couleurBordure,
        paddingBottom: 8,
      }
    : null;
}
