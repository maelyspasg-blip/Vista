import {
  AppleAuthenticationButton,
  AppleAuthenticationButtonStyle,
  AppleAuthenticationButtonType,
  isAvailableAsync as appleSignInDisponible,
} from "expo-apple-authentication";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
    ActivityIndicator,
    Image,
    KeyboardAvoidingView,
    Platform,
    StyleSheet,
    TouchableOpacity,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { messageErreurAuth } from "../authErrors";
import { supabase } from "../../supabaseClient";
import { connecterAvecApple } from "../appleSignIn";
import { connecterAvecGoogle } from "../googleSignIn";
import { Text } from "../Texte";
import { TextInput } from "../TexteInput";
import { BoutonPrincipal } from "../BoutonPrincipal";
import { useTheme } from "../ThemeContext";
import { RATIO_LOGO_AVEC_TEXTE, sourceLogoAvecTexte } from "../../utils/logoVista";
import { styleModaleTablette, useEstTablette } from "../useTablette";
import { remplacerSansHistorique } from "../../utils/navigationRacine";
import { BoutonGoogle } from "../BoutonGoogle";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Inscription() {
  const router = useRouter();
  const estTablette = useEstTablette();
  const insets = useSafeAreaInsets();
  // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug P043) : cet
  // écran ignorait totalement le thème sombre et le réglage "contraste
  // renforcé" (couleurs codées en dur) — même geste que
  // components/OnboardingEtape.tsx, seul écran d'onboarding déjà correct.
  const { theme, couleurs: C } = useTheme();
  const fond = theme === "sombre" ? C.fond : C.fondPage;
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState("");
  const [confirmationRequise, setConfirmationRequise] = useState(false);
  const [conversionEssai, setConversionEssai] = useState(false);
  // RÈGLE À NE JAMAIS CASSER — SIGN IN WITH APPLE (ajouté le 2026-09-18) :
  // même garde qu'app/onboarding/connexion.tsx — jamais affiché tant que
  // isAvailableAsync() n'a pas répondu true (toujours false hors iOS).
  const [appleDisponible, setAppleDisponible] = useState(false);
  const [chargementApple, setChargementApple] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user?.is_anonymous) setConversionEssai(true);
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== "ios") return;
    appleSignInDisponible()
      .then(setAppleDisponible)
      .catch(() => setAppleDisponible(false));
  }, []);

  // RÈGLE À NE JAMAIS CASSER — Sign in with Apple crée/authentifie une
  // identité Apple distincte (nouveau auth.uid() côté Supabase la première
  // fois), ce qui est incompatible avec la conversion d'essai : celle-ci
  // dépend justement de `supabase.auth.updateUser` pour GARDER le même
  // auth.uid() (donc toutes les données créées pendant l'essai anonyme,
  // cf. creerCompte ci-dessus). Utiliser Apple ici abandonnerait
  // silencieusement les données de l'essai au profit d'un compte Apple
  // vide — le bouton est donc masqué en conversion d'essai (jamais retiré
  // pour une inscription normale).
  const seConnecterAvecApple = async () => {
    if (chargementApple || conversionEssai) return;
    setErreur("");
    setChargementApple(true);
    const resultat = await connecterAvecApple();
    setChargementApple(false);

    if (!resultat.succes) {
      if (!resultat.annule) setErreur(resultat.message ?? "");
      return;
    }
    remplacerSansHistorique(router, "/(tabs)");
  };

  // RÈGLE À NE JAMAIS CASSER — GOOGLE SIGN-IN (ajouté le 2026-09-18) : même
  // garde qu'app/onboarding/connexion.tsx (iOS uniquement, cf. RÈGLE dans
  // app/googleSignIn.ts) ET même exclusion en conversion d'essai
  // qu'Apple ci-dessus (nouvel auth.uid() incompatible avec updateUser).
  const [chargementGoogle, setChargementGoogle] = useState(false);

  const seConnecterAvecGoogle = async () => {
    if (chargementGoogle || conversionEssai) return;
    setErreur("");
    setChargementGoogle(true);
    const resultat = await connecterAvecGoogle();
    setChargementGoogle(false);

    if (!resultat.succes) {
      if (!resultat.annule) setErreur(resultat.message ?? "");
      return;
    }
    remplacerSansHistorique(router, "/(tabs)");
  };

  const emailValide = EMAIL_REGEX.test(email.trim());
  const formulaireValide = emailValide && motDePasse.length >= 8;

  const creerCompte = async () => {
    if (!formulaireValide || chargement) return;
    setErreur("");
    setChargement(true);

    // En conversion d'essai, updateUser garde le même auth.uid() (donc
    // toutes les données créées pendant l'essai) au lieu de créer un
    // nouveau compte vide via signUp.
    if (conversionEssai) {
      const { error } = await supabase.auth.updateUser({
        email: email.trim(),
        password: motDePasse,
      });
      setChargement(false);
      if (error) {
        setErreur(messageErreurAuth(error.message));
        return;
      }
      setConfirmationRequise(true);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password: motDePasse,
    });

    setChargement(false);

    if (error) {
      setErreur(messageErreurAuth(error.message));
      return;
    }

    if (data.session) {
      // Compte créé : slides de présentation, puis configuration (cf.
      // RÈGLE dans app/onboardingStorage.ts) — sans historique, pour qu'un
      // retour arrière ne ramène jamais sur l'inscription.
      remplacerSansHistorique(router, "/onboarding");
      return;
    }

    setConfirmationRequise(true);
  };

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        { backgroundColor: fond, paddingBottom: Math.max(24, insets.bottom + 12) },
      ]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* RÈGLE — iPad : colonne de contenu limitée à 560px, centrée — même
          pattern que app/onboarding/connexion.tsx. */}
      <View style={[{ flex: 1 }, styleModaleTablette(estTablette, 560)]}>
      <Image
        source={sourceLogoAvecTexte(theme)}
        style={styles.logo}
        resizeMode="contain"
      />
      <View style={styles.header}>
        <Text style={[styles.titre, { color: C.texte }]}>
          {conversionEssai ? "Garder mes données" : "Créer mon compte"}
        </Text>
        <Text style={[styles.sousTitre, { color: C.texteMuted }]}>
          {conversionEssai
            ? "Ajoute un email et un mot de passe pour transformer ton essai en vrai compte."
            : "Rejoins Vista et prends le contrôle de tes finances"}
        </Text>
      </View>

      <View style={styles.form}>
        {confirmationRequise ? (
          <View style={[styles.confirmationBox, { backgroundColor: C.purpleLight }]}>
            <Text style={[styles.confirmationTitre, { color: C.texte }]}>
              {conversionEssai ? "Presque terminé !" : "Compte créé !"}
            </Text>
            <Text style={[styles.confirmationTexte, { color: C.texte }]}>
              {conversionEssai
                ? `Vérifie ta boîte mail (${email.trim()}) et confirme ton adresse pour finaliser la conversion de ton essai. Tes données sont conservées.`
                : `Vérifie ta boîte mail (${email.trim()}) et confirme ton adresse avant de te connecter.`}
            </Text>
            <BoutonPrincipal
              style={[styles.btnPrincipal, { backgroundColor: C.purple }]}
              // Sans historique (2026-10-11), comme les autres sorties
              // d'onboarding — cf. RÈGLE dans utils/navigationRacine.ts.
              onPress={() =>
                remplacerSansHistorique(
                  router,
                  conversionEssai ? "/(tabs)" : "/onboarding/connexion",
                )
              }
              activeOpacity={0.8}
            >
              <Text style={styles.btnTexte}>
                {conversionEssai ? "Continuer l'essai" : "Aller à la connexion"}
              </Text>
            </BoutonPrincipal>
          </View>
        ) : (
          <>
            <Text style={[styles.label, { color: C.texte }]}>Email</Text>
            <TextInput
              style={[styles.input, { backgroundColor: C.carte, color: C.texte }]}
              placeholder="ton@email.com"
              placeholderTextColor={C.texteMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setErreur("");
              }}
              editable={!chargement}
            />

            <Text style={[styles.label, { color: C.texte }]}>Mot de passe</Text>
            <TextInput
              style={[styles.input, { backgroundColor: C.carte, color: C.texte }]}
              placeholder="Au moins 8 caractères"
              placeholderTextColor={C.texteMuted}
              secureTextEntry
              value={motDePasse}
              onChangeText={(v) => {
                setMotDePasse(v);
                setErreur("");
              }}
              editable={!chargement}
            />
            {/* RÈGLE : clôt P049 (AUDIT_V1.md, 2026-09-18) — le bouton
                "Continuer" restait désactivé sans texte explicatif tant que
                les 8 caractères minimum n'étaient pas atteints (seul le
                placeholder le suggérait indirectement). Affiché seulement
                une fois la saisie commencée (jamais au premier rendu, champ
                vide). */}
            {motDePasse.length > 0 && motDePasse.length < 8 && (
              <Text style={[styles.aideMotDePasse, { color: C.texteMuted }]}>
                Encore {8 - motDePasse.length} caractère
                {8 - motDePasse.length > 1 ? "s" : ""}
              </Text>
            )}
            {motDePasse.length >= 8 && (
              <Text style={[styles.aideMotDePasse, { color: C.vertText }]}>
                ✓ Mot de passe valide
              </Text>
            )}

            {!!erreur && (
              <Text style={[styles.erreurTexte, { color: C.rougeText }]}>
                {erreur}
              </Text>
            )}

            <BoutonPrincipal
              style={[
                styles.btnPrincipal,
                {
                  backgroundColor: C.purple,
                  opacity: formulaireValide && !chargement ? 1 : 0.5,
                },
              ]}
              onPress={creerCompte}
              activeOpacity={0.8}
              disabled={!formulaireValide || chargement}
            >
              {chargement ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.btnTexte}>Continuer</Text>
              )}
            </BoutonPrincipal>

            {/* RÈGLE À NE JAMAIS CASSER — CONNEXION ALTERNATIVE (Apple/Google,
                2026-09-18) : toutes deux masquées en conversion d'essai, cf.
                RÈGLE sur seConnecterAvecApple/seConnecterAvecGoogle plus
                haut — jamais retirées pour une inscription normale. Apple :
                composant officiel ; Google : bouton sur mesure conforme à la
                charte (app/BoutonGoogle.tsx), même gabarit (cf. RÈGLE
                "CONNEXION ALTERNATIVE" de connexion.tsx, révisée le
                2026-10-11).
                Séparateur "ou" partagé, affiché dès qu'au moins un bouton
                peut apparaître. */}
            {/* Web (2026-11-19) : Apple/Google sont des modules natifs, jamais
                affichés ici (gates iOS ci-dessous) — une mention discrète
                indique où les trouver. */}
            {!conversionEssai && Platform.OS === "web" && (
              <Text style={[styles.mentionConnexionMobile, { color: C.texteMuted }]}>
                La connexion via Apple ou Google est disponible sur l’app mobile.
              </Text>
            )}
            {!conversionEssai && (appleDisponible || Platform.OS === "ios") && (
              <>
                <View style={styles.separateurConteneur}>
                  <View style={[styles.separateurLigne, { backgroundColor: C.separateur }]} />
                  <Text style={[styles.separateurTexte, { color: C.texteMuted }]}>ou</Text>
                  <View style={[styles.separateurLigne, { backgroundColor: C.separateur }]} />
                </View>
                {appleDisponible && (
                  <AppleAuthenticationButton
                    buttonType={AppleAuthenticationButtonType.SIGN_UP}
                    buttonStyle={AppleAuthenticationButtonStyle.BLACK}
                    cornerRadius={16}
                    style={[styles.boutonApple, { opacity: chargementApple ? 0.6 : 1 }]}
                    pointerEvents={chargementApple ? "none" : "auto"}
                    onPress={seConnecterAvecApple}
                  />
                )}
                {Platform.OS === "ios" && (
                  <BoutonGoogle
                    libelle="S'inscrire avec Google"
                    onPress={seConnecterAvecGoogle}
                    chargement={chargementGoogle}
                  />
                )}
              </>
            )}
          </>
        )}
      </View>

      <View style={styles.espaceur} />

      {!confirmationRequise && !conversionEssai && (
        <View style={styles.footer}>
          <Text style={[styles.footerTexte, { color: C.texteMuted }]}>
            Déjà un compte ?{" "}
          </Text>
          <TouchableOpacity
            onPress={() => router.push("/onboarding/connexion")}
            activeOpacity={0.7}
          >
            <Text style={[styles.footerLien, { color: C.purple }]}>
              Se connecter
            </Text>
          </TouchableOpacity>
        </View>
      )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 28,
    paddingTop: 64,
  },
  logo: { width: 56 * RATIO_LOGO_AVEC_TEXTE, height: 56, marginBottom: 24 },
  header: {
    marginBottom: 28,
  },
  titre: {
    fontSize: 28,
    fontWeight: "700",
    marginBottom: 10,
  },
  sousTitre: {
    fontSize: 15,
    lineHeight: 22,
  },
  form: {},
  espaceur: {
    flex: 1,
    maxHeight: 40,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 8,
    letterSpacing: 0.3,
  },
  input: {
    borderRadius: 14,
    padding: 16,
    fontSize: 15,
    marginBottom: 16,
  },
  erreurTexte: {
    fontSize: 13,
    marginTop: -10,
    marginBottom: 16,
  },
  aideMotDePasse: {
    fontSize: 12,
    fontWeight: "500",
    marginTop: -10,
    marginBottom: 16,
  },
  btnPrincipal: {
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: "center",
    marginTop: 8,
  },
  separateurConteneur: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 20,
    marginBottom: 4,
  },
  separateurLigne: {
    flex: 1,
    height: 1,
  },
  mentionConnexionMobile: { fontSize: 12, textAlign: "center", marginTop: 20 },
  separateurTexte: {
    fontSize: 13,
    marginHorizontal: 12,
  },
  boutonApple: {
    height: 50,
    marginTop: 16,
  },
  btnTexte: {
    fontSize: 16,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  footerTexte: {
    fontSize: 14,
  },
  footerLien: {
    fontSize: 14,
    fontWeight: "600",
  },
  confirmationBox: {
    borderRadius: 16,
    padding: 20,
  },
  confirmationTitre: {
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 8,
  },
  confirmationTexte: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
});
