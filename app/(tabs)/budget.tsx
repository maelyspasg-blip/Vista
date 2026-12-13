import { Ionicons } from "@expo/vector-icons";
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Dimensions,
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { calculerScrollAutoTutoriel } from "../../utils/tutorielScroll";
import { useTheme } from "../ThemeContext";
import { dureeAnimation, useAccessibilite } from "../AccessibiliteContext";
import {
  Enveloppe,
  ModeleDepense,
  parseDateFixeLocale,
  useObjectifs,
} from "../store";
import { useGuest } from "../GuestContext";
import { useEspacePartage } from "../EspacePartageContext";
import { SwitcherEspacePartage } from "../SwitcherEspacePartage";
import { BandeauContexteFixe } from "../BandeauContexteFixe";
import { BoutonReglagesBureau } from "../BoutonReglagesBureau";
import { BoutonThemeBureau } from "../../components/BoutonThemeBureau";
import {
  styleSeparateurSectionBureau,
  SurvolBureau,
} from "../../components/SurvolBureau";
import { bloquerSiInvite } from "../guestGate";
import {
  styleModaleTablette,
  useEstBureauWeb,
  useEstTablette,
} from "../useTablette";
import { PALETTE_COULEURS } from "../ColorPicker";
import { couleurLaPlusDistincte } from "../../utils/couleurs";
import { formaterEuros, formaterMontant, parseMontant, sanitizeMontantInput } from "../../utils/montant";
import { ACCENTS_KPI, BandeauKpiBureau, LigneCalculKpi } from "../../components/BandeauKpiBureau";
import { defilerVers } from "../../utils/cibleDefilement";
import { useIconesEnveloppes } from "../../components/IconeEnveloppe";
import {
  couleurMontantStatut,
  EnTetePilule,
  ModaleChoixIcone,
  PiluleEnveloppe,
} from "../../components/PiluleEnveloppe";
import { estObjectifEnCours } from "../../utils/objectifsEnCours";
import { projectionObjectif } from "../../utils/projectionObjectif";
import { LigneSurvolInline } from "../../components/LigneSurvolInline";
import { ColonnesPartageBureau } from "../../components/ColonnesPartageBureau";
import { CelluleBureau, LigneBureau } from "../../components/DispositionBureau";
import {
  depenseEnveloppeDansSnapshot,
  estDansMois,
  MOIS_LABELS,
  moisPrecedent,
  totalParType,
} from "../../utils/exportExcel";
import { trouverDepenseDominante } from "../../utils/conseils";
import {
  calculerDisponibleMaintenant,
  calculerResteEstimeCourant,
  calculerTotalDepensesEtImmobilise,
  entreesAffichablesDuMois,
  estCategorieActiveCeMois,
  estLigneFantomeArchive,
  revenusDuMoisHero,
} from "../../utils/budget";
import type { CategorieFusionnee } from "../../utils/espacePartage";
import { InfoBulle } from "../InfoBulle";
import { NombreAnime } from "../NombreAnime";
import { Text } from "../Texte";
import { TaillesExactes } from "../EchelleBureauContext";
import { TextInput } from "../TexteInput";
import { CartesCategoriesSupprimees } from "../CartesCategoriesSupprimees";
import { VueMoisArchive } from "../VueMoisArchive";
import { useLargeurAnimee } from "../BarreProgression";
import { MontantFixe } from "../../components/MontantFixe";
import { ConteneurLargeurBureau } from "../../components/ConteneurLargeurBureau";
import { BoutonPrincipal } from "../BoutonPrincipal";
import { CibleTutoriel, useCiblesTutoriel } from "../CibleTutoriel";
import {
  CouleursTheme,
  EtapeTutoriel,
  TutorielOverlay,
} from "../TutorielOverlay";
import { useTutoriel } from "../TutorielContext";

const ACCESSORY_ID = "numericDone";

// Maquette illustrative de l'étape "categorie" du tutoriel Budget — mini
// carte de catégorie factice (jamais une vraie capture d'écran), couleurs
// Vista, format compact pour tenir dans la bulle.
function maquetteCategorieCourses(C: CouleursTheme) {
  return (
    <View
      style={{
        backgroundColor: C.fondSecondaire,
        borderRadius: 12,
        padding: 10,
        marginBottom: 12,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          marginBottom: 6,
        }}
      >
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: C.purple,
          }}
        />
        <Text
          style={{ fontSize: 12, fontWeight: "700", color: C.texte, flex: 1 }}
        >
          Courses
        </Text>
        <Text style={{ fontSize: 11, color: C.texteMuted }}>265 € / 400 €</Text>
      </View>
      <View
        style={{
          height: 5,
          borderRadius: 3,
          backgroundColor: C.separateur,
          overflow: "hidden",
          marginBottom: 8,
        }}
      >
        <View style={{ width: "66%", height: "100%", backgroundColor: C.vert }} />
      </View>
      <Text style={{ fontSize: 11, color: C.texteMuted }}>Carrefour — 45 €</Text>
      <Text style={{ fontSize: 11, color: C.texteMuted, marginTop: 2 }}>
        Auchan — 32 €
      </Text>
      <Text style={{ fontSize: 11, color: C.texteMuted, marginTop: 2 }}>
        Marché — 18 €
      </Text>
    </View>
  );
}


type LigneDepense = {
  id: string;
  nom: string;
  montant: number;
  date: string;
  source: "transaction" | "evenement";
};

type LigneAVenir = {
  id: string;
  nom: string;
  montant: number;
  couleur: string;
  date: string;
  recurrenceLabel?: string;
  source: "envelope" | "evenement";
  categorie?: string;
  estEntree?: boolean;
};

function dateVersISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function premierJourMoisISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}


function formaterDateCourte(dateISO: string): string {
  const d = parseDateFixeLocale(dateISO);
  if (Number.isNaN(d.getTime())) return dateISO;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

function formaterDateLongue(dateISO: string): string {
  const d = parseDateFixeLocale(dateISO);
  if (Number.isNaN(d.getTime())) return dateISO;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

// RÈGLE À NE JAMAIS CASSER — BUREAU WEB UNIQUEMENT (2026-11-27) : grille 2
// colonnes des cartes catégorie (cellules à 48%, styles.envCardBureau).
// Hors bureau web : simple fragment, AUCUNE vue native ajoutée — la liste
// mobile reste strictement identique. alignItems "flex-start" : déplier
// une carte ne doit jamais étirer sa voisine de rangée.
function GrilleCategoriesBureau({
  actif,
  children,
}: {
  actif: boolean;
  children: ReactNode;
}) {
  if (!actif) return <>{children}</>;
  return <View style={styles.grilleCategoriesBureau}>{children}</View>;
}

export default function Budget() {
  const objStore = useObjectifs();
  const estTablette = useEstTablette();
  // Bureau web : cf. RÈGLE "MODE BUREAU WEB", app/useTablette.ts.
  const estBureauWeb = useEstBureauWeb();
  const { isGuest } = useGuest();
  const {
    estDansUnEspace,
    vueActive,
    membrePartenaire,
    categoriesFusionnees,
    couleurMoi,
    couleurPartenaire,
    rafraichirEspace,
    rafraichirDonneesPartenaire,
    // RÈGLE : cf. RÈGLE détaillée sur epargneMoisAffiche plus bas — mêmes
    // deux champs que app/(tabs)/index.tsx pour fusionner "Dépenses"/
    // "Argent immobilisé" en vue partagée (bug confirmé le 2026-09-12 :
    // cette carte utilisait encore objStore.enveloppes/epargneMois sans
    // condition, jamais categoriesFusionnees).
    donneesPartenaire,
    epargneMoisPartenaireActuelle,
  } = useEspacePartage();

  // RÈGLE : cf. RÈGLE identique dans app/(tabs)/index.tsx — mêmes chargeurs
  // que ceux déjà appelés au montage/périodiquement, jamais un second
  // pipeline de fetch.
  const [rafraichissementEnCours, setRafraichissementEnCours] = useState(false);
  const gererRafraichissement = async () => {
    setRafraichissementEnCours(true);
    try {
      await Promise.all([
        objStore.chargerEnveloppes(),
        objStore.chargerObjectifs(),
        objStore.chargerTransactions(),
        objStore.chargerEvenements(),
        rafraichirEspace(),
        rafraichirDonneesPartenaire(),
      ]);
    } finally {
      setRafraichissementEnCours(false);
    }
  };
  const { couleurs: C, theme } = useTheme();
  const { reduireAnimations } = useAccessibilite();
  const params = useLocalSearchParams<{
    section?: string;
    ouvrirAjout?: string;
  }>();
  const router = useRouter();

  const {
    budget: tutorielBudgetVu,
    marquerVu: marquerTutorielVu,
    toutMarquerVu: toutMarquerTutorielsVus,
  } = useTutoriel();
  const {
    positions: posCiblesTutoriel,
    mesurer: mesurerCibleTutoriel,
    cleFocus: cleFocusTutoriel,
    forcerRemesure: forcerRemesureTutoriel,
  } = useCiblesTutoriel();
  const insets = useSafeAreaInsets();
  const [enveloppeOuverte, setEnveloppeOuverte] = useState<string | null>(null);
  const [modalAjoutVisible, setModalAjoutVisible] = useState(false);
  const [nomTx, setNomTx] = useState("");
  const [montantTx, setMontantTx] = useState("");
  const [enveloppeTx, setEnveloppeTx] = useState<string | null>(null);
  // Toggle €/% de la barre de contribution (vue Partagé) — par carte
  // fusionnée, même mécanique que app/(tabs)/index.tsx.
  const [contributionEnPourcentage, setContributionEnPourcentage] = useState<
    Record<string, boolean>
  >({});
  // Id + date de la transaction en cours d'édition — null en mode création.
  // La date d'origine est préservée (pas de champ date dans ce formulaire) :
  // seuls nom/montant/catégorie sont modifiables via le clic long.
  const [transactionEnEdition, setTransactionEnEdition] = useState<
    string | null
  >(null);
  const [dateTransactionEnEdition, setDateTransactionEnEdition] = useState<
    string | null
  >(null);
  const [creationCategorieOuverte, setCreationCategorieOuverte] =
    useState(false);
  const [nomNouvelleCategorie, setNomNouvelleCategorie] = useState("");
  const [creationCategorieEnCours, setCreationCategorieEnCours] =
    useState(false);
  const [ajoutTransactionEnCours, setAjoutTransactionEnCours] =
    useState(false);
  const [carteEnFlash, setCarteEnFlash] = useState<string | null>(null);
  const [historiqueOuvertPour, setHistoriqueOuvertPour] = useState<
    Record<string, boolean>
  >({});
  // Même mécanique de toggle €/% que sur VueMoisArchive et les cartes hero :
  // tap sur le delta d'une catégorie pour basculer l'affichage.
  const [deltaPourcentagePourCategorie, setDeltaPourcentagePourCategorie] =
    useState<Record<string, boolean>>({});
  // Exception RÈGLE tiroirs : fermé par défaut sur demande explicite
  // (2026-10-11, cf. RÈGLE "TIROIRS OUVERTS PAR DÉFAUT", app/TiroirStats.tsx).
  const [historiqueTotalOuvert, setHistoriqueTotalOuvert] = useState(false);
  // Exception RÈGLE tiroirs : fermé par défaut sur demande explicite
  // (2026-10-11, cf. RÈGLE "TIROIRS OUVERTS PAR DÉFAUT", app/TiroirStats.tsx).
  const [argentImmobiliseOuvert, setArgentImmobiliseOuvert] = useState(false);
  const [deltaDepensesTotalPourcentage, setDeltaDepensesTotalPourcentage] =
    useState(false);
  const [triCategories, setTriCategories] = useState<
    "alpha" | "montantAsc" | "montantDesc"
  >("montantDesc");
  const cyclerTriCategories = () =>
    setTriCategories((t) =>
      t === "alpha" ? "montantAsc" : t === "montantAsc" ? "montantDesc" : "alpha",
    );
  const animsFlash = useRef<Map<string, Animated.Value>>(new Map()).current;
  const getAnimFlash = (id: string) => {
    if (!animsFlash.has(id)) animsFlash.set(id, new Animated.Value(0));
    return animsFlash.get(id)!;
  };

  useEffect(() => {
    if (!carteEnFlash) return;
    const anim = getAnimFlash(carteEnFlash);
    anim.setValue(1);
    Animated.timing(anim, {
      toValue: 0,
      duration: dureeAnimation(reduireAnimations, 700),
      useNativeDriver: false,
    }).start(() => setCarteEnFlash(null));
  }, [carteEnFlash, reduireAnimations]);
  const [creationModeleOuvertPour, setCreationModeleOuvertPour] = useState<
    string | null
  >(null);
  const [nomModeleTemp, setNomModeleTemp] = useState("");
  const [montantModeleTemp, setMontantModeleTemp] = useState("");
  const [creationModeleEnCours, setCreationModeleEnCours] = useState(false);
  const [gestionEvenement, setGestionEvenement] = useState<{
    id: string;
    nom: string;
    date: string;
    categorie?: string;
  } | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  // Offset de scroll courant, tenu à jour via onScroll — utilisé (pas
  // Dimensions/measureLayout) pour calculer de combien scroller afin
  // d'amener une cible du tutoriel hors champ dans la zone visible, voir
  // faireDefilerVersCibleTutoriel plus bas.
  const scrollOffsetYRef = useRef(0);
  const gererScrollTutoriel = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetYRef.current = e.nativeEvent.contentOffset.y;
  };
  // Étape du tutoriel dont la cible peut être hors champ (bouton "+
  // Ajouter", plus bas dans le ScrollView) — scrolle si besoin avant que la
  // bulle ne s'affiche (déclenché via onAfficher, voir ETAPES_BUDGET plus
  // bas), puis redemande une mesure réelle une fois le scroll terminé.
  const faireDefilerVersCibleTutoriel = (id: string) => {
    const rect = posCiblesTutoriel[id];
    if (!rect) return;
    const { height: hauteurEcran } = Dimensions.get("window");
    const nouveauY = calculerScrollAutoTutoriel(
      rect,
      scrollOffsetYRef.current,
      hauteurEcran,
      insets.top + 70,
      insets.bottom + 100,
    );
    if (nouveauY === null) return;
    // animated: false — le tutoriel doit "sauter" instantanément à la
    // cible, pas glisser (un scroll animé sur une distance parfois longue
    // donnait l'impression que l'app rame). Le délai de re-mesure suit :
    // plus besoin d'attendre la fin d'une animation de scroll, juste le
    // temps qu'un scroll instantané commite réellement côté natif.
    scrollRef.current?.scrollTo({ y: nouveauY, animated: false });
    setTimeout(forcerRemesureTutoriel, 50);
  };
  const ETAPES_BUDGET: EtapeTutoriel[] = [
    {
      id: "categorie",
      texte:
        "Appuie sur une catégorie pour voir le détail de tes dépenses et ajouter chaque passage en caisse.",
      maquette: maquetteCategorieCourses,
    },
    {
      id: "ajouter",
      texte:
        "Ajoute chaque dépense dans la bonne catégorie pour garder un suivi précis.",
      onAfficher: () => faireDefilerVersCibleTutoriel("ajouter"),
    },
    {
      id: "mois",
      texte: "Consulte les mois passés pour voir l'historique de tes dépenses.",
    },
  ];
  const positionAutresDepenses = useRef(0);
  // Garde contre les faux déclenchements : material-top-tabs garde tous les
  // onglets montés, donc cet effet peut se redéclencher sur un focus non
  // intentionnel (ex: survol de Budget pendant un swipe entre Planning et un
  // autre onglet) avant que router.setParams({ouvrirAjout: undefined}) ait
  // fini de propager. En ne retraitant jamais deux fois la même valeur de
  // params.ouvrirAjout, seul un VRAI nouveau push explicite (depuis le FAB,
  // qui repart toujours de "1") peut rouvrir le formulaire.
  const dernierOuvrirAjoutTraite = useRef<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (params.section === "autres-depenses") {
        scrollRef.current?.scrollTo({
          y: positionAutresDepenses.current,
          animated: !reduireAnimations,
        });
      }
      if (!params.ouvrirAjout) {
        dernierOuvrirAjoutTraite.current = null;
      } else if (params.ouvrirAjout !== dernierOuvrirAjoutTraite.current) {
        dernierOuvrirAjoutTraite.current = params.ouvrirAjout;
        // Réutilise le même reset complet que le bouton "+ Ajouter" de
        // Budget (nom/montant/catégorie/état d'édition) — sans ça, rouvrir
        // ce formulaire depuis le FAB d'Aperçu conservait les valeurs de la
        // dépense précédemment saisie.
        ouvrirAjout();
        router.setParams({ ouvrirAjout: undefined });
      }
    }, [params.section, params.ouvrirAjout, reduireAnimations, router]),
  );

  const MOIS_ACTUEL = new Date().getMonth();
  const ANNEE_ACTUELLE = new Date().getFullYear();


  const moisDisponibles = [
    ...objStore.historiquesMois.map((s) => ({
      mois: s.mois,
      annee: s.annee,
      estActuel: false,
    })),
    { mois: MOIS_ACTUEL, annee: ANNEE_ACTUELLE, estActuel: true },
  ].sort((a, b) => a.annee * 12 + a.mois - (b.annee * 12 + b.mois));
  // Le mois sélectionné est identifié par {mois, annee}, jamais par un index
  // brut dans moisDisponibles : ce tableau change de taille et d'ordre au fil
  // du chargement — vide au tout premier rendu (historiquesMois démarre à
  // [], cf. store.ts), peuplé ensuite depuis Supabase, sans `.order(...)` côté
  // requête donc sans garantie de tri. Un index numérique figé au montage
  // (ex. `moisDisponibles.length - 1`) se retrouvait décalé une fois les mois
  // archivés chargés après coup, pointant vers un mois arbitraire (souvent le
  // plus ancien) au lieu du mois en cours — le vrai bug derrière "Budget
  // s'ouvre sur un mois périmé", indépendant de toute navigation utilisateur.
  const [moisSelectionne, setMoisSelectionne] = useState(() => ({
    mois: new Date().getMonth(),
    annee: new Date().getFullYear(),
  }));
  const [modalMoisVisible, setModalMoisVisible] = useState(false);

  const indexTrouve = moisDisponibles.findIndex(
    (m) => m.mois === moisSelectionne.mois && m.annee === moisSelectionne.annee,
  );
  const indexMois =
    indexTrouve !== -1 ? indexTrouve : moisDisponibles.findIndex((m) => m.estActuel);
  const moisAffiche = moisDisponibles[indexMois] ?? moisDisponibles[moisDisponibles.length - 1];

  const allerAuMois = (indexCible: number) => {
    const cible = moisDisponibles[Math.max(0, Math.min(moisDisponibles.length - 1, indexCible))];
    if (cible) setMoisSelectionne({ mois: cible.mois, annee: cible.annee });
  };

  // RÈGLE : la limite d'historique non-premium (LIMITE_MOIS_GRATUIT_BUDGET,
  // indexMinAutorise, gererTapMoisVerrouille) a été retirée le 2026-09-12 —
  // refonte monétisation, décision explicite de déverrouiller entièrement
  // l'historique de Budget plutôt que de laisser un verrou Premium
  // définitivement inatteignable (Premium n'étant plus jamais accessible à
  // un compte non-admin, cf. PREMIUM_ACTIF, utils/premium.ts). Aucun des 3
  // sites d'usage ci-dessous ne restreint donc plus la navigation.

  // Filet de sécurité complémentaire : l'app reste souvent en vie en
  // arrière-plan sur mobile (pas de vrai remount), donc si l'utilisateur avait
  // navigué vers un mois passé puis remet l'app au premier plan, on réaligne
  // explicitement sur le mois calendaire réel du moment.
  const etatAppRef = useRef(AppState.currentState);

  useEffect(() => {
    const abonnement = AppState.addEventListener("change", (etatSuivant) => {
      if (etatAppRef.current.match(/inactive|background/) && etatSuivant === "active") {
        setMoisSelectionne({
          mois: new Date().getMonth(),
          annee: new Date().getFullYear(),
        });
      }
      etatAppRef.current = etatSuivant;
    });
    return () => abonnement.remove();
  }, []);

  const enveloppesParId = new Map(objStore.enveloppes.map((e) => [e.id, e]));

  // RÈGLE — commentaire corrigé le 2026-09-18 (P052, suppression douce) :
  // contrairement à l'ancienne description ("n'a plus de ligne dans
  // enveloppes"), une catégorie supprimée GARDE sa ligne en base
  // (`enveloppes.supprimee_le` non nul) — `enveloppesParId.get(...)` la
  // retrouve donc toujours. Son historique de paiement (historique_paiements,
  // jamais modifié rétroactivement) continue volontairement d'alimenter la
  // carte "payée" ci-dessous — mais SEULEMENT pour le mois réel du paiement
  // (`MOIS_ACTUEL`/`ANNEE_ACTUELLE`, jamais un mois navigable sur cet écran) :
  // un reçu déjà réglé reste un fait historique, jamais effacé
  // rétroactivement par une suppression ultérieure — même principe que
  // entreesRecues plus bas. Idem si la catégorie est repassée en "Variable"
  // entre-temps : la carte "payée" (propre au type Fixe) ne doit plus
  // s'afficher, sinon elle coexiste en double avec la carte Variable.
  // Révision du 2026-11-28 : une Fixe ACTIVE est désormais affichée comme
  // catégorie normale (cf. categoriesAffichees) — sa carte "payée" issue de
  // l'historique n'est plus rendue (doublon). Restent les paiements du mois
  // d'une Fixe qui n'est plus active (supprimée après paiement…) : fait
  // historique, jamais effacé.
  const paiementsDuMois = objStore.historiquePaiements.filter((p) => {
    const enveloppe = enveloppesParId.get(p.enveloppeId);
    if (!enveloppe || enveloppe.type !== "Fixe") return false;
    if (estCategorieActiveCeMois(enveloppe, ANNEE_ACTUELLE, MOIS_ACTUEL)) {
      return false;
    }
    const d = parseDateFixeLocale(p.date);
    return d.getMonth() === MOIS_ACTUEL && d.getFullYear() === ANNEE_ACTUELLE;
  });

  // Une catégorie ponctuelle (non récurrente) expirée de son mois ne doit
  // plus être proposée comme catégorie active — ni dans "Tes catégories",
  // ni comme cible d'une nouvelle dépense. Voir
  // utils/budget.ts:estCategorieActiveCeMois pour le détail par type.
  const enveloppesCourantes = objStore.enveloppes.filter(
    (e) =>
      e.type === "Variable" &&
      estCategorieActiveCeMois(e, ANNEE_ACTUELLE, MOIS_ACTUEL),
  );

  // RÈGLE : décision produit du 2026-09-18 (clôt P033/P039) — aucune limite
  // imposée au nombre de catégories par compte. `renderCarteCategorie`
  // (plus bas) refiltre `transactions`/`historiquesMois` en entier par
  // catégorie affichée à chaque rendu (non mémoïsé, cf. AUDIT_V1.md P039) —
  // une dégradation de performance est possible au-delà d'environ 50
  // catégories actives simultanées, mais rien n'est bloqué côté produit.
  // RÈGLE (demande explicite du 2026-11-28, mobile + bureau) : TOUTES les
  // catégories de dépense actives (Variable ET Fixe — loyer, abonnements…)
  // restent dans leur groupe "dépenses", qu'elles soient réglées ou non —
  // une Fixe payée n'est plus sortie de la liste (avant : une Fixe n'y
  // figurait que liée à un événement Planning ; payée, elle n'existait plus
  // que comme carte "payée" issue de l'historique, et disparaissait sans
  // historique ce mois-ci). Statut payée/prévue porté par MontantFixe.
  const categoriesAffichees = objStore.enveloppes.filter(
    (e) =>
      estCategorieActiveCeMois(e, ANNEE_ACTUELLE, MOIS_ACTUEL) &&
      e.type !== "Entrée",
  );
  const categoriesAffichesTriees = [...categoriesAffichees].sort((a, b) => {
    if (triCategories === "alpha") return a.nom.localeCompare(b.nom, "fr");
    return triCategories === "montantAsc"
      ? a.depense - b.depense
      : b.depense - a.depense;
  });

  // Mode espace partagé — vue "Partagé" de Budget : lit désormais
  // categoriesFusionnees depuis EspacePartageContext (SOURCE UNIQUE, cf.
  // RÈGLE dans utils/espacePartage.ts) plutôt que de recalculer sa propre
  // fusion localement — ancienne duplication de l'algorithme d'
  // app/(tabs)/index.tsx retirée le 2026-09-04. Trié par depense
  // décroissante ici (le contexte ne trie pas, chaque écran applique son
  // propre ordre d'affichage).
  // Icônes des cartes "pilule" (bureau web 2026-11-29, mobile 2026-12-13) — choix manuel
  // (AsyncStorage) sinon auto-détection par le nom, cf.
  // components/IconeEnveloppe.tsx. Lecture locale seulement, jamais Supabase.
  const { iconePour, choisirIcone } = useIconesEnveloppes([
    ...objStore.enveloppes.map((e) => e.id),
    ...categoriesFusionnees.map((e) => e.id),
  ]);
  // Bureau web (2026-11-29) : tuiles KPI cliquables — défilement vers la
  // liste des catégories ; "Disponible" met en évidence 2,5 s les
  // catégories qui ont encore du budget (affichage uniquement).
  const refListeCategories = useRef<View>(null);
  const [surbrillanceRestant, setSurbrillanceRestant] = useState(false);
  const minuteurSurbrillanceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (minuteurSurbrillanceRef.current) clearTimeout(minuteurSurbrillanceRef.current);
    },
    [],
  );
  const montrerCategoriesAvecRestant = () => {
    defilerVers(refListeCategories);
    setSurbrillanceRestant(true);
    if (minuteurSurbrillanceRef.current) clearTimeout(minuteurSurbrillanceRef.current);
    minuteurSurbrillanceRef.current = setTimeout(() => setSurbrillanceRestant(false), 2500);
  };
  const [iconeEnEdition, setIconeEnEdition] = useState<{
    id: string;
    nom: string;
    couleur: string;
  } | null>(null);
  const categoriesFusionneesTriees = [...categoriesFusionnees].sort(
    (a, b) => b.depense - a.depense,
  );

  // Même chemin d'écriture que app/(tabs)/index.tsx — cf. RÈGLE là-bas.
  const basculerPartageCategorie = (ids: string[], nouvelleValeur: boolean) => {
    if (ids.length === 0) return;
    const idsSet = new Set(ids);
    objStore.modifierEnveloppes(
      objStore.enveloppes.map((e) =>
        idsSet.has(e.id) ? { ...e, partage: nouvelleValeur } : e,
      ),
    );
  };

  // RÈGLE À NE JAMAIS CASSER — MÊME STYLE QUE renderCarteCategorie (Moi) :
  // réutilise volontairement styles.envCard/envRow/envNomRow/envNom/
  // envRowRight/envMontant + le ruban PiluleEnveloppe avec l'icône de
  // catégorie (affichage seul, depuis le 2026-12-13, comme la carte Moi)
  // (jauge BarreProgression retirée le 2026-11-28) pour un rendu visuellement
  // identique à la vue "Moi" — cf. demande explicite "même design, mêmes
  // jauges". Volontairement SANS le détail interactif de renderCarteCategorie
  // (delta vs mois dernier, historique, liste de transactions dépliable,
  // édition) : ces éléments n'ont pas d'équivalent honnête pour une
  // catégorie fusionnée entre deux comptes distincts — carte en lecture
  // seule ici. Barre de contribution (même logique que index.tsx) sous la
  // jauge principale si les DEUX comptes ont dépensé dans la catégorie
  // fusionnée ce mois-ci — sinon juste le badge, sans barre.
  // `pleineLargeur` (bureau web, colonnes de la vue partagée) : la carte
  // occupe toute sa colonne au lieu d'une cellule de grille à 49 %.
  const renderCarteCategoriePartagee = (
    item: CategorieFusionnee,
    pleineLargeur: boolean = false,
  ) => {
    const afficherContribution =
      item.fusionnee && item.moiDepense > 0 && item.partenaireDepense > 0;
    const enPourcentage = !!contributionEnPourcentage[item.id];
    const pctMoi =
      item.depense > 0 ? (item.moiDepense / item.depense) * 100 : 0;
    const pctPartenaire = 100 - pctMoi;
    // Contenu partagé carte mobile / pilule bureau web (colonnes
    // Moi | Partenaire | Commun, pleineLargeur) — jamais dupliqué.
    const basculePartagePilule =
      item.moiIds.length > 0 ? (
        <TouchableOpacity
          activeOpacity={0.7}
          style={styles.basculePartageIcone}
          onPress={() => basculerPartageCategorie(item.moiIds, !item.moiPartage)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={
            item.moiPartage
              ? `Passer ${item.nom} en personnel`
              : `Passer ${item.nom} en commun`
          }
        >
          <Ionicons
            name={item.moiPartage ? "people-outline" : "person-outline"}
            size={14}
            color={C.texteMuted}
          />
        </TouchableOpacity>
      ) : null;
    const contenuCarte = (
      <>
        {pleineLargeur ? (
          <EnTetePilule
            donnees={item}
            icone={iconePour(item.id, item.nom)}
            onModifierIcone={() =>
              setIconeEnEdition({ id: item.id, nom: item.nom, couleur: item.couleur })
            }
            droite={basculePartagePilule}
          />
        ) : (
          <>
        <View style={styles.envRow}>
          <View style={styles.envNomRow}>
            {/* Icône dans le ruban de la pilule (2026-12-13), AFFICHAGE
                SEUL : pas d'appui long sur une carte partagée. */}
            <Text style={[styles.envNom, { color: C.texte }]} numberOfLines={1}>
              {item.nom}
            </Text>
            {/* Bureau web, colonnes Moi | Partenaire | Commun (pleineLargeur,
                2026-11-28) : étiquette redondante retirée ; pour MES
                catégories, bascule personnel/commun conservée en icône. */}
            {pleineLargeur ? (
              item.moiIds.length > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.basculePartageIcone}
                  onPress={() =>
                    basculerPartageCategorie(item.moiIds, !item.moiPartage)
                  }
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    item.moiPartage
                      ? `Passer ${item.nom} en personnel`
                      : `Passer ${item.nom} en commun`
                  }
                >
                  <Ionicons
                    name={item.moiPartage ? "people-outline" : "person-outline"}
                    size={14}
                    color={C.texteMuted}
                  />
                </TouchableOpacity>
              ) : null
            ) : item.moiIds.length > 0 ? (
              <TouchableOpacity
                activeOpacity={0.7}
                style={[
                  styles.badgePartageMini,
                  { backgroundColor: item.badge.couleur },
                ]}
                onPress={() =>
                  basculerPartageCategorie(item.moiIds, !item.moiPartage)
                }
                accessibilityRole="button"
                accessibilityLabel={
                  item.moiPartage
                    ? `Passer ${item.nom} en personnel`
                    : `Passer ${item.nom} en commun`
                }
              >
                <Text style={styles.badgePartageMiniTexte}>{item.badge.texte}</Text>
              </TouchableOpacity>
            ) : (
              <View
                style={[
                  styles.badgePartageMini,
                  { backgroundColor: item.badge.couleur },
                ]}
              >
                <Text style={styles.badgePartageMiniTexte}>{item.badge.texte}</Text>
              </View>
            )}
          </View>
          <View style={styles.envRowRight}>
            {/* Fixe : statut binaire, jamais une jauge (components/MontantFixe.tsx). */}
            {item.type === "Fixe" ? (
              <MontantFixe
                env={item}
                couleurMontant={C.texteMuted}
                couleurPayee={C.vertText}
                couleurAttente={C.texteMuted}
              />
            ) : (
              <Text
                style={[
                  styles.envMontant,
                  {
                    // Couleurs de statut (RÈGLE couleurMontantStatut) :
                    // reçu = vert, sinon neutre / orange / rouge.
                    color:
                      item.type === "Entrée"
                        ? item.depense !== 0
                          ? C.vertText
                          : C.texteMuted
                        : couleurMontantStatut(item.depense, item.budget, C.texte),
                  },
                ]}
              >
                {/* P082 : une Entrée est un montant simple, jamais une jauge. */}
                {item.type === "Entrée"
                  ? item.depense !== 0
                    ? `+${formaterEuros(item.depense)}`
                    : `${formaterEuros(item.budget)} prévus`
                  : `${formaterEuros(item.depense)} / ${formaterEuros(item.budget)}`}
              </Text>
            )}
          </View>
        </View>
        {/* RÈGLE (demande explicite du 2026-11-28, mobile + bureau) : plus
            de jauge ni de barre de contribution — pourcentage RÉEL du
            budget (non plafonné), et la ligne Moi / Partenaire reste
            tapable pour basculer €/% (ancien rôle de la barre). */}
        {item.type === "Variable" && (
          <Text
            style={[
              styles.envPctBudget,
              {
                color:
                  item.budget > 0 && item.depense > item.budget
                    ? C.peachText
                    : C.texteMuted,
              },
            ]}
          >
            {item.budget > 0
              ? `${Math.round((item.depense / item.budget) * 100)} % du budget`
              : "Aucun budget défini"}
          </Text>
        )}
          </>
        )}
        {afficherContribution && (
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.contributionLegendeRow}
            onPress={() =>
              setContributionEnPourcentage((prev) => ({
                ...prev,
                [item.id]: !prev[item.id],
              }))
            }
          >
            <Text style={[styles.contributionLegendeTexte, { color: couleurMoi }]}>
              Moi{" "}
              {enPourcentage
                ? `${Math.round(pctMoi)}%`
                : `${formaterEuros(item.moiDepense)}`}
            </Text>
            <Text style={[styles.contributionLegendeTexte, { color: couleurPartenaire }]}>
              {membrePartenaire?.prenom || "Partenaire"}{" "}
              {enPourcentage
                ? `${Math.round(pctPartenaire)}%`
                : `${formaterEuros(item.partenaireDepense)}`}
            </Text>
          </TouchableOpacity>
        )}
      </>
    );
    return (
      <SurvolBureau key={item.id} actif={estBureauWeb}>
      <View
        key={item.id}
        style={[
          styles.envCard,
          estBureauWeb && !pleineLargeur && styles.envCardBureau,
          // Carte "pilule" partout (bureau web colonnes 2026-11-29,
          // mobile 2026-12-13) — ruban en affichage seul.
          styles.piluleCarteBureau,
          { backgroundColor: C.carte, borderColor: "transparent" },
        ]}
      >
        <PiluleEnveloppe couleur={item.couleur} icone={iconePour(item.id, item.nom)}>
          {contenuCarte}
        </PiluleEnveloppe>
      </View>
      </SurvolBureau>
    );
  };

  // RÈGLE À NE JAMAIS CASSER — CATÉGORIE SUPPRIMÉE (bug corrigé le
  // 2026-09-18) : `e.supprimeeLe` vérifié en premier, même garde que
  // estCategorieActiveCeMois (utils/budget.ts) — une catégorie supprimée ne
  // doit plus jamais apparaître comme "à venir" (impossible de payer une
  // facture d'une catégorie qui n'existe plus).
  const enveloppesAVenir = objStore.enveloppes.filter((e) => {
    if (e.supprimeeLe || e.type !== "Fixe" || e.payee || !e.dateFixe) return false;
    const d = parseDateFixeLocale(e.dateFixe);
    return d.getMonth() === MOIS_ACTUEL && d.getFullYear() === ANNEE_ACTUELLE;
  });

  // Les DEUX listes (reçues/à venir) sont comptées pour le mois via
  // moisComptage (moisComptageEffectif, pas le mois de dateFixe) — même
  // critère que entreesBudgetDuMois, cf. entreesAffichablesDuMois ci-dessous
  // ("recevoir un salaire le 28 juillet mais le compter pour août").
  const aujourdhui = new Date();
  aujourdhui.setHours(0, 0, 0, 0);
  // RÈGLE À NE JAMAIS CASSER — depense ET mois_comptage FONT SEULS FOI,
  // JAMAIS payee (ni dateFixe) COMME CRITÈRE : bug corrigé — la version
  // précédente retombait sur payee/dateFixe dès que dateFixe était défini,
  // ce qui reclassait à tort en "Reçue" une entrée récurrente dont
  // l'échéance PRÉCÉDENTE (mois dernier) avait déjà été marquée payee=true
  // avant que la reconduction du mois en cours (archiverMoisActuelInterne)
  // ne pose sa propre ligne depense=0/payee=false — tant que
  // moisComptageEffectif filtre déjà sur le mois en cours, seul depense
  // distingue une entrée réellement reçue CE mois d'une entrée encore
  // attendue : payee n'ajoute rien et peut désynchroniser (ex: reconduction
  // partiellement échouée, cf. RÈGLE sur l'archivage dans app/store.ts).
  // RÈGLE À NE JAMAIS CASSER (2026-10-09) : lignes vertes "reçues" et "à
  // venir" issues de la MÊME fonction qu'Aperçu (utils/budget.ts::
  // entreesAffichablesDuMois) — jamais de filtre local ici, cf. RÈGLE "LIGNES
  // D'ENTRÉES AFFICHÉES" (une entrée absente d'Aperçu n'apparaît jamais ici).
  const entreesAffichables = entreesAffichablesDuMois(
    objStore.enveloppes,
    ANNEE_ACTUELLE,
    MOIS_ACTUEL,
    aujourdhui,
  );
  const entreesRecues = entreesAffichables
    .filter((l) => l.statut === "recue")
    .map((l) => l.env)
    .sort((a, b) => b.budget - a.budget);
  const entreesAVenir = entreesAffichables
    .filter((l) => l.statut === "a_venir")
    .map((l) => l.env);

  const evenementsAVenir = objStore.evenements.filter((e) => {
    if (!e.estFinancier || !e.montant) return false;
    if (!e.categorieLiee || e.categorieLiee === "Aucune") return false;
    if (e.montantApplique) return false;
    return true;
  });

  const autresDepenses = objStore.evenements.filter(
    (e) =>
      e.estFinancier &&
      e.montant &&
      (!e.categorieLiee || e.categorieLiee === "Aucune"),
  );

  const autresDepensesPayees = autresDepenses
    .filter((e) => {
      const d = parseDateFixeLocale(e.date);
      d.setHours(0, 0, 0, 0);
      return (
        d <= aujourdhui &&
        d.getMonth() === MOIS_ACTUEL &&
        d.getFullYear() === ANNEE_ACTUELLE
      );
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const autresDepensesAVenir = autresDepenses.filter((e) => {
    const d = parseDateFixeLocale(e.date);
    d.setHours(0, 0, 0, 0);
    return d > aujourdhui;
  });

  const lignesAVenir: LigneAVenir[] = [
    ...enveloppesAVenir.map((env) => ({
      id: env.id,
      nom: env.nom,
      montant: env.budget,
      couleur: env.couleur,
      date: env.dateFixe!,
      recurrenceLabel: env.repeteChaqueMois ? "tous les mois" : undefined,
      source: "envelope" as const,
    })),
    ...entreesAVenir.map((env) => ({
      id: env.id,
      nom: env.nom,
      montant: env.budget,
      couleur: env.couleur,
      date: env.dateFixe!,
      recurrenceLabel: undefined,
      source: "envelope" as const,
      estEntree: true,
    })),
    ...evenementsAVenir.map((e) => ({
      id: e.id,
      nom: e.nom,
      montant: e.montant!,
      couleur: e.couleur,
      date: e.date,
      recurrenceLabel: undefined,
      source: "evenement" as const,
      categorie: e.categorieLiee,
      estEntree:
        objStore.enveloppes.find((env) => env.nom === e.categorieLiee)
          ?.type === "Entrée",
    })),
    ...autresDepensesAVenir.map((e) => ({
      id: e.id,
      nom: e.nom,
      montant: e.montant!,
      couleur: e.couleur,
      date: e.date,
      source: "evenement" as const,
      recurrenceLabel: undefined,
    })),
  ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  // RÈGLE À NE JAMAIS CASSER — FUSIONNÉS EN VUE PARTAGÉE (bug confirmé le
  // 2026-09-12) : cette carte utilisait encore objStore.enveloppes/
  // objStore.epargneMois SANS CONDITION, jamais categoriesFusionnees/
  // epargneMoisPartenaireActuelle — "Dépenses"/"Argent immobilisé"
  // n'évoluaient donc jamais en passant en vue partagée, contrairement à
  // Aperçu (app/(tabs)/index.tsx) qui fait déjà correctement ce
  // branchement. Même formule que là-bas : enveloppesAffichees =
  // categoriesFusionnees en vue partagée (structurellement compatible avec
  // Enveloppe, cf. RÈGLE sur CategorieFusionnee/EnveloppePartenaire,
  // utils/espacePartage.ts), epargneMoisAffiche = epargneMois (moi) +
  // epargneMoisPartenaireActuelle (partenaire). calculerResteEstimeCourant
  // (utils/budget.ts) reste la SEULE source de totalDepenseEnveloppes/
  // disponibleEffectif — jamais un second calcul local dupliqué comme
  // c'était le cas ici avant ce correctif.
  //
  // RÈGLE : `&& donneesPartenaire` — cet écran n'a pas de garde de
  // chargement dédié comme chargementPartageBox dans app/(tabs)/index.tsx
  // (hors scope de ce correctif) ; sans ce garde, categoriesFusionnees
  // retombe sur [] tant que donneesPartenaire n'a pas fini de charger (cf.
  // sa RÈGLE, EspacePartageContext.tsx), ce qui ferait passer "Dépenses"/
  // "Argent immobilisé" à 0€ un instant au lieu de mes propres chiffres —
  // on affiche donc MES données personnelles pendant ce court chargement,
  // jamais un flash à zéro.
  const affichagePartage = estDansUnEspace && vueActive === "partage";
  const enveloppesAffichees: Enveloppe[] =
    affichagePartage && donneesPartenaire ? categoriesFusionnees : objStore.enveloppes;
  const epargneMoisAffiche =
    affichagePartage && donneesPartenaire
      ? objStore.epargneMois + (epargneMoisPartenaireActuelle ?? 0)
      : objStore.epargneMois;
  // RÈGLE : filtre estCategorieActiveCeMois ajouté le 2026-09-12 (bug trouvé
  // en revue) — calculerResteEstimeCourant ci-dessous applique déjà ce
  // filtre en interne pour totalDepenses, mais enveloppesSansEntree ne
  // l'avait pas : depenseDominante (plus bas, via trouverDepenseDominante)
  // pouvait désigner comme "ta plus grosse dépense ce mois" une catégorie
  // ponctuelle déjà inactive, exclue du total "Dépenses" affiché juste
  // au-dessus — incohérence entre les deux cartes. Même filtre que
  // categoriesAffichees plus haut dans ce fichier.
  const enveloppesSansEntree = enveloppesAffichees.filter(
    (e) =>
      e.type !== "Entrée" &&
      estCategorieActiveCeMois(e, ANNEE_ACTUELLE, MOIS_ACTUEL),
  );
  const { disponibleEffectif: budgetTotal, totalDepenseEnveloppes: totalDepenses } =
    calculerResteEstimeCourant(
      enveloppesAffichees,
      epargneMoisAffiche,
      ANNEE_ACTUELLE,
      MOIS_ACTUEL,
    );
  const totalEpargne = epargneMoisAffiche;
  // RÈGLE (demande du 2026-10-10, épargne ajoutée le 2026-10-11, P076) :
  // carte "Disponible maintenant" = cash restant À DATE = revenus déjà
  // REÇUS ce mois − dépenses réelles déjà faites − argent immobilisé — ni
  // budget prévu, ni entrées encore attendues.
  // Revenus reçus calculés EXACTEMENT comme le hero d'Aperçu (mêmes lignes,
  // entreesAffichablesDuMois + revenusDuMoisHero) et sur les mêmes
  // catégories que totalDepenses (enveloppesAffichees) — jamais une source
  // parallèle.
  const { recu: revenusRecusCeMois } = revenusDuMoisHero(
    entreesAffichablesDuMois(
      enveloppesAffichees,
      ANNEE_ACTUELLE,
      MOIS_ACTUEL,
      new Date(),
    ),
    new Date(),
  );
  // Règles 2 et 3 (P076, 2026-10-11) — cf. RÈGLE dans utils/budget.ts :
  // l'argent immobilisé (épargne + objectifs) est retiré du disponible et
  // ajouté au total de la carte "Dépenses et argent immobilisé".
  const disponibleMaintenant = calculerDisponibleMaintenant({
    revenusRecus: revenusRecusCeMois,
    depensesActuelles: totalDepenses,
    argentImmobilise: totalEpargne,
  });
  const totalDepensesEtImmobilise = calculerTotalDepensesEtImmobilise({
    depensesActuelles: totalDepenses,
    argentImmobilise: totalEpargne,
  });
  // ⚠️ Jauge "Dépenses et argent immobilisé" : UNIQUEMENT ces deux segments
  // (pctDepenses, pctEpargne/pctEpargneGenerique/pctObjectifs). Les entrées
  // d'argent (reçues/prévues) ne doivent jamais y apparaître — elles sont
  // déjà visibles ailleurs sur cet écran (carte Budget, section "Entrées
  // d'argent reçues"). Un segment "Entrée reçue"/"Entrée prévue" a déjà été
  // ajouté ici par erreur une fois (calqué à tort sur la jauge d'Aperçu, qui
  // est une jauge différente et inclut légitimement les entrées) puis
  // retiré — ne pas le réintroduire sur CETTE jauge.
  const pctDepenses =
    budgetTotal > 0 ? Math.min((totalDepenses / budgetTotal) * 100, 100) : 0;
  const pctEpargne =
    budgetTotal > 0
      ? Math.min((totalEpargne / budgetTotal) * 100, 100 - pctDepenses)
      : 0;
  // Comparaison "vs mois dernier" de la carte "Dépenses et argent immobilisé"
  // (venue d'Aperçu) — contre le total du mois dernier entier, tel qu'archivé
  // dans historiquesMois (snapshot figé à la clôture du mois, donc déjà une
  // comparaison "mois complet vs mois en cours" honnête, sans limite de jour).
  const { mois: moisPrecTotal, annee: anneePrecTotal } = moisPrecedent(
    MOIS_ACTUEL,
    ANNEE_ACTUELLE,
  );
  const snapshotMoisPrecedentTotal = objStore.historiquesMois.find(
    (s) => s.mois === moisPrecTotal && s.annee === anneePrecTotal,
  );
  // Même définition que le grand chiffre (règle 3) : dépenses + épargne du
  // mois archivé — jamais comparer un total avec épargne à un total sans.
  const totalDepensesPrecedent = snapshotMoisPrecedentTotal
    ? calculerTotalDepensesEtImmobilise({
        depensesActuelles: totalParType(snapshotMoisPrecedentTotal.enveloppes, false),
        argentImmobilise: snapshotMoisPrecedentTotal.epargne,
      })
    : null;
  const deltaDepensesTotal =
    totalDepensesPrecedent !== null
      ? totalDepensesEtImmobilise - totalDepensesPrecedent
      : null;
  // Comparaison en % en plus du delta en €, togglable au clic sur la valeur.
  const pctDeltaDepensesTotal =
    deltaDepensesTotal !== null &&
    totalDepensesPrecedent !== null &&
    totalDepensesPrecedent !== 0
      ? (deltaDepensesTotal / Math.abs(totalDepensesPrecedent)) * 100
      : null;
  // Bureau web (2026-11-29) : infobulles des tuiles KPI — 3 lignes tirées
  // des MÊMES variables que les tuiles. "vs mois dernier" du Dépensé :
  // dépenses seules du snapshot (même périmètre que la tuile, sans
  // épargne). "Vraiment libre" = disponible − dépenses encore prévues ce
  // mois (lignesAVenir hors entrées, même liste que la section "À venir").
  const depensesSeulesPrecedent = snapshotMoisPrecedentTotal
    ? totalParType(snapshotMoisPrecedentTotal.enveloppes, false)
    : null;
  const depensesPrevuesRestantes = lignesAVenir
    .filter((l) => !l.estEntree)
    .reduce((s, l) => s + l.montant, 0);
  const infobulleDepenseBureau = [
    `Dépensé : ${formaterEuros(totalDepenses)}`,
    budgetTotal > 0
      ? `${Math.round((totalDepenses / budgetTotal) * 100)} % du budget (${formaterEuros(budgetTotal)})`
      : "Aucun budget défini ce mois",
    depensesSeulesPrecedent !== null
      ? `vs mois dernier : ${formaterEuros(totalDepenses - depensesSeulesPrecedent, { signe: true })}`
      : "vs mois dernier : aucun mois archivé",
  ];
  // Tuile Disponible : calcul complet, EXACTEMENT la formule de
  // calculerDisponibleMaintenant (reçu − dépensé − mis de côté), puis le
  // "vraiment libre" (− dépenses prévues restantes). Jamais un "budget"
  // en point de départ : ce n'est pas ce que calcule la tuile.
  const infobulleCalculDisponible: LigneCalculKpi[] = [
    { signe: "", montant: `${formaterEuros(revenusRecusCeMois)}`, libelle: "reçu" },
    { signe: "−", montant: `${formaterEuros(totalDepenses)}`, libelle: "dépensé" },
    { signe: "−", montant: `${formaterEuros(totalEpargne)}`, libelle: "mis de côté" },
    {
      signe: "=",
      montant: `${formaterEuros(disponibleMaintenant)}`,
      libelle: "disponible",
      total: true,
    },
    { signe: "−", montant: `${formaterEuros(depensesPrevuesRestantes)}`, libelle: "prévu" },
    {
      signe: "=",
      montant: `${formaterEuros(disponibleMaintenant - depensesPrevuesRestantes)}`,
      libelle: "vraiment libre",
      total: true,
    },
  ];
  const infobulleEpargneBureau = [
    `Mis de côté : ${formaterEuros(totalEpargne)}`,
    revenusRecusCeMois > 0
      ? `Taux d'épargne : ${Math.round((totalEpargne / revenusRecusCeMois) * 100)} % des revenus reçus`
      : "Taux d'épargne : aucun revenu reçu ce mois",
  ];
  const HISTORIQUE_MOIS_MAX_TOTAL = 6;
  const historiqueDepensesTotal = snapshotMoisPrecedentTotal
    ? objStore.historiquesMois
        .slice(-HISTORIQUE_MOIS_MAX_TOTAL)
        .map((s) => ({
          mois: s.mois,
          annee: s.annee,
          montant: calculerTotalDepensesEtImmobilise({
            depensesActuelles: totalParType(s.enveloppes, false),
            argentImmobilise: s.epargne,
          }),
        }))
        .reverse()
    : [];

  // Versements du mois de TOUS les objectifs, clôturés compris (revue du
  // 2026-10-10) : leurs versements du mois sont dans epargneMois — les
  // ignorer les comptait à tort en "Épargne" libre ; même définition que la
  // modale "Mis de côté" et que le taux d'épargne de Stats.
  const objectifsAvecContribution = objStore.objectifs.filter(
    (o) => o.contributionMois > 0,
  );
  const contributionObjectifsTotal = objectifsAvecContribution.reduce(
    (acc, o) => acc + o.contributionMois,
    0,
  );
  // RÈGLE À NE JAMAIS CASSER — CLÔT P013 (AUDIT_V1.md, 2026-09-18), même
  // RÈGLE que app/(tabs)/index.tsx — `epargneMois` peut être fixée
  // manuellement à une valeur déconnectée de la somme des contributions
  // objectifs : sans ce clamp, le sous-poste "Objectifs" pouvait afficher
  // un montant SUPÉRIEUR à son total parent "Argent immobilisé". Jamais
  // `contributionObjectifsTotal` brute pour l'affichage (% ou €) — elle
  // reste utilisée telle quelle uniquement pour "y a-t-il une contribution
  // à afficher", indépendant du clamp.
  const contributionObjectifsAffichee = Math.max(
    0,
    Math.min(contributionObjectifsTotal, totalEpargne),
  );
  const epargneGenerique = Math.max(0, totalEpargne - contributionObjectifsTotal);
  // Répartit pctEpargne (déjà le total épargne+objectifs) entre les deux
  // sous-segments affichés quand la légende "Argent immobilisé" est
  // dépliée — les deux se recombinent exactement en pctEpargne.
  const pctEpargneGenerique =
    totalEpargne > 0 ? (epargneGenerique / totalEpargne) * pctEpargne : 0;
  const pctObjectifs =
    totalEpargne > 0
      ? (contributionObjectifsAffichee / totalEpargne) * pctEpargne
      : 0;
  // Segments de la barre "Dépenses et argent immobilisé" : largeur ET
  // position (left, les segments sont juxtaposés en absolute) animées pour
  // qu'un changement de répartition glisse au lieu de sauter.
  const largeurDepensesAnimee = useLargeurAnimee(pctDepenses);
  const largeurEpargneGeneriqueAnimee = useLargeurAnimee(pctEpargneGenerique);
  const largeurObjectifsAnimee = useLargeurAnimee(pctObjectifs);
  const largeurEpargneAnimee = useLargeurAnimee(pctEpargne);
  const leftDepensesAnimee = useLargeurAnimee(pctDepenses);
  const leftApresEpargneGeneriqueAnimee = useLargeurAnimee(
    pctDepenses + pctEpargneGenerique,
  );

  const depenseDominante = trouverDepenseDominante(enveloppesSansEntree);

  // P089 : cf. RÈGLE sur proposerMajReportApresCorrection (app/store.ts) —
  // après une correction du mois précédent, le report du mois en cours
  // n'est mis à jour qu'avec l'accord explicite de l'utilisateur.
  const propositionReport = objStore.propositionReport;
  const propositionReportAffichee = useRef<string | null>(null);
  useEffect(() => {
    if (!propositionReport) {
      propositionReportAffichee.current = null;
      return;
    }
    const cle = `${propositionReport.enveloppeId}-${propositionReport.nouveau}`;
    if (propositionReportAffichee.current === cle) return;
    propositionReportAffichee.current = cle;
    Alert.alert(
      "Report du mois précédent",
      `Ton report en ${MOIS_LABELS[propositionReport.mois]} passe de ${formaterEuros(propositionReport.ancien)} à ${formaterEuros(propositionReport.nouveau)}. Mettre à jour ?`,
      [
        {
          text: "Non",
          style: "cancel",
          onPress: () => objStore.refuserPropositionReport(),
        },
        {
          text: "Mettre à jour",
          onPress: () => objStore.accepterPropositionReport(),
        },
      ],
      { cancelable: false },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propositionReport]);

  const ouvrirAjout = (enveloppeId?: string) => {
    if (bloquerSiInvite(isGuest, router)) return;
    setNomTx("");
    setMontantTx("");
    setEnveloppeTx(enveloppeId ?? enveloppesCourantes[0]?.id ?? null);
    setTransactionEnEdition(null);
    setDateTransactionEnEdition(null);
    setCreationCategorieOuverte(false);
    setNomNouvelleCategorie("");
    setModalAjoutVisible(true);
  };

  // P087 : formulaire de dépense rattaché à un mois ARCHIVÉ (édition d'une
  // dépense passée, ou "Ajouter une dépense oubliée" depuis VueMoisArchive)
  // — la date du formulaire décide du mois ; les catégories proposées sont
  // alors celles de CE mois (Variable du snapshot), jamais les catégories
  // actuelles (objStore refuserait une catégorie absente du snapshot).
  const snapshotFormulaire = dateTransactionEnEdition
    ? objStore.historiquesMois.find(
        (s) =>
          s.annee === Number(dateTransactionEnEdition.slice(0, 4)) &&
          s.mois === Number(dateTransactionEnEdition.slice(5, 7)) - 1,
      )
    : undefined;
  const enveloppesChoixTx: { id: string; nom: string; couleur: string }[] =
    snapshotFormulaire
      ? snapshotFormulaire.enveloppes.filter(
          (e) =>
            e.type === "Variable" &&
            // P092 : même masquage que VueMoisArchive.
            !estLigneFantomeArchive(
              e,
              objStore.enveloppes.find((live) => live.id === e.id),
              snapshotFormulaire.annee,
              snapshotFormulaire.mois,
            ),
        )
      : enveloppesCourantes;

  const ouvrirAjoutMoisPasse = (mois: number, annee: number) => {
    if (bloquerSiInvite(isGuest, router)) return;
    const snap = objStore.historiquesMois.find(
      (s) => s.mois === mois && s.annee === annee,
    );
    // Dernier jour du mois : la dépense "oubliée" reste dans son mois.
    const dernierJour = new Date(annee, mois + 1, 0).getDate();
    setNomTx("");
    setMontantTx("");
    setEnveloppeTx(
      snap?.enveloppes.find(
        (e) =>
          e.type === "Variable" &&
          !estLigneFantomeArchive(
            e,
            objStore.enveloppes.find((live) => live.id === e.id),
            annee,
            mois,
          ),
      )?.id ?? null,
    );
    setTransactionEnEdition(null);
    setDateTransactionEnEdition(
      `${annee}-${String(mois + 1).padStart(2, "0")}-${String(dernierJour).padStart(2, "0")}`,
    );
    setCreationCategorieOuverte(false);
    setNomNouvelleCategorie("");
    setModalAjoutVisible(true);
  };

  const ouvrirEditionTransaction = (ligne: LigneDepense, enveloppeId: string) => {
    // Compte invité en lecture seule (trouvé en revue le 2026-10-10 : le
    // clic long ouvrait l'édition d'une dépense sans garde).
    if (bloquerSiInvite(isGuest, router)) return;
    setNomTx(ligne.nom);
    setMontantTx(String(ligne.montant));
    setEnveloppeTx(enveloppeId);
    setTransactionEnEdition(ligne.id);
    setDateTransactionEnEdition(ligne.date);
    setCreationCategorieOuverte(false);
    setNomNouvelleCategorie("");
    setModalAjoutVisible(true);
  };

  // Création de catégorie à la volée depuis "Nouvelle dépense" — même
  // mécanisme que Planning (choisirCouleurAutomatique + ajouterEnveloppe),
  // pour une expérience cohérente peu importe l'écran de création.
  const choisirCouleurAutomatique = () =>
    couleurLaPlusDistincte(
      PALETTE_COULEURS,
      objStore.enveloppes.map((env) => env.couleur),
    );

  const creerNouvelleCategorieInline = async () => {
    const nom = nomNouvelleCategorie.trim();
    if (!nom || creationCategorieEnCours) return;
    setCreationCategorieEnCours(true);
    const nouvelle = await objStore.ajouterEnveloppe({
      nom,
      depense: 0,
      budget: parseMontant(montantTx) || 0,
      couleur: choisirCouleurAutomatique(),
      type: "Variable",
      recurrente: false,
      // Rattachée à son mois de création pour expirer correctement de "Tes
      // catégories" (cf. utils/budget.ts:estCategorieActiveCeMois).
      moisComptage: premierJourMoisISO(new Date()),
    });
    setCreationCategorieEnCours(false);
    if (!nouvelle) return;
    setEnveloppeTx(nouvelle.id);
    setNomNouvelleCategorie("");
    setCreationCategorieOuverte(false);
  };

  const validerAjout = async () => {
    if (!nomTx || !montantTx || !enveloppeTx || ajoutTransactionEnCours) return;
    setAjoutTransactionEnCours(true);
    if (transactionEnEdition) {
      const succes = await objStore.modifierTransaction(
        transactionEnEdition,
        nomTx,
        parseMontant(montantTx),
        enveloppeTx,
        dateTransactionEnEdition ?? dateVersISO(new Date()),
      );
      setAjoutTransactionEnCours(false);
      if (!succes) return;
      setModalAjoutVisible(false);
      setTransactionEnEdition(null);
      setDateTransactionEnEdition(null);
      setCarteEnFlash(enveloppeTx);
      return;
    }
    // P087 : date imposée pour une dépense ajoutée à un mois archivé.
    const dateStr = dateTransactionEnEdition ?? dateVersISO(new Date());
    const nouvelle = await objStore.ajouterTransaction(
      nomTx,
      parseMontant(montantTx),
      enveloppeTx,
      dateStr,
    );
    setAjoutTransactionEnCours(false);
    if (!nouvelle) return;
    setModalAjoutVisible(false);
    setDateTransactionEnEdition(null);
    setCarteEnFlash(enveloppeTx);
  };

  const fermerModalAjoutAvecSauvegarde = () => {
    validerAjout();
    setModalAjoutVisible(false);
  };

  const confirmerSuppressionTransaction = (nom: string, montant: number, id: string) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    Alert.alert(
      `Supprimer "${nom}" ?`,
      `Cette dépense de ${formaterEuros(montant)} sera définitivement supprimée.`,
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: () => objStore.supprimerTransaction(id),
        },
      ],
    );
  };

  const utiliserModele = (modele: ModeleDepense) => {
    // Compte invité en lecture seule (même correctif que ci-dessus).
    if (bloquerSiInvite(isGuest, router)) return;
    setNomTx(modele.nom);
    setMontantTx(modele.montant !== null ? String(modele.montant) : "");
    setEnveloppeTx(modele.enveloppeId);
    setTransactionEnEdition(null);
    setDateTransactionEnEdition(null);
    setModalAjoutVisible(true);
  };

  const ouvrirCreationModele = (enveloppeId: string) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    setNomModeleTemp("");
    setMontantModeleTemp("");
    setCreationModeleOuvertPour(enveloppeId);
  };

  const fermerCreationModele = () => {
    setCreationModeleOuvertPour(null);
    setNomModeleTemp("");
    setMontantModeleTemp("");
  };

  const creerModele = async (enveloppeId: string) => {
    const nom = nomModeleTemp.trim();
    if (!nom || creationModeleEnCours) return;
    setCreationModeleEnCours(true);
    const nouveau = await objStore.ajouterModeleDepense(
      nom,
      montantModeleTemp ? parseMontant(montantModeleTemp) : null,
      enveloppeId,
    );
    setCreationModeleEnCours(false);
    if (!nouveau) return;
    fermerCreationModele();
  };

  const toggleEnveloppe = (id: string) => {
    setEnveloppeOuverte(enveloppeOuverte === id ? null : id);
  };

  const renderCarteCategorie = (env: Enveloppe) => {
    // RÈGLE À NE JAMAIS CASSER — garde `budget > 0` (bug P011, 2026-09-16) :
    // budget=0 est atteignable en pratique (catégorie créée/éditée sans
    // montant saisi, cf. `parseMontant(...) || 0` plus haut) — sans cette
    // garde, `0/0*100 = NaN`. Toujours appliquée au pourcentage affiché
    // (jauge retirée le 2026-11-28).
    const estOuverte = enveloppeOuverte === env.id;
    // Seule la toute première carte affichée sert de cible au tutoriel de
    // premier lancement (id fixe "categorie") ; les autres reçoivent un id
    // unique inutilisé — mesure inoffensive, évite une structure JSX
    // conditionnelle juste pour ce cas.
    const idCibleTutoriel =
      env.id === categoriesAffichesTriees[0]?.id
        ? "categorie"
        : `carte-${env.id}`;

    const { mois: moisPrec, annee: anneePrec } = moisPrecedent(
      MOIS_ACTUEL,
      ANNEE_ACTUELLE,
    );
    // Contre le total du mois dernier entier, tel qu'archivé dans
    // historiquesMois (snapshot figé à la clôture du mois) — pas de
    // recalcul depuis les transactions ici, on réutilise directement la
    // même source que l'écran d'archive (VueMoisArchive).
    const montantMoisPrecedent = depenseEnveloppeDansSnapshot(
      objStore.historiquesMois,
      env.id,
      moisPrec,
      anneePrec,
    );
    const existeMoisPrecedent = montantMoisPrecedent !== null;
    const deltaMoisPrecedent =
      montantMoisPrecedent !== null ? env.depense - montantMoisPrecedent : null;
    const pctDeltaMoisPrecedent =
      deltaMoisPrecedent !== null &&
      montantMoisPrecedent !== null &&
      montantMoisPrecedent !== 0
        ? (deltaMoisPrecedent / Math.abs(montantMoisPrecedent)) * 100
        : null;

    const HISTORIQUE_MOIS_MAX = 6;
    const historiqueComparaison = existeMoisPrecedent
      ? objStore.historiquesMois
          .slice(-HISTORIQUE_MOIS_MAX)
          .map((s) => ({
            mois: s.mois,
            annee: s.annee,
            montant: depenseEnveloppeDansSnapshot(
              objStore.historiquesMois,
              env.id,
              s.mois,
              s.annee,
            ) ?? 0,
          }))
          .reverse()
      : [];
    const historiqueOuvert = !!historiqueOuvertPour[env.id];

    const lignesDepense: LigneDepense[] = [
      ...objStore.transactions
        .filter(
          (t) =>
            t.enveloppeId === env.id && estDansMois(t.date, MOIS_ACTUEL, ANNEE_ACTUELLE),
        )
        .map((t) => ({
          id: t.id,
          nom: t.nom,
          montant: t.montant,
          date: t.date,
          source: "transaction" as const,
        })),
      // P091 : mêmes événements que ceux comptés dans `depense`
      // (app/store.ts::montantEvenementsAppliquesDuMois) — du MOIS EN COURS
      // uniquement (avant : tous mois confondus, un événement d'août
      // apparaissait encore en novembre), jamais un événement de démo
      // (P093, déjà compté dans les transactions d'exemple).
      ...objStore.evenements
        .filter(
          (e) =>
            e.estFinancier &&
            e.montantApplique &&
            !e.estDemo &&
            e.montant &&
            e.categorieLiee === env.nom &&
            estDansMois(e.date, MOIS_ACTUEL, ANNEE_ACTUELLE),
        )
        .map((e) => ({
          id: e.id,
          nom: e.nom,
          montant: e.montant!,
          date: e.date,
          source: "evenement" as const,
        })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const lignesAVenirCategorie = objStore.evenements
      .filter(
        (e) =>
          e.estFinancier &&
          !e.montantApplique &&
          e.montant &&
          e.categorieLiee === env.nom,
      )
      .map((e) => ({
        id: e.id,
        nom: e.nom,
        montant: e.montant!,
        date: e.date,
      }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const animFlash = getAnimFlash(env.id);

    // Contenu de la carte (corps de la pilule, mobile et bureau web) —
    // seul l'en-tête EnTetePilule est réservé au bureau web, jamais dupliqué.
    const contenuCarte = (
      <>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => toggleEnveloppe(env.id)}
        >
          {/* Bureau web (2026-11-29) : en-tête "pilule" (nom, montant +
              %, barre 2px) — cf. components/PiluleEnveloppe.tsx. */}
          {estBureauWeb ? (
            <EnTetePilule
              donnees={env}
              icone={iconePour(env.id, env.nom)}
              onModifierIcone={() =>
                setIconeEnEdition({ id: env.id, nom: env.nom, couleur: env.couleur })
              }
              droite={
                <Text style={[styles.chevron, { color: C.texteMuted }]}>
                  {estOuverte ? "▾" : "▸"}
                </Text>
              }
            />
          ) : (
            <>
          <View style={styles.envRow}>
            <View style={styles.envNomRow}>
              {/* Mobile : l'icône est dans le ruban de la pilule (2026-12-13),
                  appui long sur le ruban = changer l'icône. */}
              <Text style={[styles.envNom, { color: C.texte }]} numberOfLines={1}>
                {env.nom}
              </Text>
            </View>
            <View style={styles.envRowRight}>
              {/* Fixe : statut binaire payée/prévue, jamais une jauge —
                  cf. RÈGLE dans components/MontantFixe.tsx (2026-11-19). */}
              {env.type === "Fixe" ? (
                <MontantFixe
                  env={env}
                  couleurMontant={C.texteMuted}
                  couleurPayee={C.vertText}
                  couleurAttente={C.texteMuted}
                />
              ) : (
                <Text
                  style={[
                    styles.envMontant,
                    { color: couleurMontantStatut(env.depense, env.budget, C.texte) },
                  ]}
                >
                  {formaterEuros(env.depense)} / {formaterEuros(env.budget)}
                </Text>
              )}
              <Text style={[styles.chevron, { color: env.couleur }]}>
                {estOuverte ? "▾" : "▸"}
              </Text>
            </View>
          </View>
          {/* Jauge retirée (demande explicite du 2026-11-28, mobile +
              bureau) : pourcentage RÉEL du budget, non plafonné. */}
          {env.type !== "Fixe" && (
            <Text
              style={[
                styles.envPctBudget,
                {
                  color:
                    env.budget > 0 && env.depense > env.budget
                      ? C.peachText
                      : C.texteMuted,
                },
              ]}
            >
              {env.budget > 0
                ? `${Math.round((env.depense / env.budget) * 100)} % du budget`
                : "Aucun budget défini"}
            </Text>
          )}
            </>
          )}
          {montantMoisPrecedent !== null && deltaMoisPrecedent !== null && (
            <View style={styles.envDeltaRow}>
              <Text style={[styles.envDeltaTexte, { color: C.texteMuted }]}>
                Mois dernier : {formaterEuros(montantMoisPrecedent)}{" "}
                <Text
                  onPress={() =>
                    setDeltaPourcentagePourCategorie((prev) => ({
                      ...prev,
                      [env.id]: !prev[env.id],
                    }))
                  }
                  style={{
                    color: deltaMoisPrecedent <= 0 ? C.accentText : C.peachText,
                    fontWeight: "700",
                  }}
                >
                  (
                  {deltaPourcentagePourCategorie[env.id] && pctDeltaMoisPrecedent !== null
                    ? `${pctDeltaMoisPrecedent > 0 ? "+" : ""}${pctDeltaMoisPrecedent.toFixed(0)} %`
                    : `${formaterEuros(deltaMoisPrecedent, { signe: true })}`}
                  )
                </Text>
              </Text>
              <InfoBulle
                titre="Comparaison au mois dernier"
                texte="Comparé au total des dépenses du mois dernier entier pour cette catégorie, une fois ce mois-là clos."
                couleur={C.texteMuted}
              />
            </View>
          )}
          {historiqueComparaison.length > 0 && (
            <TouchableOpacity
              style={styles.envHistoriqueBouton}
              onPress={() =>
                setHistoriqueOuvertPour((prev) => ({
                  ...prev,
                  [env.id]: !prev[env.id],
                }))
              }
              activeOpacity={0.7}
            >
              <Text style={[styles.envHistoriqueTexte, { color: C.texteMuted }]}>
                {historiqueOuvert ? "Masquer l'historique" : "Voir l'historique"}
              </Text>
              <Ionicons
                name={historiqueOuvert ? "chevron-up" : "chevron-down"}
                size={12}
                color={C.texteMuted}
              />
            </TouchableOpacity>
          )}
          {historiqueOuvert && (
            <View style={styles.envHistoriqueListe}>
              {historiqueComparaison.map((h) => (
                <Text
                  key={`${h.annee}-${h.mois}`}
                  style={[styles.envHistoriqueLigne, { color: C.texteMuted }]}
                >
                  {MOIS_LABELS[h.mois]} {h.annee} : {formaterEuros(h.montant)}
                </Text>
              ))}
            </View>
          )}
        </TouchableOpacity>

        {estOuverte && (
          <View style={[styles.txListe, { borderTopColor: C.separateur }]}>
            {env.type === "Variable" && (
              <>
                <View style={styles.modelesRow}>
                  {objStore.modelesDepenses
                    .filter((m) => m.enveloppeId === env.id)
                    .map((m) => (
                      <View
                        key={m.id}
                        style={[
                          styles.modeleChip,
                          { backgroundColor: env.couleur + "22" },
                        ]}
                      >
                        <TouchableOpacity
                          onPress={() => utiliserModele(m)}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              styles.modeleChipTexte,
                              { color: env.couleur },
                            ]}
                          >
                            {m.nom}
                            {m.montant !== null ? ` ${formaterEuros(m.montant)}` : ""}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            // Compte invité en lecture seule (revue sécurité du 2026-10-10).
                            if (bloquerSiInvite(isGuest, router)) return;
                            objStore.supprimerModeleDepense(m.id);
                          }}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          accessibilityRole="button"
                          accessibilityLabel={`Supprimer le modèle ${m.nom}`}
                        >
                          <Ionicons name="close" size={12} color={env.couleur} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  {creationModeleOuvertPour !== env.id && (
                    <TouchableOpacity
                      style={[
                        styles.modeleChip,
                        styles.modeleChipAjouter,
                        { borderColor: C.separateur },
                      ]}
                      onPress={() => ouvrirCreationModele(env.id)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="add" size={12} color={C.texteMuted} />
                      <Text
                        style={[
                          styles.modeleChipTexte,
                          { color: C.texteMuted },
                        ]}
                      >
                        Raccourci
                      </Text>
                    </TouchableOpacity>
                  )}
                  {/* RÈGLE : ajoutée le 2026-09-17 (bug P048) — aucune
                      indication pour un novice sur ce que fait un "modèle
                      de dépense rapide" avant de l'avoir testé une fois. */}
                  <InfoBulle
                    titre="Modèle de dépense rapide"
                    texte="Un raccourci pour ajouter en un tap une dépense que tu fais souvent (montant et nom déjà pré-remplis)."
                    couleur={C.texteMuted}
                  />
                </View>

                {creationModeleOuvertPour === env.id && (
                  <View style={styles.modeleFormRow}>
                    <TextInput
                      style={[
                        styles.modeleInput,
                        { backgroundColor: C.fondSecondaire, color: C.texte },
                      ]}
                      placeholder="Nom"
                      placeholderTextColor={C.texteMuted}
                      value={nomModeleTemp}
                      onChangeText={setNomModeleTemp}
                      autoFocus
                      returnKeyType="next"
                      inputAccessoryViewID={ACCESSORY_ID}
                    />
                    <TextInput
                      style={[
                        styles.modeleInputMontant,
                        { backgroundColor: C.fondSecondaire, color: C.texte },
                      ]}
                      placeholder="€"
                      placeholderTextColor={C.texteMuted}
                      keyboardType="decimal-pad"
                      value={montantModeleTemp}
                      onChangeText={(t) =>
                        setMontantModeleTemp(sanitizeMontantInput(t))
                      }
                      returnKeyType="done"
                      onSubmitEditing={() => creerModele(env.id)}
                      inputAccessoryViewID={ACCESSORY_ID}
                    />
                    <TouchableOpacity
                      style={[
                        styles.modeleBtnAction,
                        { backgroundColor: env.couleur },
                      ]}
                      onPress={() => creerModele(env.id)}
                      activeOpacity={0.7}
                      disabled={creationModeleEnCours}
                      accessibilityRole="button"
                      accessibilityLabel="Créer le raccourci de dépense"
                    >
                      {creationModeleEnCours ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.modeleBtnAction,
                        { backgroundColor: C.fondSecondaire },
                      ]}
                      onPress={fermerCreationModele}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel="Annuler la création du raccourci"
                    >
                      <Ionicons name="close" size={16} color={C.texteMuted} />
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
            {lignesDepense.length === 0 && lignesAVenirCategorie.length === 0 ? (
              <Text style={[styles.txVide, { color: C.texteMuted }]}>
                Aucune dépense enregistrée
              </Text>
            ) : (
              <>
                {lignesDepense.map((ligne) => {
                  const contenu = (
                    <>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[styles.txNom, { color: C.texte }]}
                          numberOfLines={1}
                        >
                          {ligne.nom}
                        </Text>
                        <Text style={[styles.txDate, { color: C.texteMuted }]}>
                          {formaterDateCourte(ligne.date)}
                        </Text>
                      </View>
                      <Text style={[styles.txMontant, { color: C.texte }]}>
                        - {formaterEuros(ligne.montant)}
                      </Text>
                      {ligne.source === "transaction" && (
                        <TouchableOpacity
                          onPress={() =>
                            confirmerSuppressionTransaction(
                              ligne.nom,
                              ligne.montant,
                              ligne.id,
                            )
                          }
                          style={styles.txSupprimer}
                          accessibilityRole="button"
                          accessibilityLabel={`Supprimer ${ligne.nom}`}
                        >
                          <Ionicons name="close" size={14} color={C.texteMuted} />
                        </TouchableOpacity>
                      )}
                    </>
                  );

                  if (ligne.source === "evenement") {
                    return (
                      <SurvolBureau key={`evenement-${ligne.id}`} actif={estBureauWeb} variante="ligne">
                      <TouchableOpacity
                        key={`evenement-${ligne.id}`}
                        style={styles.txLigne}
                        activeOpacity={0.6}
                        onPress={() =>
                          setGestionEvenement({
                            id: ligne.id,
                            nom: ligne.nom,
                            date: ligne.date,
                            categorie: env.nom,
                          })
                        }
                      >
                        {contenu}
                      </TouchableOpacity>
                      </SurvolBureau>
                    );
                  }

                  return (
                    <SurvolBureau key={`transaction-${ligne.id}`} actif={estBureauWeb} variante="ligne">
                    <TouchableOpacity
                      key={`transaction-${ligne.id}`}
                      style={styles.txLigne}
                      activeOpacity={0.6}
                      onLongPress={() => ouvrirEditionTransaction(ligne, env.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Modifier ${ligne.nom}`}
                    >
                      {contenu}
                    </TouchableOpacity>
                    </SurvolBureau>
                  );
                })}
                {lignesAVenirCategorie.map((ligne) => (
                  <SurvolBureau key={`avenir-${ligne.id}`} actif={estBureauWeb} variante="ligne">
                  <TouchableOpacity
                    key={`avenir-${ligne.id}`}
                    style={[styles.txLigne, { opacity: 0.6 }]}
                    activeOpacity={0.6}
                    onPress={() =>
                      setGestionEvenement({
                        id: ligne.id,
                        nom: ligne.nom,
                        date: ligne.date,
                        categorie: env.nom,
                      })
                    }
                  >
                    <View style={{ flex: 1 }}>
                      <View style={styles.txNomAVenirRow}>
                        <Text
                          style={[styles.txNom, { color: C.texte }]}
                          numberOfLines={1}
                        >
                          {ligne.nom}
                        </Text>
                        <View
                          style={[
                            styles.badgeAVenir,
                            { backgroundColor: C.bleuGrisLight },
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgeAVenirTexte,
                              { color: C.bleuGris },
                            ]}
                          >
                            À venir
                          </Text>
                        </View>
                      </View>
                      <Text style={[styles.txDate, { color: C.texteMuted }]}>
                        {formaterDateCourte(ligne.date)}
                      </Text>
                    </View>
                    <Text style={[styles.txMontant, { color: C.texte }]}>
                      - {formaterEuros(ligne.montant)}
                    </Text>
                  </TouchableOpacity>
                  </SurvolBureau>
                ))}
              </>
            )}
            {env.type === "Variable" && (
              <TouchableOpacity
                style={[styles.btnAjouterIci, { backgroundColor: env.couleur }]}
                onPress={() => ouvrirAjout(env.id)}
                activeOpacity={0.7}
              >
                <Text style={styles.btnAjouterIciTexte}>
                  + Ajouter une dépense ici
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </>
    );
    return (
      <CibleTutoriel
        key={env.id}
        id={idCibleTutoriel}
        onMesure={mesurerCibleTutoriel}
        cleFocus={cleFocusTutoriel}
        // Bureau web : la cellule de grille est ce wrapper (une View), pas
        // la carte elle-même — cf. GrilleCategoriesBureau.
        style={estBureauWeb ? styles.envCardBureau : undefined}
      >
      <SurvolBureau actif={estBureauWeb}>
      <Animated.View
        style={[
          styles.envCard,
          // Carte "pilule" partout (bureau web 2026-11-29, mobile 2026-12-13).
          styles.piluleCarteBureau,
          { backgroundColor: C.carte },
          {
            borderColor: animFlash.interpolate({
              inputRange: [0, 1],
              outputRange: ["transparent", env.couleur],
            }),
          },
          // Bureau web : mise en évidence "budget restant" (tuile
          // Disponible), 2,5 s.
          surbrillanceRestant &&
            env.type === "Variable" &&
            env.budget - env.depense > 0 && { borderColor: "#1D9E75" },
        ]}
      >
        {/* Mobile : appui long sur le ruban = choisir l'icône (même modale
            que le crayon bureau) ; le tap reproduit le dépli de la carte. */}
        <PiluleEnveloppe
          couleur={env.couleur}
          icone={iconePour(env.id, env.nom)}
          onAppuiIcone={estBureauWeb ? undefined : () => toggleEnveloppe(env.id)}
          onAppuiLongIcone={
            estBureauWeb
              ? undefined
              : () => setIconeEnEdition({ id: env.id, nom: env.nom, couleur: env.couleur })
          }
          libelleIcone={`Icône de ${env.nom}`}
        >
          {contenuCarte}
        </PiluleEnveloppe>
      </Animated.View>
      </SurvolBureau>
      </CibleTutoriel>
    );
  };

  // RÈGLE À NE JAMAIS CASSER — BLOCS DE BUDGET RÉORGANISÉS EN BUREAU WEB
  // (2026-11-27) : fonctions de rendu (pas des constantes JSX), appelées
  // uniquement dans la branche "mois actuel" plus bas. Mobile : appelées
  // dans l'ordre d'origine (catégories, entrées reçues, autres dépenses,
  // à venir), aucune vue ajoutée. Bureau web : 2 colonnes — gauche
  // synthèse/astuce/catégories, droite à venir/entrées/autres dépenses.
  // positionAutresDepenses (onLayout) reste juste en bureau web : la
  // rangée 2 colonnes est le premier enfant du ScrollView, donc un y
  // mesuré dans la colonne de droite = y dans le contenu scrollé.
  // Bureau web (2026-11-28) : hero rendu en pleine largeur AU-DESSUS des 2
  // colonnes, pour que "Entrées d'argent" (colonne de droite) s'aligne sur
  // les catégories ; mobile : rendu dans la colonne, comme avant.
  const rendreHeroBudget = () => (
        <>
        <SurvolBureau actif={estBureauWeb}>
        <View
          style={[
            styles.heroCard,
            estBureauWeb && styles.heroCardBureau,
            theme === "sombre"
              ? {
                  backgroundColor: C.carte,
                  borderWidth: 0.5,
                  borderColor: C.carteBorder,
                  borderLeftWidth: 3,
                  borderLeftColor: C.peach,
                }
              : {
                  backgroundColor: "#FFFFFF",
                  borderWidth: 0.5,
                  borderColor: "#E4E6EA",
                  borderLeftWidth: 3,
                  borderLeftColor: C.peach,
                },
          ]}
        >
          <View
            style={[
              styles.sectionTitleAvecInfo,
              styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
            ]}
          >
            <Text
              style={[
                styles.heroLabel,
                {
                  color: theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted,
                  marginBottom: 0,
                },
              ]}
            >
              DÉPENSES ET ARGENT IMMOBILISÉ
            </Text>
            <InfoBulle
              titre="Dépenses et argent immobilisé"
              texte="Inclut tes dépenses réelles ainsi que l'argent mis de côté (épargne et objectifs), qui reste à toi mais n'est plus disponible immédiatement."
              couleur={theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted}
            />
          </View>
          <NombreAnime
            valeur={totalDepensesEtImmobilise}
            style={[
              styles.heroAmount,
              estBureauWeb && styles.heroAmountBureau,
              { color: theme === "sombre" ? "#FFFFFF" : C.texte },
            ]}
          />
          {/* Demandes du 2026-10-10 : seule la carte "Disponible maintenant"
              (une carte "Dépenses actuelles" répétait le grand chiffre), et
              le budget mensuel affiché à DROITE de son montant, sur la même
              ligne (plus de ligne "/ X € budget mensuel" séparée). */}
          <View
            style={[
              styles.cartesMaintenant,
              estBureauWeb && styles.cartesMaintenantBureau,
            ]}
          >
            <View
              style={[
                styles.carteMaintenant,
                {
                  backgroundColor:
                    theme === "sombre" ? "rgba(255,255,255,0.06)" : C.fondSecondaire,
                },
              ]}
            >
              <Text style={[styles.carteMaintenantLabel, { color: C.texteMuted }]}>
                Disponible maintenant
              </Text>
              <View style={styles.carteMaintenantLigne}>
                <Text
                  style={[
                    styles.carteMaintenantMontant,
                    {
                      color:
                        disponibleMaintenant < 0
                          ? C.peachText
                          : theme === "sombre"
                            ? C.accent
                            : "#1D9E75",
                    },
                  ]}
                >
                  {formaterEuros(disponibleMaintenant)}
                </Text>
                <Text
                  style={[
                    styles.carteMaintenantBudget,
                    {
                      color:
                        theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted,
                    },
                  ]}
                  numberOfLines={1}
                >
                  Budget mensuel : {formaterEuros(budgetTotal)}
                </Text>
              </View>
            </View>
          </View>
          {deltaDepensesTotal !== null && (
            <>
              <View style={styles.envDeltaRow}>
                <Ionicons
                  name={deltaDepensesTotal > 0 ? "arrow-up" : "arrow-down"}
                  size={11}
                  color={deltaDepensesTotal <= 0 ? C.accentText : C.peachText}
                />
                <TouchableOpacity
                  activeOpacity={0.6}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={() =>
                    setDeltaDepensesTotalPourcentage((v) => !v)
                  }
                >
                  <Text
                    style={[
                      styles.heroDeltaTexte,
                      { color: deltaDepensesTotal <= 0 ? C.accentText : C.peachText },
                    ]}
                  >
                    {deltaDepensesTotalPourcentage && pctDeltaDepensesTotal !== null
                      ? `${pctDeltaDepensesTotal > 0 ? "+" : ""}${pctDeltaDepensesTotal.toFixed(0)} %`
                      : `${formaterEuros(deltaDepensesTotal, { signe: true })}`}
                    {" vs mois dernier"}
                  </Text>
                </TouchableOpacity>
                <InfoBulle
                  titre="Comparaison au mois dernier"
                  texte="Comparé au total des dépenses et de l'argent immobilisé du mois dernier entier, une fois ce mois-là clos."
                  couleur={theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted}
                />
              </View>
              {historiqueDepensesTotal.length > 0 && (
                <TouchableOpacity
                  style={styles.envHistoriqueBouton}
                  onPress={() => setHistoriqueTotalOuvert((v) => !v)}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.envHistoriqueTexte,
                      { color: theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted },
                    ]}
                  >
                    {historiqueTotalOuvert ? "Masquer l'historique" : "Voir l'historique"}
                  </Text>
                  <Ionicons
                    name={historiqueTotalOuvert ? "chevron-up" : "chevron-down"}
                    size={12}
                    color={theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted}
                  />
                </TouchableOpacity>
              )}
              {historiqueTotalOuvert && historiqueDepensesTotal.length > 0 && (
                <View style={styles.envHistoriqueListe}>
                  {historiqueDepensesTotal.map((h) => (
                    <Text
                      key={`${h.annee}-${h.mois}`}
                      style={[
                        styles.envHistoriqueLigne,
                        { color: theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted },
                      ]}
                    >
                      {MOIS_LABELS[h.mois]} {h.annee} : {formaterEuros(h.montant)}
                    </Text>
                  ))}
                </View>
              )}
            </>
          )}
          {/* Jauge "Dépenses et argent immobilisé" : Dépenses + Argent
              immobilisé UNIQUEMENT — pas de segment Entrée d'argent ici,
              voir le commentaire au-dessus de pctDepenses. */}
          <View style={[styles.progressBg, { backgroundColor: C.separateur, marginTop: 12 }]}>
            <Animated.View
              style={[
                styles.progressFill,
                { width: largeurDepensesAnimee, backgroundColor: C.accent },
              ]}
            />
            {argentImmobiliseOuvert ? (
              <>
                {epargneGenerique > 0 && (
                  <Animated.View
                    style={[
                      styles.progressFillEpargne,
                      {
                        width: largeurEpargneGeneriqueAnimee,
                        left: leftDepensesAnimee,
                        backgroundColor: C.purple,
                      },
                    ]}
                  />
                )}
                {contributionObjectifsTotal > 0 && (
                  <Animated.View
                    style={[
                      styles.progressFillEpargne,
                      {
                        width: largeurObjectifsAnimee,
                        left: leftApresEpargneGeneriqueAnimee,
                        backgroundColor: C.lavande,
                      },
                    ]}
                  />
                )}
              </>
            ) : (
              totalEpargne > 0 && (
                <Animated.View
                  style={[
                    styles.progressFillEpargne,
                    {
                      width: largeurEpargneAnimee,
                      left: leftDepensesAnimee,
                      backgroundColor: C.purple,
                    },
                  ]}
                />
              )
            )}
          </View>
          {/* Légende toujours affichée, même quand un montant est à 0€ — pour
              que la structure de la jauge (quels segments existent) reste
              lisible même un mois sans épargne/objectifs. Ne conditionner
              l'affichage QUE sur argentImmobiliseOuvert (replier/déplier),
              jamais sur une valeur > 0. */}
          <View style={styles.heroLegende}>
            <View style={styles.heroLegendeItem}>
              <View
                style={[
                  styles.heroLegendeDot,
                  { backgroundColor: C.accent },
                ]}
              />
              <Text
                style={[
                  styles.heroLegendeTexte,
                  { color: theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted },
                ]}
              >
                Dépenses {formaterEuros(totalDepenses)}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.heroLegendeItem}
              activeOpacity={0.7}
              onPress={() => setArgentImmobiliseOuvert((v) => !v)}
            >
              <View
                style={[styles.heroLegendeDot, { backgroundColor: C.purple }]}
              />
              <Text
                style={[
                  styles.heroLegendeTexte,
                  { color: theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted },
                ]}
              >
                Argent immobilisé {formaterEuros(totalEpargne)}
              </Text>
              <Ionicons
                name={argentImmobiliseOuvert ? "chevron-up" : "chevron-down"}
                size={11}
                color={theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted}
              />
            </TouchableOpacity>
            {argentImmobiliseOuvert && (
              <View style={styles.heroLegendeItem}>
                <View
                  style={[styles.heroLegendeDot, { backgroundColor: C.purple }]}
                />
                <Text
                  style={[
                    styles.heroLegendeTexte,
                    { color: theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted },
                  ]}
                >
                  Épargne {formaterEuros(epargneGenerique)}
                </Text>
              </View>
            )}
            {argentImmobiliseOuvert && (
              <View style={styles.heroLegendeItem}>
                <View
                  style={[styles.heroLegendeDot, { backgroundColor: C.lavande }]}
                />
                <Text
                  style={[
                    styles.heroLegendeTexte,
                    { color: theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted },
                  ]}
                >
                  Objectifs {formaterEuros(contributionObjectifsAffichee)}
                </Text>
              </View>
            )}
          </View>
        </View>
        </SurvolBureau>
        </>
  );
  // RÈGLE (2026-11-28, demande explicite) : bureau web, vue SOLO —
  // disposition d'Aperçu (cf. plus bas) : Entrées d'argent (reçues ET
  // attendues, mêmes lignes qu'Aperçu via entreesAffichables), Dépenses
  // (grille de catégories existante), Objectifs (actifs). Aucune enveloppe
  // hors de ces sections : la liste "Entrées reçues" n'est plus rendue dans
  // ce mode. Mobile et vue partagée : inchangés.
  const organisationSoloBureau = estBureauWeb && !affichagePartage;
  const rendreSectionEntreesBureau = () => {
    const lignes = [
      ...entreesRecues.map((env) => ({ env, recue: true })),
      ...entreesAVenir.map((env) => ({ env, recue: false })),
    ];
    return (
      <>
        <View
          style={[
            styles.sectionTitleAvecInfo,
            styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
          ]}
        >
          <Text
            style={[
              styles.sectionTitle,
              estBureauWeb && styles.sectionTitleBureau,
              { color: C.texteMuted, marginTop: 0, marginBottom: 0 },
            ]}
          >
            ENTRÉES D&apos;ARGENT
          </Text>
          <InfoBulle
            titre="Entrées d'argent"
            texte="Une catégorie de type Entrée d'argent s'additionne à ton Budget au lieu de s'en soustraire, contrairement à une catégorie de dépense classique."
          />
        </View>
        {lignes.length === 0 ? (
          <Text style={[styles.sousTitre, { color: C.texteMuted, marginBottom: 12 }]}>
            Aucune entrée d&apos;argent ce mois-ci.
          </Text>
        ) : (
          <GrilleCategoriesBureau actif>
            {lignes.map(({ env, recue }) => (
              <SurvolBureau key={env.id} actif>
                {/* Carte "pilule" (2026-11-29) : entrée = montant en vert
                    (reçu) ou prévu, jamais de barre (P082). */}
                <View
                  style={[
                    styles.envCard,
                    styles.envCardBureau,
                    styles.piluleCarteBureau,
                    { backgroundColor: C.carte, borderColor: "transparent" },
                  ]}
                >
                  <PiluleEnveloppe couleur={env.couleur} icone={iconePour(env.id, env.nom)}>
                    <EnTetePilule
                      donnees={{ ...env, depense: recue ? env.depense : 0 }}
                      icone={iconePour(env.id, env.nom)}
                      onModifierIcone={() =>
                        setIconeEnEdition({ id: env.id, nom: env.nom, couleur: env.couleur })
                      }
                    />
                  </PiluleEnveloppe>
                </View>
              </SurvolBureau>
            ))}
          </GrilleCategoriesBureau>
        )}
      </>
    );
  };
  // Bureau web (2026-11-29) : projection d'un objectif révélée au survol
  // (utils/projectionObjectif.ts) — teal en route/atteint, ambre en retard.
  const survolObjectif = (id: string) => {
    const o = objStore.objectifs.find((x) => x.id === id);
    const p = o ? projectionObjectif(o, objStore.historiquesMois, aujourdhui, formaterMontant) : null;
    if (!p) return null;
    return {
      texte: p.texte,
      couleur:
        p.etat === "en-retard" ? "#D47C3A" : p.etat === "inconnu" ? C.texteMuted : "#1D9E75",
    };
  };
  const rendreSectionObjectifsBureau = () => {
    // Objectifs atteints/clôturés masqués (utils/objectifsEnCours.ts).
    const objectifs = objStore.objectifs.filter(estObjectifEnCours);
    if (objectifs.length === 0) return null;
    return (
      <>
        <View
          style={[
            styles.sectionTitleAvecInfo,
            { marginTop: 8 },
            styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
          ]}
        >
          <Text
            style={[
              styles.sectionTitle,
              estBureauWeb && styles.sectionTitleBureau,
              { color: C.texteMuted, marginTop: 0, marginBottom: 0 },
            ]}
          >
            OBJECTIFS
          </Text>
        </View>
        <GrilleCategoriesBureau actif>
          {objectifs.map((o) => {
            const projection = survolObjectif(o.id);
            return (
            <SurvolBureau key={o.id} actif>
              <View
                style={[
                  styles.envCard,
                  styles.envCardBureau,
                  { backgroundColor: o.couleur + "22", borderColor: "transparent" },
                ]}
              >
                <LigneSurvolInline
                  actif
                  texte={projection?.texte ?? null}
                  couleur={projection?.couleur ?? C.texteMuted}
                >
                <View style={styles.envRow}>
                  <Text style={[styles.envNom, { color: C.texte }]} numberOfLines={1}>
                    {o.nom}
                  </Text>
                  <Text style={[styles.envMontant, { color: C.texte }]}>
                    {formaterEuros(o.actuel)} / {formaterEuros(o.cible)}
                  </Text>
                </View>
                <Text style={[styles.envPctBudget, { color: C.texteMuted, marginTop: 0 }]}>
                  {o.cible > 0
                    ? `${Math.round((o.actuel / o.cible) * 100)} % de l'objectif`
                    : "Objectif sans montant cible"}
                </Text>
                </LigneSurvolInline>
              </View>
            </SurvolBureau>
            );
          })}
        </GrilleCategoriesBureau>
      </>
    );
  };
  const rendreColonneCategories = (avecHero: boolean = true) => (
        <>
        {avecHero && rendreHeroBudget()}

        {depenseDominante && depenseDominante.depense > 0 && (
          <View
            style={[
              styles.insightBanner,
              estBureauWeb && styles.insightBannerBureau,
              { backgroundColor: C.carte, borderColor: C.carteBorder },
            ]}
          >
            <Ionicons name="bulb-outline" size={16} color={C.texte} />
            <Text style={[styles.insightTexte, { color: C.texte }]}>
              {depenseDominante.nom} représente ta plus grosse dépense ce
              mois-ci
            </Text>
          </View>
        )}

        <View
          ref={refListeCategories}
          style={[styles.sectionHeader, styleSeparateurSectionBureau(estBureauWeb, C.carteBorder)]}
        >
          <View style={styles.sectionTitreEtTri}>
            <Text
              style={[
                styles.sectionTitle,
                estBureauWeb && styles.sectionTitleBureau,
                { color: C.texteMuted, marginBottom: 0, marginTop: 0 },
              ]}
            >
              TES CATÉGORIES
            </Text>
            <TouchableOpacity
              style={styles.triBouton}
              onPress={cyclerTriCategories}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={
                triCategories === "alpha"
                  ? "Tri alphabétique"
                  : triCategories === "montantAsc"
                    ? "Tri par montant croissant"
                    : "Tri par montant décroissant"
              }
            >
              {/* Une seule flèche (2026-12-13) : l'icône porte le sens du tri
                  montant ("↓ Montant ↓" affichait deux flèches) ; pas
                  d'icône en A → Z, dont la flèche est dans le texte. */}
              {triCategories !== "alpha" && (
                <Ionicons
                  name={triCategories === "montantDesc" ? "arrow-down" : "arrow-up"}
                  size={12}
                  color={C.texteMuted}
                />
              )}
              <Text style={[styles.triTexte, { color: C.texteMuted }]}>
                {triCategories === "alpha" ? "A → Z" : "Montant"}
              </Text>
            </TouchableOpacity>
          </View>
          <CibleTutoriel
            id="ajouter"
            onMesure={mesurerCibleTutoriel}
            cleFocus={cleFocusTutoriel}
          >
          <TouchableOpacity
            // Bureau web : violet = couleur des actions (décision du
            // 2026-11-27, même style que "+ Ajouter" d'Aperçu). Mobile : teal,
            // inchangé.
            style={[
              styles.btnAjouter,
              { backgroundColor: estBureauWeb ? C.purpleLight : C.accentLight },
            ]}
            onPress={() => ouvrirAjout()}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.btnAjouterTexte,
                { color: estBureauWeb ? C.purple : C.accentText },
              ]}
            >
              + Ajouter
            </Text>
          </TouchableOpacity>
          </CibleTutoriel>
        </View>

        {/* Bureau web, vue solo (2026-11-28) : même ordre qu'Aperçu sous
            l'en-tête Catégories — Entrées d'argent, puis Dépenses. */}
        {organisationSoloBureau && (
          <>
            {rendreSectionEntreesBureau()}
            <Text
              style={[
                styles.sectionTitle,
                styles.sectionTitleBureau,
                { color: C.texteMuted, marginTop: 8 },
              ]}
            >
              DÉPENSES
            </Text>
          </>
        )}

        {/* RÈGLE À NE JAMAIS CASSER — CLÔT P016/P035 (AUDIT_V1.md,
            2026-09-18) : `objStore.enveloppes`/`transactions` valent `[]`
            aussi bien pour un compte réellement neuf que pour N'IMPORTE
            QUEL compte le temps que le premier chargement (Promise.all,
            app/(tabs)/_layout.tsx) se résolve après un démarrage à froid —
            sans ce garde, un swipe rapide vers Budget avant cette
            résolution affichait "aucune catégorie" (aucun état vide
            n'existait avant ce correctif) plutôt qu'un indicateur de
            chargement, pour un compte établi qui a pourtant de vraies
            catégories en route. `chargementInitialTermine` (posé une seule
            fois par _layout.tsx après ce premier chargement) distingue les
            deux cas — même source que utils/conseils.ts::genererConseils
            pour le message de bienvenue "compte neuf" (RÈGLE identique,
            cf. EtatStore.chargementInitialTermine, app/store.ts).
            `affichagePartage && !donneesPartenaire` ajouté en revue
            (code-reviewer) : `categoriesFusionneesTriees` (contrairement à
            `enveloppesAffichees`/les totaux, cf. RÈGLE "&& donneesPartenaire"
            plus haut sur ce fichier) retombe sur `[]` tant que
            donneesPartenaire n'a pas fini de charger en vue partagée —
            sans ce garde ici aussi, "Aucune catégorie" s'affichait à tort
            pour un couple qui a pourtant de vraies catégories communes en
            cours de chargement. */}
        {!objStore.chargementInitialTermine ||
        (affichagePartage && !donneesPartenaire) ? (
          <View
            style={[
              styles.videContainer,
              { backgroundColor: C.carte, borderColor: C.carteBorder },
            ]}
          >
            <ActivityIndicator color={C.accent} />
          </View>
        ) : paiementsDuMois.length === 0 &&
          (affichagePartage
            ? categoriesFusionneesTriees.length === 0
            : categoriesAffichesTriees.length === 0) ? (
          <View
            style={[
              styles.videContainer,
              { backgroundColor: C.carte, borderColor: C.carteBorder },
            ]}
          >
            <Text style={[styles.videTexte, { color: C.texteMuted }]}>
              Aucune catégorie pour le moment
            </Text>
          </View>
        ) : (
          <>
          <GrilleCategoriesBureau actif={estBureauWeb}>
            {/* Vue partagée bureau web : aucune carte hors des 3 colonnes. */}
            {!(estBureauWeb && affichagePartage) && paiementsDuMois.map((p) => (
              estBureauWeb ? (
                // Carte "pilule" bureau web (2026-11-29) : dépense fixe
                // réglée = "✓ montant" en vert, sans barre.
                <SurvolBureau key={`paye-${p.id}`} actif>
                  <View
                    style={[
                      styles.envCard,
                      styles.envCardBureau,
                      styles.piluleCarteBureau,
                      { backgroundColor: C.carte, borderColor: "transparent" },
                    ]}
                  >
                    <PiluleEnveloppe
                      couleur={p.couleur}
                      icone={iconePour(p.enveloppeId, p.nom)}
                    >
                      <EnTetePilule
                        donnees={{
                          nom: p.nom,
                          type: "Fixe",
                          depense: p.montant,
                          budget: p.montant,
                          payee: true,
                        }}
                        icone={iconePour(p.enveloppeId, p.nom)}
                      />
                    </PiluleEnveloppe>
                  </View>
                </SurvolBureau>
              ) : (
              <SurvolBureau key={`paye-${p.id}`} actif={estBureauWeb}>
              <View
                key={`paye-${p.id}`}
                style={[
                  styles.envCard,
                  estBureauWeb && styles.envCardBureau,
                  { backgroundColor: p.couleur + "22", borderColor: "transparent" },
                ]}
              >
                <View style={styles.envRow}>
                  <Text style={[styles.envNom, { color: C.texte }]} numberOfLines={1}>
                    {p.nom}
                  </Text>
                  {/* Dépense fixe (2026-11-28) : montant seul, jamais de
                      jauge ni de "X € / X €". */}
                  {/* Liste des fixes réglées : statut "payé" = vert. */}
                  <Text style={[styles.envMontant, { color: C.vertText }]}>
                    {formaterEuros(p.montant)}
                  </Text>
                </View>
              </View>
              </SurvolBureau>
              )
            ))}

            {affichagePartage
              ? // Bureau web : catégories dans les 3 colonnes ci-dessous.
                !estBureauWeb &&
                categoriesFusionneesTriees.map((item) =>
                  renderCarteCategoriePartagee(item),
                )
              : categoriesAffichesTriees.map(renderCarteCategorie)}
          </GrilleCategoriesBureau>
          {/* Bureau web, vue partagée : catégories en 3 colonnes PLEINE
              LARGEUR, rendues sous la rangée à 2 colonnes (cf.
              colonnesPartageBudget plus bas). */}
          </>
        )}

        {/* RÈGLE : décision produit du 2026-09-18 (P052, suppression douce)
            — une catégorie supprimée ce mois-ci disparaît de
            categoriesAffichesTriees ci-dessus (estCategorieActiveCeMois),
            donc invisible sans ce composant dédié. Vue perso uniquement
            (!affichagePartage) : ce sont MES catégories supprimées, un
            concept qui n'a pas de sens fusionné dans la vue Partagé. */}
        {!affichagePartage && (
          <CartesCategoriesSupprimees annee={ANNEE_ACTUELLE} mois={MOIS_ACTUEL} />
        )}
        </>
  );
  const rendreBlocEntreesRecues = () => (
        <>
        {entreesRecues.length > 0 && (
          <>
            <View
              style={[
                styles.sectionTitleAvecInfo,
                // Bureau web : en tête de colonne, aligné sur les catégories.
                { marginTop: estBureauWeb ? 0 : 20 },
                styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
              ]}
            >
              <Text
                style={[
                  styles.sectionTitle,
                  estBureauWeb && styles.sectionTitleBureau,
                  { color: C.texteMuted, marginTop: 0, marginBottom: 0 },
                ]}
              >
                ENTRÉES D&apos;ARGENT REÇUES
              </Text>
              <InfoBulle
                titre="Entrées d'argent"
                texte="Une catégorie de type Entrée d'argent s'additionne à ton Budget au lieu de s'en soustraire, contrairement à une catégorie de dépense classique."
              />
            </View>
            {entreesRecues.map((env) => (
              <SurvolBureau key={env.id} actif={estBureauWeb}>
              <View
                key={env.id}
                style={[
                  styles.envCard,
                  { backgroundColor: env.couleur + "22", borderColor: "transparent" },
                ]}
              >
                <View style={styles.envRow}>
                  <Text style={[styles.envNom, { color: C.texte }]} numberOfLines={1}>
                    {env.nom}
                  </Text>
                  {/* P082 : montant réellement reçu (`depense`), en montant
                      simple — jamais "+prévu € / prévu €" avec une jauge. */}
                  <Text style={[styles.envMontant, { color: C.vertText }]}>
                    +{formaterEuros(env.depense)}
                  </Text>
                </View>
              </View>
              </SurvolBureau>
            ))}
          </>
        )}
        </>
  );
  const rendreBlocAutresDepenses = () => (
        <>
        {autresDepensesPayees.length > 0 && (
          <View
            onLayout={(evt) => {
              positionAutresDepenses.current = evt.nativeEvent.layout.y;
            }}
          >
            <Text
              style={[
                styles.sectionTitle,
                estBureauWeb && styles.sectionTitleBureau,
                { color: C.texteMuted, marginTop: 8 },
                styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
              ]}
            >
              AUTRES DÉPENSES
            </Text>
            <SurvolBureau actif={estBureauWeb}>
            <View
              style={[
                styles.envCard,
                { backgroundColor: C.fondSecondaire, borderColor: "transparent" },
              ]}
            >
              {autresDepensesPayees.map((e) => (
                <View key={e.id} style={styles.txLigne}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[styles.txNom, { color: C.texte }]}
                      numberOfLines={1}
                    >
                      {e.nom}
                    </Text>
                    <Text style={[styles.txDate, { color: C.texteMuted }]}>
                      {formaterDateCourte(e.date)}
                    </Text>
                  </View>
                  <Text style={[styles.txMontant, { color: C.texte }]}>
                    - {formaterEuros(e.montant ?? 0)}
                  </Text>
                </View>
              ))}
            </View>
            </SurvolBureau>
          </View>
        )}
        </>
  );
  const rendreBlocAVenir = () => (
        <>
        <Text
          style={[
            styles.sectionTitle,
            estBureauWeb && styles.sectionTitleBureau,
            { color: C.texteMuted, marginTop: 8 },
            styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
          ]}
        >
          À VENIR CE MOIS-CI
        </Text>

        {lignesAVenir.length === 0 ? (
          <View
            style={[
              styles.videContainer,
              { backgroundColor: C.carte, borderColor: C.carteBorder },
            ]}
          >
            <Text style={[styles.videTexte, { color: C.texteMuted }]}>
              Rien à venir pour le moment
            </Text>
          </View>
        ) : (
          lignesAVenir.map((ligne) => {
            const pctBudget =
              budgetTotal > 0
                ? Math.round((ligne.montant / budgetTotal) * 100)
                : 0;
            const estLourd = !ligne.estEntree && pctBudget >= 30;
            const dateAffichee = parseDateFixeLocale(
              ligne.date,
            ).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
            const contenu = (
              <>
                <View
                  style={[
                    styles.fixeBarre,
                    { backgroundColor: ligne.couleur },
                  ]}
                />
                <View style={styles.fixeContent}>
                  <View style={styles.fixeRow}>
                    <Text
                      style={[styles.fixeNom, { color: C.texte }]}
                      numberOfLines={1}
                    >
                      {ligne.nom}
                    </Text>
                    <Text
                      style={[styles.fixeMontant, { color: C.texte }]}
                    >
                      {ligne.estEntree ? "+" : ""}
                      {formaterEuros(ligne.montant)}
                    </Text>
                  </View>
                  <View style={styles.fixeRowBottom}>
                    <Text style={[styles.fixeMeta, { color: C.texteMuted }]}>
                      {dateAffichee}
                      {ligne.recurrenceLabel ? ` · ${ligne.recurrenceLabel}` : ""}
                    </Text>
                    <View
                      style={[
                        styles.statutBadge,
                        {
                          backgroundColor: ligne.estEntree
                            ? C.vertLight
                            : C.bleuGrisLight,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statutTexte,
                          { color: ligne.estEntree ? C.vertText : C.bleuGris },
                        ]}
                      >
                        {ligne.estEntree ? "À recevoir" : "À venir"}
                      </Text>
                    </View>
                  </View>
                  {estLourd && (
                    <View style={styles.alertePoidsRow}>
                      <Ionicons name="warning-outline" size={12} color={C.peach} />
                      <Text style={[styles.alertePoids, { color: C.peach }]}>
                        {pctBudget}% du budget total
                      </Text>
                    </View>
                  )}
                </View>
              </>
            );

            if (ligne.source === "evenement") {
              return (
                <SurvolBureau key={ligne.id} actif={estBureauWeb}>
                <TouchableOpacity
                  key={ligne.id}
                  style={[
                    styles.fixeCard,
                    { backgroundColor: ligne.couleur + "22" },
                  ]}
                  activeOpacity={0.7}
                  onPress={() =>
                    setGestionEvenement({
                      id: ligne.id,
                      nom: ligne.nom,
                      date: ligne.date,
                      categorie: ligne.categorie,
                    })
                  }
                >
                  {contenu}
                </TouchableOpacity>
                </SurvolBureau>
              );
            }

            // RÈGLE À NE JAMAIS CASSER — CARTE "ENTRÉE À VENIR" CLIQUABLE
            // (ajouté le 2026-09-27, demande explicite) : scope volontairement
            // limité à `ligne.estEntree` — les catégories "Fixe" à venir
            // (enveloppesAVenir) restent en lecture seule ci-dessous, jamais
            // demandé, jamais touché ici. Ouvre la SEULE modale de
            // modification de catégorie qui existe dans l'app (celle
            // d'Aperçu, `ouvrirEditionEnveloppe`/`modalEnveloppeVisible`,
            // app/(tabs)/index.tsx) — jamais dupliquée ici — via un deep
            // link `params.ouvrirCategorie` consommé par un useFocusEffect
            // côté Aperçu, même mécanique que `params.ouvrirAjout` déjà
            // utilisée pour naviguer vers ce même onglet.
            if (ligne.source === "envelope" && ligne.estEntree) {
              return (
                <SurvolBureau key={ligne.id} actif={estBureauWeb}>
                <TouchableOpacity
                  key={ligne.id}
                  style={[
                    styles.fixeCard,
                    { backgroundColor: ligne.couleur + "22" },
                  ]}
                  activeOpacity={0.7}
                  onPress={() =>
                    router.push({
                      pathname: "/(tabs)",
                      params: { ouvrirCategorie: ligne.id },
                    })
                  }
                >
                  {contenu}
                </TouchableOpacity>
                </SurvolBureau>
              );
            }

            return (
              <SurvolBureau key={ligne.id} actif={estBureauWeb}>
              <View
                key={ligne.id}
                style={[
                  styles.fixeCard,
                  { backgroundColor: ligne.couleur + "22" },
                ]}
              >
                {contenu}
              </View>
              </SurvolBureau>
            );
          })
        )}
        </>
  );

  // Évaluée UNE seule fois (et seulement pour le mois actuel, comme avant
  // la réorganisation) puis placée dans l'une OU l'autre disposition : un
  // second appel dupliquerait l'avertissement react-hooks/refs déjà connu
  // de renderCarteCategorie (getAnimFlash lit une ref).
  const colonneCategories = moisAffiche.estActuel
    ? rendreColonneCategories(!estBureauWeb)
    : null;

  // Bureau web, vue partagée (révision du 2026-11-28) : Commun | Moi |
  // Partenaire sur TOUTE la largeur du contenu (3 colonnes, gap 12), avec
  // en-têtes Moi | Partenaire | Commun comme Aperçu — cf.
  // components/ColonnesPartageBureau.tsx. Mêmes cartes
  // (renderCarteCategoriePartagee), même liste triée, même regroupement.
  // Même sélection qu'Aperçu (catégories actives ce mois-ci, tri choisi par
  // l'utilisateur) — cf. enveloppesTriees dans app/(tabs)/index.tsx.
  const categoriesPartageColonnes = [...categoriesFusionnees]
    .filter((e) => estCategorieActiveCeMois(e, ANNEE_ACTUELLE, MOIS_ACTUEL))
    .sort((a, b) => {
      if (triCategories === "alpha") return a.nom.localeCompare(b.nom, "fr");
      return triCategories === "montantAsc"
        ? a.depense - b.depense
        : b.depense - a.depense;
    });
  const colonnesPartageBudget =
    estBureauWeb && affichagePartage && donneesPartenaire ? (
      <ColonnesPartageBureau
        elements={categoriesPartageColonnes}
        rendreCarte={(item) => renderCarteCategoriePartagee(item, true)}
        objectifsMoi={objStore.objectifs.filter(estObjectifEnCours)}
        survolObjectif={survolObjectif}
        prenomPartenaire={membrePartenaire?.prenom || "Partenaire"}
        couleurMoi={couleurMoi}
        couleurPartenaire={couleurPartenaire}
      />
    ) : null;

  return (
    <View
      style={[
        styles.container,
        estBureauWeb && styles.containerBureau,
        { backgroundColor: C.fondPage },
      ]}
    >
      {/* En-tête déjà hors ScrollView (mois + switcher fixes) : seul le
          liseré permanent du mode Partagé est ajouté, cf. RÈGLE dans
          app/BandeauContexteFixe.tsx. */}
      <BandeauContexteFixe visible={false} />
      {/* Bureau web : header + contenu plafonnés à 1200px et centrés ;
          mobile : simple fragment (cf. components/ConteneurLargeurBureau). */}
      <ConteneurLargeurBureau actif={estBureauWeb} etirer>
      {/* Bureau web : tailles exactes (en-tête compact), cf. EchelleBureauContext. */}
      <TaillesExactes>
      <View
        style={[
          styles.header,
          estBureauWeb && [styles.headerBureau, { borderBottomColor: C.carteBorder }],
          { backgroundColor: C.fondPage },
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View>
          <Text
            style={[
              styles.titre,
              estBureauWeb && styles.titreBureau,
              { color: C.texte },
            ]}
          >
            Budget
          </Text>
          <CibleTutoriel
            id="mois"
            onMesure={mesurerCibleTutoriel}
            cleFocus={cleFocusTutoriel}
          >
          <View style={styles.selecteurMoisRow}>
            <TouchableOpacity
              onPress={() => allerAuMois(indexMois - 1)}
              disabled={indexMois === 0}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Mois précédent"
            >
              <Ionicons
                name="chevron-back"
                size={16}
                color={indexMois === 0 ? C.separateur : C.texteMuted}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setModalMoisVisible(true)}
              activeOpacity={0.7}
            >
              <Text style={[styles.sousTitre, { color: C.texteMuted }]}>
                {MOIS_LABELS[moisAffiche.mois]} {moisAffiche.annee} ▾
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => allerAuMois(indexMois + 1)}
              disabled={indexMois === moisDisponibles.length - 1}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Mois suivant"
            >
              <Ionicons
                name="chevron-forward"
                size={16}
                color={
                  indexMois === moisDisponibles.length - 1
                    ? C.separateur
                    : C.texteMuted
                }
              />
            </TouchableOpacity>
          </View>
          </CibleTutoriel>
        </View>
        {/* Bureau web : switcher + roue crantée des catégories partagées
            (garde vue partagée dans BoutonReglagesBureau). Mobile : switcher
            seul, sans conteneur — en-tête strictement inchangé. */}
        {estBureauWeb ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <SwitcherEspacePartage />
            <BoutonReglagesBureau />
          </View>
        ) : (
          <SwitcherEspacePartage />
        )}
        </View>
        {/* Bureau web : bascule clair/sombre, à droite (2026-11-29). */}
        {estBureauWeb && <BoutonThemeBureau />}
      </View>
      </TaillesExactes>


      {!moisAffiche.estActuel ? (
        <ScrollView showsVerticalScrollIndicator={false}>
          <VueMoisArchive
            mois={moisAffiche.mois}
            annee={moisAffiche.annee}
            onAjouterDepense={() =>
              ouvrirAjoutMoisPasse(moisAffiche.mois, moisAffiche.annee)
            }
            onModifierDepense={(ligne, enveloppeId) =>
              ouvrirEditionTransaction({ ...ligne, source: "transaction" }, enveloppeId)
            }
            onSupprimerDepense={(ligne) =>
              confirmerSuppressionTransaction(ligne.nom, ligne.montant, ligne.id)
            }
          />
        </ScrollView>
      ) : (
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        onScroll={gererScrollTutoriel}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={rafraichissementEnCours}
            onRefresh={gererRafraichissement}
            tintColor={C.accent}
          />
        }
      >
        {estBureauWeb ? (
          <>
          {/* Bandeau KPI (résumé, mois actuel uniquement — cette branche
              n'existe que pour lui) — les blocs détaillés restent dessous,
              cf. RÈGLE dans components/BandeauKpiBureau.tsx. Mêmes
              variables que le hero (totalDepenses, disponibleMaintenant,
              totalEpargne = argent immobilisé du mois). */}
          <BandeauKpiBureau
            tuiles={[
              {
                cle: "depense",
                libelle: "Dépensé",
                accent: ACCENTS_KPI.rouge,
                icone: "ArrowDownCircle",
                onPress: () => defilerVers(refListeCategories),
                libelleAccessible: "Dépensé — aller à la liste des catégories",
                infobulle: infobulleDepenseBureau,
                valeur: `${formaterEuros(totalDepenses)}`,
                detail: `sur ${formaterEuros(budgetTotal)} de budget`,
              },
              {
                cle: "disponible",
                libelle: "Disponible",
                valeur: `${formaterEuros(disponibleMaintenant)}`,
                // Teal ; rouge si négatif.
                accent:
                  disponibleMaintenant < 0 ? ACCENTS_KPI.rouge : ACCENTS_KPI.teal,
                icone: "Wallet",
                onPress: montrerCategoriesAvecRestant,
                infobulleCalcul: infobulleCalculDisponible,
                libelleAccessible: "Disponible — montrer les catégories avec du budget restant",
                detail: "Disponible maintenant",
              },
              {
                cle: "epargne",
                libelle: "Épargné ce mois",
                accent: ACCENTS_KPI.violet,
                icone: "PiggyBank",
                valeur: `${formaterEuros(totalEpargne)}`,
                detail: "Épargne et objectifs",
                infobulle: infobulleEpargneBureau,
              },
            ]}
          />
          {rendreHeroBudget()}
          {colonnesPartageBudget ? (
            // RÈGLE (2026-11-28, demande explicite) : vue partagée bureau
            // web = MÊME structure qu'Aperçu — en-tête Catégories (tri,
            // ajout), puis Moi | Partenaire | Commun (entrées → dépenses →
            // objectifs) sur toute la largeur : aucune enveloppe hors d'un
            // groupe (plus de liste "Entrées reçues" en doublon, plus de
            // carte "payée" isolée). "À venir" et "Autres dépenses" restent
            // dessous, côte à côte : ce sont des échéanciers, pas des
            // groupes d'enveloppes.
            <>
              {colonneCategories}
              {colonnesPartageBudget}
              <LigneBureau actif>
                <CelluleBureau actif>{rendreBlocAVenir()}</CelluleBureau>
                <CelluleBureau actif>{rendreBlocAutresDepenses()}</CelluleBureau>
              </LigneBureau>
            </>
          ) : organisationSoloBureau ? (
            // RÈGLE (révision du 2026-11-28, demande explicite) : vue solo
            // bureau web = MÊME disposition qu'Aperçu — pleine largeur,
            // en-tête Catégories puis Entrées d'argent puis Dépenses en
            // grilles de 2 cartes par ligne (même style de carte), plus de
            // découpage en 3 colonnes. "À venir ce mois-ci" juste AVANT la
            // grille des enveloppes ; Objectifs puis "Autres dépenses"
            // ensuite.
            <>
              {rendreBlocAVenir()}
              {colonneCategories}
              {rendreSectionObjectifsBureau()}
              {rendreBlocAutresDepenses()}
            </>
          ) : (
          <View style={styles.bureauDeuxColonnes}>
            <View style={styles.bureauColonneGauche}>
              {colonneCategories}
            </View>
            <View style={styles.bureauColonneDroite}>
              {rendreBlocEntreesRecues()}
              {rendreBlocAVenir()}
              {rendreBlocAutresDepenses()}
            </View>
          </View>
          )}
          </>
        ) : (
          <>
            {colonneCategories}
            {rendreBlocEntreesRecues()}
            {rendreBlocAutresDepenses()}
            {rendreBlocAVenir()}
          </>
        )}

        <View style={{ height: 30 }} />
      </ScrollView>
      )}
      </ConteneurLargeurBureau>

      {/* Choix manuel d'icône : pilule bureau web ET, depuis le
          2026-12-04, appui long sur la carte mobile (sur le ruban depuis
          le 2026-12-13) — jamais
          gardé par estBureauWeb, sinon l'appui long mobile ne
          s'ouvrirait pas. Stockage local uniquement (AsyncStorage). */}
      <ModaleChoixIcone
        visible={iconeEnEdition !== null}
        couleur={iconeEnEdition?.couleur ?? C.accent}
        nom={iconeEnEdition?.nom ?? ""}
        onFermer={() => setIconeEnEdition(null)}
        onChoisir={(icone) => {
          if (iconeEnEdition) choisirIcone(iconeEnEdition.id, icone);
          setIconeEnEdition(null);
        }}
      />

      {Platform.OS === "ios" && (
        <InputAccessoryView nativeID={ACCESSORY_ID}>
          <View
            style={[styles.accessoryBar, { backgroundColor: C.fondSecondaire }]}
          >
            <TouchableOpacity onPress={() => Keyboard.dismiss()}>
              <Text style={[styles.accessoryTexte, { color: C.accent }]}>
                Terminé
              </Text>
            </TouchableOpacity>
          </View>
        </InputAccessoryView>
      )}

      <Modal
        visible={modalAjoutVisible}
        animationType={reduireAnimations ? "none" : "slide"}
        transparent
        // RÈGLE À NE JAMAIS CASSER — DÉCISION PRODUIT DU 2026-09-18 (clôt
        // P036, AUDIT_V1.md §2.2) : "tap en dehors = sauvegarde, l'annulation
        // explicite se fait uniquement via le bouton Annuler, appliqué de
        // façon cohérente sur toutes les modales" — le retour matériel
        // Android (onRequestClose) fermait jusqu'ici sans jamais tenter
        // d'enregistrer, contrairement au tap en dehors juste en dessous
        // (même incohérence déjà documentée par P036). Réutilise la MÊME
        // fonction que le tap en dehors, pas une copie : les deux gestes de
        // fermeture "non explicites" doivent rester strictement identiques.
        onRequestClose={fermerModalAjoutAvecSauvegarde}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <TouchableOpacity
            style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
              estBureauWeb && styles.modalOverlayTouchBureau,
            ]}
            activeOpacity={1}
            onPress={fermerModalAjoutAvecSauvegarde}
          >
            <TouchableOpacity
              style={[
                styles.modalCard,
                { backgroundColor: C.carte },
                styleModaleTablette(estTablette),
                estBureauWeb && styles.modalCardBureau,
              ]}
              activeOpacity={1}
              onPress={() => {}}
            >
              <Text style={[styles.modalTitre, { color: C.texte }]}>
                {transactionEnEdition ? "Modifier la dépense" : "Nouvelle dépense"}
                {snapshotFormulaire
                  ? ` — ${MOIS_LABELS[snapshotFormulaire.mois]} ${snapshotFormulaire.annee}`
                  : ""}
              </Text>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  Nom de la dépense
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: C.fondSecondaire, color: C.texte },
                  ]}
                  placeholder="Ex : Carrefour, Cinéma..."
                  placeholderTextColor={C.texteMuted}
                  value={nomTx}
                  onChangeText={setNomTx}
                  returnKeyType="done"
                />

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  Montant
                </Text>
                <View style={styles.modalInputRow}>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        backgroundColor: C.fondSecondaire,
                        color: C.texte,
                      },
                    ]}
                    placeholder="0"
                    placeholderTextColor={C.texteMuted}
                    keyboardType="decimal-pad"
                    value={montantTx}
                    onChangeText={(text) => setMontantTx(sanitizeMontantInput(text))}
                    returnKeyType="done"
                    inputAccessoryViewID={ACCESSORY_ID}
                  />
                  <Text style={[styles.modalEuro, { color: C.texteMuted }]}>
                    €
                  </Text>
                </View>

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  Catégorie
                </Text>
                <View style={styles.envChoixGrid}>
                  {enveloppesChoixTx.map((env) => (
                    <TouchableOpacity
                      key={env.id}
                      style={[
                        styles.envChoixChip,
                        { backgroundColor: C.fondSecondaire },
                        enveloppeTx === env.id && {
                          backgroundColor: env.couleur,
                        },
                      ]}
                      onPress={() => setEnveloppeTx(env.id)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.envChoixTexte,
                          { color: C.texteMuted },
                          enveloppeTx === env.id && { color: "#FFFFFF" },
                        ]}
                      >
                        {env.nom}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  {!creationCategorieOuverte && !snapshotFormulaire && (
                    <TouchableOpacity
                      style={[
                        styles.envChoixChip,
                        styles.envChoixChipNouvelle,
                        { borderColor: C.purple },
                      ]}
                      onPress={() => setCreationCategorieOuverte(true)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="add" size={14} color={C.purple} />
                      <Text style={[styles.envChoixTexte, { color: C.purple }]}>
                        Créer une nouvelle catégorie
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {creationCategorieOuverte && (
                  <View style={styles.modalInputRow}>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: C.fondSecondaire,
                          color: C.texte,
                        },
                      ]}
                      placeholder="Nom de la nouvelle catégorie"
                      placeholderTextColor={C.texteMuted}
                      value={nomNouvelleCategorie}
                      onChangeText={setNomNouvelleCategorie}
                      returnKeyType="done"
                      autoFocus
                      onSubmitEditing={creerNouvelleCategorieInline}
                    />
                    <TouchableOpacity
                      style={[
                        styles.btnCategorieAction,
                        {
                          backgroundColor: C.purple,
                          opacity:
                            nomNouvelleCategorie.trim() && !creationCategorieEnCours
                              ? 1
                              : 0.5,
                        },
                      ]}
                      onPress={creerNouvelleCategorieInline}
                      activeOpacity={0.7}
                      disabled={
                        !nomNouvelleCategorie.trim() || creationCategorieEnCours
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Valider la nouvelle catégorie"
                    >
                      {creationCategorieEnCours ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.btnCategorieAction,
                        { backgroundColor: C.fondSecondaire },
                      ]}
                      onPress={() => {
                        setCreationCategorieOuverte(false);
                        setNomNouvelleCategorie("");
                      }}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel="Annuler la nouvelle catégorie"
                    >
                      <Ionicons name="close" size={20} color={C.texteMuted} />
                    </TouchableOpacity>
                  </View>
                )}

                {enveloppeTx &&
                  objStore.modelesDepenses.some(
                    (m) => m.enveloppeId === enveloppeTx,
                  ) && (
                    <>
                      <Text
                        style={[styles.modalLabel, { color: C.texteMuted }]}
                      >
                        Raccourcis
                      </Text>
                      <View style={styles.envChoixGrid}>
                        {objStore.modelesDepenses
                          .filter((m) => m.enveloppeId === enveloppeTx)
                          .map((m) => (
                            <TouchableOpacity
                              key={m.id}
                              style={[
                                styles.modeleChip,
                                { backgroundColor: C.fondSecondaire },
                              ]}
                              onPress={() => {
                                setNomTx(m.nom);
                                setMontantTx(
                                  m.montant !== null ? String(m.montant) : "",
                                );
                              }}
                              activeOpacity={0.7}
                            >
                              <Text
                                style={[
                                  styles.modeleChipTexte,
                                  { color: C.texte },
                                ]}
                              >
                                {m.nom}
                                {m.montant !== null ? ` ${formaterEuros(m.montant)}` : ""}
                              </Text>
                            </TouchableOpacity>
                          ))}
                      </View>
                    </>
                  )}

                {/* RÈGLE : décision "correction certaine" (P037, AUDIT_V1.md) —
                    tapoter ce bouton formulaire incomplet ne produisait
                    jusqu'ici aucun retour visuel (validerAjout no-op
                    silencieux, cf. son garde `if (!nomTx || !montantTx ||
                    !enveloppeTx...)`). Désactivé + assombri tant que le
                    formulaire est incomplet, même geste que le bouton
                    "Continuer" de l'onboarding (`disabled={!formulaireValide}`,
                    inscription.tsx). */}
                <BoutonPrincipal
                  style={[
                    styles.btnValider,
                    {
                      backgroundColor: C.hero,
                      opacity:
                        ajoutTransactionEnCours ||
                        !nomTx ||
                        !montantTx ||
                        !enveloppeTx
                          ? 0.6
                          : 1,
                    },
                  ]}
                  onPress={validerAjout}
                  disabled={
                    ajoutTransactionEnCours || !nomTx || !montantTx || !enveloppeTx
                  }
                >
                  {ajoutTransactionEnCours ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.btnValiderTexte}>
                      {transactionEnEdition
                        ? "Enregistrer les modifications"
                        : "Ajouter la dépense"}
                    </Text>
                  )}
                </BoutonPrincipal>
                <TouchableOpacity
                  style={styles.btnAnnuler}
                  onPress={() => {
                    setModalAjoutVisible(false);
                    setTransactionEnEdition(null);
                    setDateTransactionEnEdition(null);
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}
                  >
                    Annuler
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={gestionEvenement !== null}
        transparent
        animationType={reduireAnimations ? "none" : "fade"}
        onRequestClose={() => setGestionEvenement(null)}
      >
        <TouchableOpacity
          style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
              estBureauWeb && styles.modalOverlayTouchBureau,
            ]}
          activeOpacity={1}
          onPress={() => setGestionEvenement(null)}
        >
          <TouchableOpacity
            style={[
              styles.modalCard,
              { backgroundColor: C.carte, paddingBottom: 26 },
              styleModaleTablette(estTablette),
              estBureauWeb && styles.modalCardBureau,
            ]}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitre, { color: C.texte }]}>
              {gestionEvenement?.nom}
            </Text>
            <Text
              style={[
                styles.modalLabel,
                { color: C.texteMuted, marginBottom: 20 },
              ]}
            >
              {gestionEvenement &&
                `Créé dans Planning pour le ${formaterDateLongue(gestionEvenement.date)}` +
                  (gestionEvenement.categorie
                    ? `, lié à ${gestionEvenement.categorie}.`
                    : ".")}
            </Text>
            <BoutonPrincipal
              style={[styles.btnValider, { backgroundColor: C.hero }]}
              onPress={() => {
                if (gestionEvenement) {
                  router.push({
                    pathname: "/planning",
                    params: { editEventId: gestionEvenement.id },
                  });
                }
                setGestionEvenement(null);
              }}
            >
              <Text style={styles.btnValiderTexte}>Modifier</Text>
            </BoutonPrincipal>
            <BoutonPrincipal
              style={[styles.btnValider, { backgroundColor: "#E24B4A" }]}
              // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug
              // P050) : suppression d'événement sans confirmation, même
              // famille que P041/P042 — violation de la règle CLAUDE.md sur
              // les suppressions visibles (catégorie, transaction,
              // objectif, événement).
              onPress={() => {
                if (!gestionEvenement) {
                  setGestionEvenement(null);
                  return;
                }
                // Compte invité en lecture seule (revue sécurité du 2026-10-10).
                if (bloquerSiInvite(isGuest, router)) return;
                const cible = gestionEvenement;
                Alert.alert(
                  "Supprimer cet événement ?",
                  "Cette action est définitive.",
                  [
                    { text: "Annuler", style: "cancel" },
                    {
                      text: "Supprimer",
                      style: "destructive",
                      onPress: () => {
                        objStore.supprimerEvenement(cible.id);
                        setGestionEvenement(null);
                      },
                    },
                  ],
                );
              }}
            >
              <Text style={styles.btnValiderTexte}>Supprimer</Text>
            </BoutonPrincipal>
            <TouchableOpacity
              style={styles.btnAnnuler}
              onPress={() => setGestionEvenement(null)}
              activeOpacity={0.7}
            >
              <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                Annuler
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={modalMoisVisible}
        transparent
        animationType={reduireAnimations ? "none" : "slide"}
        onRequestClose={() => setModalMoisVisible(false)}
      >
        <TouchableOpacity
          style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
              estBureauWeb && styles.modalOverlayTouchBureau,
            ]}
          activeOpacity={1}
          onPress={() => setModalMoisVisible(false)}
        >
          <TouchableOpacity
            style={[
                styles.modalCard,
                { backgroundColor: C.carte },
                styleModaleTablette(estTablette),
                estBureauWeb && styles.modalCardBureau,
              ]}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitre, { color: C.texte }]}>
              Choisir un mois
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {[...moisDisponibles]
                .reverse()
                .map((m) => {
                  const selectionne =
                    m.mois === moisAffiche.mois && m.annee === moisAffiche.annee;
                  return (
                    <TouchableOpacity
                      key={`${m.annee}-${m.mois}`}
                      style={[
                        styles.moisOption,
                        { borderBottomColor: C.separateur },
                      ]}
                      onPress={() => {
                        setMoisSelectionne({ mois: m.mois, annee: m.annee });
                        setModalMoisVisible(false);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.moisOptionTexte, { color: C.texte }]}>
                        {MOIS_LABELS[m.mois]} {m.annee}
                        {m.estActuel ? " (en cours)" : ""}
                      </Text>
                      {selectionne && (
                        <Ionicons name="checkmark" size={18} color={C.purple} />
                      )}
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>
            <TouchableOpacity
              style={styles.btnAnnuler}
              onPress={() => setModalMoisVisible(false)}
              activeOpacity={0.7}
            >
              <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                Fermer
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <TutorielOverlay
        actif={!tutorielBudgetVu}
        etapes={ETAPES_BUDGET}
        positions={posCiblesTutoriel}
        onTerminer={() => {
          marquerTutorielVu("budget");
          router.push("/(tabs)/planning");
        }}
        // Croix = "non merci" : tous les tutoriels marqués vus (cf. RÈGLE
        // sur toutMarquerVu, TutorielContext.tsx).
        onFermer={toutMarquerTutorielsVus}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20 },
  // Bureau web uniquement : marges plus larges, pas de barre de statut à
  // dégager (marginTop 60 mobile).
  containerBureau: { paddingHorizontal: 32 },
  // Bureau web (2026-11-28, direction "web") : en-tête compact (≤ 56px),
  // séparé du contenu par une bordure (couleur posée au site d'appel).
  headerBureau: {
    marginTop: 8,
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    alignItems: "center",
  },
  // Bureau web : titre d'en-tête 16px / 600 (tailles exactes).
  titreBureau: { fontSize: 16, fontWeight: "600", letterSpacing: 0 },
  sousTitreBureau: { fontSize: 12.5, marginTop: 0 },
  // Bureau web uniquement (cf. RÈGLE "BLOCS DE BUDGET RÉORGANISÉS").
  bureauDeuxColonnes: {
    flexDirection: "row",
    alignItems: "flex-start",
    // Densité bureau (2026-11-28) : 24 → 12.
    gap: 12,
  },
  bureauColonneGauche: { flex: 2, minWidth: 0 },
  bureauColonneDroite: { flex: 1, minWidth: 260 },
  // Bureau web uniquement (cf. GrilleCategoriesBureau).
  grilleCategoriesBureau: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  // 49 % (2026-11-28, densité) : ~12px entre les 2 colonnes de la grille.
  envCardBureau: { width: "49%" },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginTop: 60,
    marginBottom: 16,
  },
  titre: { fontSize: 23, fontWeight: "700", letterSpacing: 1 },
  sousTitre: { fontSize: 14, marginTop: 2 },
  selecteurMoisRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  heroCard: { borderRadius: 22, padding: 24, marginBottom: 16 },
  heroLabel: {
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 8,
    fontWeight: "600",
  },
  heroAmount: { fontSize: 50, fontWeight: "700", marginBottom: 4 },
  // Bureau web (2026-11-28) : hero compact sous le bandeau KPI, plus
  // l'élément dominant (24 → ~17px via la courbe typographique bureau).
  heroCardBureau: { borderRadius: 16, marginBottom: 12 },
  heroAmountBureau: { fontSize: 24, marginBottom: 2 },
  cartesMaintenantBureau: { marginTop: 8, marginBottom: 8 },
  cartesMaintenant: { flexDirection: "row", gap: 10, marginTop: 12, marginBottom: 16 },
  carteMaintenant: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  carteMaintenantLabel: { fontSize: 12, marginBottom: 2 },
  carteMaintenantMontant: { fontSize: 17, fontWeight: "700" },
  carteMaintenantLigne: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  carteMaintenantBudget: { fontSize: 13, flexShrink: 1, textAlign: "right" },
  progressBg: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    position: "relative",
  },
  progressFill: { height: "100%", borderRadius: 3, position: "absolute", left: 0 },
  progressFillEpargne: { height: "100%", borderRadius: 3, position: "absolute" },
  heroLegende: {
    flexDirection: "row",
    gap: 16,
    marginTop: 12,
    flexWrap: "wrap",
  },
  heroLegendeItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  heroLegendeDot: { width: 7, height: 7, borderRadius: 4 },
  heroLegendeTexte: { fontSize: 14 },
  insightBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 13,
    padding: 14,
    marginBottom: 16,
    borderWidth: 0.5,
  },
  insightTexte: { flex: 1, fontSize: 13, lineHeight: 19 },
  // Bureau web : espacement entre cartes à 12 (densité, 2026-11-28).
  insightBannerBureau: { padding: 12, marginBottom: 12 },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    marginBottom: 12,
    marginTop: 4,
  },
  // Bureau web (2026-11-28) : titres de section 12.5px, 600, majuscules,
  // espacement 0.05em (déjà en majuscules dans le JSX).
  sectionTitleBureau: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0.6 },
  sectionTitreEtTri: { flexDirection: "row", alignItems: "center", gap: 10 },
  triBouton: { flexDirection: "row", alignItems: "center", gap: 3 },
  triTexte: { fontSize: 11, fontWeight: "600" },
  btnAjouter: { borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7 },
  sectionTitleAvecInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 12,
  },
  btnAjouterTexte: { fontSize: 12, fontWeight: "700" },
  envCard: { borderRadius: 16, padding: 18, marginBottom: 10, borderWidth: 2 },
  // Carte "pilule" (bloc coloré pleine hauteur à gauche, coins arrondis
  // rognés) — bureau web 2026-11-29, mobile depuis le 2026-12-13, cf.
  // components/PiluleEnveloppe.tsx.
  piluleCarteBureau: { padding: 0, borderRadius: 12, overflow: "hidden" },
  envRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 11,
  },
  envNom: { fontSize: 16, fontWeight: "700", flexShrink: 1 },
  envNomRow: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, marginRight: 8 },
  envRowRight: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 },
  envMontant: { fontSize: 14, fontWeight: "700", flexShrink: 0 },
  chevron: { fontSize: 14, fontWeight: "700" },
  badgePartageMini: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  badgePartageMiniTexte: { fontSize: 9, fontWeight: "700", color: "#FFFFFF" },
  envPctBudget: { fontSize: 12, fontWeight: "600", marginTop: 6 },
  // Bureau web, colonnes de la vue partagée : bascule personnel/commun en
  // icône seule (étiquette retirée).
  basculePartageIcone: { paddingHorizontal: 4, paddingVertical: 2 },
  contributionLegendeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  contributionLegendeTexte: { fontSize: 10, fontWeight: "700" },
  envBarBg: { height: 6, borderRadius: 3, overflow: "hidden" },
  envBarFill: { height: "100%", borderRadius: 3 },
  envDeltaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 8,
  },
  envDeltaTexte: { fontSize: 11, fontWeight: "500", flexShrink: 1 },
  // Dédié au delta de la carte hero "Dépenses et argent immobilisé" — même
  // taille/graisse que heroDeltaTexte sur Aperçu (envDeltaTexte, réutilisé
  // pour les deltas par catégorie plus bas dans la liste, reste plus petit
  // intentionnellement pour ne pas rivaliser visuellement avec le hero).
  heroDeltaTexte: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  envHistoriqueBouton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    alignSelf: "flex-start",
  },
  envHistoriqueTexte: { fontSize: 11, fontWeight: "600" },
  envHistoriqueListe: { marginTop: 6, gap: 3 },
  envHistoriqueLigne: { fontSize: 11 },
  txListe: { marginTop: 14, paddingTop: 14, borderTopWidth: 0.5 },
  txVide: { fontSize: 13, textAlign: "center", paddingVertical: 10 },
  modelesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  modeleChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  modeleChipAjouter: {
    borderWidth: 1,
    borderStyle: "dashed",
  },
  modeleChipTexte: { fontSize: 12, fontWeight: "600" },
  modeleFormRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  modeleInput: {
    flex: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  modeleInputMontant: {
    width: 70,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 9,
    fontSize: 13,
    textAlign: "center",
  },
  modeleBtnAction: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  txLigne: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: 8,
  },
  txNom: { fontSize: 13, fontWeight: "600" },
  txNomAVenirRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  badgeAVenir: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 20 },
  badgeAVenirTexte: { fontSize: 10, fontWeight: "600" },
  txDate: { fontSize: 11 },
  txMontant: { fontSize: 13, fontWeight: "700" },
  txSupprimer: { padding: 4 },
  btnAjouterIci: {
    borderRadius: 12,
    padding: 11,
    alignItems: "center",
    marginTop: 8,
  },
  btnAjouterIciTexte: { fontSize: 13, fontWeight: "700", color: "#FFFFFF" },
  videContainer: {
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    marginBottom: 10,
    borderWidth: 0.5,
  },
  videTexte: { fontSize: 13 },
  fixeCard: {
    flexDirection: "row",
    borderRadius: 16,
    marginBottom: 10,
    overflow: "hidden",
  },
  fixeBarre: { width: 4 },
  fixeContent: { flex: 1, padding: 16 },
  fixeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 5,
  },
  fixeNom: { fontSize: 15, fontWeight: "700", flexShrink: 1, marginRight: 8 },
  fixeMontant: { fontSize: 15, fontWeight: "700", flexShrink: 0 },
  fixeRowBottom: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 2,
  },
  fixeMeta: { fontSize: 12 },
  statutBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 20 },
  statutTexte: { fontSize: 11, fontWeight: "600" },
  alertePoidsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
  },
  alertePoids: { fontSize: 11, fontWeight: "600" },
  modalOverlay: { flex: 1, justifyContent: "flex-end" },
  modalOverlayTouch: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.3)",
    justifyContent: "flex-end",
  },
  // RÈGLE — iPad : cf. même pattern dans app/(tabs)/analytics.tsx et
  // app/(tabs)/index.tsx.
  modalOverlayTouchTablette: {
    alignItems: "center",
  },
  // Bureau web (2026-11-28) : modales centrées à l'écran (plus de
  // bottom-sheet), largeur min(680px, 90 %), hauteur selon le contenu
  // (plafonnée à 90 %) — sauf une modale qui impose déjà sa propre hauteur
  // fixe (ScrollView flex: 1, cf. RÈGLE à son site), conservée telle quelle.
  modalOverlayTouchBureau: { justifyContent: "center", padding: 24 },
  modalCardBureau: {
    width: 680,
    maxWidth: "90%",
    borderRadius: 20,
    maxHeight: "90%",
  },
  modalCard: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 26,
    paddingBottom: 40,
    maxHeight: "90%",
  },
  modalTitre: { fontSize: 21, fontWeight: "700", marginBottom: 20 },
  modalLabel: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginBottom: 9,
    marginTop: 6,
  },
  modalInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  modalEuro: { fontSize: 17, marginBottom: 12 },
  input: { borderRadius: 13, padding: 16, fontSize: 17, marginBottom: 12 },
  envChoixGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 6,
  },
  envChoixChip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20 },
  envChoixTexte: { fontSize: 13, fontWeight: "600" },
  envChoixChipNouvelle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "transparent",
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  btnCategorieAction: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnValider: {
    borderRadius: 16,
    padding: 17,
    alignItems: "center",
    marginTop: 10,
  },
  btnValiderTexte: { fontSize: 17, color: "#FFFFFF", fontWeight: "700" },
  btnAnnuler: {
    padding: 15,
    alignItems: "center",
    marginTop: 4,
    marginBottom: 6,
  },
  moisOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 0.5,
  },
  moisOptionTexte: { fontSize: 15, fontWeight: "600" },
  btnAnnulerTexte: { fontSize: 15, fontWeight: "600" },
  accessoryBar: {
    padding: 10,
    alignItems: "flex-end",
    borderTopWidth: 0.5,
    borderTopColor: "#DDD",
  },
  accessoryTexte: { fontSize: 17, fontWeight: "700" },
});
