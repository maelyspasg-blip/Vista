import { Picker } from "@react-native-picker/picker";
import { Ionicons } from "@expo/vector-icons";
import { File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { defilerVers } from "../utils/cibleDefilement";
import * as Sharing from "expo-sharing";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ActivityIndicator,
  Alert,
  Clipboard,
  Dimensions,
  KeyboardAvoidingView,
  Linking,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from "react-native";
import * as XLSX from "xlsx";
import { captureRef } from "react-native-view-shot";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../supabaseClient";
import { Text } from "./Texte";
import { TextInput } from "./TexteInput";
import {
  DonneesExport,
  genererClasseurExport,
  MOIS_LABELS,
  nomFichierExport,
  PeriodeExport,
} from "../utils/exportExcel";
import { calculerResumeVisuel, libellePeriode } from "../utils/rapportVisuel";
import { calculerScoreSante, ScoreSante } from "../utils/score";
import { getInitiales } from "../utils/initiales";
import { CALCULS_DOC } from "../utils/calculsDoc";
import {
  CONDITIONS_GENERALES_UTILISATION,
  EMAIL_CONTACT_VISTA,
  POLITIQUE_CONFIDENTIALITE,
} from "../utils/documentsLegaux";
import { ModaleDocumentLegal } from "./ModaleDocumentLegal";
import { messageErreurAuth } from "./authErrors";
import {
  demanderPermissionNotifications,
  effacerPushToken,
  envoyerNotificationJonctionEspace,
  lirePreferenceRappel,
  modifierRappelSaisie,
  synchroniserRappelsSaisie,
  type TypeRappelSaisie,
} from "./notifications";
import { AccordionItem } from "./AccordionItem";
import { RapportVisuelCarte } from "./RapportVisuelCarte";
import { BoutonPrincipal } from "./BoutonPrincipal";
import { GuestBanner } from "./GuestBanner";
import { useGuest } from "./GuestContext";
import { bloquerSiInvite } from "./guestGate";
import { SyncErrorBanner } from "./SyncErrorBanner";
import { TailleTexte, useAccessibilite } from "./AccessibiliteContext";
import { reinitialiserEtatUtilisateur, useObjectifs } from "./store";
import { usePremium } from "./PremiumContext";
import {
  styleModaleTablette,
  useEstBureauWeb,
  useEstTablette,
} from "./useTablette";
import { ConteneurLargeurBureau } from "../components/ConteneurLargeurBureau";
import {
  estComptePremium,
  estEspacePartageActif,
  premiumUIVisible,
} from "../utils/premium";
import {
  apercuEspacePartage,
  creerEspacePartage,
  EtatEspacePartage,
  getMembreEspace,
  quitterEspacePartage,
  rejoindreEspacePartage,
  RaisonEchecRejoindre,
} from "../utils/espacePartage";
import { Theme, useTheme } from "./ThemeContext";
import { useTutoriel } from "./TutorielContext";
import { CibleTutoriel, useCiblesTutoriel } from "./CibleTutoriel";
import { type EtapeTutoriel, TutorielOverlay } from "./TutorielOverlay";
import { useEspacePartage } from "./EspacePartageContext";
import { cleDecouverteProfil } from "./onboardingStorage";
import { couleursInterrupteur } from "../utils/couleursInterrupteur";
import { remplacerSansHistorique } from "../utils/navigationRacine";

const OPTIONS_TAILLE_TEXTE: { valeur: TailleTexte; label: string }[] = [
  { valeur: "petit", label: "Petit" },
  { valeur: "normal", label: "Normal" },
  { valeur: "grand", label: "Grand" },
  { valeur: "tres_grand", label: "Très grand" },
];

// Palette fixe pour couleurMoi/couleurPartenaire (espace partagé) — distincte
// de PALETTE_COULEURS (app/ColorPicker.tsx, 28 teintes pour
// catégories/événements) : ici seulement 8 teintes, choisies pour rester
// discernables du teal fixe "Commun" (#1D9E75, qui reste aussi le défaut
// volontaire de cette palette — cf. migration 20260906090000).
const PALETTE_ESPACE_PARTAGE = [
  "#1D9E75",
  "#378ADD",
  "#7F77DD",
  "#D85A30",
  "#D4537E",
  "#BA7517",
  "#639922",
  "#E24B4A",
];

type OptionMoisExport = {
  valeur: string;
  label: string;
  mois: number;
  annee: number;
};

function construireOptionsMoisExport(
  historiquesMois: { mois: number; annee: number }[],
): OptionMoisExport[] {
  const maintenant = new Date();
  const moisActuel = maintenant.getMonth();
  const anneeActuelle = maintenant.getFullYear();

  let debut = { mois: moisActuel, annee: anneeActuelle };
  historiquesMois.forEach((s) => {
    if (
      s.annee < debut.annee ||
      (s.annee === debut.annee && s.mois < debut.mois)
    ) {
      debut = { mois: s.mois, annee: s.annee };
    }
  });

  const options: OptionMoisExport[] = [];
  let m = debut.mois;
  let a = debut.annee;
  while (a < anneeActuelle || (a === anneeActuelle && m <= moisActuel)) {
    options.push({
      valeur: `${a}-${String(m + 1).padStart(2, "0")}`,
      label: `${MOIS_LABELS[m]} ${a}`,
      mois: m,
      annee: a,
    });
    m++;
    if (m > 11) {
      m = 0;
      a++;
    }
  }
  return options;
}

function styleCarte(
  theme: Theme,
  couleurLiseret: string,
  contrasteRenforce: boolean,
) {
  return theme === "sombre"
    ? { borderLeftWidth: contrasteRenforce ? 4 : 3, borderLeftColor: couleurLiseret }
    : {
        backgroundColor: "#FFFFFF",
        borderWidth: contrasteRenforce ? 1.5 : 0.5,
        borderColor: contrasteRenforce ? "#B8B8C0" : "#E4E6EA",
        borderLeftWidth: contrasteRenforce ? 4 : 3,
        borderLeftColor: couleurLiseret,
      };
}

// P074 (décision du 2026-10-11) : un seul espace partagé actif par
// utilisateur — message commun à l'adhésion et à la création.
const MESSAGE_DEJA_DANS_UN_ESPACE =
  "Tu fais déjà partie d'un espace partagé. Quitte-le d'abord pour en rejoindre un autre.";

export default function Profil() {
  const router = useRouter();
  const estTablette = useEstTablette();
  const estBureauWeb = useEstBureauWeb();
  const insets = useSafeAreaInsets();
  const { theme, couleurs: C, toggleTheme } = useTheme();
  const {
    reinitialiser: reinitialiserTutoriel,
    toutMarquerVu: toutMarquerTutorielsVus,
  } = useTutoriel();
  const {
    tailleTexte,
    contrasteRenforce,
    reduireAnimations,
    setTailleTexte,
    setContrasteRenforce,
    setReduireAnimations,
  } = useAccessibilite();
  const objStore = useObjectifs();
  const { isGuest } = useGuest();
  const { estPremium, definirPremium, simulerNonPremium, definirSimulerNonPremium } =
    usePremium();
  const { rafraichirEspace } = useEspacePartage();
  // RÈGLE À NE JAMAIS CASSER : point d'entrée unique pour tout Profil —
  // voir estComptePremium (utils/premium.ts) pour ce qu'il combine.
  const premium = estComptePremium(objStore.isAdmin, estPremium, simulerNonPremium, isGuest);
  const scrollProfilRef = useRef<ScrollView>(null);
  // Bureau web (2026-11-29) : `/profil?section=espace` (roue crantée des
  // en-têtes, app/BoutonReglagesBureau.tsx) défile jusqu'à la section
  // "ESPACE PARTAGÉ" — défilement seul, n'ouvre jamais la modale de
  // création (cf. RÈGLE de confirmerOuvertureEspacePartage).
  const { section: sectionCible } = useLocalSearchParams<{ section?: string }>();
  const refSectionEspace = useRef<View>(null);
  useEffect(() => {
    if (sectionCible !== "espace") return;
    const minuteur = setTimeout(() => defilerVers(refSectionEspace), 300);
    return () => clearTimeout(minuteur);
  }, [sectionCible]);

  // RÈGLE (demande du 2026-10-10) : ONBOARDING DE DÉCOUVERTE DE PROFIL —
  // 4 bulles au tout premier accès à Profil, une seule fois PAR UTILISATEUR
  // ET PAR APPAREIL : mémorisé localement (AsyncStorage,
  // vista_profil_onboarding_vu_[userId]), jamais en base — distinct des
  // tutoriels des 4 onglets (colonnes profils.tutoriel_*_vu, cf.
  // TutorielContext). Réutilise TutorielOverlay en modeBoutons
  // (Passer/Suivant), jamais un second overlay. `null` = pas encore lu :
  // rien ne s'affiche tant que la valeur locale n'est pas connue (jamais de
  // flash pour quelqu'un qui l'a déjà vu). Lecture impossible → considéré
  // comme vu (une découverte manquée vaut mieux qu'une découverte répétée).
  const cleOnboardingProfil = objStore.userId
    ? cleDecouverteProfil(objStore.userId)
    : null;
  const [onboardingProfilVu, setOnboardingProfilVu] = useState<
    boolean | null
  >(null);
  useEffect(() => {
    if (!cleOnboardingProfil) return;
    let annule = false;
    AsyncStorage.getItem(cleOnboardingProfil)
      .then((valeur) => {
        if (!annule) setOnboardingProfilVu(valeur === "true");
      })
      .catch(() => {
        if (!annule) setOnboardingProfilVu(true);
      });
    return () => {
      annule = true;
    };
  }, [cleOnboardingProfil]);
  const marquerOnboardingProfilVu = () => {
    setOnboardingProfilVu(true);
    if (!cleOnboardingProfil) return;
    AsyncStorage.setItem(cleOnboardingProfil, "true").catch(() => {
      // Best-effort : au pire, la découverte se réaffichera une fois.
    });
  };
  const {
    positions: posCiblesProfil,
    mesurer: mesurerCibleProfil,
    cleFocus: cleFocusProfil,
    forcerRemesure: forcerRemesureProfil,
  } = useCiblesTutoriel();
  const scrollOffsetProfilRef = useRef(0);
  const gererScrollProfil = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetProfilRef.current = e.nativeEvent.contentOffset.y;
  };
  // RÈGLE À NE JAMAIS CASSER — DÉFILEMENT IDEMPOTENT : aligne le HAUT de la
  // section sous l'en-tête si elle n'est pas entièrement visible (jamais
  // "haut OU bas" comme calculerScrollAutoTutoriel : une carte plus haute
  // que l'écran, ex. Paramètres, oscillerait entre les deux). Ne relance
  // une mesure (forcerRemesure) QUE si le défilement demandé change
  // réellement : filet de sécurité si onAfficher venait à être rappelé
  // pour une même étape (étapes recréées, ré-affichage de l'overlay) —
  // une section collée en bas du ScrollView (Légal) ne peut pas monter
  // plus haut, et scroll → mesure → rendu → scroll bouclerait.
  const dernierDefilementOnboardingRef = useRef<string | null>(null);
  // RÈGLE : positions lues via une ref (synchronisée ci-dessous) pour que
  // ETAPES_ONBOARDING_PROFIL reste STABLE d'un rendu à l'autre (useMemo) —
  // recréées à chaque rendu, chaque re-mesure relançait onAfficher et
  // prolongeait le verrou de 500 ms de TutorielOverlay, qui ignore alors
  // « Suivant » sans retour visuel (trouvé en revue, 2026-10-10).
  // useLayoutEffect (pas useEffect) : tous les layout effects passent
  // AVANT les effets passifs, dont celui de TutorielOverlay qui appelle
  // onAfficher — sinon, au rendu où la dernière mesure rend l'overlay
  // visible, la ref n'aurait pas encore cette mesure (trouvé en revue).
  const posCiblesProfilRef = useRef(posCiblesProfil);
  useLayoutEffect(() => {
    posCiblesProfilRef.current = posCiblesProfil;
  }, [posCiblesProfil]);
  const espacePartageVisibleProfil = estEspacePartageActif(objStore.isAdmin);
  const margeHautProfil = insets.top + 70;
  const margeBasProfil = insets.bottom + 220;
  const ETAPES_ONBOARDING_PROFIL: EtapeTutoriel[] = useMemo(() => {
    const faireDefilerVersSectionProfil = (id: string) => {
      const rect = posCiblesProfilRef.current[id];
      if (!rect) return;
      const { height: hauteurEcran } = Dimensions.get("window");
      const limiteBas = hauteurEcran - margeBasProfil;
      if (rect.y >= margeHautProfil && rect.y + rect.height <= limiteBas) {
        return;
      }
      const nouveauY = Math.max(
        0,
        Math.round(scrollOffsetProfilRef.current + rect.y - margeHautProfil),
      );
      const cle = `${id}:${nouveauY}`;
      if (dernierDefilementOnboardingRef.current === cle) return;
      dernierDefilementOnboardingRef.current = cle;
      scrollProfilRef.current?.scrollTo({ y: nouveauY, animated: false });
      // Mis à jour tout de suite (trouvé en revue) : l'étape suivante part
      // ainsi du bon décalage même si onScroll n'a pas encore été émis.
      // Limite connue : un scrollTo plafonné sans aucun mouvement réel
      // peut ne jamais émettre onScroll et laisser cette valeur surestimée
      // — sans effet aujourd'hui, seule la dernière étape (Légal, en bas)
      // peut être plafonnée.
      scrollOffsetProfilRef.current = nouveauY;
      setTimeout(forcerRemesureProfil, 50);
    };
    return [
      {
        id: "profil_infos",
        texte:
          "Personnalise ton profil et choisis ton prénom affiché dans l'app",
        onAfficher: () => faireDefilerVersSectionProfil("profil_infos"),
      },
      // Section absente si l'espace partagé n'est pas accessible à ce
      // compte (estEspacePartageActif) : l'étape est alors sautée, jamais
      // une bulle pointant dans le vide (TutorielOverlay attend que TOUTES
      // les cibles listées soient mesurées). Ordre des étapes = ordre
      // demandé (infos, espace, paramètres, légal), pas l'ordre visuel.
      ...(espacePartageVisibleProfil
        ? [
            {
              id: "profil_espace",
              texte:
                "Invite ton partenaire pour gérer votre budget à deux. Un simple code suffit pour lier vos comptes.",
              onAfficher: () => faireDefilerVersSectionProfil("profil_espace"),
            },
          ]
        : []),
      {
        id: "profil_parametres",
        texte:
          "Configure les notifications et personnalise ton expérience Vista",
        onAfficher: () => faireDefilerVersSectionProfil("profil_parametres"),
      },
      {
        id: "profil_legal",
        texte:
          "Retrouve nos conditions d'utilisation et contacte-nous si besoin",
        onAfficher: () => faireDefilerVersSectionProfil("profil_legal"),
      },
    ];
  }, [
    espacePartageVisibleProfil,
    margeHautProfil,
    margeBasProfil,
    forcerRemesureProfil,
  ]);

  const [email, setEmail] = useState("");
  const [prenomTemp, setPrenomTemp] = useState(objStore.prenom);
  const [nomTemp, setNomTemp] = useState(objStore.nom);
  const [televersementEnCours, setTeleversementEnCours] = useState(false);

  useEffect(() => {
    setPrenomTemp(objStore.prenom);
  }, [objStore.prenom]);

  useEffect(() => {
    setNomTemp(objStore.nom);
  }, [objStore.nom]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? "");
    });
  }, []);

  // Compte invité en lecture seule (revue sécurité du 2026-10-10) : une
  // modification du prénom/nom est annulée (champ remis à sa valeur) avec
  // "Créer mon compte", jamais enregistrée.
  const enregistrerPrenom = () => {
    const valeur = prenomTemp.trim();
    if (!valeur || valeur === objStore.prenom) return;
    if (bloquerSiInvite(isGuest, router)) {
      setPrenomTemp(objStore.prenom);
      return;
    }
    objStore.modifierPrenom(valeur);
  };

  const enregistrerNom = () => {
    const valeur = nomTemp.trim();
    if (valeur === objStore.nom) return;
    if (bloquerSiInvite(isGuest, router)) {
      setNomTemp(objStore.nom);
      return;
    }
    objStore.modifierNom(valeur);
  };

  const changerPhotoProfil = async () => {
    if (televersementEnCours) return;

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        "Photos refusées",
        "Autorise l'accès à tes photos dans les réglages de ton téléphone pour changer ta photo de profil.",
      );
      return;
    }

    const resultat = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (resultat.canceled || !resultat.assets[0]) return;

    const image = resultat.assets[0];
    setTeleversementEnCours(true);
    const succes = await objStore.televerserAvatar(
      image.uri,
      image.mimeType,
    );
    setTeleversementEnCours(false);

    if (!succes) {
      Alert.alert(
        "Erreur",
        "Impossible d'envoyer la photo pour le moment. Réessaie plus tard.",
      );
    }
  };

  const [modalExportVisible, setModalExportVisible] = useState(false);
  const [exportEnCours, setExportEnCours] = useState(false);

  // RÈGLE : état de la modale "Espace partagé" — cf. ouvrirModalEspacePartage
  // plus bas pour l'initialisation. `codeGenere` n'est affiché qu'UNE FOIS
  // creerEspacePartage() résolu avec succès (RPC security definer côté
  // serveur, cf. RÈGLE dans utils/espacePartage.ts) — jamais un code
  // deviné/généré côté client, qui ne correspondrait à aucune ligne en
  // base et serait donc toujours rejeté par rejoindreEspacePartage().
  const [modalEspacePartageVisible, setModalEspacePartageVisible] = useState(false);
  const [ongletEspacePartage, setOngletEspacePartage] = useState<
    "creer" | "rejoindre"
  >("creer");
  // RÈGLE : ligne cliquable "Ma couleur dans l'espace partagé" (cf. plus
  // bas) — remplace l'ancien affichage direct des 8 cercles, désormais dans
  // cette modale, fermée automatiquement après sélection (onPress de chaque
  // cercle appelle aussi setModalCouleurEspacePartageVisible(false)).
  const [modalCouleurEspacePartageVisible, setModalCouleurEspacePartageVisible] =
    useState(false);
  const [codeGenere, setCodeGenere] = useState("");
  // RÈGLE À NE JAMAIS CASSER — LABEL PRÉ-CALCULÉ, JAMAIS Date.now() DANS LE
  // RENDU : ce texte ("Expire dans Xh.") est calculé une fois par
  // formaterExpirationCode (voir plus bas), appelée UNIQUEMENT depuis des
  // gestionnaires/fonctions async (jamais directement dans le JSX) — un
  // appel à `new Date()`/Date.now() pendant le rendu est une fonction
  // impure au sens du React Compiler (règle react-hooks/purity) et fait
  // échouer le lint. On stocke donc directement la CHAÎNE déjà formatée,
  // jamais la date brute à reformater à chaque rendu.
  const [codeExpireLabel, setCodeExpireLabel] = useState<string | null>(null);
  const [creationEspaceEnCours, setCreationEspaceEnCours] = useState(false);
  const [erreurCreationEspace, setErreurCreationEspace] = useState<
    string | null
  >(null);
  const [codeSaisi, setCodeSaisi] = useState("");
  const [rejoindreEnCours, setRejoindreEnCours] = useState(false);
  const [messageRejoindre, setMessageRejoindre] = useState<{
    type: "succes" | "erreur";
    texte: string;
  } | null>(null);

  // RÈGLE : état de l'espace partagé ACTIF de l'utilisateur (distinct de
  // l'état de la modale ci-dessus) — `null` tant que non chargé ou si
  // l'utilisateur n'est membre d'aucun espace ; détermine si la section
  // affiche le bouton "Partage ton budget à deux" ou la carte "Tu es dans
  // l'espace partagé de [Prénom]" (cf. rendu plus bas).
  const [espacePartageActif, setEspacePartageActif] =
    useState<EtatEspacePartage | null>(null);
  // Même RÈGLE que codeExpireLabel plus haut : label déjà formaté, jamais
  // une date brute reformatée dans le JSX (react-hooks/purity) — affiché
  // sur la carte persistante "En attente de ton/ta partenaire…".
  const [enAttenteExpireLabel, setEnAttenteExpireLabel] = useState<
    string | null
  >(null);

  // Calcule "Expire dans Xh" à partir d'une date d'expiration réelle —
  // jamais un "24h" figé, faux dès que le code affiché a été RÉUTILISÉ
  // (créé il y a un moment, cf. ouvrirModalEspacePartage ci-dessous).
  // RÈGLE À NE JAMAIS CASSER : appelée UNIQUEMENT depuis des fonctions
  // async/gestionnaires (jamais directement dans le JSX, cf. RÈGLE sur
  // codeExpireLabel) — le résultat est toujours stocké en state, jamais
  // recalculé au rendu.
  const formaterExpirationCode = (expireAt: string): string => {
    const msRestant = new Date(expireAt).getTime() - Date.now();
    if (msRestant <= 0) return "Ce code a expiré.";
    const heures = Math.max(1, Math.round(msRestant / (1000 * 60 * 60)));
    return `Expire dans ${heures}h.`;
  };

  // useCallback([]) : identité stable entre rendus (aucune dépendance
  // réelle — getMembreEspace() ne prend rien en paramètre) pour satisfaire
  // exhaustive-deps sur l'effet de montage ci-dessous sans le re-déclencher
  // à chaque rendu.
  const chargerEtatEspacePartage = useCallback(async () => {
    const etat = await getMembreEspace();
    setEspacePartageActif(etat);
    setEnAttenteExpireLabel(
      etat?.statut === "en_attente" ? formaterExpirationCode(etat.expireAt) : null,
    );
    return etat;
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- setEspacePartageActif s'exécute après un await dans chargerEtatEspacePartage, jamais synchrone dans ce corps d'effet ; même catégorie déjà tolérée 2x plus haut dans ce fichier (lignes 167/171).
    if (estEspacePartageActif(objStore.isAdmin)) chargerEtatEspacePartage();
  }, [chargerEtatEspacePartage, objStore.isAdmin]);

  const creerEtAfficherEspace = async () => {
    setCreationEspaceEnCours(true);
    setErreurCreationEspace(null);
    const espace = await creerEspacePartage();
    setCreationEspaceEnCours(false);
    if (espace === "deja_dans_un_espace") {
      setErreurCreationEspace(MESSAGE_DEJA_DANS_UN_ESPACE);
    } else if (espace) {
      setCodeGenere(espace.code);
      setCodeExpireLabel(formaterExpirationCode(espace.expireAt));
      chargerEtatEspacePartage();
    } else {
      setErreurCreationEspace(
        "Impossible de créer l'espace partagé — réessaie.",
      );
    }
  };

  // RÈGLE À NE JAMAIS CASSER — CORRECTIF UX DU 2026-09-18 (bug remonté par
  // Maëlys) : cette fonction créait auparavant un espace ET générait un
  // code IMMÉDIATEMENT à l'ouverture de la modale, avant toute action de
  // l'utilisateur — fermer la modale avec la croix sans rien faire
  // laissait un espace "en attente" bien réel côté serveur, que
  // l'utilisateur devait ensuite explicitement annuler ("Annuler
  // l'espace", carte persistante sur cet écran). N'ouvre plus désormais
  // QUE la modale (+ vérifie s'il existe déjà un espace "en attente"
  // valide, pour l'afficher directement sans en recréer un second) —
  // la création réelle est déplacée sur le bouton "Générer mon code" de
  // l'onglet "Créer un espace" (cf. son onPress plus bas), qui reste le
  // SEUL site d'appel de creerEtAfficherEspace désormais. Le tap sur
  // "Partage ton budget à deux" lui-même passe en plus par une confirmation
  // Alert avant même d'appeler cette fonction (cf. son site d'appel) —
  // deux confirmations explicites requises avant qu'un espace existe
  // réellement en base.
  const ouvrirModalEspacePartage = async () => {
    setOngletEspacePartage("creer");
    setCodeGenere("");
    setCodeExpireLabel(null);
    setErreurCreationEspace(null);
    setCodeSaisi("");
    setMessageRejoindre(null);
    setRejoindreEnCours(false);
    setModalEspacePartageVisible(true);

    // RÈGLE À NE JAMAIS CASSER — VÉRIFIE D'ABORD, NE CRÉE JAMAIS ICI :
    // rouvrir cette modale doit afficher un espace "en attente" déjà
    // existant et encore valide (24h) sans jamais en recréer un second —
    // ça invaliderait silencieusement un code déjà partagé au partenaire.
    // Ne déclenche plus creerEtAfficherEspace() dans le cas contraire :
    // seul le bouton "Générer mon code" (onglet "Créer") le fait
    // désormais, sur tap explicite.
    const etat = await chargerEtatEspacePartage();
    if (etat?.statut === "en_attente") {
      setCodeGenere(etat.code);
      setCodeExpireLabel(formaterExpirationCode(etat.expireAt));
    }
  };

  // RÈGLE À NE JAMAIS CASSER — PREMIÈRE DES 2 CONFIRMATIONS EXPLICITES
  // (correctif UX du 2026-09-18) : seul site d'appel du bouton "Partage ton
  // budget à deux" — ouvre désormais TOUJOURS par cet Alert plutôt que
  // directement ouvrirModalEspacePartage, pour qu'un tap accidentel sur la
  // carte ne mène jamais à une création d'espace sans qu'aucune intention
  // n'ait été confirmée. La 2e confirmation est le bouton "Générer mon
  // code" à l'intérieur de la modale (onglet "Créer un espace"). Bouton
  // "Continuer" plutôt que "Créer" (ajustement du 2026-09-18) : ce tap
  // n'ouvre que la modale, il ne crée encore rien — "Créer" aurait laissé
  // croire à tort que l'espace existe déjà en base à ce stade.
  const confirmerOuvertureEspacePartage = () => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    Alert.alert(
      "Espace partagé",
      "Créez ou rejoignez un espace pour gérer votre budget à deux.",
      [
        { text: "Annuler", style: "cancel" },
        { text: "Continuer", onPress: () => ouvrirModalEspacePartage() },
      ],
    );
  };

  // RÈGLE À NE JAMAIS CASSER — MESSAGE DE CONFIRMATION SELON LE NOMBRE DE
  // MEMBRES : purement pour l'UX (annoncer honnêtement la conséquence
  // avant de confirmer) — la décision RÉELLE (dissoudre vs retirer un seul
  // membre) est reprise et recomptée côté serveur dans
  // quitter_espace_partage() (migration 20260831140000), jamais fait
  // confiance à membres.length ici pour la logique elle-même (cf. RÈGLE
  // dans utils/espacePartage.ts::quitterEspacePartage).
  const quitterEspacePartageAction = () => {
    const nbMembres =
      espacePartageActif?.statut === "actif"
        ? espacePartageActif.membres.length
        : 0;
    const { titre, message } =
      nbMembres >= 3
        ? {
            titre: "Quitter l'espace partagé ?",
            message:
              "Tu vas quitter l'espace partagé. Les autres membres continueront sans toi. Continuer ?",
          }
        : nbMembres === 2
          ? {
              titre: "Quitter l'espace partagé ?",
              message:
                "Si tu quittes, l'espace partagé sera dissous pour vous deux. Continuer ?",
            }
          : {
              titre: "Quitter l'espace partagé ?",
              message: "Tu ne verras plus les données partagées.",
            };
    Alert.alert(titre, message, [
      { text: "Annuler", style: "cancel" },
      {
        text: "Quitter",
        style: "destructive",
        onPress: async () => {
          const succes = await quitterEspacePartage();
          if (succes) {
            chargerEtatEspacePartage();
            // RÈGLE : recharge aussi le contexte global (switcher
            // Aperçu/Budget/Stats) — chargerEtatEspacePartage ci-dessus
            // ne met à jour que l'état LOCAL à cet écran, cf. RÈGLE dans
            // EspacePartageContext.tsx.
            rafraichirEspace();
          }
        },
      },
    ]);
  };

  // RÈGLE : Clipboard du cœur react-native (déprécié mais toujours
  // fonctionnel, cf. Libraries/Components/Clipboard/Clipboard.js) plutôt
  // qu'expo-clipboard — celui-ci est un module natif séparé qui nécessite
  // un rebuild du dev client pour être disponible ; le Clipboard intégré à
  // react-native est déjà compilé dans tout build dev client standard,
  // aucun rebuild nécessaire. setString est synchrone (pas de Promise),
  // contrairement à expo-clipboard.
  // RÈGLE : paramétrées par `code` (plutôt que de lire codeGenere en dur)
  // pour rester réutilisables à la fois par la modale de création
  // (codeGenere) et par la carte persistante "en attente" affichée sur
  // l'écran principal (espacePartageActif.code) — cf. rendu plus bas.
  const copierCodeEspacePartage = (code: string) => {
    try {
      Clipboard.setString(code);
    } catch (e) {
      console.error("Copie du code d'invitation a échoué :", e);
    }
  };

  const partagerCodeEspacePartage = async (code: string) => {
    try {
      await Share.share({
        message: `Rejoins mon espace partagé Vista avec le code : ${code}`,
      });
    } catch (e) {
      console.error("Partage du code d'invitation a échoué :", e);
    }
  };

  // RÈGLE À NE JAMAIS CASSER — JAMAIS DE MESSAGE TECHNIQUE VISIBLE : chaque
  // raison structurée retournée par rejoindreEspacePartage() (cf.
  // utils/espacePartage.ts) est mappée ICI vers un message humain fixe,
  // jamais un code d'erreur Supabase ni une stack trace. "tu"/"ton" pour
  // rester cohérent avec le reste de l'app (voix jamais vouvoyante ailleurs
  // — ex: "Tu dépenses environ...", "Demande un nouveau code à ton
  // partenaire").
  const messageEchecRejoindre = (raison: RaisonEchecRejoindre): string => {
    switch (raison) {
      case "code_invalide":
        return "Ce code ne correspond à aucun espace. Vérifie qu'il est bien écrit.";
      case "code_expire":
        return "Ce code a expiré. Demande un nouveau code à ton partenaire.";
      case "deja_membre":
        return "Tu fais déjà partie de cet espace partagé.";
      case "espace_complet":
        return "Cet espace partagé est déjà complet.";
      case "deja_dans_un_espace":
        return MESSAGE_DEJA_DANS_UN_ESPACE;
      case "erreur_reseau":
        return "Impossible de rejoindre l'espace pour le moment. Réessaie dans quelques instants.";
    }
  };

  // RÈGLE À NE JAMAIS CASSER — TOUT RÉSULTAT POSITIF FERME LA MODALE,
  // "DÉJÀ MEMBRE" INCLUS : "déjà membre" est un succès FONCTIONNEL —
  // l'utilisateur est de toute façon dans l'espace, ce n'est pas une
  // erreur à corriger. Le traiter comme une erreur (modale qui reste
  // ouverte, message rouge sous le champ) suggérait à tort que quelque
  // chose avait échoué, poussant l'utilisateur à recliquer "Rejoindre"
  // (nouvel appel, même résultat, en boucle) ou à chercher un autre moyen
  // de fermer — bug corrigé. Seules les VRAIES erreurs (code_invalide,
  // code_expire, espace_complet, deja_dans_un_espace, erreur_reseau)
  // gardent la modale ouverte avec un message
  // sous le champ ; la croix en haut à droite, elle, ferme TOUJOURS la
  // modale sans rien faire d'autre (jamais de logique d'annulation dessus,
  // cf. son onPress plus bas) — que la modale soit fermée par elle ou
  // automatiquement ici ne change jamais ce qui a déjà été fait côté
  // serveur.
  //
  // RÈGLE À NE JAMAIS CASSER — CONFIRMATION AVANT D'ADHÉRER (P074,
  // 2026-10-11) : aperçu en lecture seule (prénom du créateur), puis Alert
  // "Rejoindre l'espace de [Prénom] ?" — l'adhésion (écriture serveur)
  // n'est lancée QUE sur "Rejoindre". "Annuler" ne fait rien.
  const rejoindreEspacePartageDepuisModal = async () => {
    const code = codeSaisi.trim();
    if (!code || rejoindreEnCours) return;
    setRejoindreEnCours(true);
    setMessageRejoindre(null);
    const apercu = await apercuEspacePartage(code);
    setRejoindreEnCours(false);

    if (!apercu.possible) {
      if (apercu.raison === "deja_membre") {
        await terminerJonctionEspace();
        return;
      }
      setMessageRejoindre({
        type: "erreur",
        texte: messageEchecRejoindre(apercu.raison),
      });
      return;
    }

    Alert.alert(
      apercu.prenomCreateur
        ? `Rejoindre l'espace de ${apercu.prenomCreateur} ?`
        : "Rejoindre cet espace partagé ?",
      "Vous pourrez gérer votre budget ensemble.",
      [
        { text: "Annuler", style: "cancel" },
        { text: "Rejoindre", onPress: () => confirmerJonctionEspace(code) },
      ],
    );
  };

  // Ref et non l'état rejoindreEnCours : ce callback est capturé par l'Alert
  // au moment de sa création, il lirait toujours l'ancienne valeur (false).
  const jonctionEnCoursRef = useRef(false);
  const confirmerJonctionEspace = async (code: string) => {
    if (jonctionEnCoursRef.current) return;
    jonctionEnCoursRef.current = true;
    setRejoindreEnCours(true);
    const resultat = await rejoindreEspacePartage(code);
    setRejoindreEnCours(false);
    jonctionEnCoursRef.current = false;

    if (!resultat.succes && resultat.raison !== "deja_membre") {
      setMessageRejoindre({
        type: "erreur",
        texte: messageEchecRejoindre(resultat.raison),
      });
      return;
    }

    // Prévient le créateur (push, ou Alert in-app s'il a l'app ouverte).
    // Seulement sur une VRAIE adhésion, jamais sur "déjà membre".
    // Best-effort, jamais attendu.
    if (resultat.succes && objStore.userId) {
      envoyerNotificationJonctionEspace(objStore.prenom, objStore.userId).catch(
        () => {},
      );
    }
    await terminerJonctionEspace();
  };

  const terminerJonctionEspace = async () => {
    await chargerEtatEspacePartage();
    setModalEspacePartageVisible(false);
    // RÈGLE : recharge aussi le contexte global (switcher
    // Aperçu/Budget/Stats) — chargerEtatEspacePartage ci-dessus ne met à
    // jour que l'état LOCAL à cet écran, cf. RÈGLE dans
    // EspacePartageContext.tsx. Sans ça, le switcher restait invisible
    // après avoir rejoint tant que l'app n'était pas remontée.
    rafraichirEspace();
  };
  const optionsMoisExport = construireOptionsMoisExport(
    objStore.historiquesMois,
  );
  const [moisDebutExport, setMoisDebutExport] = useState(
    () =>
      optionsMoisExport[Math.max(0, optionsMoisExport.length - 6)]?.valeur ??
      optionsMoisExport[0]?.valeur,
  );
  const [moisFinExport, setMoisFinExport] = useState(
    () => optionsMoisExport[optionsMoisExport.length - 1]?.valeur,
  );

  const genererEtPartagerExport = async () => {
    if (exportEnCours) return;
    const optionDebut = optionsMoisExport.find(
      (o) => o.valeur === moisDebutExport,
    );
    const optionFin = optionsMoisExport.find(
      (o) => o.valeur === moisFinExport,
    );
    if (!optionDebut || !optionFin) return;
    if (moisDebutExport > moisFinExport) {
      Alert.alert(
        "Période invalide",
        "Le mois de début doit être avant (ou égal à) le mois de fin.",
      );
      return;
    }

    const periode: PeriodeExport = {
      moisDebut: optionDebut.mois,
      anneeDebut: optionDebut.annee,
      moisFin: optionFin.mois,
      anneeFin: optionFin.annee,
    };
    const donnees: DonneesExport = {
      enveloppes: objStore.enveloppes,
      transactions: objStore.transactions,
      historiquesMois: objStore.historiquesMois,
      epargneMois: objStore.epargneMois,
    };

    setExportEnCours(true);
    try {
      const classeur = genererClasseurExport(donnees, periode);
      const sortie = XLSX.write(classeur, {
        bookType: "xlsx",
        type: "array",
      });
      const octets =
        sortie instanceof Uint8Array ? sortie : new Uint8Array(sortie);

      const fichier = new File(Paths.cache, nomFichierExport(periode));
      fichier.create({ overwrite: true });
      fichier.write(octets);

      const partageDisponible = await Sharing.isAvailableAsync();
      if (!partageDisponible) {
        Alert.alert(
          "Erreur",
          "Le partage de fichiers n'est pas disponible sur cet appareil.",
        );
        return;
      }

      await Sharing.shareAsync(fichier.uri, {
        mimeType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        UTI: "com.microsoft.excel.xlsx",
        dialogTitle: "Exporter les données Vista",
      });
      setModalExportVisible(false);
    } catch (e) {
      console.error("Export Excel a échoué :", e);
      Alert.alert(
        "Erreur",
        "Impossible de générer le fichier d'export pour le moment.",
      );
    } finally {
      setExportEnCours(false);
    }
  };

  const [modalRapportVisible, setModalRapportVisible] = useState(false);
  const [partageRapportEnCours, setPartageRapportEnCours] = useState(false);
  const [moisDebutRapport, setMoisDebutRapport] = useState(
    () =>
      optionsMoisExport[Math.max(0, optionsMoisExport.length - 6)]?.valeur ??
      optionsMoisExport[0]?.valeur,
  );
  const [moisFinRapport, setMoisFinRapport] = useState(
    () => optionsMoisExport[optionsMoisExport.length - 1]?.valeur,
  );
  const rapportCarteRef = useRef<View>(null);

  const optionDebutRapport = optionsMoisExport.find(
    (o) => o.valeur === moisDebutRapport,
  );
  const optionFinRapport = optionsMoisExport.find(
    (o) => o.valeur === moisFinRapport,
  );
  const periodeRapport: PeriodeExport | null =
    optionDebutRapport && optionFinRapport && moisDebutRapport <= moisFinRapport
      ? {
          moisDebut: optionDebutRapport.mois,
          anneeDebut: optionDebutRapport.annee,
          moisFin: optionFinRapport.mois,
          anneeFin: optionFinRapport.annee,
        }
      : null;
  const donneesRapport: DonneesExport = {
    enveloppes: objStore.enveloppes,
    transactions: objStore.transactions,
    historiquesMois: objStore.historiquesMois,
    epargneMois: objStore.epargneMois,
  };
  const resumeRapport = periodeRapport
    ? calculerResumeVisuel(donneesRapport, periodeRapport)
    : null;
  const scoreRapport: ScoreSante | null =
    resumeRapport?.periodeInclutMoisActuel
      ? calculerScoreSante({
          enveloppes: objStore.enveloppes,
          epargneMois: objStore.epargneMois,
          historiquesMois: objStore.historiquesMois,
          seuilEpargneConstante: objStore.seuilEpargneConstante,
          objectifs: objStore.objectifs,
          transactions: objStore.transactions,
          historiquePaiements: objStore.historiquePaiements,
        })
      : null;

  const partagerResumeVisuel = async () => {
    if (partageRapportEnCours || !rapportCarteRef.current) return;
    setPartageRapportEnCours(true);
    try {
      const uri = await captureRef(rapportCarteRef, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });
      const uriPartage = uri.startsWith("file://") ? uri : `file://${uri}`;

      const partageDisponible = await Sharing.isAvailableAsync();
      if (!partageDisponible) {
        Alert.alert(
          "Erreur",
          "Le partage de fichiers n'est pas disponible sur cet appareil.",
        );
        return;
      }

      await Sharing.shareAsync(uriPartage, {
        mimeType: "image/png",
        dialogTitle: "Partager le résumé Vista",
      });
      setModalRapportVisible(false);
    } catch (e) {
      console.error("Génération du résumé visuel a échoué :", e);
      Alert.alert(
        "Erreur",
        "Impossible de générer le résumé visuel pour le moment.",
      );
    } finally {
      setPartageRapportEnCours(false);
    }
  };

  const [modalCalculsVisible, setModalCalculsVisible] = useState(false);
  const [pageCalculsActive, setPageCalculsActive] = useState(
    CALCULS_DOC[0].page,
  );

  const [documentLegalOuvert, setDocumentLegalOuvert] = useState<
    "confidentialite" | "cgu" | null
  >(null);

  const [modalMotDePasseVisible, setModalMotDePasseVisible] = useState(false);
  const [nouveauMotDePasse, setNouveauMotDePasse] = useState("");
  const [confirmationMotDePasse, setConfirmationMotDePasse] = useState("");
  const [erreurMotDePasse, setErreurMotDePasse] = useState("");
  const [chargementMotDePasse, setChargementMotDePasse] = useState(false);
  const [succesMotDePasse, setSuccesMotDePasse] = useState(false);

  const fermerModalMotDePasse = () => {
    setModalMotDePasseVisible(false);
    setNouveauMotDePasse("");
    setConfirmationMotDePasse("");
    setErreurMotDePasse("");
    setSuccesMotDePasse(false);
  };

  const changerMotDePasse = async () => {
    if (chargementMotDePasse) return;
    setErreurMotDePasse("");

    if (nouveauMotDePasse.length < 6) {
      setErreurMotDePasse("Le mot de passe doit faire au moins 6 caractères.");
      return;
    }
    if (nouveauMotDePasse !== confirmationMotDePasse) {
      setErreurMotDePasse("Les deux mots de passe ne correspondent pas.");
      return;
    }

    setChargementMotDePasse(true);
    const { error } = await supabase.auth.updateUser({
      password: nouveauMotDePasse,
    });
    setChargementMotDePasse(false);

    if (error) {
      setErreurMotDePasse(messageErreurAuth(error.message));
      return;
    }

    setSuccesMotDePasse(true);
    setTimeout(fermerModalMotDePasse, 1400);
  };

  const fermerModalMotDePasseAvecSauvegarde = () => {
    changerMotDePasse();
    fermerModalMotDePasse();
  };

  // Rappels de saisie (P077) : préférence par appareil, activés par défaut —
  // cf. RÈGLE dans app/notifications.ts. Lue au montage ; l'interrupteur
  // revient à faux si la permission est refusée.
  const [rappelHebdo, setRappelHebdo] = useState(true);
  const [rappelFinDeMois, setRappelFinDeMois] = useState(true);
  // Un choix fait avant la fin de la lecture initiale n'est jamais écrasé.
  const rappelModifieRef = useRef(false);
  useEffect(() => {
    let annule = false;
    Promise.all([
      lirePreferenceRappel("hebdo"),
      lirePreferenceRappel("finDeMois"),
    ]).then(([hebdo, finDeMois]) => {
      if (annule || rappelModifieRef.current) return;
      setRappelHebdo(hebdo);
      setRappelFinDeMois(finDeMois);
    });
    return () => {
      annule = true;
    };
  }, []);
  const toggleRappel = async (type: TypeRappelSaisie, valeur: boolean) => {
    if (bloquerSiInvite(isGuest, router)) return;
    rappelModifieRef.current = true;
    const setter = type === "hebdo" ? setRappelHebdo : setRappelFinDeMois;
    setter(valeur);
    const ok = await modifierRappelSaisie(type, valeur);
    if (!ok && valeur) {
      setter(false);
      Alert.alert(
        "Notifications refusées",
        "Autorise les notifications dans les réglages de ton téléphone pour activer ce rappel.",
      );
    }
  };

  const toggleNotifications = async (valeur: boolean) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    if (!valeur) {
      objStore.modifierNotificationsActives(false);
      return;
    }
    const autorise = await demanderPermissionNotifications();
    objStore.modifierNotificationsActives(autorise);
    if (!autorise) {
      Alert.alert(
        "Notifications refusées",
        "Autorise les notifications dans les réglages de ton téléphone pour les activer.",
      );
    }
  };

  const confirmerDeconnexion = async () => {
    // Cf. RÈGLE dans app/notifications.ts::effacerPushToken — avant signOut.
    await effacerPushToken();
    // Plus de rappels de saisie sur cet appareil sans compte connecté
    // (replanifiés à la prochaine connexion, cf. app/_layout.tsx).
    await synchroniserRappelsSaisie(false);
    await supabase.auth.signOut();
    // RÈGLE À NE JAMAIS CASSER — DÉFENSE EN PROFONDEUR : le listener
    // onAuthStateChange dans app/store.ts fait déjà cette réinitialisation
    // de façon fiable (toujours actif, indépendant de ce composant), mais
    // on l'appelle aussi explicitement ici — jamais laisser une photo/un
    // nom d'un compte précédent survivre à une déconnexion, même dans
    // l'hypothèse où le listener tarderait à se déclencher.
    reinitialiserEtatUtilisateur();
    remplacerSansHistorique(router, "/onboarding/connexion");
  };

  const demanderPassagePremium = () => {
    Alert.alert(
      "Passer Premium",
      "Fonctionnalité bientôt disponible — RevenueCat sera intégré prochainement.",
    );
  };

  // RÈGLE : gererTapFonctionVerrouillee (interception de tap sur les 2
  // exports Premium) retirée le 2026-09-12 — refonte monétisation, ces 2
  // exports sont désormais déverrouillés pour tout le monde (cf. RÈGLE sur
  // leur site d'appel plus bas), plus rien à intercepter.

  const seDeconnecter = () => {
    if (!isGuest) {
      confirmerDeconnexion();
      return;
    }
    Alert.alert(
      "Te déconnecter ?",
      "Si tu te déconnectes, tu perdras l'accès à ton compte d'essai et tes données de démo.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Se déconnecter quand même",
          style: "destructive",
          onPress: confirmerDeconnexion,
        },
      ],
    );
  };

  const [suppressionEnCours, setSuppressionEnCours] = useState(false);

  const confirmerSuppressionCompte = async () => {
    if (suppressionEnCours) return;
    setSuppressionEnCours(true);

    try {
      const { error } = await supabase.functions.invoke("delete-account");
      if (error) {
        console.error("Supabase delete-account a échoué :", error);
        Alert.alert(
          "Erreur",
          "Impossible de supprimer le compte pour le moment. Réessaie plus tard.",
        );
        return;
      }
    } catch (e) {
      console.error("Appel à delete-account a échoué :", e);
      Alert.alert(
        "Erreur",
        "Impossible de supprimer le compte pour le moment. Réessaie plus tard.",
      );
      return;
    } finally {
      setSuppressionEnCours(false);
    }

    // Compte supprimé : plus aucun rappel de saisie sur cet appareil.
    await synchroniserRappelsSaisie(false);
    await supabase.auth.signOut();
    // RÈGLE : même défense en profondeur que confirmerDeconnexion ci-dessus
    // — d'autant plus importante ici, un compte supprimé ne doit à aucun
    // prix laisser sa photo/son nom visibles pour la prochaine connexion.
    reinitialiserEtatUtilisateur();
    // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug P046) : l'Alert
    // de confirmation s'affiche AVANT la navigation (jamais l'inverse) — le
    // récit utilisateur doit être "confirmation du succès, puis retour à
    // l'écran de connexion", pas l'inverse (qui faisait apparaître "Compte
    // supprimé" par-dessus l'écran de login, sans lien visuel avec l'action
    // qui vient d'avoir lieu). La navigation part du onPress du bouton "OK".
    Alert.alert(
      "Compte supprimé",
      "Ton compte et toutes tes données ont bien été supprimés.",
      [{ text: "OK", onPress: () => remplacerSansHistorique(router, "/onboarding/connexion") }],
    );
  };

  const supprimerCompte = () => {
    Alert.alert(
      "Supprimer ton compte ?",
      "Cette action est définitive : toutes tes données (catégories, objectifs, transactions, historique) seront supprimées et ne pourront pas être récupérées.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: confirmerSuppressionCompte,
        },
      ],
    );
  };

  // RÈGLE À NE JAMAIS CASSER — BUREAU WEB (2026-11-28) : chaque section
  // est un bloc JSX nommé, rendu dans l'ORDRE D'ORIGINE sur mobile (arbre
  // strictement inchangé) et réparti en 2 colonnes en bureau web
  // (compte/forfait à gauche, réglages/légal/déconnexion à droite).
  // Jamais dupliquer une section : un seul bloc, deux dispositions.
  const blocInformations = (
    <>
        <CibleTutoriel
          id="profil_infos"
          onMesure={mesurerCibleProfil}
          cleFocus={cleFocusProfil}
        >
        <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
          INFORMATIONS
        </Text>
        <View style={[styles.carte, { backgroundColor: C.carte, borderColor: C.carteBorder }, styleCarte(theme, C.purple, contrasteRenforce)]}>
          <View style={styles.avatarSection}>
            {/* RÈGLE À NE JAMAIS CASSER — PAS DE PERSONNALISATION DE PHOTO
                POUR UN INVITÉ : décision explicite de l'utilisateur — un
                compte test/démo garde toujours l'avatar par défaut (les
                initiales "I"), jamais de televerserAvatar ni de lien
                "Changer la photo" affiché. */}
            {isGuest ? (
              <View style={[styles.avatarPreview, { backgroundColor: C.hero }]}>
                <Text style={styles.avatarPreviewTexte}>I</Text>
              </View>
            ) : (
              <>
                <TouchableOpacity
                  style={[styles.avatarPreview, { backgroundColor: C.hero }]}
                  onPress={changerPhotoProfil}
                  activeOpacity={0.7}
                  disabled={televersementEnCours}
                  accessibilityRole="button"
                  accessibilityLabel="Changer la photo de profil"
                >
                  {televersementEnCours ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : objStore.avatarUrl ? (
                    <Image
                      source={{ uri: objStore.avatarUrl }}
                      style={styles.avatarPreviewImage}
                      contentFit="cover"
                    />
                  ) : (
                    <Text style={styles.avatarPreviewTexte}>
                      {getInitiales(objStore.prenom, objStore.nom)}
                    </Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity onPress={changerPhotoProfil} activeOpacity={0.7} disabled={televersementEnCours}>
                  <Text style={[styles.avatarChangerTexte, { color: C.purple }]}>
                    Changer la photo
                  </Text>
                </TouchableOpacity>
              </>
            )}
            {/* RÈGLE À NE JAMAIS CASSER : simulerNonPremium masque les deux
                badges, même pour un vrai admin — c'est le but du toggle
                "Simuler compte non-premium" (voir OUTILS ADMIN plus bas).
                Le badge Administrateur ne s'affiche que pour un admin qui
                n'a PAS activé "Simuler Premium" (!estPremium) — sinon
                l'admin doit voir le badge Premium comme un vrai compte
                Premium le verrait, cf. bloc ci-dessous. */}
            {objStore.isAdmin && !simulerNonPremium && !estPremium ? (
              <View
                style={[
                  styles.badgeAdmin,
                  { backgroundColor: C.lavandeLight },
                ]}
              >
                <Ionicons
                  name="shield-checkmark-outline"
                  size={12}
                  color={C.texteMuted}
                />
                <Text style={[styles.badgeAdminTexte, { color: C.texteMuted }]}>
                  Administrateur
                </Text>
              </View>
            ) : (
              !simulerNonPremium &&
              estPremium && (
                <View style={[styles.badgeAdmin, { backgroundColor: "#FFF8E7" }]}>
                  <Ionicons name="diamond-outline" size={12} color="#C9A84C" />
                  <Text style={[styles.badgeAdminTexte, { color: "#C9A84C" }]}>
                    Premium
                  </Text>
                </View>
              )
            )}
          </View>

          <Text style={[styles.champLabel, { color: C.texteMuted }]}>
            Prénom
          </Text>
          <TextInput
            style={[
              styles.input,
              { color: C.texte, backgroundColor: C.fondSecondaire },
            ]}
            value={prenomTemp}
            onChangeText={setPrenomTemp}
            onBlur={enregistrerPrenom}
            // Compte invité : lecture seule (cf. RÈGLE de guestGate.ts).
            editable={!isGuest}
            placeholder="Ton prénom"
            placeholderTextColor={C.texteMuted}
            returnKeyType="done"
          />

          <Text
            style={[styles.champLabel, { color: C.texteMuted, marginTop: 16 }]}
          >
            Nom
          </Text>
          <TextInput
            style={[
              styles.input,
              { color: C.texte, backgroundColor: C.fondSecondaire },
            ]}
            value={nomTemp}
            onChangeText={setNomTemp}
            onBlur={enregistrerNom}
            // Compte invité : lecture seule (cf. RÈGLE de guestGate.ts).
            editable={!isGuest}
            placeholder="Ton nom"
            placeholderTextColor={C.texteMuted}
            returnKeyType="done"
          />

          <Text
            style={[styles.champLabel, { color: C.texteMuted, marginTop: 16 }]}
          >
            Email
          </Text>
          <Text style={[styles.champValeurStatique, { color: C.texte }]}>
            {email || "…"}
          </Text>

          <TouchableOpacity
            style={[
              styles.btnSecondaire,
              { borderColor: C.separateur, marginTop: 18 },
            ]}
            onPress={() => {
              // Compte invité en lecture seule (revue sécurité du 2026-10-10).
              if (bloquerSiInvite(isGuest, router)) return;
              setModalMotDePasseVisible(true);
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="lock-closed-outline" size={16} color={C.texte} />
            <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
              Changer de mot de passe
            </Text>
          </TouchableOpacity>
        </View>

        </CibleTutoriel>
    </>
  );
  const blocParametres = (
    <>
        <CibleTutoriel
          id="profil_parametres"
          onMesure={mesurerCibleProfil}
          cleFocus={cleFocusProfil}
        >
        <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
          PARAMÈTRES DE L'APP
        </Text>
        <View style={[styles.carte, { backgroundColor: C.carte, borderColor: C.carteBorder }, styleCarte(theme, C.bleuGris, contrasteRenforce)]}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchLabel, { color: C.texte }]}>
                Mode sombre
              </Text>
              <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                Bascule entre thème clair et sombre
              </Text>
            </View>
            <Switch
              value={theme === "sombre"}
              onValueChange={toggleTheme}
              {...couleursInterrupteur(C)}
              accessibilityLabel="Mode sombre"
            />
          </View>

          <View style={[styles.switchRow, { marginTop: 18 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchLabel, { color: C.texte }]}>
                Notifications
              </Text>
              <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                Rappels des événements du Planning
              </Text>
            </View>
            <Switch
              value={objStore.notificationsActives}
              onValueChange={toggleNotifications}
              {...couleursInterrupteur(C)}
              accessibilityLabel="Notifications"
            />
          </View>

          {/* Rappels de saisie (P077) : notifications locales, absentes du web. */}
          {Platform.OS !== "web" && (
          <>
          <View style={[styles.switchRow, { marginTop: 18 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchLabel, { color: C.texte }]}>
                Rappel hebdomadaire
              </Text>
              <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                Le dimanche à 18h, pour saisir tes dépenses de la semaine
              </Text>
            </View>
            <Switch
              value={rappelHebdo}
              onValueChange={(valeur) => toggleRappel("hebdo", valeur)}
              {...couleursInterrupteur(C)}
              accessibilityLabel="Rappel hebdomadaire"
            />
          </View>

          <View style={[styles.switchRow, { marginTop: 18 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchLabel, { color: C.texte }]}>
                Rappel fin de mois
              </Text>
              <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                Le dernier jour du mois à 18h, avant l&apos;archivage
              </Text>
            </View>
            <Switch
              value={rappelFinDeMois}
              onValueChange={(valeur) => toggleRappel("finDeMois", valeur)}
              {...couleursInterrupteur(C)}
              accessibilityLabel="Rappel fin de mois"
            />
          </View>
          </>
          )}

          <View style={[styles.switchRow, { marginTop: 18 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchLabel, { color: C.texte }]}>
                Alertes budget
              </Text>
              <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                Recevoir des alertes quand je m&apos;approche de dépasser mon
                budget
              </Text>
            </View>
            <Switch
              value={objStore.alertesBudget}
              onValueChange={(valeur) => {
                // Compte invité en lecture seule (revue sécurité du 2026-10-10).
                if (bloquerSiInvite(isGuest, router)) return;
                objStore.modifierAlertesBudget(valeur);
              }}
              {...couleursInterrupteur(C)}
              accessibilityLabel="Alertes budget"
            />
          </View>

          <TouchableOpacity
            style={[styles.btnSecondaire, { borderColor: C.separateur, marginTop: 18 }]}
            onPress={() => {
              reinitialiserTutoriel();
              // Relance aussi la découverte de Profil (demande du
              // 2026-10-10) : la mémoire locale est effacée, elle se
              // réaffichera à la prochaine ouverture de Profil — jamais
              // par-dessus la navigation vers Aperçu qui suit.
              if (cleOnboardingProfil) {
                AsyncStorage.removeItem(cleOnboardingProfil).catch(() => {
                  // Best-effort : au pire, la découverte ne se relance pas.
                });
              }
              router.replace("/(tabs)");
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="help-circle-outline" size={16} color={C.texte} />
            <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
              Revoir le tutoriel
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
          ACCESSIBILITÉ
        </Text>
        <View style={[styles.carte, { backgroundColor: C.carte, borderColor: C.carteBorder }, styleCarte(theme, C.accent, contrasteRenforce)]}>
          <Text style={[styles.switchLabel, { color: C.texte }]}>
            Taille du texte
          </Text>
          <View style={styles.chipRowTailleTexte}>
            {OPTIONS_TAILLE_TEXTE.map((option) => {
              const actif = tailleTexte === option.valeur;
              return (
                <TouchableOpacity
                  key={option.valeur}
                  style={[
                    styles.chipTailleTexte,
                    {
                      backgroundColor: actif ? C.purple : C.fondSecondaire,
                      borderColor: actif ? C.purple : C.carteBorder,
                    },
                  ]}
                  onPress={() => setTailleTexte(option.valeur)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Taille du texte : ${option.label}`}
                  accessibilityState={{ selected: actif }}
                >
                  <Text
                    style={[
                      styles.chipTailleTexteTexte,
                      { color: actif ? "#FFFFFF" : C.texteMuted },
                    ]}
                  >
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.switchRow, { marginTop: 20 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchLabel, { color: C.texte }]}>
                Contraste renforcé
              </Text>
              <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                Textes et bordures plus marqués
              </Text>
            </View>
            <Switch
              value={contrasteRenforce}
              onValueChange={setContrasteRenforce}
              {...couleursInterrupteur(C)}
              accessibilityLabel="Contraste renforcé"
            />
          </View>

          <View style={[styles.switchRow, { marginTop: 18 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchLabel, { color: C.texte }]}>
                Réduire les animations
              </Text>
              <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                Désactive les transitions et animations
              </Text>
            </View>
            <Switch
              value={reduireAnimations}
              onValueChange={setReduireAnimations}
              {...couleursInterrupteur(C)}
              accessibilityLabel="Réduire les animations"
            />
          </View>
        </View>

        </CibleTutoriel>
    </>
  );
  const blocEspacePartage = (
    <>
        {/* RÈGLE À NE JAMAIS CASSER — FONDATIONS ESPACE PARTAGÉ : cf.
            utils/premium.ts::ESPACE_PARTAGE_ACTIF (passé à `true` le
            2026-09-18, demande explicite — visible désormais pour TOUS
            les comptes connectés, plus seulement les admin) et
            estEspacePartageActif(isAdmin) = ESPACE_PARTAGE_ACTIF || isAdmin
            — un admin garde toujours accès même si le flag redevenait
            `false` un jour (ex. avant une resoumission App Store). Ne
            jamais retirer cette garde ni la remplacer par un simple
            `objStore.isAdmin` ou un `true` en dur — c'est le SEUL point
            d'entrée qui doit décider si cette section est visible,
            jamais un second gardien local à ce fichier. */}
        <View ref={refSectionEspace} />
        {estEspacePartageActif(objStore.isAdmin) && (
          <CibleTutoriel
            id="profil_espace"
            onMesure={mesurerCibleProfil}
            cleFocus={cleFocusProfil}
          >
            <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
              ESPACE PARTAGÉ
            </Text>
            {/* RÈGLE À NE JAMAIS CASSER — 3 ÉTATS DISTINCTS, JAMAIS UN
                BOOLÉEN "espacePartageActif ? ... : ..." : la carte verte
                "Tu es dans l'espace partagé de [Prénom]" ne doit s'afficher
                QUE si l'espace a 2 membres (statut "actif") — un espace
                tout juste créé (statut "en_attente", créateur seul) affiche
                sa propre carte avec le code en attente, jamais la carte
                verte (bug corrigé : elle affichait le prénom DU CRÉATEUR
                LUI-MÊME tant que personne n'avait rejoint). Cf.
                utils/espacePartage.ts::EtatEspacePartage. */}
            {espacePartageActif?.statut === "actif" ? (
              <View
                style={[
                  styles.carte,
                  {
                    backgroundColor: "#1D9E7522",
                    borderColor: "#1D9E75",
                  },
                ]}
              >
                <View style={styles.espacePartageActifRow}>
                  <View style={styles.espacePartageActifPoint} />
                  <Text
                    style={[
                      styles.switchLabel,
                      { color: C.texte, flex: 1 },
                    ]}
                  >
                    Espace partagé avec{" "}
                    {espacePartageActif.prenomPartenaire ||
                      "ton/ta partenaire"}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={quitterEspacePartageAction}
                  activeOpacity={0.7}
                  style={styles.btnQuitterEspace}
                >
                  <Text style={styles.btnQuitterEspaceTexte}>
                    Quitter l&apos;espace
                  </Text>
                </TouchableOpacity>
              </View>
            ) : espacePartageActif?.statut === "en_attente" ? (
              <View
                style={[
                  styles.carte,
                  { backgroundColor: C.carte, borderColor: C.carteBorder },
                  styleCarte(theme, C.purple, contrasteRenforce),
                ]}
              >
                <Text style={[styles.switchLabel, { color: C.texte }]}>
                  En attente de ton/ta partenaire…
                </Text>
                <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                  Partage ce code pour qu&apos;il/elle rejoigne ton espace.
                </Text>
                <Text
                  style={[
                    styles.codeEspacePartage,
                    { color: C.texte, marginTop: 12 },
                  ]}
                >
                  {espacePartageActif.code}
                </Text>
                <Text
                  style={[
                    styles.switchSub,
                    { color: C.texteMuted, textAlign: "center", marginTop: 4 },
                  ]}
                >
                  {enAttenteExpireLabel}
                </Text>
                <TouchableOpacity
                  style={[
                    styles.btnSecondaire,
                    { borderColor: C.separateur, marginTop: 16 },
                  ]}
                  onPress={() =>
                    copierCodeEspacePartage(espacePartageActif.code)
                  }
                  activeOpacity={0.7}
                >
                  <Ionicons name="copy-outline" size={16} color={C.texte} />
                  <Text
                    style={[styles.btnSecondaireTexte, { color: C.texte }]}
                  >
                    Copier le code
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={quitterEspacePartageAction}
                  activeOpacity={0.7}
                  style={[styles.btnQuitterEspace, { marginTop: 12 }]}
                >
                  <Text style={styles.btnQuitterEspaceTexte}>
                    Annuler l&apos;espace
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.carte, { backgroundColor: C.carte, borderColor: C.carteBorder }, styleCarte(theme, C.purple, contrasteRenforce)]}
                onPress={confirmerOuvertureEspacePartage}
                activeOpacity={0.7}
              >
                <Text style={[styles.switchLabel, { color: C.texte }]}>
                  Partage ton budget à deux
                </Text>
                <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                  Crée ou rejoins un espace partagé pour suivre vos dépenses
                  communes.
                </Text>
              </TouchableOpacity>
            )}
            {/* RÈGLE : n'a de sens QUE si un partenaire est effectivement là
                pour recevoir le masquage (statut "actif") — affiché en
                "en_attente"/sans espace, ce toggle serait prématuré et sans
                effet visible pour personne. */}
            {espacePartageActif?.statut === "actif" && (
              <View
                style={[
                  styles.carte,
                  // RÈGLE : marginTop:16 — sépare visuellement cette carte de
                  // la carte verte "Espace partagé avec [Prénom]" juste
                  // au-dessus (collées sans cet espacement, demande du
                  // 2026-09-13).
                  { backgroundColor: C.carte, borderColor: C.carteBorder, marginTop: 16 },
                  styleCarte(theme, C.purple, contrasteRenforce),
                ]}
              >
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.switchLabel, { color: C.texte }]}>
                      Masquer mes événements personnels
                    </Text>
                    <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                      {espacePartageActif.prenomPartenaire ||
                        "Ton/ta partenaire"}{" "}
                      ne verra que tes événements communs dans Planning.
                    </Text>
                  </View>
                  <Switch
                    value={objStore.masquerEvenementsPersonnels}
                    onValueChange={(valeur) => {
                      // Compte invité en lecture seule (revue sécurité du 2026-10-10).
                      if (bloquerSiInvite(isGuest, router)) return;
                      objStore.modifierMasquerEvenementsPersonnels(valeur);
                    }}
                    {...couleursInterrupteur(C)}
                  />
                </View>
                {/* RÈGLE À NE JAMAIS CASSER — SOURCE UNIQUE DE couleurMoi :
                    persistée sur profils.couleur_espace_partage, exposée via
                    EspacePartageContext.couleurMoi (jamais relue localement
                    par un écran consommateur). Remplace les anciennes
                    couleurs fixes #60a5fa (Moi) partout où la vue partagée
                    distingue les deux comptes. Ligne cliquable → tiroir/
                    modale (palette complète plus bas dans ce fichier), pas
                    un affichage direct des 8 cercles ici. */}
                <TouchableOpacity
                  style={[styles.switchRow, { marginTop: 16 }]}
                  onPress={() => setModalCouleurEspacePartageVisible(true)}
                  activeOpacity={0.7}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.switchLabel, { color: C.texte }]}>
                      Ma couleur dans l&apos;espace partagé
                    </Text>
                    <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                      {espacePartageActif.prenomPartenaire ||
                        "Ton/ta partenaire"}{" "}
                      verra tes montants et badges dans cette couleur.
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.paletteEspacePartageCercle,
                      { backgroundColor: objStore.couleurEspacePartage },
                    ]}
                  />
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={C.texteMuted}
                    style={{ marginLeft: 8 }}
                  />
                </TouchableOpacity>
              </View>
            )}
          </CibleTutoriel>
        )}
    </>
  );
  const blocDonnees = (
    <>
        <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
          DONNÉES
        </Text>
        <View style={[styles.carte, { backgroundColor: C.carte, borderColor: C.carteBorder }, styleCarte(theme, C.vert, contrasteRenforce)]}>
          {/* RÈGLE À NE JAMAIS CASSER — REFONTE MONÉTISATION DU 2026-09-12 :
              les 2 exports ci-dessous étaient réservés Premium — décision
              explicite lors du retrait de Premium du modèle économique de
              la V1 (cf. PREMIUM_ACTIF, utils/premium.ts) de les
              déverrouiller ENTIÈREMENT plutôt que de les laisser
              définitivement inaccessibles (Premium n'étant plus jamais
              atteignable pour un compte non-admin). Ne jamais réintroduire
              le gate `premium ||` ici sans repenser ce choix. */}
          <TouchableOpacity
            style={[
              styles.btnSecondaire,
              { borderColor: C.separateur, justifyContent: "space-between" },
            ]}
            onPress={() => setModalExportVisible(true)}
            activeOpacity={0.7}
          >
            <View style={styles.btnSecondaireGauche}>
              <Ionicons name="download-outline" size={16} color={C.texte} />
              <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
                Exporter mes données (Excel)
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.btnSecondaire,
              { borderColor: C.separateur, marginTop: 12, justifyContent: "space-between" },
            ]}
            onPress={() => setModalRapportVisible(true)}
            activeOpacity={0.7}
          >
            <View style={styles.btnSecondaireGauche}>
              <Ionicons name="image-outline" size={16} color={C.texte} />
              <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
                Exporter un résumé visuel
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {objStore.isAdmin && (
          <>
            <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
              OUTILS ADMIN
            </Text>
            <View
              style={[
                styles.carte,
                { backgroundColor: C.carte, borderColor: C.carteBorder },
                styleCarte(theme, C.lavande, contrasteRenforce),
              ]}
            >
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: C.texte }]}>
                    Simuler Premium
                  </Text>
                  <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                    Prévisualise le rendu Premium (aucun abonnement réel —
                    RevenueCat pas encore branché)
                  </Text>
                </View>
                <Switch
                  value={estPremium}
                  onValueChange={definirPremium}
                  {...couleursInterrupteur(C)}
                  accessibilityLabel="Simuler Premium"
                />
              </View>

              <View style={[styles.switchRow, { marginTop: 18 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: C.texte }]}>
                    Simuler compte non-premium
                  </Text>
                  <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                    Voir exactement ce que voit un compte gratuit — prend le
                    dessus sur ton statut admin, revient à false à chaque
                    redémarrage de l&apos;app
                  </Text>
                </View>
                <Switch
                  value={simulerNonPremium}
                  onValueChange={definirSimulerNonPremium}
                  {...couleursInterrupteur(C)}
                  accessibilityLabel="Simuler compte non-premium"
                />
              </View>
            </View>

            <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
              DÉTAIL DES CALCULS
            </Text>
            <View
              style={[
                styles.carte,
                { backgroundColor: C.carte, borderColor: C.carteBorder },
                styleCarte(theme, C.lavande, contrasteRenforce),
              ]}
            >
              <Text style={[styles.calculsIntro, { color: C.texteMuted }]}>
                Comment chaque chiffre affiché dans l&apos;app est calculé,
                page par page.
              </Text>
              <TouchableOpacity
                style={[styles.btnSecondaire, { borderColor: C.separateur }]}
                onPress={() => setModalCalculsVisible(true)}
                activeOpacity={0.7}
              >
                <Ionicons name="calculator-outline" size={16} color={C.texte} />
                <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
                  Voir le détail des calculs
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}
    </>
  );
  const blocLegal = (
    <>
        <CibleTutoriel
          id="profil_legal"
          onMesure={mesurerCibleProfil}
          cleFocus={cleFocusProfil}
        >
        <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
          LÉGAL
        </Text>
        <View style={[styles.carte, { backgroundColor: C.carte, borderColor: C.carteBorder }, styleCarte(theme, C.lavande, contrasteRenforce)]}>
          <TouchableOpacity
            style={[styles.btnSecondaire, { borderColor: C.separateur }]}
            onPress={() => setDocumentLegalOuvert("confidentialite")}
            activeOpacity={0.7}
          >
            <Ionicons
              name="shield-checkmark-outline"
              size={16}
              color={C.texte}
            />
            <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
              Politique de confidentialité
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.btnSecondaire,
              { borderColor: C.separateur, marginTop: 12 },
            ]}
            onPress={() => setDocumentLegalOuvert("cgu")}
            activeOpacity={0.7}
          >
            <Ionicons name="document-text-outline" size={16} color={C.texte} />
            <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
              Conditions générales d&apos;utilisation
            </Text>
          </TouchableOpacity>

          {/* RÈGLE : ajoutée le 2026-09-18 (demande explicite) — même style
              que les 2 lignes ci-dessus (btnSecondaire), ouvre le client
              mail natif de l'appareil sur l'adresse de contact unique du
              projet (EMAIL_CONTACT_VISTA, utils/documentsLegaux.ts, aussi
              utilisée — interpolée — dans les 2 documents légaux
              ci-dessus). Aucune vérification Linking.canOpenURL() avant :
              un mailto: est un schéma standard supporté nativement par
              iOS/Android, jamais besoin de vérifier sa disponibilité
              contrairement à un deep link tiers. */}
          <TouchableOpacity
            style={[
              styles.btnSecondaire,
              { borderColor: C.separateur, marginTop: 12 },
            ]}
            onPress={() => Linking.openURL(`mailto:${EMAIL_CONTACT_VISTA}`)}
            activeOpacity={0.7}
          >
            <Ionicons name="mail-outline" size={16} color={C.texte} />
            <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
              Nous contacter
            </Text>
          </TouchableOpacity>
        </View>

        </CibleTutoriel>
    </>
  );
  const blocPremium = (
    <>
        {/* RÈGLE À NE JAMAIS CASSER : visible uniquement pour les comptes
            non-premium (jamais affiché à quelqu'un qui a déjà accès à
            tout) — `premium` respecte déjà simulerNonPremium, donc un admin
            en train de "Simuler compte non-premium" revoit cette section
            comme un vrai utilisateur gratuit la verrait. JAMAIS pour un
            invité (isGuest) non plus : un compte d'essai est un compte de
            découverte, pas un compte non-premium à convertir en Premium —
            "Créer mon compte" (bloquerSiInvite) est la seule invitation à
            lui montrer, jamais "Passer Premium". Même raisonnement pour le
            cadenas Export/Rapport juste au-dessus.

            RÈGLE À NE JAMAIS CASSER — REFONTE MONÉTISATION DU 2026-09-12 :
            premiumUIVisible(isAdmin) ajouté — Premium est retiré du modèle
            économique de la V1 (cf. PREMIUM_ACTIF, utils/premium.ts), cette
            section reste masquée pour tout compte non-admin même le jour
            où TESTFLIGHT_MODE repasse à false (aujourd'hui déjà masquée
            pour ces comptes par TESTFLIGHT_MODE=true qui rend `premium`
            vrai pour tout le monde — ce garde supplémentaire protège le
            comportement en production). Un admin continue de la voir
            (outil de test), cf. RÈGLE sur premiumUIVisible. */}
        {!premium && !isGuest && premiumUIVisible(objStore.isAdmin) && (
          <View>
            <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
              PASSER PREMIUM
            </Text>
            <View
              style={[
                styles.carte,
                { backgroundColor: C.carte, borderColor: C.carteBorder },
                styleCarte(theme, "#C9A84C", contrasteRenforce),
              ]}
            >
              {/* P079 (2026-10-17) : les anciens avantages listés ici (sans
                  publicité, Stats au-delà de 2 mois, Ton bilan complet,
                  graphique de flux, export) sont TOUS gratuits depuis le
                  drop V1 sans pub (P078) et la refonte du 2026-09-12 —
                  aucune promesse d'avantage réservé tant qu'il n'en existe
                  pas de réel. Liste d'origine : cf. git log. */}
              <Text style={[styles.premiumAvantageTexte, { color: C.texte }]}>
                Toutes les fonctionnalités de Vista sont gratuites pour le
                moment.
              </Text>
              <BoutonPrincipal
                style={[
                  styles.btnPrincipal,
                  { backgroundColor: "#C9A84C", marginTop: 16 },
                ]}
                onPress={demanderPassagePremium}
              >
                <Text style={styles.btnPrincipalTexte}>Découvrir Premium</Text>
              </BoutonPrincipal>
            </View>
          </View>
        )}
    </>
  );
  const blocCompte = (
    <>
        <Text style={[styles.sectionLabel, { color: C.texteMuted }]}>
          COMPTE
        </Text>
        <View style={[styles.carte, { backgroundColor: C.carte, borderColor: C.carteBorder }, styleCarte(theme, C.peach, contrasteRenforce)]}>
          {/* RÈGLE À NE JAMAIS CASSER : visible uniquement pour un vrai
              abonnement Premium (estPremium sans être admin) — pour un
              admin, estPremium ne représente qu'une simulation locale
              (utils/premium.ts), jamais un abonnement réel à résilier. */}
          {estPremium && !objStore.isAdmin && (
            <TouchableOpacity
              style={[styles.btnSecondaire, { borderColor: C.separateur }]}
              onPress={() =>
                Alert.alert(
                  "Gérer mon abonnement",
                  "Votre abonnement Premium est géré par l'App Store. Pour le résilier : ouvrez Réglages > [votre nom] > Abonnements, sélectionnez Vista, puis appuyez sur \"Annuler l'abonnement\". L'accès Premium reste actif jusqu'à la fin de la période déjà payée.",
                  [{ text: "Compris" }],
                )
              }
              activeOpacity={0.7}
            >
              <Ionicons name="card-outline" size={16} color={C.texte} />
              <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
                Gérer mon abonnement
              </Text>
            </TouchableOpacity>
          )}

          {/* RÈGLE À NE JAMAIS CASSER : symétrique du bloc ci-dessus, pour
              le cas admin en train de simuler Premium (toggle "Simuler
              Premium" de la section admin, utils/premium.ts) — jamais un
              abonnement réel, donc jamais l'alerte App Store : ce bouton
              désactive directement le toggle local. Visible et accessible
              ici (pas seulement dans la section admin plus bas), pour
              qu'un admin en train de tester le mode Premium puisse en
              sortir sans redescendre chercher le toggle d'origine. */}
          {estPremium && objStore.isAdmin && (
            <TouchableOpacity
              style={[styles.btnSecondaire, { borderColor: C.separateur }]}
              onPress={() => definirPremium(false)}
              activeOpacity={0.7}
            >
              <Ionicons name="exit-outline" size={16} color={C.texte} />
              <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
                Quitter le mode Premium
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[
              styles.btnSecondaire,
              { borderColor: C.separateur, marginTop: estPremium ? 12 : 0 },
            ]}
            onPress={seDeconnecter}
            activeOpacity={0.7}
          >
            <Ionicons name="log-out-outline" size={16} color={C.texte} />
            <Text style={[styles.btnSecondaireTexte, { color: C.texte }]}>
              Se déconnecter
            </Text>
          </TouchableOpacity>

          {/* RÈGLE : correctif du 2026-09-17 (bug P046) — fond légèrement
              teinté + espacement plus marqué que "Se déconnecter" (action
              réversible juste au-dessus) : la seule différence visuelle
              auparavant était la couleur du texte, trop discrète pour une
              action irréversible et définitive. */}
          <TouchableOpacity
            style={[
              styles.btnSecondaire,
              {
                borderColor: C.rougeLight,
                backgroundColor: C.rougeLight,
                marginTop: 24,
              },
            ]}
            onPress={supprimerCompte}
            activeOpacity={0.7}
            disabled={suppressionEnCours}
          >
            {suppressionEnCours ? (
              <ActivityIndicator color="#E24B4A" />
            ) : (
              <>
                <Ionicons name="trash-outline" size={16} color="#E24B4A" />
                <Text
                  style={[styles.btnSecondaireTexte, { color: "#E24B4A" }]}
                >
                  Supprimer mon compte
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
    </>
  );

  return (
    <View
      style={[
        styles.container,
        estBureauWeb && styles.containerBureau,
        { backgroundColor: C.fondPage },
      ]}
    >
      <ConteneurLargeurBureau actif={estBureauWeb}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          activeOpacity={0.7}
          style={[styles.btnRetour, { backgroundColor: C.iconeBoutonFond }]}
          accessibilityRole="button"
          accessibilityLabel="Retour"
        >
          <Ionicons name="arrow-back" size={20} color={C.iconeBouton} />
        </TouchableOpacity>
        <Text style={[styles.titre, { color: C.texte }]}>Profil</Text>
        <View style={{ width: 36 }} />
      </View>
      </ConteneurLargeurBureau>

      <GuestBanner />
      <SyncErrorBanner />

      <ScrollView
        ref={scrollProfilRef}
        onScroll={gererScrollProfil}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        <ConteneurLargeurBureau actif={estBureauWeb}>
        {estBureauWeb ? (
          <View style={styles.colonnesBureau}>
            <View style={styles.colonneBureau}>
              {blocInformations}
              {blocPremium}
              {blocEspacePartage}
              {blocDonnees}
            </View>
            <View style={styles.colonneBureau}>
              {blocParametres}
              {blocLegal}
              {blocCompte}
            </View>
          </View>
        ) : (
          <>
            {blocInformations}
            {blocParametres}
            {blocEspacePartage}
            {blocDonnees}
            {blocLegal}
            {blocPremium}
            {blocCompte}
          </>
        )}
        </ConteneurLargeurBureau>
      </ScrollView>

      <Modal
        visible={modalMotDePasseVisible}
        animationType={reduireAnimations ? "none" : "slide"}
        transparent
        onRequestClose={fermerModalMotDePasse}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <TouchableOpacity
            style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
            ]}
            activeOpacity={1}
            onPress={fermerModalMotDePasseAvecSauvegarde}
          >
            <TouchableOpacity
              style={[
                styles.modalCard,
                { backgroundColor: C.carte },
                styleModaleTablette(estTablette),
              ]}
              activeOpacity={1}
              onPress={() => {}}
            >
              <Text style={[styles.modalTitre, { color: C.texte }]}>
                Changer de mot de passe
              </Text>

              <Text style={[styles.champLabel, { color: C.texteMuted }]}>
                Nouveau mot de passe
              </Text>
              <TextInput
                style={[
                  styles.input,
                  { color: C.texte, backgroundColor: C.fondSecondaire },
                ]}
                secureTextEntry
                value={nouveauMotDePasse}
                onChangeText={setNouveauMotDePasse}
                placeholder="Au moins 6 caractères"
                placeholderTextColor={C.texteMuted}
                returnKeyType="next"
              />

              <Text
                style={[
                  styles.champLabel,
                  { color: C.texteMuted, marginTop: 14 },
                ]}
              >
                Confirmer le mot de passe
              </Text>
              <TextInput
                style={[
                  styles.input,
                  { color: C.texte, backgroundColor: C.fondSecondaire },
                ]}
                secureTextEntry
                value={confirmationMotDePasse}
                onChangeText={setConfirmationMotDePasse}
                placeholder="Retape le mot de passe"
                placeholderTextColor={C.texteMuted}
                returnKeyType="done"
                onSubmitEditing={changerMotDePasse}
              />

              {!!erreurMotDePasse && (
                <Text style={styles.erreurTexte}>{erreurMotDePasse}</Text>
              )}
              {succesMotDePasse && (
                <Text style={[styles.succesTexte, { color: C.accentText }]}>
                  Mot de passe mis à jour.
                </Text>
              )}

              <BoutonPrincipal
                style={[
                  styles.btnPrincipal,
                  {
                    backgroundColor: C.purple,
                    opacity: chargementMotDePasse ? 0.6 : 1,
                    marginTop: 18,
                  },
                ]}
                onPress={changerMotDePasse}
                disabled={chargementMotDePasse}
              >
                {chargementMotDePasse ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.btnPrincipalTexte}>Enregistrer</Text>
                )}
              </BoutonPrincipal>

              <TouchableOpacity
                style={styles.btnAnnuler}
                onPress={fermerModalMotDePasse}
                activeOpacity={0.7}
              >
                <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                  Annuler
                </Text>
              </TouchableOpacity>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={modalExportVisible}
        transparent
        animationType={reduireAnimations ? "none" : "slide"}
        onRequestClose={() => setModalExportVisible(false)}
      >
        <TouchableOpacity
          style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
            ]}
          activeOpacity={1}
          onPress={() => setModalExportVisible(false)}
        >
          <TouchableOpacity
            style={[
                styles.modalCard,
                { backgroundColor: C.carte },
                styleModaleTablette(estTablette),
              ]}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitre, { color: C.texte }]}>
              Exporter mes données
            </Text>
            <Text style={[styles.exportSousTitre, { color: C.texteMuted }]}>
              Génère un fichier Excel avec le résumé mensuel, le comparatif
              des dépenses et des entrées par catégorie, et le détail des
              transactions du mois en cours.
            </Text>

            <Text
              style={[styles.champLabel, { color: C.texteMuted, marginTop: 8 }]}
            >
              Du
            </Text>
            <Picker
              selectedValue={moisDebutExport}
              onValueChange={(valeur) => setMoisDebutExport(String(valeur))}
              itemStyle={{ color: C.texte }}
            >
              {optionsMoisExport.map((o) => (
                <Picker.Item key={o.valeur} label={o.label} value={o.valeur} />
              ))}
            </Picker>

            <Text
              style={[styles.champLabel, { color: C.texteMuted, marginTop: 8 }]}
            >
              Au
            </Text>
            <Picker
              selectedValue={moisFinExport}
              onValueChange={(valeur) => setMoisFinExport(String(valeur))}
              itemStyle={{ color: C.texte }}
            >
              {optionsMoisExport.map((o) => (
                <Picker.Item key={o.valeur} label={o.label} value={o.valeur} />
              ))}
            </Picker>

            <BoutonPrincipal
              style={[
                styles.btnPrincipal,
                {
                  backgroundColor: C.purple,
                  opacity: exportEnCours ? 0.6 : 1,
                  marginTop: 18,
                },
              ]}
              onPress={genererEtPartagerExport}
              disabled={exportEnCours}
            >
              {exportEnCours ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.btnPrincipalTexte}>
                  Générer et partager
                </Text>
              )}
            </BoutonPrincipal>

            <TouchableOpacity
              style={styles.btnAnnuler}
              onPress={() => setModalExportVisible(false)}
              activeOpacity={0.7}
              disabled={exportEnCours}
            >
              <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                Annuler
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={modalRapportVisible}
        transparent
        animationType={reduireAnimations ? "none" : "slide"}
        onRequestClose={() => setModalRapportVisible(false)}
      >
        <TouchableOpacity
          style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
            ]}
          activeOpacity={1}
          onPress={() => setModalRapportVisible(false)}
        >
          <TouchableOpacity
            style={[
                styles.modalCard,
                { backgroundColor: C.carte },
                styleModaleTablette(estTablette),
              ]}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitre, { color: C.texte }]}>
              Exporter un résumé visuel
            </Text>
            <Text style={[styles.exportSousTitre, { color: C.texteMuted }]}>
              Une image unique et lisible d&apos;un coup d&apos;œil, à
              partager facilement — pas un fichier à analyser.
            </Text>

            <Text
              style={[styles.champLabel, { color: C.texteMuted, marginTop: 8 }]}
            >
              Du
            </Text>
            <Picker
              selectedValue={moisDebutRapport}
              onValueChange={(valeur) => setMoisDebutRapport(String(valeur))}
              itemStyle={{ color: C.texte }}
            >
              {optionsMoisExport.map((o) => (
                <Picker.Item key={o.valeur} label={o.label} value={o.valeur} />
              ))}
            </Picker>

            <Text
              style={[styles.champLabel, { color: C.texteMuted, marginTop: 8 }]}
            >
              Au
            </Text>
            <Picker
              selectedValue={moisFinRapport}
              onValueChange={(valeur) => setMoisFinRapport(String(valeur))}
              itemStyle={{ color: C.texte }}
            >
              {optionsMoisExport.map((o) => (
                <Picker.Item key={o.valeur} label={o.label} value={o.valeur} />
              ))}
            </Picker>

            {periodeRapport && resumeRapport ? (
              <View style={styles.apercuRapport}>
                <RapportVisuelCarte
                  ref={rapportCarteRef}
                  periodeLabel={libellePeriode(periodeRapport)}
                  resume={resumeRapport}
                  score={scoreRapport}
                />
              </View>
            ) : (
              <Text
                style={[
                  styles.champLabel,
                  { color: C.texteMuted, marginTop: 18, fontWeight: "400" },
                ]}
              >
                Le mois de début doit être avant (ou égal à) le mois de fin.
              </Text>
            )}

            <BoutonPrincipal
              style={[
                styles.btnPrincipal,
                {
                  backgroundColor: C.purple,
                  opacity: partageRapportEnCours || !periodeRapport ? 0.6 : 1,
                  marginTop: 18,
                },
              ]}
              onPress={partagerResumeVisuel}
              disabled={partageRapportEnCours || !periodeRapport}
            >
              {partageRapportEnCours ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.btnPrincipalTexte}>Partager</Text>
              )}
            </BoutonPrincipal>

            <TouchableOpacity
              style={styles.btnAnnuler}
              onPress={() => setModalRapportVisible(false)}
              activeOpacity={0.7}
              disabled={partageRapportEnCours}
            >
              <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                Annuler
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={modalCalculsVisible}
        transparent
        animationType={reduireAnimations ? "none" : "slide"}
        onRequestClose={() => setModalCalculsVisible(false)}
      >
        <TouchableOpacity
          style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
            ]}
          activeOpacity={1}
          onPress={() => setModalCalculsVisible(false)}
        >
          <TouchableOpacity
            style={[
              styles.modalCardCalculs,
              { backgroundColor: C.carte, paddingBottom: insets.bottom + 20 },
              styleModaleTablette(estTablette),
            ]}
            activeOpacity={1}
            onPress={() => {}}
          >
            <View style={styles.modalHeaderCalculs}>
              <View style={styles.modalHeaderCalculsTitreBloc}>
                <Text style={[styles.modalTitre, { color: C.texte, marginBottom: 2 }]}>
                  Détail des calculs
                </Text>
                <Text style={[styles.exportSousTitre, { color: C.texteMuted, marginBottom: 0 }]}>
                  Comment chaque chiffre est calculé
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setModalCalculsVisible(false)}
                activeOpacity={0.6}
                style={styles.modalTermineBouton}
              >
                <Text style={[styles.modalTermine, { color: C.purple }]}>
                  Terminé
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.chipRowCalculs}>
              {CALCULS_DOC.map((groupe) => (
                <TouchableOpacity
                  key={groupe.page}
                  style={[
                    styles.chipCalculs,
                    {
                      backgroundColor: C.fondSecondaire,
                      borderColor: C.carteBorder,
                    },
                    pageCalculsActive === groupe.page && {
                      backgroundColor: C.purple,
                      borderColor: C.purple,
                    },
                  ]}
                  onPress={() => setPageCalculsActive(groupe.page)}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.chipCalculsTexte,
                      { color: C.texteMuted },
                      pageCalculsActive === groupe.page && { color: "#FFFFFF" },
                    ]}
                  >
                    {groupe.page}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {CALCULS_DOC.find((g) => g.page === pageCalculsActive)?.entrees.map(
                (entree) => (
                  <AccordionItem
                    key={entree.titre}
                    titre={entree.titre}
                    texte={entree.explication}
                  />
                ),
              )}
              <View style={{ height: 20 }} />
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={modalEspacePartageVisible}
        transparent
        animationType={reduireAnimations ? "none" : "slide"}
        onRequestClose={() => setModalEspacePartageVisible(false)}
      >
        {/* RÈGLE : même pattern que la modale "Changer de mot de passe"
            juste au-dessus — KeyboardAvoidingView avec behavior="padding"
            (iOS) / undefined (Android), sans offset manuel ni ScrollView
            interne : déjà éprouvé dans ce fichier pour une modale courte à
            champ(s) texte, le clavier iOS ne recouvre jamais le champ. */}
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <TouchableOpacity
            style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
            ]}
            activeOpacity={1}
            onPress={() => setModalEspacePartageVisible(false)}
          >
            <TouchableOpacity
              style={[
                styles.modalCard,
                { backgroundColor: C.carte },
                styleModaleTablette(estTablette),
              ]}
              activeOpacity={1}
              onPress={() => {}}
            >
            <View style={styles.modalHeaderEspacePartage}>
              <Text style={[styles.modalTitre, { color: C.texte, marginBottom: 0 }]}>
                Espace partagé
              </Text>
              {/* RÈGLE À NE JAMAIS CASSER : ferme SIMPLEMENT la modale,
                  jamais aucune autre logique (annulation, reset d'un état
                  déjà persisté côté serveur...) — un rejoint/une création
                  déjà effectuée reste effectuée, la croix ne fait
                  qu'arrêter d'afficher la modale. */}
              <TouchableOpacity
                onPress={() => setModalEspacePartageVisible(false)}
                activeOpacity={0.6}
                accessibilityRole="button"
                accessibilityLabel="Fermer"
              >
                <Ionicons name="close" size={20} color={C.texteMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.ongletsEspacePartageRow}>
              <TouchableOpacity
                style={[
                  styles.ongletEspacePartage,
                  { borderColor: C.carteBorder },
                  ongletEspacePartage === "creer" && {
                    backgroundColor: C.purple,
                    borderColor: C.purple,
                  },
                ]}
                onPress={() => setOngletEspacePartage("creer")}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.ongletEspacePartageTexte,
                    {
                      color:
                        ongletEspacePartage === "creer" ? "#FFFFFF" : C.texteMuted,
                    },
                  ]}
                >
                  Créer un espace
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.ongletEspacePartage,
                  { borderColor: C.carteBorder },
                  ongletEspacePartage === "rejoindre" && {
                    backgroundColor: C.purple,
                    borderColor: C.purple,
                  },
                ]}
                onPress={() => setOngletEspacePartage("rejoindre")}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.ongletEspacePartageTexte,
                    {
                      color:
                        ongletEspacePartage === "rejoindre"
                          ? "#FFFFFF"
                          : C.texteMuted,
                    },
                  ]}
                >
                  Rejoindre un espace
                </Text>
              </TouchableOpacity>
            </View>

            {ongletEspacePartage === "creer" ? (
              <View style={{ marginTop: 20 }}>
                {creationEspaceEnCours ? (
                  <ActivityIndicator color={C.purple} style={{ marginTop: 12 }} />
                ) : erreurCreationEspace ? (
                  <>
                    <Text
                      style={[
                        styles.erreurTexte,
                        { textAlign: "center", marginTop: 0 },
                      ]}
                    >
                      {erreurCreationEspace}
                    </Text>
                    {/* Pas de "Réessayer" sur un refus définitif (P074). */}
                    {erreurCreationEspace !== MESSAGE_DEJA_DANS_UN_ESPACE && (
                    <TouchableOpacity
                      style={[
                        styles.btnSecondaire,
                        { borderColor: C.separateur, marginTop: 16 },
                      ]}
                      onPress={creerEtAfficherEspace}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[styles.btnSecondaireTexte, { color: C.texte }]}
                      >
                        Réessayer
                      </Text>
                    </TouchableOpacity>
                    )}
                  </>
                ) : codeGenere ? (
                  <>
                    <Text style={[styles.codeEspacePartage, { color: C.texte }]}>
                      {codeGenere}
                    </Text>
                    <Text
                      style={[
                        styles.switchSub,
                        {
                          color: C.texteMuted,
                          textAlign: "center",
                          marginTop: 4,
                        },
                      ]}
                    >
                      {codeExpireLabel ?? "Ce code expire dans 24h."}
                    </Text>

                    <TouchableOpacity
                      style={[
                        styles.btnSecondaire,
                        { borderColor: C.separateur, marginTop: 20 },
                      ]}
                      onPress={() => copierCodeEspacePartage(codeGenere)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="copy-outline" size={16} color={C.texte} />
                      <Text
                        style={[styles.btnSecondaireTexte, { color: C.texte }]}
                      >
                        Copier le code
                      </Text>
                    </TouchableOpacity>

                    <BoutonPrincipal
                      style={[
                        styles.btnPrincipal,
                        { backgroundColor: C.purple, marginTop: 12 },
                      ]}
                      onPress={() => partagerCodeEspacePartage(codeGenere)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.btnPrincipalTexte}>Partager</Text>
                    </BoutonPrincipal>
                  </>
                ) : (
                  // RÈGLE À NE JAMAIS CASSER — 2e DES 2 CONFIRMATIONS
                  // EXPLICITES (correctif UX du 2026-09-18) : rien n'est créé
                  // tant que ce bouton n'a pas été tapé — cf. RÈGLE détaillée
                  // sur ouvrirModalEspacePartage/confirmerOuvertureEspacePartage
                  // plus haut. creerEtAfficherEspace reste la même fonction
                  // qu'avant ce correctif, simplement déclenchée ici plutôt
                  // qu'automatiquement à l'ouverture de la modale.
                  <>
                    <Text
                      style={[
                        styles.switchSub,
                        { color: C.texteMuted, textAlign: "center" },
                      ]}
                    >
                      Génère un code unique à partager avec ton/ta
                      partenaire pour qu&apos;il/elle puisse te rejoindre.
                    </Text>
                    <BoutonPrincipal
                      style={[
                        styles.btnPrincipal,
                        { backgroundColor: C.purple, marginTop: 16 },
                      ]}
                      onPress={creerEtAfficherEspace}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.btnPrincipalTexte}>
                        Générer mon code
                      </Text>
                    </BoutonPrincipal>
                  </>
                )}
              </View>
            ) : (
              <View style={{ marginTop: 20 }}>
                <Text style={[styles.champLabel, { color: C.texteMuted }]}>
                  Code d&apos;invitation
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: C.fondSecondaire, color: C.texte },
                  ]}
                  placeholder="VISTA-XXXXXX"
                  placeholderTextColor={C.texteMuted}
                  value={codeSaisi}
                  // RÈGLE À NE JAMAIS CASSER — AUCUN APPEL SUPABASE À LA
                  // SAISIE : ne jamais appeler rejoindreEspacePartage() (ni
                  // aucune validation réseau du code) depuis ce handler —
                  // uniquement au clic sur "Rejoindre"
                  // (rejoindreEspacePartageDepuisModal). Un appel à la
                  // frappe déclencherait rejoindre_espace_par_code() sur un
                  // code potentiellement incomplet ET produirait un second
                  // appel "déjà membre" au clic suivant sur "Rejoindre".
                  onChangeText={(v) => {
                    setCodeSaisi(v);
                    setMessageRejoindre(null);
                  }}
                  autoCapitalize="characters"
                  returnKeyType="done"
                />

                {/* RÈGLE : message directement sous le champ de saisie du
                    code — rouge pour une erreur, vert pour un succès —
                    jamais une Alert, jamais un message technique (cf.
                    messageEchecRejoindre). */}
                {messageRejoindre && (
                  <Text
                    style={[
                      messageRejoindre.type === "succes"
                        ? styles.succesTexte
                        : styles.erreurTexte,
                      {
                        color:
                          messageRejoindre.type === "succes"
                            ? C.vert
                            : "#E24B4A",
                        textAlign: "center",
                        marginTop: 8,
                      },
                    ]}
                  >
                    {messageRejoindre.texte}
                  </Text>
                )}

                <BoutonPrincipal
                  style={[
                    styles.btnPrincipal,
                    {
                      backgroundColor: C.purple,
                      marginTop: 16,
                      opacity:
                        rejoindreEnCours || !codeSaisi.trim() ? 0.6 : 1,
                    },
                  ]}
                  onPress={rejoindreEspacePartageDepuisModal}
                  disabled={rejoindreEnCours || !codeSaisi.trim()}
                >
                  {rejoindreEnCours ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.btnPrincipalTexte}>Rejoindre</Text>
                  )}
                </BoutonPrincipal>
              </View>
            )}
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      {/* RÈGLE : tiroir/modale de la couleur espace partagé — remplace
          l'ancien affichage direct des 8 cercles sous le toggle "Masquer mes
          événements personnels" (demande du 2026-09-06). Fermeture
          automatique après sélection (onPress de chaque cercle). */}
      <Modal
        visible={modalCouleurEspacePartageVisible}
        transparent
        animationType={reduireAnimations ? "none" : "slide"}
        onRequestClose={() => setModalCouleurEspacePartageVisible(false)}
      >
        <TouchableOpacity
          style={[
            styles.modalOverlayTouch,
            estTablette && styles.modalOverlayTouchTablette,
          ]}
          activeOpacity={1}
          onPress={() => setModalCouleurEspacePartageVisible(false)}
        >
          <TouchableOpacity
            style={[
              styles.modalCard,
              { backgroundColor: C.carte },
              styleModaleTablette(estTablette),
            ]}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitre, { color: C.texte }]}>
              Ma couleur dans l&apos;espace partagé
            </Text>
            <Text
              style={[
                styles.switchSub,
                { color: C.texteMuted, marginBottom: 16 },
              ]}
            >
              {(espacePartageActif?.statut === "actif"
                ? espacePartageActif.prenomPartenaire
                : null) || "Ton/ta partenaire"}{" "}
              verra tes montants et badges dans cette couleur.
            </Text>
            <View style={styles.paletteEspacePartageRow}>
              {PALETTE_ESPACE_PARTAGE.map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => {
                    objStore.modifierCouleurEspacePartage(c);
                    setModalCouleurEspacePartageVisible(false);
                  }}
                  activeOpacity={0.7}
                  style={[
                    styles.paletteEspacePartageCercle,
                    { backgroundColor: c },
                    objStore.couleurEspacePartage === c && {
                      borderWidth: 3,
                      borderColor: theme === "sombre" ? "#FFFFFF" : "#000000",
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Choisir la couleur ${c}`}
                  accessibilityState={{
                    selected: objStore.couleurEspacePartage === c,
                  }}
                />
              ))}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Onboarding de découverte de Profil — cf. RÈGLE sur
          onboardingProfilVu. "Passer" et "Terminer" le marquent vu tous
          les deux : il ne se réaffiche jamais. */}
      <TutorielOverlay
        actif={onboardingProfilVu === false}
        etapes={ETAPES_ONBOARDING_PROFIL}
        positions={posCiblesProfil}
        onTerminer={marquerOnboardingProfilVu}
        // "Passer" = "non merci" : la découverte de Profil ET tous les
        // tutoriels des onglets marqués vus (cf. RÈGLE sur toutMarquerVu,
        // TutorielContext.tsx).
        onFermer={() => {
          marquerOnboardingProfilVu();
          toutMarquerTutorielsVus();
        }}
        modeBoutons
      />
      <ModaleDocumentLegal
        visible={documentLegalOuvert === "confidentialite"}
        onClose={() => setDocumentLegalOuvert(null)}
        titre="Politique de confidentialité"
        texte={POLITIQUE_CONFIDENTIALITE}
      />
      <ModaleDocumentLegal
        visible={documentLegalOuvert === "cgu"}
        onClose={() => setDocumentLegalOuvert(null)}
        titre="Conditions générales d'utilisation"
        texte={CONDITIONS_GENERALES_UTILISATION}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 60 },
  // Bureau web uniquement : pas d'encoche/barre d'état à éviter.
  containerBureau: { paddingTop: 24 },
  colonnesBureau: { flexDirection: "row", alignItems: "flex-start", gap: 24 },
  colonneBureau: { flex: 1, minWidth: 0 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  btnRetour: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  titre: { fontSize: 18, fontWeight: "700" },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 1,
    marginBottom: 10,
    marginTop: 22,
  },
  carte: {
    borderRadius: 18,
    padding: 18,
    borderWidth: 0.5,
  },
  espacePartageActifRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  espacePartageActifPoint: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#1D9E75",
  },
  btnQuitterEspace: { marginTop: 14, alignSelf: "flex-start" },
  btnQuitterEspaceTexte: {
    fontSize: 13,
    fontWeight: "600",
    color: "#E24B4A",
  },
  champLabel: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 8,
  },
  avatarSection: {
    alignItems: "center",
    marginBottom: 20,
  },
  avatarPreview: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    marginBottom: 10,
  },
  avatarPreviewImage: {
    width: 76,
    height: 76,
  },
  avatarPreviewTexte: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 26,
  },
  avatarChangerTexte: {
    fontSize: 13,
    fontWeight: "600",
  },
  badgeAdmin: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeAdminTexte: {
    fontSize: 11,
    fontWeight: "600",
  },
  premiumAvantageTexte: { fontSize: 13 },
  champValeurStatique: {
    fontSize: 15,
    fontWeight: "600",
  },
  input: {
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
  },
  btnSecondaire: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 10,
  },
  btnSecondaireGauche: { flexDirection: "row", alignItems: "center", gap: 8 },
  btnSecondaireTexte: {
    fontSize: 14,
    fontWeight: "600",
    flexShrink: 1,
    textAlign: "center",
  },
  calculsIntro: { fontSize: 13, lineHeight: 18, marginBottom: 14 },
  modalCardCalculs: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    maxHeight: "85%",
    overflow: "hidden",
  },
  modalHeaderCalculs: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 16,
  },
  modalHeaderCalculsTitreBloc: { flex: 1, marginRight: 12 },
  modalTermineBouton: { flexShrink: 0 },
  modalTermine: { fontSize: 16, fontWeight: "600" },
  chipRowCalculs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 14,
  },
  apercuRapport: { alignItems: "center", marginTop: 18 },
  chipCalculs: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 0.5,
  },
  chipCalculsTexte: { fontSize: 13, fontWeight: "600" },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  switchLabel: { fontSize: 15, fontWeight: "600" },
  switchSub: { fontSize: 12, marginTop: 2 },
  paletteEspacePartageRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 11,
  },
  paletteEspacePartageCercle: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  chipRowTailleTexte: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 12,
  },
  chipTailleTexte: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 0.5,
  },
  chipTailleTexteTexte: { fontSize: 13, fontWeight: "600" },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.4)",
  },
  modalOverlayTouch: { justifyContent: "flex-end", flex: 1 },
  // RÈGLE — iPad : cf. même pattern dans app/(tabs)/analytics.tsx.
  modalOverlayTouchTablette: { alignItems: "center" },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 36,
  },
  modalTitre: { fontSize: 18, fontWeight: "700", marginBottom: 18 },
  modalHeaderEspacePartage: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 18,
  },
  ongletsEspacePartageRow: { flexDirection: "row", gap: 8 },
  ongletEspacePartage: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  ongletEspacePartageTexte: { fontSize: 13, fontWeight: "600" },
  codeEspacePartage: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: 2,
    textAlign: "center",
    marginTop: 8,
  },
  exportSousTitre: { fontSize: 13, lineHeight: 18, marginBottom: 14 },
  erreurTexte: {
    fontSize: 13,
    color: "#E24B4A",
    marginTop: 12,
  },
  succesTexte: {
    fontSize: 13,
    fontWeight: "600",
    marginTop: 12,
  },
  btnPrincipal: {
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: "center",
  },
  btnPrincipalTexte: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },
  btnAnnuler: { alignItems: "center", marginTop: 14 },
  btnAnnulerTexte: { fontSize: 14, fontWeight: "600" },
});
