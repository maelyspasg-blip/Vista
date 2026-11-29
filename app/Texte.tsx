import { forwardRef } from "react";
import { StyleSheet, Text as RNText, type TextProps } from "react-native";
import { useAccessibilite } from "./AccessibiliteContext";
import {
  tailleTexteBureau,
  useTypographieBureau,
} from "./EchelleBureauContext";

// Remplace le `Text` de react-native partout dans l'app : importer `Text`
// depuis ce fichier au lieu de "react-native" suffit à faire suivre la
// taille de texte choisie dans Accessibilité, sans toucher au JSX existant.
// Bureau web : taille selon la courbe de EchelleBureauContext, lineHeight
// réduit du même ratio (sinon interlignage disproportionné).
function styleTypographieBureau(taille: number, lineHeight: unknown) {
  const tailleBureau = tailleTexteBureau(taille);
  return {
    fontSize: tailleBureau,
    ...(typeof lineHeight === "number"
      ? { lineHeight: lineHeight * (tailleBureau / taille) }
      : null),
  };
}

export const Text = forwardRef<RNText, TextProps>(function Text(
  { style, allowFontScaling, ...props },
  ref,
) {
  const { echelleTexte } = useAccessibilite();
  // Bureau web, onglets uniquement (cf. app/EchelleBureauContext.tsx) ;
  // toujours false ailleurs — calcul strictement identique sur mobile.
  const typographieBureau = useTypographieBureau();
  const aplati = StyleSheet.flatten(style);

  const styleAjuste =
    aplati && typeof aplati.fontSize === "number"
      ? [
          style,
          !typographieBureau
            ? { fontSize: aplati.fontSize * echelleTexte }
            : styleTypographieBureau(
                aplati.fontSize * echelleTexte,
                aplati.lineHeight,
              ),
        ]
      : style;

  return (
    <RNText
      ref={ref}
      style={styleAjuste}
      allowFontScaling={allowFontScaling ?? false}
      {...props}
    />
  );
});
