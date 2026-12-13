import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { arrondirMontant, formaterEuros, formaterMontant, parseMontant, sanitizeMontantInput } from "../../utils/montant";
import {
  calculerScoreSante,
  LIBELLES_CRITERES_SCORE,
  POIDS_CRITERES_SCORE,
} from "../../utils/score";
import { estObjectifEnCours } from "../../utils/objectifsEnCours";
import {
  CLE_AUTRE,
  COULEUR_AUTRE,
  regrouperTopCategories,
} from "../../utils/regroupementCategories";
import { ACCENTS_KPI, BandeauKpiBureau } from "../../components/BandeauKpiBureau";
import { deposerCibleDefilement } from "../../utils/cibleDefilement";
import { useIconesEnveloppes } from "../../components/IconeEnveloppe";
import {
  couleurMontantStatut,
  EnTetePilule,
  ModaleChoixIcone,
  PiluleEnveloppe,
} from "../../components/PiluleEnveloppe";
import { BulleSurvol } from "../../components/BulleSurvol";
import { ColonnesPartageBureau } from "../../components/ColonnesPartageBureau";
import { getInitiales } from "../../utils/initiales";
import {
  calculerResteEstimeArchive,
  calculerResteHeroArchive,
  MOIS_LABELS as MOIS_LABELS_COMPLETS,
  moisPrecedent,
} from "../../utils/exportExcel";
import {
  calculerResteEstimeCourant,
  calculerResteEstimeFinDeMois,
  estCategorieActiveCeMois,
  nomReservePar,
  entreesAffichablesDuMois,
  revenusDuMoisHero,
} from "../../utils/budget";
import type { CategorieFusionnee } from "../../utils/espacePartage";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
  ViewProps,
} from "react-native";
import { indexSegmentDonut, TRANSITION_SEGMENT_DONUT } from "../../utils/survolDonut";
import { projectionObjectif } from "../../utils/projectionObjectif";
import { LigneSurvolInline } from "../../components/LigneSurvolInline";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Calendar } from "react-native-calendars";
import Svg, { Circle } from "react-native-svg";
import { calculerScrollAutoTutoriel } from "../../utils/tutorielScroll";
import { CartesCategoriesSupprimees } from "../CartesCategoriesSupprimees";
import { BarreProgression, useLargeurAnimee } from "../BarreProgression";
import { MontantFixe } from "../../components/MontantFixe";
import { ConteneurLargeurBureau } from "../../components/ConteneurLargeurBureau";
import { NombreAnime } from "../NombreAnime";
import { CocheAnimee } from "../CocheAnimee";
import { ColorPicker, PALETTE_COULEURS } from "../ColorPicker";
import { couleurLaPlusDistincte } from "../../utils/couleurs";
import {
  Enveloppe,
  Objectif,
  parseDateFixeLocale,
  signalerErreurSync,
  useObjectifs,
} from "../store";
import {
  chargerEtatsInsights,
  chargerNbAmeliorations,
  Conseil,
  EtatInsight,
  EtatsInsightsMap,
  genererConseils,
  LIBELLES_ETAT_INSIGHT,
  nettoyerEtatsInsightsObsoletes,
  sauvegarderEtatsInsights,
  sauvegarderNbAmeliorations,
} from "../../utils/conseils";
import { marquerSituationsAffichees } from "../../utils/situationsSession";
import { supabase } from "../../supabaseClient";
import { usePremium } from "../PremiumContext";
import { useGuest } from "../GuestContext";
import { useEspacePartage } from "../EspacePartageContext";
import { SwitcherEspacePartage } from "../SwitcherEspacePartage";
import { BandeauContexteFixe, enTeteHorsEcran } from "../BandeauContexteFixe";
import { BoutonReglagesBureau } from "../BoutonReglagesBureau";
import { BoutonThemeBureau } from "../../components/BoutonThemeBureau";
import {
  styleSeparateurSectionBureau,
  SurvolBureau,
} from "../../components/SurvolBureau";
import { bloquerSiInvite } from "../guestGate";
import { contenuLibreSansPub, estComptePremium } from "../../utils/premium";
import { COULEURS, useTheme } from "../ThemeContext";
import { InfoBulle } from "../InfoBulle";
import { Text } from "../Texte";
import { useCouleursTexteVista } from "../couleursTexteVista";
import { TaillesExactes } from "../EchelleBureauContext";
import { TextInput } from "../TexteInput";
import { useAccessibilite } from "../AccessibiliteContext";
import { AlerteBudgetBanner } from "../AlerteBudgetBanner";
import {
  styleModaleTablette,
  useEstBureauWeb,
  useEstTablette,
} from "../useTablette";
import { CibleTutoriel, useCiblesTutoriel } from "../CibleTutoriel";
import { InsightVerrouille } from "../InsightVerrouille";
import { EtapeTutoriel, TutorielOverlay } from "../TutorielOverlay";
import { useTutoriel } from "../TutorielContext";
import { couleursInterrupteur } from "../../utils/couleursInterrupteur";

function bgClair(couleur: string) {
  return couleur + "22";
}

function dateVersISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function premierJourMoisISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}

// RÈGLE À NE JAMAIS CASSER — GARDE-FOU NaN (bug corrigé le 2026-10-02,
// trouvé en revue sur les 3 formulaires de catégorie Entrée) :
// `parseMontant(".")` (un utilisateur peut taper juste un séparateur
// décimal via le clavier "decimal-pad") renvoie `NaN`, jamais filtré par le
// `??`/ternaire des 3 sites d'appel — un `montantHabituel: NaN` passait
// directement en état local via setEnveloppes/appliquerEnveloppes (avant
// même l'écriture Supabase, où montantHabituelSecurise, app/store.ts,
// aurait sanitisé `NaN` en `null`), affichant "NaN €" au prochain tour
// d'édition et, plus grave, contaminant `depense`/`payee` à la reconduction
// mensuelle (`depense: e.montantHabituel ?? 0` ne filtre pas NaN, seul
// `null`/`undefined` le sont). Utilisée aux 3 sites de saisie de "Montant
// habituel" — jamais parseMontant(...) appelé nu sur ce champ précis.
function montantHabituelDepuisTexte(texte: string): number | undefined {
  if (!texte) return undefined;
  const valeur = parseMontant(texte);
  return Number.isFinite(valeur) && valeur >= 0 ? valeur : undefined;
}

// RÈGLE À NE JAMAIS CASSER — PAS D'ENTRÉE COMPTÉE POUR UN MOIS PASSÉ
// (décision de Maëlys du 2026-10-10, P068) : une Entrée créée avec une date
// réelle dans un mois déjà passé est TOUJOURS comptée pour le mois en cours
// (mois_comptage forcé), avec un message discret sous le calendrier —
// jamais pour le mois passé (déjà archivé : la ligne n'apparaîtrait nulle
// part). Vaut pour les DEUX chemins de création (formulaire dédié
// "Ajouter une entrée" et modale générique "Nouvelle catégorie").
function estDansUnMoisPasse(dateISO: string): boolean {
  const d = parseDateFixeLocale(dateISO);
  if (Number.isNaN(d.getTime())) return false;
  const maintenant = new Date();
  return (
    d.getFullYear() * 12 + d.getMonth() <
    maintenant.getFullYear() * 12 + maintenant.getMonth()
  );
}

function messageMoisPasse(): string {
  const libelleMois = new Date().toLocaleDateString("fr-FR", { month: "long" });
  return `Date dans un mois déjà passé : cette entrée sera comptée pour ${libelleMois}.`;
}

// RÈGLE (demande du 2026-10-10) : le calendrier de la modale d'édition
// d'une catégorie s'ouvre TOUJOURS sur le mois en cours ou plus tard —
// jamais sur un mois passé. Une date enregistrée dans un mois passé est
// projetée au même jour du mois en cours (borné aux mois courts), mise en
// évidence. AFFICHAGE UNIQUEMENT : la date enregistrée (dateTemp) ne change
// que si l'utilisateur touche un jour.
function dateAffichageCalendrierEdition(dateISO: string): string {
  const d = parseDateFixeLocale(dateISO);
  if (Number.isNaN(d.getTime())) return dateISO;
  const maintenant = new Date();
  if (
    d.getFullYear() * 12 + d.getMonth() >=
    maintenant.getFullYear() * 12 + maintenant.getMonth()
  ) {
    return dateISO;
  }
  const dernierJour = new Date(
    maintenant.getFullYear(),
    maintenant.getMonth() + 1,
    0,
  ).getDate();
  return dateVersISO(
    new Date(
      maintenant.getFullYear(),
      maintenant.getMonth(),
      Math.min(d.getDate(), dernierJour),
    ),
  );
}

function formaterDateLongue(dateISO: string): string {
  const d = parseDateFixeLocale(dateISO);
  if (Number.isNaN(d.getTime())) return dateISO;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

// Couleurs du badge d'état affiché sur chaque conseil (utils/conseils.ts)
// — entièrement issues de la palette Vista existante (peach/vert), jamais
// de nouvelle couleur inventée : NOUVEAU/DEGRADATION en gris neutre,
// A_SURVEILLER/RISQUE en orange clair, CONFIRME/RISQUE fort en orange
// plein, ACTION en rouge (seuil critique, déjà la couleur "alerte" du
// reste de l'app), AMELIORATION/RETABLISSEMENT en vert clair,
// RESOLU/STABLE en vert plein.
function couleursEtatInsight(
  etat: EtatInsight,
  C: typeof COULEURS.clair,
): { fond: string; texte: string } {
  switch (etat) {
    case "NOUVEAU":
    case "DEGRADATION":
      return { fond: C.fondSecondaire, texte: C.texteMuted };
    case "A_SURVEILLER":
    case "RISQUE":
      return { fond: C.peachLight, texte: C.peachText };
    case "CONFIRME":
      return { fond: C.peach, texte: "#FFFFFF" };
    case "ACTION":
      return { fond: C.rouge, texte: "#FFFFFF" };
    case "AMELIORATION":
    case "RETABLISSEMENT":
      return { fond: C.vertLight, texte: C.vertText };
    case "RESOLU":
    case "STABLE":
      return { fond: C.vert, texte: "#FFFFFF" };
  }
}

// Une ligne de "Nos conseils" (pastille + badge d'état + texte) — factorisée
// pour être rendue à l'identique que le conseil soit le tout premier
// (toujours gratuit) ou l'un des suivants (regroupés derrière un seul bloc
// verrouillé, cf. InsightVerrouille).
function ligneConseil(conseil: Conseil, index: number, C: typeof COULEURS.clair) {
  return (
    <View
      key={index}
      style={[
        styles.conseilItem,
        index > 0 && [styles.conseilItemBorder, { borderTopColor: C.separateur }],
      ]}
    >
      <View
        style={[
          styles.conseilDot,
          {
            backgroundColor:
              conseil.niveau === "alerte"
                ? C.rouge
                : conseil.niveau === "attention"
                  ? C.peach
                  : C.vert,
          },
        ]}
      />
      <View style={styles.conseilContenu}>
        {conseil.etat && (
          <View
            style={[
              styles.conseilBadge,
              { backgroundColor: couleursEtatInsight(conseil.etat, C).fond },
            ]}
          >
            <Text
              style={[
                styles.conseilBadgeTexte,
                { color: couleursEtatInsight(conseil.etat, C).texte },
              ]}
            >
              {LIBELLES_ETAT_INSIGHT[conseil.etat]}
            </Text>
          </View>
        )}
        <Text style={[styles.conseilTexte, { color: C.texte }]}>{conseil.texte}</Text>
      </View>
    </View>
  );
}

function DonutChart({
  data,
  couleurs: C,
  taille = 140,
  survolBureau = false,
}: {
  data: { couleur: string; valeur: number; nom?: string }[];
  couleurs: typeof COULEURS.clair;
  // 140 partout (valeur historique) ; 200 en bureau web uniquement.
  // Rayon et épaisseur gardent les proportions d'origine (55 et 20 pour 140).
  taille?: number;
  // Bureau web (2026-11-29) : segment survolé épaissi, autres à 50 %,
  // centre = nom / montant / % du segment (utils/survolDonut.ts).
  survolBureau?: boolean;
}) {
  const [segmentSurvole, setSegmentSurvole] = useState<number | null>(null);
  const total = data.reduce((acc, d) => acc + d.valeur, 0);
  const rayon = (taille * 55) / 140;
  const epaisseur = (taille * 20) / 140;
  const centre = taille / 2;
  const circonference = 2 * Math.PI * rayon;

  if (total === 0) {
    return (
      <View
        style={{
          width: taille,
          height: taille,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg width={taille} height={taille}>
          <Circle
            cx={centre}
            cy={centre}
            r={rayon}
            stroke={C.separateur}
            strokeWidth={epaisseur}
            fill="none"
          />
        </Svg>
        <Text
          style={{ position: "absolute", fontSize: 13, color: C.texteMuted }}
        >
          Aucune dépense
        </Text>
      </View>
    );
  }

  // Cumul calculé fonctionnellement (pas de mutation d'une variable externe
  // pendant le .map ci-dessous) : cumuls[i] = somme des % des segments
  // précédents, point de départ du i-ème arc du donut.
  const donnees = data.filter((d) => d.valeur > 0);
  const cumuls = donnees.reduce<number[]>((acc, d, i) => {
    acc.push(i === 0 ? 0 : acc[i - 1] + donnees[i - 1].valeur / total);
    return acc;
  }, []);
  const segments = donnees.map((d, i) => {
    const pct = d.valeur / total;
    const dashArray = pct * circonference;
    const dashOffset = circonference * (1 - cumuls[i]);
    return { ...d, dashArray, dashOffset, key: i };
  });
  const survole =
    survolBureau && segmentSurvole !== null ? segments[segmentSurvole] ?? null : null;

  return (
    <View
      style={{
        width: taille,
        height: taille,
        alignItems: "center",
        justifyContent: "center",
      }}
      {...(survolBureau
        ? ({
            onMouseMove: (e: { nativeEvent: MouseEvent; currentTarget: unknown }) =>
              setSegmentSurvole(
                indexSegmentDonut(
                  e,
                  taille,
                  rayon,
                  epaisseur,
                  cumuls,
                  donnees.map((d) => d.valeur / total),
                ),
              ),
            onMouseLeave: () => setSegmentSurvole(null),
          } as unknown as ViewProps)
        : {})}
    >
      <Svg width={taille} height={taille}>
        {segments.map((seg) => (
          <Circle
            key={seg.key}
            cx={centre}
            cy={centre}
            r={rayon}
            stroke={seg.couleur}
            strokeWidth={survole && survole.key === seg.key ? epaisseur * 1.25 : epaisseur}
            strokeOpacity={survole && survole.key !== seg.key ? 0.5 : 1}
            strokeDasharray={`${seg.dashArray} ${circonference - seg.dashArray}`}
            strokeDashoffset={seg.dashOffset}
            fill="none"
            strokeLinecap="butt"
            transform={`rotate(-90 ${centre} ${centre})`}
            {...(survolBureau ? ({ style: TRANSITION_SEGMENT_DONUT } as object) : {})}
          />
        ))}
      </Svg>
      <View
        pointerEvents="none"
        style={{ position: "absolute", alignItems: "center", maxWidth: rayon * 1.5 }}
      >
        {survole ? (
          <>
            <Text
              style={{ fontSize: 13, fontWeight: "600", color: C.texte }}
              numberOfLines={1}
            >
              {survole.nom ?? ""}
            </Text>
            <Text style={{ fontSize: 20, fontWeight: "800", color: C.texte }}>
              {formaterEuros(survole.valeur)}
            </Text>
            <Text style={{ fontSize: 12, color: C.texteMuted }}>
              {Math.round((survole.valeur / total) * 100)} %
            </Text>
          </>
        ) : (
          <>
            <Text style={{ fontSize: 19, fontWeight: "700", color: C.texte }}>
              {formaterEuros(total)}
            </Text>
            <Text style={{ fontSize: 11, color: C.texteMuted }}>dépensé</Text>
          </>
        )}
      </View>
    </View>
  );
}

const ACCESSORY_ID = "numericDone";

// Section "Dépenses"/"Entrées d'argent" collapsable (demande du 2026-09-06,
// Aperçu uniquement) — état ouvert/fermé persisté par utilisateur, jamais
// remonté au parent (même philosophie que app/TiroirStats.tsx : chaque
// section reste indépendante, pas de coordination entre elles). `cleStockage`
// à `null` tant que objStore.userId n'est pas encore résolu : la lecture/
// écriture AsyncStorage est alors simplement sautée (best-effort, jamais de
// throw), la section retombe sur ouvertParDefaut le temps que userId arrive.
function SectionCollapsable({
  titre,
  cleStockage,
  ouvertParDefaut,
  children,
}: {
  titre: string;
  cleStockage: string | null;
  ouvertParDefaut: boolean;
  children: ReactNode;
}) {
  const { couleurs: C } = useTheme();
  const { reduireAnimations } = useAccessibilite();
  const estBureauWeb = useEstBureauWeb();
  const [ouvert, setOuvert] = useState(ouvertParDefaut);

  useEffect(() => {
    if (!cleStockage) return;
    AsyncStorage.getItem(cleStockage)
      .then((valeur) => {
        if (valeur === "ouvert" || valeur === "ferme") {
          setOuvert(valeur === "ouvert");
        }
      })
      .catch(() => {
        // Best-effort : retombe sur ouvertParDefaut déjà posé en state initial.
      });
  }, [cleStockage]);

  const basculer = () => {
    LayoutAnimation.configureNext(
      reduireAnimations
        ? { duration: 0, update: { type: "linear" } }
        : LayoutAnimation.Presets.easeInEaseOut,
    );
    setOuvert((precedent) => {
      const suivant = !precedent;
      if (cleStockage) {
        AsyncStorage.setItem(cleStockage, suivant ? "ouvert" : "ferme").catch(
          () => {
            // Best-effort : une erreur d'écriture locale ne doit jamais
            // empêcher le changement lui-même (déjà appliqué en mémoire),
            // juste faire perdre la persistance.
          },
        );
      }
      return suivant;
    });
  };

  return (
    <>
      <TouchableOpacity
        style={[
          styles.sectionCollapsableHeader,
          styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
        ]}
        onPress={basculer}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: ouvert }}
        hitSlop={{ top: 8, bottom: 8 }}
      >
        <Text
          style={[styles.sectionTitle, estBureauWeb && styles.sectionTitleBureau, { color: C.texteMuted, marginBottom: 0 }]}
        >
          {titre}
        </Text>
        {/* Demande du 2026-10-10 : chevron trop discret — agrandi (20px) et
            accompagné d'un libellé explicite, en teal. */}
        <View style={styles.sectionCollapsableAction}>
          <Text style={[styles.sectionCollapsableActionTexte, { color: "#1D9E75" }]}>
            {ouvert ? "Masquer" : "Afficher"}
          </Text>
          <Ionicons
            name={ouvert ? "chevron-down" : "chevron-forward"}
            size={20}
            color="#1D9E75"
          />
        </View>
      </TouchableOpacity>
      {ouvert && children}
    </>
  );
}

export default function Dashboard() {
  const objStore = useObjectifs();
  const estTablette = useEstTablette();
  const estBureauWeb = useEstBureauWeb();
  // Textes "Vista" lisibles dans les 2 thèmes (2026-11-29).
  const couleursTexteVista = useCouleursTexteVista();
  // Grille 2 colonnes : iPad ET bureau web (décision du 2026-11-27 — la
  // colonne de contenu du bureau web est désormais fluide, plafonnée à
  // 1200px, plus la colonne fixe de 480px qui imposait l'inverse ; cf.
  // RÈGLE "MODE BUREAU WEB", app/useTablette.ts). iPhone : inchangé.
  const grilleTablette = estTablette || estBureauWeb;
  // RÈGLE À NE JAMAIS CASSER — height FIXE POUR "Modifier la catégorie",
  // MÊME CAUSE/CORRECTIF QUE "Ton bilan" (app/(tabs)/analytics.tsx,
  // HAUTEUR_MODALE_TON_BILAN) : voir RÈGLE au site d'appel plus bas.
  const HAUTEUR_MODALE_ENVELOPPE = Dimensions.get("window").height * 0.88;
  const { estPremium, simulerNonPremium } = usePremium();
  const { isGuest } = useGuest();
  // RÈGLE À NE JAMAIS CASSER — chargementPartenaire/categoriesFusionnees
  // viennent du contexte (chargées/calculées une seule fois, partagées
  // entre écrans) : ne jamais réintroduire un state local + un useEffect de
  // chargement, ni une fusion locale dupliquée, cf. RÈGLE dans
  // EspacePartageContext.tsx et utils/espacePartage.ts.
  const {
    estDansUnEspace,
    vueActive,
    membrePartenaire,
    chargementPartenaire,
    categoriesFusionnees,
    couleurMoi,
    couleurPartenaire,
    rafraichirEspace,
    rafraichirDonneesPartenaire,
    // RÈGLE : uniquement pour renforcer le garde de chargement plus bas
    // (`affichagePartage && chargementPartenaire`, cf. RÈGLE à son site) —
    // ne jamais lire ses champs directement pour du calcul, la seule source
    // de vérité "fusionnée" reste categoriesFusionnees (RÈGLE dans
    // EspacePartageContext.tsx).
    donneesPartenaire,
    epargneMoisPartenaireActuelle,
  } = useEspacePartage();

  // RÈGLE : mêmes chargeurs que ceux déjà appelés au montage/périodiquement
  // (app/(tabs)/_layout.tsx) — jamais un second pipeline de fetch, juste
  // rejoués sur demande explicite (pull-to-refresh). rafraichirDonneesPartenaire
  // est un no-op silencieux hors vue "Partagé"/hors espace actif (cf. RÈGLE
  // dans EspacePartageContext.tsx), donc toujours sûr à appeler ici.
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
  const { theme, couleurs, toggleTheme } = useTheme();
  const { reduireAnimations } = useAccessibilite();
  const C = couleurs;
  const router = useRouter();
  // RÈGLE : deep link "ouvrir la modale de modification d'une catégorie
  // depuis un autre onglet" (ajouté le 2026-09-27, demande explicite pour
  // les cartes "Entrées à venir" de Budget) — même mécanique que
  // params.ouvrirAjout (app/(tabs)/budget.tsx), jamais réinventée : un ref
  // "dernier traité" empêche tout retraitement en boucle (material-top-tabs
  // garde tous les onglets montés, cf. RÈGLE identique là-bas), et
  // router.setParams({ouvrirCategorie: undefined}) consomme le param une
  // fois traité.
  const params = useLocalSearchParams<{ ouvrirCategorie?: string }>();
  const [fabMenuOuvert, setFabMenuOuvert] = useState(false);
  // RÈGLE À NE JAMAIS CASSER : ce déblocage est volontairement un state
  // local (pas persisté en base ni dans un store partagé) — "pour la
  // session en cours" signifie qu'il doit revenir à false à la prochaine
  // ouverture de l'app, jamais survivre à un redémarrage.
  //
  // RÈGLE À NE JAMAIS CASSER — DÉBLOCAGE GLOBAL (refonte monétisation du
  // 2026-09-12, demande explicite confirmée) : REVIENT sur une décision
  // précédente (Set<number> par index de conseil, une pub par conseil) —
  // un seul booléen désormais, un seul cadenas au-dessus de TOUS les
  // conseils verrouillés, une seule pub les débloque tous pour la session.
  const [insightsDebloque, setInsightsDebloque] = useState(false);
  // RÈGLE À NE JAMAIS CASSER : chargement des états persistés (AsyncStorage,
  // cf. utils/conseils.ts) — genererConseils reste une fonction pure et
  // synchrone, c'est ce useEffect qui fait la seule partie asynchrone
  // (lecture au montage, écriture à chaque changement) et lui passe le
  // résultat en prop. Ne jamais appeler chargerEtatsInsights/
  // sauvegarderEtatsInsights ailleurs qu'ici pour cet écran, sous peine de
  // lectures/écritures concurrentes sur la même clé.
  const [etatsInsights, setEtatsInsights] = useState<EtatsInsightsMap>({});
  const [userIdInsights, setUserIdInsights] = useState<string | null>(null);
  const [nbAmeliorations, setNbAmeliorations] = useState(0);
  const derniersEtatsSauvegardesRef = useRef<string>("{}");
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      const userId = data.user?.id;
      if (!userId) return;
      const [etats, ameliorations] = await Promise.all([
        chargerEtatsInsights(userId),
        chargerNbAmeliorations(userId),
      ]);
      derniersEtatsSauvegardesRef.current = JSON.stringify(etats);
      setEtatsInsights(etats);
      setNbAmeliorations(ameliorations);
      setUserIdInsights(userId);
    })();
  }, []);
  // RÈGLE À NE JAMAIS CASSER — NETTOYAGE SILENCIEUX, UNE SEULE FOIS AU
  // CHARGEMENT : retire les entrées AsyncStorage (vista_etats_insights_*)
  // dont la catégorie référencée (par id ou par nom, pour les entrées
  // legacy) n'existe plus/n'est plus active — cf. nettoyerEtatsInsightsObsoletes
  // (utils/conseils.ts). objStore.enveloppes peut être vide un court instant
  // au tout premier rendu (chargement async du store, indépendant du
  // `chargement` de _layout.tsx) — on attend qu'il soit non-vide ET que
  // etatsInsights ait été chargé (userIdInsights posé) avant de nettoyer,
  // jamais sur un tableau d'enveloppes potentiellement pas encore prêt, sous
  // peine de vider à tort tout l'historique de suivi. Le ref garantit que ça
  // ne tourne qu'UNE fois par session, même si enveloppes change ensuite.
  const nettoyageInsightsFaitRef = useRef(false);
  useEffect(() => {
    if (nettoyageInsightsFaitRef.current) return;
    if (!userIdInsights || objStore.enveloppes.length === 0) return;
    nettoyageInsightsFaitRef.current = true;
    (async () => {
      const maintenant = new Date();
      const nettoye = nettoyerEtatsInsightsObsoletes(
        etatsInsights,
        objStore.enveloppes,
        maintenant.getFullYear(),
        maintenant.getMonth(),
      );
      if (Object.keys(nettoye).length !== Object.keys(etatsInsights).length) {
        derniersEtatsSauvegardesRef.current = JSON.stringify(nettoye);
        setEtatsInsights(nettoye);
        await sauvegarderEtatsInsights(userIdInsights, nettoye);
      }
    })();
  }, [userIdInsights, objStore.enveloppes, etatsInsights]);
  const {
    apercu: tutorielApercuVu,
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
  const scrollRef = useRef<ScrollView>(null);
  // Offset de scroll courant, tenu à jour via onScroll — utilisé (pas
  // Dimensions/measureLayout) pour calculer de combien scroller afin
  // d'amener une cible du tutoriel hors champ dans la zone visible, voir
  // faireDefilerVersCibleTutoriel plus bas.
  const scrollOffsetYRef = useRef(0);
  // En-tête (logo, mois, switcher) sorti de l'écran → bandeau contexte fixe
  // (cf. RÈGLE dans app/BandeauContexteFixe.tsx). Seuil ≈ hauteur de
  // l'en-tête ; set uniquement au franchissement du seuil.
  const [bandeauVisible, setBandeauVisible] = useState(false);
  const bandeauVisibleRef = useRef(false);
  const gererScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetYRef.current = e.nativeEvent.contentOffset.y;
    const horsEcran = enTeteHorsEcran(e.nativeEvent.contentOffset.y, estBureauWeb);
    if (horsEcran !== bandeauVisibleRef.current) {
      bandeauVisibleRef.current = horsEcran;
      setBandeauVisible(horsEcran);
    }
  };
  // Étape du tutoriel dont la cible peut être hors champ (carte "Budget",
  // plus bas dans le ScrollView) — scrolle si besoin avant que la bulle ne
  // s'affiche (déclenché via onAfficher, voir ETAPES_APERCU plus bas), puis
  // redemande une mesure réelle une fois le scroll terminé pour que le trou
  // découpé et la bulle se basent sur la position à jour.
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
  const ETAPES_APERCU: EtapeTutoriel[] = [
    {
      id: "reste-estime",
      texte:
        "C'est ton indicateur principal. Il te dit combien il te restera à la fin du mois si tu continues comme ça.",
    },
    {
      id: "budget",
      texte:
        "C'est ton salaire mensuel. Appuie dessus pour le modifier ou ajouter une entrée d'argent.",
      onAfficher: () => faireDefilerVersCibleTutoriel("budget"),
    },
    {
      id: "fab",
      texte:
        "Appuie ici pour ajouter une dépense ou une entrée d'argent rapidement.",
    },
    {
      id: "objectif",
      texte:
        "Crée un objectif d'épargne pour suivre ta progression — vacances, achat, réserve... Vista calcule automatiquement si tu es en avance ou en retard sur ta trajectoire.",
      onAfficher: () => faireDefilerVersCibleTutoriel("objectif"),
    },
  ];

  const enveloppes = objStore.enveloppes;
  const setEnveloppes = (nouvellesEnveloppes: Enveloppe[]) =>
    objStore.modifierEnveloppes(nouvellesEnveloppes);
  // RÈGLE À NE JAMAIS CASSER — MÊME JSX POUR "MOI" ET "PARTAGÉ", SEULES CES
  // TROIS VARIABLES CHANGENT : décision du 2026-09-04 — hero/jauge/"Nos
  // conseils"/graphique/cartes catégorie sont un seul bloc JSX (plus bas
  // dans ce composant), jamais deux blocs séparés. `enveloppesAffichees`
  // pilote TOUT calcul dérivé (enveloppesActives, budgetMois,
  // calculerResteEstimeCourant, donut...) sauf `genererConseils`, qui reste
  // délibérément branché sur `objStore.enveloppes`/`objStore.epargneMois`
  // même en vue "partage" : ce moteur fait correspondre ses situations à des
  // lignes réelles de historiquesMois (snapshots PAR COMPTE) — une catégorie
  // fusionnée synthétique (utils/espacePartage.ts:CategorieFusionnee) n'y
  // correspondrait jamais, cassant silencieusement la détection de
  // tendance. "Nos conseils" reste donc personnel quel que soit vueActive,
  // ce qui est en réalité l'exemple le plus littéral de "même JSX" : zéro
  // branchement nécessaire à cet endroit précis.
  const affichagePartage = estDansUnEspace && vueActive === "partage";
  const enveloppesAffichees: Enveloppe[] = affichagePartage
    ? categoriesFusionnees
    : objStore.enveloppes;
  // RÈGLE À NE JAMAIS CASSER — ÉPARGNE FUSIONNÉE EN VUE PARTAGÉE (demande
  // explicite du 2026-09-12, confirmée par Maëlys) : REVIENT sur une
  // décision précédente ("jamais mélangée à l'épargne du partenaire") —
  // "Argent immobilisé" additionne maintenant mon epargneMois et
  // epargneMoisPartenaireActuelle (EspacePartageContext, RPC
  // epargne_mois_partenaire, chargée dans le MÊME Promise.all que
  // donneesPartenaire — cf. RÈGLE à sa définition, jamais un second calcul
  // local). Le détail dépliable ("épargne générique" / contribution aux
  // objectifs, plus bas) reste basé sur MES objectifs uniquement — cette
  // ligne ne fusionne que le TOTAL affiché en tête, pas la ventilation
  // détaillée du partenaire (hors scope de cette demande). Le garde de
  // chargement plus bas (`chargementPartenaire || !donneesPartenaire`)
  // couvre aussi ce champ : les deux sont chargés/réinitialisés ensemble.
  const epargneMoisAffiche = affichagePartage
    ? objStore.epargneMois + (epargneMoisPartenaireActuelle ?? 0)
    : objStore.epargneMois;
  const [deltaRestePourcentage, setDeltaRestePourcentage] = useState(false);
  // Exception RÈGLE tiroirs : fermé par défaut sur demande explicite
  // (2026-10-11, cf. RÈGLE "TIROIRS OUVERTS PAR DÉFAUT", app/TiroirStats.tsx).
  const [argentImmobiliseOuvert, setArgentImmobiliseOuvert] = useState(false);
  const [triCategories, setTriCategories] = useState<
    "alpha" | "montantAsc" | "montantDesc"
  >("montantDesc");
  const cyclerTriCategories = () =>
    setTriCategories((t) =>
      t === "alpha" ? "montantAsc" : t === "montantAsc" ? "montantDesc" : "alpha",
    );
  const maintenant = new Date();

  const [modalAjoutEntreeBudgetVisible, setModalAjoutEntreeBudgetVisible] =
    useState(false);
  const [nomEntreeBudget, setNomEntreeBudget] = useState("");
  const [montantEntreeBudget, setMontantEntreeBudget] = useState("");
  const [dateEntreeBudget, setDateEntreeBudget] = useState(
    dateVersISO(new Date()),
  );
  const [moisComptageEntreeBudget, setMoisComptageEntreeBudget] = useState(
    premierJourMoisISO(new Date()),
  );
  const [recurrenteEntreeBudget, setRecurrenteEntreeBudget] = useState(false);
  // RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel (app/store.ts).
  const [montantHabituelEntreeBudget, setMontantHabituelEntreeBudget] =
    useState("");
  const [couleurEntreeBudget, setCouleurEntreeBudget] = useState(
    PALETTE_COULEURS[0],
  );
  const [paletteOuverteEntreeBudget, setPaletteOuverteEntreeBudget] =
    useState(false);
  const [creationEntreeBudgetEnCours, setCreationEntreeBudgetEnCours] =
    useState(false);
  // Cf. RÈGLE "TIROIRS OUVERTS PAR DÉFAUT" (app/TiroirStats.tsx).
  const [entreesBudgetOuvert, setEntreesBudgetOuvert] = useState(true);

  const [modalEnveloppeVisible, setModalEnveloppeVisible] = useState(false);
  // P085 : liste "Déplacer les dépenses vers…" affichée en surcouche DANS
  // la modale d'édition (jamais une seconde Modal empilée, fragile sur iOS).
  const [choixDeplacementVisible, setChoixDeplacementVisible] = useState(false);
  const [suppressionEnCours, setSuppressionEnCours] = useState(false);
  const [enveloppeEnEdition, setEnveloppeEnEdition] =
    useState<Enveloppe | null>(null);
  const [nomTemp, setNomTemp] = useState("");
  const [budgetTemp, setBudgetTemp] = useState("");
  const [couleurTemp, setCouleurTemp] = useState(PALETTE_COULEURS[0]);
  const [paletteOuverteTemp, setPaletteOuverteTemp] = useState(false);
  const [typeTemp, setTypeTemp] = useState<"Variable" | "Fixe" | "Entrée">(
    "Variable",
  );
  const [recurrenteTemp, setRecurrenteTemp] = useState(false);
  const [dateTemp, setDateTemp] = useState(dateVersISO(new Date()));
  const [repeteChaqueMoisTemp, setRepeteChaqueMoisTemp] = useState(false);
  const [afficherPlanningTemp, setAfficherPlanningTemp] = useState(false);
  // RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel (app/store.ts) — texte
  // brut (comme budgetTemp), jamais pré-parsé ici, pour laisser l'utilisateur
  // taper librement avant la sauvegarde.
  const [montantHabituelTemp, setMontantHabituelTemp] = useState("");
  // P082 : montant réellement reçu d'une Entrée déjà reçue (ex. 1950 € reçus
  // pour 2000 € prévus) — écrit dans `depense`, jamais dans `budget`.
  const [montantRecuTemp, setMontantRecuTemp] = useState("");

  const [modalAjoutVisible, setModalAjoutVisible] = useState(false);
  const [nouveauNom, setNouveauNom] = useState("");
  const [nouveauBudget, setNouveauBudget] = useState("");
  const [nouvelleCouleur, setNouvelleCouleur] = useState(PALETTE_COULEURS[0]);
  const [paletteOuverteNouvelle, setPaletteOuverteNouvelle] = useState(false);
  const [nouveauType, setNouveauType] = useState<
    "Variable" | "Fixe" | "Entrée"
  >("Variable");
  const [estRecurrente, setEstRecurrente] = useState(false);
  const [nouvelleDate, setNouvelleDate] = useState(dateVersISO(new Date()));
  const [nouveauRepeteChaqueMois, setNouveauRepeteChaqueMois] = useState(false);
  const [nouveauAfficherPlanning, setNouveauAfficherPlanning] = useState(false);
  // RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel (app/store.ts).
  const [nouveauMontantHabituel, setNouveauMontantHabituel] = useState("");
  const [creationEnveloppeEnCours, setCreationEnveloppeEnCours] =
    useState(false);

  const [modalEpargneVisible, setModalEpargneVisible] = useState(false);
  const [vueModal, setVueModal] = useState<"liste" | "form">("liste");
  const [epargneTemp, setEpargneTemp] = useState(String(objStore.epargneMois));
  const [objectifEnEdition, setObjectifEnEdition] = useState<Objectif | null>(
    null,
  );
  const [nomObjectif, setNomObjectif] = useState("");
  const [cibleObjectif, setCibleObjectif] = useState("");
  const [montantInitialObjectif, setMontantInitialObjectif] = useState("");
  const [couleurObjectif, setCouleurObjectif] = useState(PALETTE_COULEURS[0]);
  const [recurrentObjectif, setRecurrentObjectif] = useState(false);
  const [montantMensuelObjectif, setMontantMensuelObjectif] = useState("");
  const [jourDuMoisObjectif, setJourDuMoisObjectif] = useState("1");
  const [calendrierJourOuvert, setCalendrierJourOuvert] = useState(false);
  const [montantAjoutObjectif, setMontantAjoutObjectif] = useState("");
  // Versement ponctuel libre depuis la liste "TES OBJECTIFS" du tiroir Mis
  // de côté — distinct du formulaire d'édition complet (objectifEnEdition/
  // montantAjoutObjectif ci-dessus, qui touche contribution_mois).
  const [objectifPourVersement, setObjectifPourVersement] =
    useState<Objectif | null>(null);
  const [montantVersementPonctuel, setMontantVersementPonctuel] = useState("");
  const [sauvegardeObjectifEnCours, setSauvegardeObjectifEnCours] =
    useState(false);
  const [objectifsCloturesOuvert, setObjectifsCloturesOuvert] =
    useState(false);

  // Une catégorie ponctuelle (non récurrente) ne doit plus apparaître dans
  // les catégories actives une fois son mois passé — Entrée/Budget,
  // Variable non récurrente, Fixe qui ne se répète pas. Une catégorie
  // permanente (récurrente) reste toujours affichée. Voir
  // utils/budget.ts:estCategorieActiveCeMois pour le détail par type.
  const enveloppesActives = enveloppesAffichees.filter((e) =>
    estCategorieActiveCeMois(e, maintenant.getFullYear(), maintenant.getMonth()),
  );
  const enveloppesTriees = [...enveloppesActives].sort((a, b) => {
    if (triCategories === "alpha") return a.nom.localeCompare(b.nom, "fr");
    return triCategories === "montantAsc"
      ? a.depense - b.depense
      : b.depense - a.depense;
  });
  // "Tes catégories" affiche deux groupes distincts (Entrées d'argent /
  // Dépenses) plutôt qu'une liste mélangée — le tri choisi (A→Z ou montant)
  // s'applique indépendamment à l'intérieur de chaque groupe, déjà garanti
  // puisqu'on filtre enveloppesTriees (déjà triée) sans re-trier.
  const enveloppesTrieesEntrees = enveloppesTriees.filter(
    (e) => e.type === "Entrée",
  );
  const enveloppesTrieesDepenses = enveloppesTriees.filter(
    (e) => e.type !== "Entrée",
  );
  // Même filtre que "Tes catégories" (estCategorieActiveCeMois, via
  // enveloppesTriees) : une catégorie ponctuelle d'un autre mois (depense
  // non nulle mais plus "active") ne doit compter ni dans le donut, ni dans
  // les totaux financiers ci-dessous — sinon elle pèse à tort sur "Reste
  // estimé" (jusqu'à le rendre faussement négatif) alors qu'elle ne fait
  // plus partie du budget de ce mois-ci.
  const enveloppesActivesSansEntree = enveloppesTriees.filter(
    (e) => e.type !== "Entrée",
  );
  // RÈGLE À NE JAMAIS CASSER (2026-10-09) : lignes affichées issues de la
  // MÊME fonction que Budget (utils/budget.ts::entreesAffichablesDuMois) —
  // cf. RÈGLE "LIGNES D'ENTRÉES AFFICHÉES". Affichage uniquement : les
  // totaux (disponibleEffectif) ne sont jamais filtrés par cette règle.
  const entreesBudgetTriees = entreesAffichablesDuMois(
    enveloppesAffichees,
    maintenant.getFullYear(),
    maintenant.getMonth(),
    maintenant,
  ).sort(
    (a, b) =>
      new Date(b.env.dateFixe ?? 0).getTime() -
      new Date(a.env.dateFixe ?? 0).getTime(),
  );

  const depensesNonCategorisees = objStore.evenements
    .filter((e) => e.estFinancier && e.montant)
    .filter((e) => !e.categorieLiee || e.categorieLiee === "Aucune")
    .filter((e) => {
      const d = parseDateFixeLocale(e.date);
      d.setHours(0, 0, 0, 0);
      const aujourdhui = new Date();
      aujourdhui.setHours(0, 0, 0, 0);
      return (
        d <= aujourdhui &&
        d.getMonth() === maintenant.getMonth() &&
        d.getFullYear() === maintenant.getFullYear()
      );
    })
    .reduce((acc, e) => acc + (e.montant ?? 0), 0);

  // `resteEstime` (calculerResteEstimeCourant) : projection de fin de mois
  // COMPLÈTE — n'est plus le chiffre affiché par le hero depuis le
  // 2026-10-09 (cf. RÈGLE "HERO D'APERÇU" plus bas) mais reste la source
  // des conseils et de la jauge. Formule : Budget (disponible saisi +
  // entrées reçues + entrées encore attendues)
  // moins tout ce qui est prévu d'être dépensé ce mois-ci (déjà dépensé +
  // encore budgété dans chaque catégorie) moins l'argent immobilisé
  // (épargne + objectifs). Ce chiffre ne correspond donc plus exactement au
  // montant reporté au mois suivant via "Reporter le reste non dépensé au
  // mois prochain" (qui ne reporte que les flux déjà réalisés, voir
  // archiverMoisActuelInterne dans store.ts) — voir "Détail des calculs".
  // ⚠️ Doit toujours produire le segment "Dépense prévue" (peach éclairci)
  // sur la jauge "Reste estimé" ci-dessous dès que totalDepensePrevue est >
  // 0 — voir `{totalDepensePrevue > 0 && <Animated.View ... />}` plus bas
  // (x2 : barre + légende). Segment volontairement une simple Animated.View
  // de couleur (jamais un Svg mesuré via onLayout, cf. RÈGLE au site
  // d'affichage) : un ancien rendu via SegmentHachure (hachures SVG)
  // pouvait rester invisible sur device malgré ce total > 0.
  // RÈGLE À NE JAMAIS CASSER : SEULE source de ces 4 valeurs — ne jamais
  // recalculer resteEstime/disponibleEffectif/totalDepenseEnveloppes/
  // totalDepensePrevue localement ailleurs (ex. le bloc coach de Stats,
  // app/(tabs)/analytics.tsx) ; toujours appeler calculerResteEstimeCourant.
  const { disponibleEffectif, totalDepenseEnveloppes, totalDepensePrevue, resteEstime } =
    calculerResteEstimeCourant(
      enveloppesAffichees,
      epargneMoisAffiche,
      maintenant.getFullYear(),
      maintenant.getMonth(),
    );
  const pctDepenseEstime =
    disponibleEffectif > 0
      ? Math.min((totalDepenseEnveloppes / disponibleEffectif) * 100, 100)
      : 0;
  const largeurBarSegmentAnimee = useLargeurAnimee(pctDepenseEstime);
  const pctPrevuEstime =
    disponibleEffectif > 0
      ? Math.min(
          (totalDepensePrevue / disponibleEffectif) * 100,
          100 - pctDepenseEstime,
        )
      : 0;
  const pctEpargneEstime =
    disponibleEffectif > 0
      ? Math.min(
          (epargneMoisAffiche / disponibleEffectif) * 100,
          100 - pctDepenseEstime - pctPrevuEstime,
        )
      : 0;
  // Comparaison "vs mois dernier" des deux cartes hero, à partir du dernier
  // mois archivé — même logique que "Reste estimé" ci-dessus, rejouée sur
  // les valeurs figées du snapshot au lieu de l'état courant.
  const { mois: moisPrec, annee: anneePrec } = moisPrecedent(
    maintenant.getMonth(),
    maintenant.getFullYear(),
  );
  const snapshotMoisPrecedent = objStore.historiquesMois.find(
    (s) => s.mois === moisPrec && s.annee === anneePrec,
  );
  // RÈGLE À NE JAMAIS CASSER : SEULE source du "Reste estimé" d'un mois déjà
  // archivé — ne jamais reconstruire cette formule localement (voir
  // utils/exportExcel.ts::calculerResteEstimeArchive).
  const resteEstimePrecedent = snapshotMoisPrecedent
    ? calculerResteEstimeArchive(snapshotMoisPrecedent)
    : null;
  // RÈGLE À NE JAMAIS CASSER — HERO D'APERÇU (demandes des 2026-10-09 et
  // 2026-10-10, AFFICHAGE DU HERO UNIQUEMENT) : titre TOUJOURS "RESTE
  // ESTIMÉ FIN DE MOIS" et UN seul grand chiffre, resteEstimeHero — dérivé
  // des MÊMES lignes que la liste "entrées ce mois-ci" (entreesBudgetTriees,
  // utils/budget.ts::entreesAffichablesDuMois) et des mêmes dépenses que
  // calculerResteEstimeCourant, jamais d'une source parallèle :
  //   - resteEstimeHero = revenus REÇUS ce mois (statut "recue") − déjà
  //     dépensé (totalDepenseEnveloppes) − argent immobilisé du mois
  //     (épargne/objectifs) − dépenses prévues (totalDepensePrevue, retirées
  //     depuis le 2026-10-11, P076) + aRecevoirCeMoisHero (grand chiffre,
  //     delta "vs mois dernier" et bandeau) — formule unique :
  //     utils/budget.ts::calculerResteEstimeFinDeMois ;
  //   - aRecevoirCeMoisHero = montant attendu des entrées "à venir" dont la
  //     date de réception tombe DANS le mois civil en cours — jamais une
  //     date d'un mois suivant, même comptée pour ce mois.
  // Ligne de précision teal sous le chiffre, UNIQUEMENT s'il y a quelque
  // chose à recevoir : "En comptant [Nom] du [jour] (+[montant] €)" pour
  // une seule entrée, "En comptant [X] € à recevoir ce mois-ci" sinon.
  // `resteEstime` (calculerResteEstimeCourant) reste inchangé et continue
  // d'alimenter les conseils — ni Stats ni Budget ne sont touchés.
  // Ventilation part par part (vue partagée : chaque entrée réunie dans
  // une ligne fusionnée garde sa date, cf. utils/budget.ts::
  // revenusDuMoisHero) — jamais recalculée localement.
  const {
    recu: recuCeMoisHero,
    aRecevoir: aRecevoirCeMoisHero,
    aRecevoirDetail: aRecevoirDetailHero,
  } = revenusDuMoisHero(entreesBudgetTriees, maintenant);
  // Règle 1 (P076, 2026-10-11) — cf. RÈGLE dans utils/budget.ts::
  // calculerResteEstimeFinDeMois : les dépenses prévues sont désormais
  // RETIRÉES (remplace la décision du 2026-10-09 qui ne les retirait pas).
  const resteEstimeHero = calculerResteEstimeFinDeMois({
    revenusRecus: recuCeMoisHero,
    depensesActuelles: totalDepenseEnveloppes,
    argentImmobilise: epargneMoisAffiche,
    depensesPrevues: totalDepensePrevue,
    entreesAVenir: aRecevoirCeMoisHero,
  });
  const lignePrecisionHero =
    aRecevoirDetailHero.length === 1
      ? `En comptant ${aRecevoirDetailHero[0].nom} du ${formaterDateLongue(aRecevoirDetailHero[0].dateFixe)} (+${formaterEuros(aRecevoirDetailHero[0].montant)})`
      : aRecevoirDetailHero.length > 1
        ? `En comptant ${formaterEuros(aRecevoirCeMoisHero)} à recevoir ce mois-ci`
        : null;
  // Delta "vs mois dernier" du hero : comparé à la MÊME formule rejouée sur
  // le snapshot (calculerResteHeroArchive, prévu non dépensé compris) —
  // jamais à resteEstimePrecedent (formule complète, qui reste celle des
  // conseils).
  const resteHeroPrecedent = snapshotMoisPrecedent
    ? calculerResteHeroArchive(snapshotMoisPrecedent)
    : null;
  const deltaReste =
    resteHeroPrecedent !== null ? resteEstimeHero - resteHeroPrecedent : null;
  // Bureau web uniquement : tuile "Score" du bandeau KPI — même fonction et
  // mêmes entrées que "Mon score" de Statistiques (utils/score.ts), jamais
  // une formule propre à Aperçu. Non calculé sur mobile.
  // Bureau web (2026-11-29) : pulsation de la barre du hero (tuile "Reste
  // estimé" cliquée) — animation pure, aucune donnée modifiée.
  // useState (pas useRef) : valeur lue pendant le rendu (règle react-hooks/refs).
  const [pulsationBarreHero] = useState(() => new Animated.Value(1));
  const pulserBarreHero = () => {
    Animated.sequence([
      Animated.timing(pulsationBarreHero, { toValue: 0.35, duration: 160, useNativeDriver: false }),
      Animated.timing(pulsationBarreHero, { toValue: 1, duration: 160, useNativeDriver: false }),
      Animated.timing(pulsationBarreHero, { toValue: 0.35, duration: 160, useNativeDriver: false }),
      Animated.timing(pulsationBarreHero, { toValue: 1, duration: 200, useNativeDriver: false }),
    ]).start();
  };
  const scoreSanteBureau = estBureauWeb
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
  // Bureau web (2026-11-29) : résumé du score à côté de la tuile "Mon
  // score" — critère le plus fort (vert) et le plus faible (orange ≥ 50 %
  // de son maximum, rouge en dessous), tirés de la décomposition DÉJÀ
  // calculée (scoreSanteBureau.details). Un critère indisponible (null) est
  // ignoré. Affichage uniquement.
  const resumeScoreBureau = (() => {
    if (!scoreSanteBureau) return null;
    const criteres = (Object.keys(POIDS_CRITERES_SCORE) as (keyof typeof POIDS_CRITERES_SCORE)[])
      .map((cle) => {
        const points = scoreSanteBureau.details[cle];
        const max = POIDS_CRITERES_SCORE[cle];
        return points === null || max <= 0
          ? null
          : { cle, libelle: LIBELLES_CRITERES_SCORE[cle], points: Math.round(points), max, ratio: points / max };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => b.ratio - a.ratio);
    if (criteres.length === 0) return null;
    const fort = criteres[0];
    const faible = criteres.length > 1 ? criteres[criteres.length - 1] : null;
    return { fort, faible };
  })();
  // Comparaison en % en plus du delta en €, togglable au clic (voir hero
  // "Reste estimé" ci-dessous) — au niveau du mois complet comme le delta,
  // jamais "au même jour" puisque resteEstime est une projection de fin de
  // mois, pas un cumul quotidien.
  const pctDeltaReste =
    deltaReste !== null && resteHeroPrecedent !== null && resteHeroPrecedent !== 0
      ? (deltaReste / Math.abs(resteHeroPrecedent)) * 100
      : null;
  // Bureau web (2026-11-29) : infobulles des tuiles KPI — 3 lignes tirées
  // des MÊMES variables que les tuiles (aucune formule parallèle).
  // Taux de consommation = déjà dépensé / revenus déjà reçus ce mois.
  const signeMontant = (v: number) => `${formaterEuros(v, { signe: true })}`;
  const infobulleResteBureau = [
    `Projection fin de mois : ${formaterEuros(resteEstimeHero)}`,
    recuCeMoisHero > 0
      ? `Taux de consommation : ${Math.round((totalDepenseEnveloppes / recuCeMoisHero) * 100)} % des revenus reçus`
      : "Taux de consommation : aucun revenu reçu ce mois",
    deltaReste !== null
      ? `vs mois dernier : ${signeMontant(deltaReste)}${pctDeltaReste !== null ? ` (${pctDeltaReste > 0 ? "+" : ""}${Math.round(pctDeltaReste)} %)` : ""}`
      : "vs mois dernier : aucun mois archivé",
  ];
  const infobulleScoreBureau = scoreSanteBureau
    ? [
        `Score : ${scoreSanteBureau.score}/100`,
        resumeScoreBureau
          ? `Meilleur critère : ${resumeScoreBureau.fort.libelle} (${resumeScoreBureau.fort.points}/${resumeScoreBureau.fort.max})`
          : "Meilleur critère : —",
        resumeScoreBureau?.faible
          ? `Critère le plus faible : ${resumeScoreBureau.faible.libelle} (${resumeScoreBureau.faible.points}/${resumeScoreBureau.faible.max})`
          : "Critère le plus faible : —",
      ]
    : undefined;
  // Titre fixe (demande du 2026-10-10 : "toujours, sans exception") — un
  // dépassement s'affiche en chiffre NÉGATIF sous ce même titre.
  const heroResteLabel = "RESTE ESTIMÉ FIN DE MOIS";
  const heroResteValeur = resteEstimeHero;
  // RÈGLE À NE JAMAIS CASSER — ROUGE UNIQUEMENT SI NÉGATIF : couleur
  // normale (navy en clair, blanc en sombre) tant que resteEstimeHero >= 0 ;
  // seul un vrai dépassement estimé (< 0) déclenche le rouge.
  const heroResteNegatif = resteEstimeHero < 0;
  const heroResteCouleurClair = heroResteNegatif ? C.peachText : C.texte;
  const heroResteCouleurSombre = heroResteNegatif ? "#FFD2D2" : "#FFFFFF";

  // Toggle Commun/Personnel — écrit enveloppes.partage sur TOUTES mes
  // enveloppes contribuant à ce groupe (normalement une seule ; plusieurs
  // seulement si j'ai par erreur deux catégories du même nom). Réutilise
  // modifierEnveloppes (app/store.ts), même chemin d'écriture éprouvé que
  // l'ancienne modale de profil.tsx, jamais une nouvelle fonction de store.
  const basculerPartageCategorie = (ids: string[], nouvelleValeur: boolean) => {
    if (ids.length === 0) return;
    const idsSet = new Set(ids);
    objStore.modifierEnveloppes(
      objStore.enveloppes.map((e) =>
        idsSet.has(e.id) ? { ...e, partage: nouvelleValeur } : e,
      ),
    );
  };

  const objectifsActifs = objStore.objectifs.filter((o) => !o.ferme);
  // Icônes des cartes "pilule" (bureau web 2026-11-29, mobile 2026-12-13 ; même mécanisme
  // que Budget, cf. components/IconeEnveloppe.tsx) — choix manuel local
  // (AsyncStorage), sinon auto-détection par le nom.
  const { iconePour, choisirIcone } = useIconesEnveloppes([
    ...objStore.enveloppes.map((e) => e.id),
    ...categoriesFusionnees.map((e) => e.id),
  ]);
  const [iconeEnEdition, setIconeEnEdition] = useState<{
    id: string;
    nom: string;
    couleur: string;
  } | null>(null);
  // Affichage (2026-11-28) : objectifs atteints masqués (cf. RÈGLE dans
  // utils/objectifsEnCours.ts) — objectifsActifs reste la liste de gestion
  // "TES OBJECTIFS" (modifier/clôturer un objectif atteint).
  const objectifsEnCours = objStore.objectifs.filter(estObjectifEnCours);
  // Bureau web (2026-11-29) : projection d'un objectif révélée au survol
  // (utils/projectionObjectif.ts) — teal en route/atteint, ambre en retard.
  const survolObjectif = (id: string) => {
    const o = objStore.objectifs.find((x) => x.id === id);
    const p = o ? projectionObjectif(o, objStore.historiquesMois, maintenant, formaterMontant) : null;
    if (!p) return null;
    return {
      texte: p.texte,
      couleur:
        p.etat === "en-retard" ? "#D47C3A" : p.etat === "inconnu" ? C.texteMuted : "#1D9E75",
    };
  };
  const objectifsClotures = objStore.objectifs.filter((o) => o.ferme);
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
  // RÈGLE À NE JAMAIS CASSER — CLÔT P013 (AUDIT_V1.md, 2026-09-18) :
  // `epargneMois` peut être fixée manuellement (modifierEpargneMois) à une
  // valeur déconnectée de la somme des contributions objectifs — sans ce
  // clamp, le sous-poste "Objectifs" pouvait afficher un montant SUPÉRIEUR
  // à son total parent "Argent immobilisé" (ex: contributions 200€,
  // épargne du mois corrigée à 50€ → "Argent immobilisé 50€" puis,
  // dépliée, "Objectifs 200€"). Utilisé pour le % de la barre ET le texte
  // € affiché ci-dessous — jamais la valeur brute `contributionObjectifsTotal`
  // pour l'affichage (elle reste utilisée telle quelle uniquement pour la
  // condition "y a-t-il une contribution à afficher", indépendante du
  // clamp).
  const contributionObjectifsAffichee = Math.max(
    0,
    Math.min(contributionObjectifsTotal, epargneMoisAffiche),
  );
  const epargneGenerique = Math.max(
    0,
    epargneMoisAffiche - contributionObjectifsTotal,
  );
  // Répartit pctEpargneEstime (déjà le total épargne+objectifs) entre les
  // deux sous-segments affichés quand la légende "Argent immobilisé" est
  // dépliée — les deux se recombinent exactement en pctEpargneEstime.
  const pctEpargneGeneriqueEstime =
    epargneMoisAffiche > 0
      ? (epargneGenerique / epargneMoisAffiche) * pctEpargneEstime
      : 0;
  const pctObjectifsEstime =
    epargneMoisAffiche > 0
      ? (contributionObjectifsAffichee / epargneMoisAffiche) * pctEpargneEstime
      : 0;
  const largeurEpargneGeneriqueAnimee = useLargeurAnimee(pctEpargneGeneriqueEstime);
  const largeurObjectifsAnimee = useLargeurAnimee(pctObjectifsEstime);
  const largeurEpargneAnimee = useLargeurAnimee(pctEpargneEstime);
  const largeurPrevuAnimee = useLargeurAnimee(pctPrevuEstime);
  // Bandeau sous le hero : met en phrase resteEstimeHero (la ligne "Reste
  // estimé en fin de mois" du hero, base aussi du delta), jamais une
  // estimation parallèle (ex. extrapolation du rythme de dépense).
  // Bandeau : projection de fin de mois = resteEstimeHero (décision de
  // Maëlys du 2026-10-09, cf. RÈGLE "HERO D'APERÇU").
  const lecture =
    resteEstimeHero >= 0
      ? {
          texte: `Il te restera environ ${formaterEuros(Math.round(resteEstimeHero))} à la fin du mois si tu continues comme ça.`,
          couleurTexte: "#D2F5E5",
        }
      : {
          texte: `Si tu continues comme ça, tu risques d'être à environ ${formaterEuros(Math.round(Math.abs(resteEstimeHero)))} de dépassement en fin de mois.`,
          couleurTexte: "#FFD2D2",
        };

  // "Nos conseils" : les 2 phrases de coaching immédiat les plus pertinentes
  // du moment (conscientes de où on en est dans le mois) — distinctes par
  // construction de "Ce qu'il faut retenir" (Stats), qui analyse la période
  // sélectionnée plutôt que le mois en cours. Voir utils/conseils.ts pour la
  // liste des règles et leur ordre de priorité.
  const { conseils, etatsAJour, nouvellesResolutions, donneesInsuffisantes } =
    genererConseils({
      enveloppes: objStore.enveloppes,
      objectifs: objStore.objectifs,
      historiquesMois: objStore.historiquesMois,
      transactions: objStore.transactions,
      historiquePaiements: objStore.historiquePaiements,
      epargneMois: objStore.epargneMois,
      resteEstime,
      resteEstimePrecedent,
      disponibleEffectif,
      moisActuel: maintenant.getMonth(),
      anneeActuelle: maintenant.getFullYear(),
      etatsPrecedents: etatsInsights,
      // RÈGLE À NE JAMAIS CASSER — cf. utils/conseils.ts section "Maturité
      // du compte" : le compte invité a un seed réaliste dès la création
      // (setup_guest_account() côté Supabase), le filtre "nouveau compte"
      // ne doit jamais s'y appliquer.
      estCompteInvite: isGuest,
      dateCreationCompte: objStore.dateCreationCompte,
      seuilEpargneConstante: objStore.seuilEpargneConstante,
      chargementInitialTermine: objStore.chargementInitialTermine,
    });
  // RÈGLE À NE JAMAIS CASSER : "Nos conseils" est la source PRIORITAIRE —
  // il s'affiche toujours en entier, JAMAIS filtré par
  // situationsDejaAffichees (contrairement à "Vista" sur Stats, qui lui
  // exclut ce qu'Aperçu a déjà montré). Ne JAMAIS passer
  // `situationsExclues` ici : Aperçu ne fait que MARQUER ce qu'il affiche
  // pour que Stats l'évite ensuite, il ne s'auto-filtre jamais — passer
  // situationsExclues ici créait un bug d'auto-exclusion (Aperçu masquait
  // ses propres conseils dès le rendu suivant, dès que son propre effet de
  // marquage avait tourné une première fois). Voir utils/situationsSession.ts.
  const clesConseilsAffiches = conseils.map((c) => c.cle).join("|");
  useEffect(() => {
    marquerSituationsAffichees(clesConseilsAffiches ? clesConseilsAffiches.split("|") : []);
  }, [clesConseilsAffiches]);
  // RÈGLE À NE JAMAIS CASSER : persistance des états — comparée (via
  // derniersEtatsSauvegardesRef) au dernier JSON écrit pour ne pas
  // ré-écrire AsyncStorage à chaque rendu identique. Ne déclenche une
  // écriture que si le contenu a réellement changé ET que l'utilisateur est
  // connu (userIdInsights).
  useEffect(() => {
    if (!userIdInsights) return;
    const serialise = JSON.stringify(etatsAJour);
    if (serialise === derniersEtatsSauvegardesRef.current) return;
    derniersEtatsSauvegardesRef.current = serialise;
    setEtatsInsights(etatsAJour);
    sauvegarderEtatsInsights(userIdInsights, etatsAJour);
    if (nouvellesResolutions > 0) {
      const total = nbAmeliorations + nouvellesResolutions;
      setNbAmeliorations(total);
      sauvegarderNbAmeliorations(userIdInsights, total);
    }
  }, [etatsAJour, userIdInsights, nouvellesResolutions, nbAmeliorations]);
  // RÈGLE À NE JAMAIS CASSER : premium (isAdmin ou estPremium, cf.
  // estComptePremium) voit toujours tous les conseils sans pub.
  const premium = estComptePremium(objStore.isAdmin, estPremium, simulerNonPremium, isGuest);

  const ouvrirEditionEnveloppe = (env: Enveloppe) => {
    if (bloquerSiInvite(isGuest, router)) return;
    setEnveloppeEnEdition(env);
    setNomTemp(env.nom);
    setBudgetTemp(String(env.budget));
    setCouleurTemp(env.couleur);
    setPaletteOuverteTemp(false);
    setTypeTemp(env.type);
    setRecurrenteTemp(env.recurrente);
    setDateTemp(env.dateFixe || dateVersISO(new Date()));
    // Entrée : sa récurrence se lit aussi sur `recurrente` (bug corrigé le
    // 2026-10-10) — les lignes reconduites avant le 2026-10-09 n'ont pas
    // repete_chaque_mois ; lu seul, l'interrupteur s'ouvrait coupé et un
    // simple enregistrement (recurrente = repeteChaqueMoisTemp, cf.
    // sauvegarderEnveloppe) supprimait la récurrence de l'entrée.
    setRepeteChaqueMoisTemp(
      env.type === "Entrée"
        ? (env.repeteChaqueMois ?? env.recurrente)
        : env.repeteChaqueMois || false,
    );
    // RÈGLE (2026-10-09) : champ absent sur une Entrée = affichée dans
    // Planning (cf. RÈGLE "ENTRÉES DANS PLANNING", planning.tsx) — ne jamais
    // le transformer en `false` explicite par une simple édition.
    setAfficherPlanningTemp(
      env.afficherDansPlanning ?? env.type === "Entrée",
    );
    setMontantHabituelTemp(
      env.montantHabituel !== undefined ? String(env.montantHabituel) : "",
    );
    setMontantRecuTemp(env.depense !== 0 ? String(env.depense) : "");
    setChoixDeplacementVisible(false);
    setModalEnveloppeVisible(true);
  };

  // RÈGLE : cf. RÈGLE sur `params` plus haut — ouvre ouvrirEditionEnveloppe
  // pour l'id reçu en param dès que cet onglet reprend le focus, jamais au
  // montage seul (router.push depuis un onglet déjà monté ne redéclenche
  // pas un montage, cf. même contrainte que params.ouvrirAjout dans
  // budget.tsx). Introuvable (catégorie supprimée entre-temps, id invalide)
  // → no-op silencieux, jamais une erreur : le param est quand même
  // consommé pour ne pas retenter indéfiniment.
  //
  // RÈGLE : la recherche de l'enveloppe est isolée dans cette fonction
  // dédiée (jamais inline dans le useCallback plus bas) pour lire
  // `objStore.enveloppes` à jour à CHAQUE appel plutôt que figée à la
  // création du callback — même besoin qu'ouvrirAjout (app/(tabs)/budget.tsx,
  // qui lit `enveloppesCourantes` de la même façon) ou qu'ouvrirEditionEvenement
  // (app/(tabs)/planning.tsx). Ces deux précédents laissent le warning
  // react-hooks/exhaustive-deps s'afficher tel quel (déjà dans la baseline
  // du projet) ; supprimé ici explicitement pour ne pas faire grimper le
  // nombre de warnings au-delà de la baseline stricte tenue tout au long de
  // cette session — mêmes raisons que ces deux précédents : inclure
  // `ouvrirCategorieDepuisParam` (ou `objStore.enveloppes`) redéclencherait
  // cet effet à chaque changement du store, pas seulement à la prise de
  // focus voulue.
  const ouvrirCategorieDepuisParam = (id: string) => {
    const env = objStore.enveloppes.find((e) => e.id === id);
    if (env) ouvrirEditionEnveloppe(env);
  };
  const dernierOuvrirCategorieTraite = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!params.ouvrirCategorie) {
        dernierOuvrirCategorieTraite.current = null;
        return;
      }
      if (params.ouvrirCategorie === dernierOuvrirCategorieTraite.current) return;
      dernierOuvrirCategorieTraite.current = params.ouvrirCategorie;
      ouvrirCategorieDepuisParam(params.ouvrirCategorie);
      router.setParams({ ouvrirCategorie: undefined });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [params.ouvrirCategorie, router]),
  );

  const sauvegarderEnveloppe = () => {
    if (!enveloppeEnEdition) return;
    // RÈGLE : un renommage se répercute PARTOUT (mois en cours ET tous les
    // mois archivés, cf. objStore.renommerCategoriePartout) — la mise à
    // jour ci-dessous via setEnveloppes/appliquerEnveloppes ne cible que
    // CETTE ligne précise par id, donc on déclenche le renommage global en
    // plus, jamais à la place (les autres champs modifiés ici — budget,
    // couleur, type... — restent propres à cette seule enveloppe).
    const nouveauNom = nomTemp.trim();
    // RÈGLE À NE JAMAIS CASSER — PAS DE DOUBLON DE NOM (décision produit du
    // 2026-09-18, corrige P021/P027/P033, cf. app/store.ts::ajouterEnveloppe/
    // renommerCategoriePartout) : BUG CORRIGÉ EN REVUE (code-reviewer,
    // 2026-09-18) — `renommerCategoriePartout` a bien le même contrôle de
    // doublon, mais il est appelé en fire-and-forget (jamais attendu) juste
    // en dessous, EN PARALLÈLE de `setEnveloppes`/`modifierEnveloppes` qui,
    // lui, écrit la ligne éditée directement sur Supabase sans jamais
    // vérifier de doublon. Sans ce garde ICI, un renommage vers un nom déjà
    // pris pouvait donc échouer côté `renommerCategoriePartout` (aucun
    // événement/snapshot mis à jour) tout en réussissant quand même côté
    // `modifierEnveloppes` (la ligne `enveloppes` elle-même renommée en
    // doublon) — réintroduisant exactement P021/P027/P033 par ce chemin.
    // Vérifié AVANT tout appel, synchrone, jamais de course possible.
    if (nouveauNom && nouveauNom !== enveloppeEnEdition.nom) {
      // RÈGLE : ajout du 2026-09-18 (P052, suppression douce) —
      // `!e.supprimeeLe` exclut les catégories masquées, cf. RÈGLE
      // identique dans app/store.ts::ajouterEnveloppe.
      const nomNormalise = nouveauNom.toLowerCase();
      const maintenantControle = new Date();
      const collision = enveloppes.some(
        (e) =>
          e.id !== enveloppeEnEdition.id &&
          e.nom.trim().toLowerCase() === nomNormalise &&
          nomReservePar(
            e,
            maintenantControle.getFullYear(),
            maintenantControle.getMonth(),
          ),
      );
      if (collision) {
        signalerErreurSync("Ce nom de catégorie existe déjà.");
        return;
      }
    }
    if (nouveauNom && nouveauNom !== enveloppeEnEdition.nom) {
      objStore.renommerCategoriePartout(enveloppeEnEdition.nom, nouveauNom);
    }
    // RÈGLE À NE JAMAIS CASSER — STATUT D'UNE ENTRÉE RECALCULÉ AU
    // CHANGEMENT DE DATE (P081, 2026-11-10) : le statut "reçue" se lit sur
    // `depense !== 0` (utils/budget.ts::statutAffichageEntree), posé par
    // verifierEcheancesFixes dès que la date est atteinte. Repousser la
    // date dans le futur doit donc remettre l'entrée "à venir" (depense 0,
    // payee false) — sinon une CAF reçue le 1er, décalée au 5, restait
    // "reçue". Date ramenée à aujourd'hui/passé : verifierEcheancesFixes la
    // remet "reçue" au prochain passage, exactement comme à la création.
    // Date inchangée : payee conservé (avant, toute édition d'une Entrée
    // le remettait à undefined malgré un montant reçu).
    // RÈGLE À NE JAMAIS CASSER — PAS DE BASCULE DÉPENSE ↔ ENTRÉE SUR UNE
    // CATÉGORIE QUI PORTE DÉJÀ DE L'ARGENT (P082, 2026-11-10) : `depense`
    // d'une Variable/Fixe (somme des dépenses) deviendrait sinon un revenu
    // "reçu", et inversement — et ses transactions resteraient rattachées à
    // une entrée d'argent.
    const basculeEntree =
      (typeTemp === "Entrée") !== (enveloppeEnEdition.type === "Entrée");
    if (
      basculeEntree &&
      (enveloppeEnEdition.depense !== 0 ||
        objStore.transactions.some(
          (t) => t.enveloppeId === enveloppeEnEdition.id,
        ))
    ) {
      Alert.alert(
        "Type non modifiable",
        enveloppeEnEdition.type === "Entrée"
          ? "Cette entrée d'argent a déjà été reçue : elle ne peut pas devenir une catégorie de dépense. Crée plutôt une nouvelle catégorie."
          : "Cette catégorie contient déjà des dépenses : elle ne peut pas devenir une entrée d'argent. Crée plutôt une nouvelle entrée d'argent.",
      );
      return;
    }
    const aujourdhuiEdition = new Date();
    aujourdhuiEdition.setHours(0, 0, 0, 0);
    const entreeRepasseeAVenir =
      typeTemp === "Entrée" &&
      !!dateTemp &&
      dateTemp !== enveloppeEnEdition.dateFixe &&
      parseDateFixeLocale(dateTemp) > aujourdhuiEdition;
    setEnveloppes(
      enveloppes.map((e) =>
        e.id === enveloppeEnEdition.id
          ? {
              ...e,
              ...(entreeRepasseeAVenir
                ? { depense: 0 }
                : typeTemp === "Entrée" &&
                    e.depense !== 0 &&
                    parseMontant(montantRecuTemp) > 0
                  ? { depense: parseMontant(montantRecuTemp) }
                  : {}),
              nom: nouveauNom || e.nom,
              budget: parseMontant(budgetTemp) || 0,
              couleur: couleurTemp,
              type: typeTemp,
              // RÈGLE : pour "Entrée", `recurrente` (le mécanisme RÉEL de
              // reconduction mensuelle de l'enveloppe, cf.
              // archiverMoisActuelInterne dans app/store.ts, qui filtre sur
              // e.recurrente) est piloté par le même toggle "Se répète
              // chaque mois" que repeteChaqueMois (affichage Planning) —
              // un seul toggle pour une seule notion de récurrence, cf.
              // suppression du toggle "Récurrente" dédoublé pour ce type.
              recurrente:
                typeTemp === "Variable"
                  ? recurrenteTemp
                  : typeTemp === "Entrée"
                    ? repeteChaqueMoisTemp
                    : false,
              frequenceJours:
                typeTemp === "Variable" && recurrenteTemp ? 30 : undefined,
              dateFixe:
                typeTemp === "Fixe" || typeTemp === "Entrée"
                  ? dateTemp
                  : undefined,
              payee:
                typeTemp === "Fixe"
                  ? (e.payee ?? false)
                  : typeTemp === "Entrée"
                    ? entreeRepasseeAVenir
                      ? false
                      : e.type === "Entrée"
                        ? e.payee
                        : undefined
                    : undefined,
              repeteChaqueMois:
                typeTemp === "Fixe" || typeTemp === "Entrée"
                  ? repeteChaqueMoisTemp
                  : undefined,
              afficherDansPlanning:
                typeTemp === "Fixe" || typeTemp === "Entrée"
                  ? afficherPlanningTemp
                  : undefined,
              // Une catégorie Variable qui devient non récurrente ici et
              // n'a encore jamais eu de mois de comptage (ex: elle était
              // récurrente depuis sa création, donc jamais concernée par le
              // backfill) est rattachée à maintenant, pour ne pas
              // disparaître immédiatement de "Tes catégories" au moment de
              // cet enregistrement. Une catégorie déjà non récurrente garde
              // son mois de comptage existant, même modifiée par ailleurs —
              // sinon toute retouche (couleur, budget...) la "ressusciterait"
              // en repoussant indéfiniment son expiration.
              moisComptage:
                typeTemp === "Variable" && !recurrenteTemp && !e.moisComptage
                  ? premierJourMoisISO(new Date())
                  : e.moisComptage,
              // RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel (app/store.ts)
              // — pertinent uniquement pour une Entrée récurrente, jamais
              // conservé si le toggle "Se répète chaque mois" est désactivé
              // (sinon une valeur orpheline resterait en base, invisible
              // dans ce formulaire, mais reprise à la prochaine réactivation
              // du toggle sans que l'utilisateur ne l'ait jamais revue).
              montantHabituel:
                typeTemp === "Entrée" && repeteChaqueMoisTemp
                  ? montantHabituelDepuisTexte(montantHabituelTemp)
                  : undefined,
            }
          : e,
      ),
    );
    setModalEnveloppeVisible(false);
  };

  const fermerModalEnveloppeAvecSauvegarde = () => {
    sauvegarderEnveloppe();
    setModalEnveloppeVisible(false);
  };

  // RÈGLE À NE JAMAIS CASSER — SUPPRESSION D'UNE CATÉGORIE AVEC DÉPENSES CE
  // MOIS-CI (P085, demande du 2026-11-10) : trois issues explicites —
  //   1. "Supprimer la catégorie seulement" : comportement P052/P084, les
  //      dépenses restent comptées (sous "Catégories supprimées" dans Stats) ;
  //   2. "Déplacer les dépenses…" : chaque transaction du mois passe par
  //      objStore.modifierTransaction (seul chemin autorisé pour `depense`),
  //      PUIS la catégorie est supprimée — jamais si un déplacement échoue ;
  //   3. "Supprimer aussi les dépenses" : seconde confirmation (irréversible),
  //      puis objStore.supprimerTransaction (filtre user_id + audit) une par
  //      une, puis la catégorie.
  // Les dépenses des mois archivés ne sont jamais touchées (historique figé).
  // Ne JAMAIS réintroduire "supprimera aussi toutes les transactions liées"
  // dans le message par défaut (cf. RÈGLE P052).
  const cleMoisCourant = dateVersISO(new Date()).slice(0, 7);
  const transactionsDuMoisDe = (enveloppeId: string) =>
    objStore.transactions.filter(
      (t) => t.enveloppeId === enveloppeId && t.date.startsWith(cleMoisCourant),
    );
  const destinationsDeplacement = enveloppeEnEdition
    ? enveloppes.filter(
        (e) =>
          e.id !== enveloppeEnEdition.id &&
          e.type === "Variable" &&
          estCategorieActiveCeMois(e, maintenant.getFullYear(), maintenant.getMonth()),
      )
    : [];

  const supprimerCategorieSeule = (id: string) => {
    objStore.supprimerEnveloppe(id);
    setChoixDeplacementVisible(false);
    setModalEnveloppeVisible(false);
  };

  const deplacerPuisSupprimer = async (destination: Enveloppe) => {
    if (!enveloppeEnEdition || suppressionEnCours) return;
    const source = enveloppeEnEdition;
    setSuppressionEnCours(true);
    for (const tx of transactionsDuMoisDe(source.id)) {
      const ok = await objStore.modifierTransaction(
        tx.id,
        tx.nom,
        tx.montant,
        destination.id,
        tx.date,
        tx.attribueA,
      );
      if (!ok) {
        setSuppressionEnCours(false);
        Alert.alert(
          "Déplacement interrompu",
          `Certaines dépenses n'ont pas pu être déplacées vers « ${destination.nom} ». La catégorie « ${source.nom} » n'a pas été supprimée.`,
        );
        return;
      }
    }
    setSuppressionEnCours(false);
    supprimerCategorieSeule(source.id);
  };

  const supprimerAvecDepenses = (cible: Enveloppe) => {
    const txs = transactionsDuMoisDe(cible.id);
    const total = txs.reduce((acc, t) => acc + t.montant, 0);
    Alert.alert(
      "Supprimer aussi les dépenses ?",
      `${txs.length} dépense${txs.length > 1 ? "s" : ""} de ce mois (${formaterEuros(total)}) ser${txs.length > 1 ? "ont" : "a"} définitivement supprimée${txs.length > 1 ? "s" : ""}, avec la catégorie « ${cible.nom} ». Cette action est irréversible.`,
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Tout supprimer",
          style: "destructive",
          onPress: () => {
            txs.forEach((t) => objStore.supprimerTransaction(t.id));
            supprimerCategorieSeule(cible.id);
          },
        },
      ],
    );
  };

  const supprimerEnveloppe = () => {
    if (!enveloppeEnEdition) return;
    const cible = enveloppeEnEdition;
    const avecDepensesCeMois =
      cible.type === "Variable" && transactionsDuMoisDe(cible.id).length > 0;
    if (avecDepensesCeMois) {
      Alert.alert(
        `Supprimer "${cible.nom}" ?`,
        "Cette catégorie contient des dépenses ce mois-ci. Que veux-tu en faire ?",
        [
          ...(destinationsDeplacement.length > 0
            ? [
                {
                  text: "Déplacer les dépenses vers une autre catégorie",
                  onPress: () => setChoixDeplacementVisible(true),
                },
              ]
            : []),
          {
            text: "Supprimer aussi les dépenses",
            style: "destructive" as const,
            onPress: () => supprimerAvecDepenses(cible),
          },
          {
            text: "Supprimer la catégorie seulement",
            onPress: () => supprimerCategorieSeule(cible.id),
          },
          { text: "Annuler", style: "cancel" as const },
        ],
      );
      return;
    }
    // RÈGLE : texte mis à jour le 2026-09-18 (P052, suppression douce —
    // cf. RÈGLE détaillée dans app/store.ts::supprimerEnveloppe) — l'ancien
    // texte ("supprimera aussi toutes les transactions liées") est devenu
    // FAUX : les dépenses déjà enregistrées ne sont plus jamais supprimées,
    // elles restent comptabilisées. Ne jamais réintroduire cette mention.
    Alert.alert(
      `Supprimer "${cible.nom}" ?`,
      "Cette catégorie ne sera plus disponible pour de nouvelles dépenses. Les dépenses déjà enregistrées restent comptabilisées et consultables dans ton historique.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: () => supprimerCategorieSeule(cible.id),
        },
      ],
    );
  };

  // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug P041) :
  // `objStore.supprimerObjectif` était appelée directement au tap, sans
  // confirmation, aux 3 endroits qui la déclenchent — violation directe de
  // la règle CLAUDE.md ("confirmation utilisateur explicite avant
  // déclenchement ... pour toute suppression visible de l'utilisateur —
  // catégorie, transaction, objectif, événement"), déjà respectée pour
  // `supprimerEnveloppe` juste au-dessus. Un objectif peut représenter des
  // mois de contributions — jamais de suppression silencieuse.
  const confirmerSuppressionObjectif = (
    id: string,
    nom: string,
    apresSuppression?: () => void,
  ) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    Alert.alert(
      `Supprimer "${nom}" ?`,
      "Cette action est définitive — l'objectif disparaîtra de ta liste (les mois déjà archivés le conservent).",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: () => {
            objStore.supprimerObjectif(id);
            apresSuppression?.();
          },
        },
      ],
    );
  };

  // RÈGLE (bug corrigé le 2026-10-09) : signalerErreurSync s'affiche dans un
  // bandeau de (tabs)/_layout.tsx, caché DERRIÈRE les modales de création —
  // un refus (nom déjà pris, connexion) y passait donc inaperçu et le
  // bouton "Ajouter" semblait ne rien faire. Même contrôle de nom que
  // objStore.ajouterEnveloppe (utils/budget.ts::nomReservePar), fait ici
  // pour répondre par une Alert visible au-dessus de la modale.
  const alerterSiCreationRefusee = (nom: string): boolean => {
    const nomNormalise = nom.trim().toLowerCase();
    const maintenantControle = new Date();
    const nomPris = enveloppes.some(
      (e) =>
        e.nom.trim().toLowerCase() === nomNormalise &&
        nomReservePar(
          e,
          maintenantControle.getFullYear(),
          maintenantControle.getMonth(),
        ),
    );
    if (nomPris) {
      Alert.alert(
        "Nom déjà utilisé",
        `Une catégorie « ${nom.trim()} » existe déjà. Choisis un autre nom.`,
      );
    }
    return nomPris;
  };

  const alerterEchecCreation = () => {
    Alert.alert(
      "Catégorie non créée",
      "Impossible d'enregistrer cette catégorie. Vérifie ta connexion et réessaie.",
    );
  };

  const ajouterEnveloppe = async () => {
    if (!nouveauNom || !nouveauBudget || creationEnveloppeEnCours) return;
    if (alerterSiCreationRefusee(nouveauNom)) return;
    setCreationEnveloppeEnCours(true);
    const nouvelle = await objStore.ajouterEnveloppe({
      nom: nouveauNom,
      depense: 0,
      budget: parseMontant(nouveauBudget),
      couleur: nouvelleCouleur,
      type: nouveauType,
      // RÈGLE : même principe que sauvegarderEnveloppe ci-dessus — un seul
      // toggle "Se répète chaque mois" pour "Entrée", qui pilote à la fois
      // recurrente (reconduction réelle, cf. archiverMoisActuelInterne) et
      // repeteChaqueMois (affichage Planning).
      recurrente:
        nouveauType === "Variable"
          ? estRecurrente
          : nouveauType === "Entrée"
            ? nouveauRepeteChaqueMois
            : false,
      frequenceJours:
        nouveauType === "Variable" && estRecurrente ? 30 : undefined,
      dateFixe:
        nouveauType === "Fixe" || nouveauType === "Entrée"
          ? nouvelleDate
          : undefined,
      payee: nouveauType === "Fixe" ? false : undefined,
      repeteChaqueMois:
        nouveauType === "Fixe" || nouveauType === "Entrée"
          ? nouveauRepeteChaqueMois
          : undefined,
      afficherDansPlanning:
        nouveauType === "Fixe" || nouveauType === "Entrée"
          ? nouveauAfficherPlanning
          : undefined,
      // Une catégorie Variable non récurrente n'a pas de date naturelle
      // (contrairement à Fixe/Entrée qui ont dateFixe) — on la rattache
      // explicitement à son mois de création pour qu'elle expire
      // correctement de "Tes catégories" une fois ce mois passé si elle
      // n'est pas récurrente (cf. utils/budget.ts:estCategorieActiveCeMois).
      // Entrée datée d'un mois passé : comptée pour le mois en cours, cf.
      // RÈGLE "PAS D'ENTRÉE COMPTÉE POUR UN MOIS PASSÉ" (sinon son mois de
      // comptage serait déduit de cette date passée).
      moisComptage:
        nouveauType === "Variable" ||
        (nouveauType === "Entrée" && estDansUnMoisPasse(nouvelleDate))
          ? premierJourMoisISO(new Date())
          : undefined,
      // RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel (app/store.ts).
      montantHabituel:
        nouveauType === "Entrée" && nouveauRepeteChaqueMois
          ? montantHabituelDepuisTexte(nouveauMontantHabituel)
          : undefined,
    });
    setCreationEnveloppeEnCours(false);
    if (!nouvelle) {
      alerterEchecCreation();
      return;
    }
    setNouveauNom("");
    setNouveauBudget("");
    setNouveauMontantHabituel("");
    setNouvelleCouleur(
      couleurLaPlusDistincte(
        PALETTE_COULEURS,
        enveloppes.map((e) => e.couleur),
      ),
    );
    setPaletteOuverteNouvelle(false);
    setNouveauType("Variable");
    setEstRecurrente(false);
    setNouvelleDate(dateVersISO(new Date()));
    setNouveauRepeteChaqueMois(false);
    setNouveauAfficherPlanning(false);
    setModalAjoutVisible(false);
  };

  const fermerModalAjoutAvecSauvegarde = () => {
    ajouterEnveloppe();
    setModalAjoutVisible(false);
  };

  const ajouterEntreeBudget = async () => {
    if (
      !nomEntreeBudget ||
      !montantEntreeBudget ||
      creationEntreeBudgetEnCours
    )
      return;
    if (alerterSiCreationRefusee(nomEntreeBudget)) return;
    setCreationEntreeBudgetEnCours(true);
    const nouvelle = await objStore.ajouterEnveloppe({
      nom: nomEntreeBudget,
      depense: 0,
      budget: parseMontant(montantEntreeBudget),
      couleur: couleurEntreeBudget,
      type: "Entrée",
      recurrente: recurrenteEntreeBudget,
      dateFixe: dateEntreeBudget,
      // RÈGLE (2026-10-09) : une Entrée datée apparaît dans Planning à sa
      // date de réception (ce formulaire n'a pas d'interrupteur dédié).
      afficherDansPlanning: true,
      // Filet de sécurité, cf. RÈGLE "PAS D'ENTRÉE COMPTÉE POUR UN MOIS
      // PASSÉ" : jamais un mois de comptage antérieur au mois en cours.
      moisComptage: estDansUnMoisPasse(moisComptageEntreeBudget)
        ? premierJourMoisISO(new Date())
        : moisComptageEntreeBudget,
      // RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel (app/store.ts).
      montantHabituel: recurrenteEntreeBudget
        ? montantHabituelDepuisTexte(montantHabituelEntreeBudget)
        : undefined,
    });
    setCreationEntreeBudgetEnCours(false);
    if (!nouvelle) {
      alerterEchecCreation();
      return;
    }
    setNomEntreeBudget("");
    setMontantEntreeBudget("");
    setDateEntreeBudget(dateVersISO(new Date()));
    setMoisComptageEntreeBudget(premierJourMoisISO(new Date()));
    setRecurrenteEntreeBudget(false);
    setMontantHabituelEntreeBudget("");
    setCouleurEntreeBudget(
      couleurLaPlusDistincte(
        PALETTE_COULEURS,
        enveloppes.map((e) => e.couleur),
      ),
    );
    setPaletteOuverteEntreeBudget(false);
    setModalAjoutEntreeBudgetVisible(false);
  };

  const fermerModalAjoutEntreeBudgetAvecSauvegarde = () => {
    ajouterEntreeBudget();
    setModalAjoutEntreeBudgetVisible(false);
  };

  // Bouton "+" flottant : menu à 2 choix réutilisant les formulaires déjà
  // existants (dépense = Budget, entrée = carte Budget d'Aperçu) au lieu
  // d'en dupliquer un troisième.
  const ouvrirAjoutDepenseDepuisFab = () => {
    setFabMenuOuvert(false);
    if (bloquerSiInvite(isGuest, router)) return;
    router.push({ pathname: "/budget", params: { ouvrirAjout: "1" } });
  };

  const ouvrirAjoutEntreeDepuisFab = () => {
    setFabMenuOuvert(false);
    if (bloquerSiInvite(isGuest, router)) return;
    setDateEntreeBudget(dateVersISO(new Date()));
    setMoisComptageEntreeBudget(premierJourMoisISO(new Date()));
    setModalAjoutEntreeBudgetVisible(true);
  };

  // RÈGLE À NE JAMAIS CASSER — ÉPARGNE LIBRE ≠ OBJECTIFS (bug corrigé le
  // 2026-10-10, "400 € épargne + 200 € objectif affichait 400 € immobilisés
  // au lieu de 600 €") : `epargneMois` (store) est le TOTAL mis de côté ce
  // mois, versements aux objectifs COMPRIS (ajouterFondsObjectif,
  // verifierVersementsObjectifs et la création d'objectif l'incrémentent).
  // Le champ de cette modale ne représente QUE l'épargne libre (hors
  // objectifs) : prérempli avec total − versements du mois, et à
  // l'enregistrement total = saisie + versements du mois. Saisir le total
  // directement écrasait les versements aux objectifs. Versements de TOUS
  // les objectifs (clôturés compris : leurs versements du mois sont dans le
  // total). Modèle de données inchangé.
  const versementsObjectifsDuMois = objStore.objectifs.reduce(
    (acc, o) => acc + o.contributionMois,
    0,
  );
  // Arrondi au centime (revue du 2026-10-10) : une soustraction de
  // décimaux pouvait préremplir "100.04999999999998".
  const epargneLibreActuelle = arrondirMontant(
    Math.max(0, objStore.epargneMois - versementsObjectifsDuMois),
  );
  const ouvrirModalEpargne = () => {
    setEpargneTemp(String(epargneLibreActuelle));
    setVueModal("liste");
    setModalEpargneVisible(true);
  };

  // RÈGLE (revue sécurité du 2026-10-10) : la fermeture de cette modale
  // n'écrit l'épargne QUE si elle a réellement changé — elle écrivait à
  // chaque fermeture, même sans modification (écriture inutile pour tous,
  // et écriture d'un compte invité en lecture seule). Un invité qui a
  // modifié le montant voit "Créer mon compte" au lieu d'un enregistrement ;
  // il garde l'accès en lecture à son épargne et ses objectifs.
  const sauvegarderEtFermerEpargne = () => {
    const nouvelleEpargneLibre = arrondirMontant(parseMontant(epargneTemp) || 0);
    setModalEpargneVisible(false);
    // Changement réel de l'épargne LIBRE seulement (cf. RÈGLE ci-dessus) —
    // comparer au total réécrirait sinon un total < versements (cas P013)
    // sans aucune saisie de l'utilisateur.
    if (nouvelleEpargneLibre === epargneLibreActuelle) return;
    if (bloquerSiInvite(isGuest, router)) return;
    objStore.modifierEpargneMois(
      arrondirMontant(nouvelleEpargneLibre + versementsObjectifsDuMois),
    );
  };

  const fermerModalEpargneAvecSauvegarde = () => {
    if (vueModal === "liste") {
      sauvegarderEtFermerEpargne();
    } else {
      sauvegarderObjectif();
    }
  };

  const resetFormObjectif = () => {
    setNomObjectif("");
    setCibleObjectif("");
    setMontantInitialObjectif("");
    setCouleurObjectif(PALETTE_COULEURS[0]);
    setRecurrentObjectif(false);
    setMontantMensuelObjectif("");
    setJourDuMoisObjectif("1");
    setCalendrierJourOuvert(false);
    setMontantAjoutObjectif("");
  };

  const ouvrirCreationObjectif = () => {
    if (bloquerSiInvite(isGuest, router)) return;
    setObjectifEnEdition(null);
    resetFormObjectif();
    setVueModal("form");
  };

  const ouvrirEditionObjectif = (obj: Objectif) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    setObjectifEnEdition(obj);
    setNomObjectif(obj.nom);
    setCibleObjectif(String(obj.cible));
    setMontantInitialObjectif("");
    setCouleurObjectif(obj.couleur);
    setRecurrentObjectif(obj.recurrent ?? false);
    setMontantMensuelObjectif(
      obj.montantMensuel ? String(obj.montantMensuel) : "",
    );
    setJourDuMoisObjectif(obj.jourDuMois ? String(obj.jourDuMois) : "1");
    setCalendrierJourOuvert(false);
    setMontantAjoutObjectif("");
    setVueModal("form");
  };

  const sauvegarderObjectif = async () => {
    if (!nomObjectif || !cibleObjectif || sauvegardeObjectifEnCours) return;
    const cible = parseMontant(cibleObjectif) || 0;
    const montantMensuel = recurrentObjectif
      ? parseMontant(montantMensuelObjectif) || 0
      : undefined;
    const jourDuMois = recurrentObjectif
      ? Math.min(28, Math.max(1, parseInt(jourDuMoisObjectif, 10) || 1))
      : undefined;

    if (objectifEnEdition) {
      objStore.modifierObjectif(objectifEnEdition.id, {
        nom: nomObjectif,
        cible,
        couleur: couleurObjectif,
        recurrent: recurrentObjectif,
        montantMensuel,
        jourDuMois,
      });
    } else {
      setSauvegardeObjectifEnCours(true);
      const nouvel = await objStore.ajouterObjectif(
        nomObjectif,
        cible,
        parseMontant(montantInitialObjectif) || 0,
        couleurObjectif,
        recurrentObjectif,
        montantMensuel,
        jourDuMois,
      );
      setSauvegardeObjectifEnCours(false);
      if (!nouvel) return;
    }
    resetFormObjectif();
    setObjectifEnEdition(null);
    setVueModal("liste");
  };

  const ajouterFondsObjectif = () => {
    if (!objectifEnEdition || !montantAjoutObjectif) return;
    objStore.ajouterFondsObjectif(
      objectifEnEdition.id,
      parseMontant(montantAjoutObjectif) || 0,
    );
    setMontantAjoutObjectif("");
  };

  const ouvrirVersementPonctuel = (obj: Objectif) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    setObjectifPourVersement(obj);
    setMontantVersementPonctuel("");
  };

  const fermerVersementPonctuel = () => {
    setObjectifPourVersement(null);
    setMontantVersementPonctuel("");
  };

  const confirmerVersementPonctuel = () => {
    if (!objectifPourVersement) return;
    const montant = parseMontant(montantVersementPonctuel) || 0;
    if (montant <= 0) return;
    objStore.ajouterVersementPonctuel(objectifPourVersement.id, montant);
    fermerVersementPonctuel();
  };

  // RÈGLE : type partagé par renderCarteEnveloppe et le calcul d'"Équilibre
  // du mois" ci-dessous — tous deux ont besoin de relire les champs
  // CategorieFusionnee sur des lignes typées Enveloppe[] par la RÈGLE "MÊME
  // JSX POUR MOI ET PARTAGÉ" (enveloppesAffichees/enveloppesTriees* restent
  // typées Enveloppe[] même quand elles contiennent réellement des
  // CategorieFusionnee, cf. définition d'enveloppesAffichees plus haut).
  type EnveloppeAvecFusion = Enveloppe &
    Partial<
      Pick<
        CategorieFusionnee,
        "badge" | "fusionnee" | "moiIds" | "moiPartage" | "moiDepense" | "partenaireDepense"
      >
    >;

  // RÈGLE À NE JAMAIS CASSER — MÊME CARTE POUR "MOI" ET "PARTAGÉ" : accepte
  // en plus, optionnellement, les champs de CategorieFusionnee
  // (utils/espacePartage.ts) — présents à l'exécution uniquement quand
  // `env` vient de `categoriesFusionnees` (vue "partage"), jamais pour une
  // vraie Enveloppe personnelle. En vue "partage", la carte entière devient
  // non éditable (RÈGLE : lecture seule partout, y compris les catégories
  // non fusionnées — pas d'id réel unique pour une ligne fusionnée, cf.
  // décision explicite du 2026-09-04) ; seul le badge d'attribution reste
  // tappable pour basculerPartageCategorie, et une barre de contribution
  // bleu/violet s'ajoute sous la jauge pour les catégories fusionnées.
  // `pleineLargeur` (bureau web, colonnes de la vue partagée) : la carte
  // occupe toute sa colonne au lieu d'une cellule de grille à 48 %.
  const renderCarteEnveloppe = (
    env: EnveloppeAvecFusion,
    pleineLargeur: boolean = false,
  ) => {
    // RÈGLE À NE JAMAIS CASSER — garde `budget > 0` (bug P011, 2026-09-16) :
    // budget=0 est atteignable en pratique (catégorie créée/éditée sans
    // montant saisi) — sans cette garde, `0/0*100 = NaN`. Toujours
    // appliquée au pourcentage affiché (la jauge a été retirée le
    // 2026-11-28).
    // RÈGLE À NE JAMAIS CASSER — CATÉGORIES "PLUS LÉGÈRES" (vue partagée) :
    // demande explicite de simplification — plus de grosse jauge bleu/violet
    // systématique ni de tap pour bascule %/€ (l'ancien contributionEnPourcentage
    // a été retiré, retiré aussi de son state) ; uniquement pour une
    // catégorie fusionnée avec un vrai split (les deux côtés > 0 ce mois-ci,
    // même garde qu'avant) : un texte discret ("[Prénom] X% · Moi Y%") sur
    // toutes (la mini barre de contribution a été retirée le 2026-11-28,
    // demande explicite : plus aucune jauge sur ces cartes). Catégorie non
    // fusionnée (badge "Moi"/"[Prénom]" seul, cf. JSX plus haut) : aucun
    // texte ni barre, jamais concernée par ce bloc.
    const afficherContribution =
      affichagePartage &&
      !!env.fusionnee &&
      (env.moiDepense ?? 0) > 0 &&
      (env.partenaireDepense ?? 0) > 0;
    const pctMoi =
      env.depense > 0 ? ((env.moiDepense ?? 0) / env.depense) * 100 : 0;
    const pctPartenaire = 100 - pctMoi;
    // Badges à droite du nom (répétition, bascule partage…) et contenu
    // de la carte : partagés entre la carte mobile et la pilule bureau
    // web (2026-11-29) — jamais dupliqués.
    const badgesCarte = (
      <>
            {/* Bureau web, colonnes Moi | Partenaire | Commun (pleineLargeur,
                2026-11-28) : étiquette redondante retirée — la colonne dit
                déjà à qui est la catégorie. Pour MES catégories, la bascule
                personnel/commun reste disponible via une petite icône
                (même action, même libellé d'accessibilité). */}
            {affichagePartage && env.badge && pleineLargeur ? (
              env.moiIds && env.moiIds.length > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.basculePartageIcone}
                  onPress={() =>
                    basculerPartageCategorie(env.moiIds!, !env.moiPartage)
                  }
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    env.moiPartage
                      ? `Passer ${env.nom} en personnel`
                      : `Passer ${env.nom} en commun`
                  }
                >
                  <Ionicons
                    name={env.moiPartage ? "people-outline" : "person-outline"}
                    size={14}
                    color={C.texteMuted}
                  />
                </TouchableOpacity>
              ) : null
            ) : affichagePartage && env.badge ? (
              env.moiIds && env.moiIds.length > 0 ? (
                <TouchableOpacity
                  activeOpacity={0.7}
                  style={[
                    styles.badgePartageMini,
                    { backgroundColor: env.badge.couleur },
                  ]}
                  onPress={() =>
                    basculerPartageCategorie(env.moiIds!, !env.moiPartage)
                  }
                  accessibilityRole="button"
                  accessibilityLabel={
                    env.moiPartage
                      ? `Passer ${env.nom} en personnel`
                      : `Passer ${env.nom} en commun`
                  }
                >
                  <Text style={styles.badgePartageMiniTexte}>
                    {env.badge.texte}
                  </Text>
                </TouchableOpacity>
              ) : (
                <View
                  style={[
                    styles.badgePartageMini,
                    { backgroundColor: env.badge.couleur },
                  ]}
                >
                  <Text style={styles.badgePartageMiniTexte}>
                    {env.badge.texte}
                  </Text>
                </View>
              )
            ) : !affichagePartage && env.type === "Fixe" ? (
              <View style={styles.badgesRow}>
                {/* Badge payée/à venir retiré le 2026-11-19 : le statut est
                    désormais porté par MontantFixe, à droite de la carte. */}
                {env.repeteChaqueMois && (
                  <View
                    style={[
                      styles.recurrenceBadge,
                      { backgroundColor: C.iconeBoutonFond },
                    ]}
                  >
                    <Ionicons name="repeat" size={12} color={C.texte} />
                  </View>
                )}
              </View>
            ) : !affichagePartage && env.type === "Entrée" ? (
              <View style={styles.badgesRow}>
                {env.dateFixe && (
                  <View
                    style={[
                      styles.recurrenceBadge,
                      { backgroundColor: C.vertLight },
                    ]}
                  >
                    <Ionicons name="calendar-outline" size={12} color={C.vertText} />
                  </View>
                )}
                {env.recurrente && (
                  <View
                    style={[
                      styles.recurrenceBadge,
                      { backgroundColor: C.iconeBoutonFond },
                    ]}
                  >
                    <Ionicons name="repeat" size={12} color={C.texte} />
                  </View>
                )}
              </View>
            ) : (
              !affichagePartage &&
              env.recurrente && (
                <View
                  style={[
                    styles.recurrenceBadge,
                    { backgroundColor: C.iconeBoutonFond },
                  ]}
                >
                  <Ionicons name="repeat" size={12} color={C.texte} />
                </View>
              )
            )}
      </>
    );
    const contenuCarte = (
      <>
        {estBureauWeb ? (
          <EnTetePilule
            donnees={env}
            icone={iconePour(env.id, env.nom)}
            onModifierIcone={() =>
              setIconeEnEdition({ id: env.id, nom: env.nom, couleur: env.couleur })
            }
            droite={
              <>
                {badgesCarte}
                {/* Catégorie dépassée (≥ 100 %) : lien vers Budget, la
                    carte elle-même garde l'ouverture de son édition. */}
                {env.type === "Variable" && env.budget > 0 && env.depense >= env.budget && (
                  <TouchableOpacity
                    onPress={() => router.navigate("/budget")}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="link"
                    accessibilityLabel={`${env.nom} dépasse son budget — voir dans Budget`}
                  >
                    <Ionicons name="arrow-forward-circle" size={16} color="#E05C4B" />
                  </TouchableOpacity>
                )}
              </>
            }
          />
        ) : (
          <>
        <View
          style={[
            styles.typePastille,
            {
              backgroundColor:
                env.type === "Entrée" ? C.accentLight : C.peachLight,
            },
          ]}
        >
          <Ionicons
            name={env.type === "Entrée" ? "add" : "remove"}
            size={13}
            color={env.type === "Entrée" ? C.accentText : C.peachText}
          />
        </View>
        <View style={styles.envRow}>
          <View style={styles.envNomRow}>
            <Text style={[styles.envNom, { color: C.texte }]} numberOfLines={1}>
              {env.nom}
            </Text>
            {badgesCarte}
          </View>
          {/* Fixe : statut binaire payée/prévue, jamais une jauge — cf.
              RÈGLE dans components/MontantFixe.tsx (2026-11-19). */}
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
                {
                  // Couleurs de statut (RÈGLE couleurMontantStatut) :
                  // reçu = vert, sinon neutre / orange / rouge.
                  color:
                    env.type === "Entrée"
                      ? env.depense !== 0
                        ? C.vertText
                        : C.texteMuted
                      : couleurMontantStatut(env.depense, env.budget, C.texte),
                },
              ]}
            >
              {/* P082 : une Entrée est un montant simple (reçu, ou prévu si
                  pas encore reçu), jamais une jauge "1920 € / 1920 €". */}
              {env.type === "Entrée"
                ? env.depense !== 0
                  ? `+${formaterEuros(env.depense)}`
                  : `${formaterEuros(env.budget)} prévus`
                : `${formaterEuros(env.depense)} / ${formaterEuros(env.budget)}`}
            </Text>
          )}
        </View>
        {/* RÈGLE : masquée pour une catégorie INDIVIDUELLE (non fusionnée)
            en vue partagée (demande explicite, point 4) — reste affichée
            pour une catégorie Commune, et inchangée en vue personnelle.
            Jamais pour une Entrée (P082) ni pour une Fixe (statut
            binaire, cf. components/MontantFixe.tsx). */}
        {/* RÈGLE (demande explicite du 2026-11-28, mobile + bureau) : plus
            de jauge sur les cartes catégorie d'Aperçu — remplacée par le
            pourcentage RÉEL du budget consommé (non plafonné : un
            dépassement s'affiche > 100 %, en couleur d'alerte). Mêmes
            conditions d'affichage que l'ancienne jauge. */}
        {env.type === "Variable" && !(affichagePartage && !env.fusionnee) && (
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
        {afficherContribution && (
          <Text
            style={[styles.contributionTexteDiscret, { color: C.texteMuted }]}
          >
            {membrePartenaire?.prenom || "Partenaire"}{" "}
            {Math.round(pctPartenaire)}% · Moi {Math.round(pctMoi)}%
          </Text>
        )}
      </>
    );
    return (
      <SurvolBureau key={env.id} actif={estBureauWeb}>
      <TouchableOpacity
        key={env.id}
        style={[
          styles.envCard,
          grilleTablette && !pleineLargeur && styles.envCardTablette,
          // Carte "pilule" partout (bureau web 2026-11-29, mobile et vue
          // partagée 2026-12-13), cf. components/PiluleEnveloppe.tsx.
          styles.piluleCarteBureau,
          { backgroundColor: C.carte },
        ]}
        activeOpacity={affichagePartage ? 1 : 0.7}
        disabled={affichagePartage}
        onPress={affichagePartage ? undefined : () => ouvrirEditionEnveloppe(env)}
      >
        {/* Aperçu : ruban en affichage seul (pas de choix d'icône ici). */}
        <PiluleEnveloppe couleur={env.couleur} icone={iconePour(env.id, env.nom)}>
          {contenuCarte}
        </PiluleEnveloppe>
      </TouchableOpacity>
      </SurvolBureau>
    );
  };

  // RÈGLE À NE JAMAIS CASSER — BLOCS D'APERÇU RÉORGANISÉS EN BUREAU WEB
  // (2026-11-27) : hero, conseils, stats, épargne et graphique sont des
  // fonctions de rendu (pas des constantes JSX) pour n'être évaluées QUE
  // dans la branche "données chargées" plus bas — jamais pendant
  // l'attente des données du partenaire. Toujours UN SEUL bloc JSX par
  // section pour "Moi" et "Partagé" (cf. RÈGLE "MÊME JSX"). Mobile :
  // appelées dans l'ordre d'origine, aucune vue ajoutée. Bureau web :
  // 2 colonnes (gauche hero/stats/épargne, droite conseils/graphique).
  const rendreBlocHero = () => (
        <>
        <CibleTutoriel
          id="reste-estime"
          onMesure={mesurerCibleTutoriel}
          cleFocus={cleFocusTutoriel}
        >
        <View
          style={[
            styles.hero,
            estBureauWeb && styles.heroBureau,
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
          {/* Titre + bulle d'info (demande du 2026-10-10) : l'Alert
              reprend en mots la formule de la RÈGLE "HERO D'APERÇU". */}
          <View style={styles.heroLabelLigne}>
            <Text
              style={[
                styles.heroLabel,
                styles.heroLabelDansLigne,
                { color: theme === "sombre" ? "rgba(255,255,255,0.6)" : C.texteMuted },
              ]}
            >
              {heroResteLabel}
            </Text>
            {/* Bureau web : bulle au survol (cf. components/BulleSurvol). */}
            <BulleSurvol
              actif={estBureauWeb}
              titre={"Comment est calculé ce montant ?"}
              texte={"Le reste estimé fin de mois correspond à ce que tu as déjà reçu ce mois-ci, moins tes dépenses, ton argent immobilisé (épargne et objectifs) et les dépenses encore prévues dans tes catégories, plus les entrées d'argent que tu attends encore ce mois-ci. C'est une projection de ce qu'il te restera en fin de mois si tes habitudes restent les mêmes."}
            >
            <TouchableOpacity
              onPress={() =>
                Alert.alert(
                  "Comment est calculé ce montant ?",
                  "Le reste estimé fin de mois correspond à ce que tu as déjà reçu ce mois-ci, moins tes dépenses, ton argent immobilisé (épargne et objectifs) et les dépenses encore prévues dans tes catégories, plus les entrées d'argent que tu attends encore ce mois-ci. C'est une projection de ce qu'il te restera en fin de mois si tes habitudes restent les mêmes.",
                  [{ text: "Compris" }],
                )
              }
              activeOpacity={0.6}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Comment est calculé ce montant ?"
            >
              <Ionicons
                name="information-circle-outline"
                size={14}
                color={C.texteMuted}
              />
            </TouchableOpacity>
            </BulleSurvol>
          </View>
          <NombreAnime
            valeur={heroResteValeur}
            style={[
              styles.heroAmount,
              {
                color:
                  theme === "sombre"
                    ? heroResteCouleurSombre
                    : heroResteCouleurClair,
              },
            ]}
          />
          <View style={styles.heroResteDetails}>
            {lignePrecisionHero !== null && (
              <Text
                style={[
                  styles.heroARecevoir,
                  { color: theme === "sombre" ? C.accent : "#1D9E75" },
                ]}
              >
                {lignePrecisionHero}
              </Text>
            )}
            {deltaReste !== null && (
              <View style={[styles.heroDeltaRow, styles.heroDeltaRowDetails]}>
                <Ionicons
                  name={deltaReste >= 0 ? "arrow-up" : "arrow-down"}
                  size={11}
                  color={deltaReste >= 0 ? C.accentText : C.peachText}
                />
                <TouchableOpacity
                  activeOpacity={0.6}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={() => setDeltaRestePourcentage((v) => !v)}
                >
                  <Text
                    style={[
                      styles.heroDeltaTexte,
                      { color: deltaReste >= 0 ? C.accentText : C.peachText },
                    ]}
                  >
                    {deltaRestePourcentage && pctDeltaReste !== null
                      ? `${pctDeltaReste > 0 ? "+" : ""}${pctDeltaReste.toFixed(0)} %`
                      : `${formaterEuros(deltaReste, { signe: true })}`}
                    {" vs mois dernier"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
          <Animated.View
            style={[
              styles.barBg,
              {
                backgroundColor:
                  theme === "sombre" ? "rgba(255,255,255,0.2)" : C.separateur,
              },
              // Bureau web (2026-11-29) : pulsation au clic sur la tuile
              // "Reste estimé" (aucune navigation).
              estBureauWeb && { opacity: pulsationBarreHero },
            ]}
          >
            <Animated.View
              style={[
                styles.barSegment,
                { width: largeurBarSegmentAnimee, backgroundColor: C.accent },
              ]}
            />
            {argentImmobiliseOuvert ? (
              <>
                {epargneGenerique > 0 && (
                  <Animated.View
                    style={[
                      styles.barSegment,
                      { width: largeurEpargneGeneriqueAnimee, backgroundColor: C.purple },
                    ]}
                  />
                )}
                {contributionObjectifsTotal > 0 && (
                  <Animated.View
                    style={[
                      styles.barSegment,
                      { width: largeurObjectifsAnimee, backgroundColor: C.lavande },
                    ]}
                  />
                )}
              </>
            ) : (
              epargneMoisAffiche > 0 && (
                <Animated.View
                  style={[
                    styles.barSegment,
                    { width: largeurEpargneAnimee, backgroundColor: C.purple },
                  ]}
                />
              )
            )}
            {/* Segment "Dépense prévue" — ne jamais retirer cette condition :
                cf. commentaire sur totalDepensePrevue plus haut. Couleur
                pleine mais éclaircie (opacity) plutôt que le SegmentHachure
                (SVG) utilisé avant : RÈGLE À NE JAMAIS CASSER — ce segment
                doit rester une simple Animated.View de couleur, JAMAIS un
                Svg mesuré via onLayout. Les segments "Dépensé"/"Épargne"
                voisins (Animated.View + width interpolée, sans mesure
                intermédiaire) s'affichent de façon fiable ; SegmentHachure
                nécessitait un aller-retour onLayout AVANT de pouvoir
                dessiner quoi que ce soit (Svg exige des dimensions
                numériques, jamais un pourcentage) — sur un vrai appareil,
                ce round-trip pouvait ne jamais aboutir pour une largeur
                pilotée par Animated (useNativeDriver: false, qui mute la
                vue nativement sans toujours redéclencher onLayout), laissant
                le segment invisible malgré un totalDepensePrevue et une
                largeur calculée corrects — symptôme rapporté à plusieurs
                reprises malgré un calcul déjà vérifié correct. Un simple
                remplissage plus clair élimine cette classe de bug : plus
                besoin de mesurer quoi que ce soit avant de s'afficher. */}
            {totalDepensePrevue > 0 && (
              <Animated.View
                style={[
                  styles.barSegment,
                  {
                    width: largeurPrevuAnimee,
                    backgroundColor: C.peach,
                    opacity: 0.35,
                  },
                ]}
              />
            )}
          </Animated.View>
          <View style={styles.heroLegende}>
            <View style={styles.heroLegendeItem}>
              <View
                style={[styles.heroLegendeDot, { backgroundColor: C.accent }]}
              />
              <Text
                style={[
                  styles.heroSub,
                  {
                    color:
                      theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted,
                  },
                ]}
              >
                Dépensé {formaterEuros(totalDepenseEnveloppes)}
              </Text>
            </View>
            {epargneMoisAffiche > 0 && (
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
                    styles.heroSub,
                    {
                      color:
                        theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted,
                    },
                  ]}
                >
                  Argent immobilisé {formaterEuros(epargneMoisAffiche)}
                </Text>
                <Ionicons
                  name={argentImmobiliseOuvert ? "chevron-up" : "chevron-down"}
                  size={11}
                  color={theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted}
                />
              </TouchableOpacity>
            )}
            {argentImmobiliseOuvert && epargneGenerique > 0 && (
              <View style={styles.heroLegendeItem}>
                <View
                  style={[styles.heroLegendeDot, { backgroundColor: C.purple }]}
                />
                <Text
                  style={[
                    styles.heroSub,
                    {
                      color:
                        theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted,
                    },
                  ]}
                >
                  Épargne {formaterEuros(epargneGenerique)}
                </Text>
              </View>
            )}
            {argentImmobiliseOuvert && contributionObjectifsTotal > 0 && (
              <View style={styles.heroLegendeItem}>
                <View
                  style={[styles.heroLegendeDot, { backgroundColor: C.lavande }]}
                />
                <Text
                  style={[
                    styles.heroSub,
                    {
                      color:
                        theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted,
                    },
                  ]}
                >
                  Objectifs {formaterEuros(contributionObjectifsAffichee)}
                </Text>
              </View>
            )}
            {/* Entrée de légende du segment "Dépense prévue" — garder en
                phase avec le segment de la barre ci-dessus (même condition,
                même totalDepensePrevue, même style plus clair plutôt que
                SegmentHachure — cf. RÈGLE sur le segment principal). */}
            {totalDepensePrevue > 0 && (
              <View style={styles.heroLegendeItem}>
                <View
                  style={[
                    styles.heroLegendeDot,
                    { backgroundColor: C.peach, opacity: 0.35 },
                  ]}
                />
                <Text
                  style={[
                    styles.heroSub,
                    {
                      color:
                        theme === "sombre" ? "rgba(255,255,255,0.7)" : C.texteMuted,
                    },
                  ]}
                >
                  Dépense prévue {formaterEuros(totalDepensePrevue)}
                </Text>
              </View>
            )}
          </View>

          <View
            style={[
              styles.lectureBanner,
              theme === "sombre"
                ? { backgroundColor: lecture.couleurTexte + "33" }
                : { backgroundColor: C.fond },
            ]}
          >
            <Text
              style={[
                styles.lectureTexte,
                { color: theme === "sombre" ? lecture.couleurTexte : C.texte },
              ]}
            >
              {lecture.texte}
            </Text>
          </View>
        </View>
        </CibleTutoriel>
        </>
  );
  const rendreBlocConseils = () => (
        <>
        {/* RÈGLE À NE JAMAIS CASSER — CARTE "VOS INSIGHTS ARRIVENT BIENTÔT"
            (demande du 2026-09-13) : remplace ENTIÈREMENT l'affichage normal
            de "Nos conseils" (y compris le conseil de démarrage progressif
            de genererConseilDemarrage, toujours calculé dans `conseils` pour
            compatibilité mais ignoré ici) tant que donneesInsuffisantes est
            vrai — jamais pour un compte invité (déjà exclu de ce
            court-circuit côté genererConseils, cf. RÈGLE là-bas, mais
            revérifié explicitement ici pour que ce soit visible au site de
            rendu). Disparaît automatiquement dès que donneesInsuffisantes
            repasse à false (aucun state local : dérivé à chaque rendu du
            retour de genererConseils). */}
        {donneesInsuffisantes && !isGuest ? (
          <SurvolBureau actif={estBureauWeb}>
          <View
            style={[
              styles.conseilsCard,
              { backgroundColor: C.carte, borderColor: C.carteBorder },
            ]}
          >
            <View style={styles.attenteInsightsRow}>
              <Ionicons name="hourglass-outline" size={20} color="#1D9E75" />
              <View style={styles.attenteInsightsTexte}>
                <Text
                  style={[styles.attenteInsightsTitre, { color: C.texte }]}
                >
                  Tes insights arrivent bientôt
                </Text>
                <Text
                  style={[
                    styles.attenteInsightsDescription,
                    { color: C.texteMuted },
                  ]}
                >
                  Continue à enregistrer tes dépenses. Dès que Vista aura
                  suffisamment de données, il te donnera des conseils
                  personnalisés sur tes habitudes.
                </Text>
              </View>
            </View>
          </View>
          </SurvolBureau>
        ) : (
          conseils.length > 0 && (
            <SurvolBureau actif={estBureauWeb}>
            <View
              style={[
                styles.conseilsCard,
                { backgroundColor: C.carte, borderColor: C.carteBorder },
              ]}
            >
              <Text style={[styles.conseilsLabel, { color: C.texteMuted }]}>
                NOS CONSEILS
              </Text>
              {/* RÈGLE À NE JAMAIS CASSER : le tout premier conseil reste
                  toujours gratuit, quel que soit l'état de déblocage — c'est
                  ce qui donne un aperçu de valeur avant que les suivants ne
                  soient rassemblés derrière un seul cadenas commun (cf.
                  RÈGLE sur insightsDebloque plus haut). */}
              {ligneConseil(conseils[0], 0, C)}
              {conseils.length > 1 && (
                <InsightVerrouille
                  // contenuLibreSansPub() (P078) : sans pubs, libres pour tous.
                  deverrouille={premium || insightsDebloque || contenuLibreSansPub()}
                  onDeverrouille={() => setInsightsDebloque(true)}
                  texteCadenas="Regarder une pub pour voir tes insights"
                >
                  {conseils.slice(1).map((conseil, i) => {
                    const index = i + 1;
                    return ligneConseil(conseil, index, C);
                  })}
                </InsightVerrouille>
              )}
            </View>
            </SurvolBureau>
          )
        )}
        </>
  );
  const rendreBlocStats = () => (
        <>
        <View style={styles.statsRow}>
          <CibleTutoriel
            id="budget"
            onMesure={mesurerCibleTutoriel}
            cleFocus={cleFocusTutoriel}
            style={{ flex: 1 }}
          >
          <SurvolBureau actif={estBureauWeb}>
          <View
            style={[
              styles.statCard,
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
            <View style={styles.statLabelRow}>
              <Text
                style={[
                  styles.statLabel,
                  { color: theme === "sombre" ? C.peach : C.texteMuted },
                ]}
              >
                BUDGET
              </Text>
            </View>
            <Text
              style={[
                styles.statValue,
                { color: theme === "sombre" ? C.peachText : C.texte },
              ]}
            >
              {formaterEuros(disponibleEffectif)}
            </Text>

            {entreesBudgetTriees.length > 0 && (
              <>
                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.statImpactRow}
                  onPress={() => setEntreesBudgetOuvert(!entreesBudgetOuvert)}
                >
                  <Text style={[styles.statImpactTexte, { color: C.vertText }]}>
                    {entreesBudgetTriees.length} entrée
                    {entreesBudgetTriees.length > 1 ? "s" : ""} ce mois-ci
                  </Text>
                  <Text style={[styles.statImpactChevron, { color: C.vertText }]}>
                    {entreesBudgetOuvert ? "▾" : "▸"}
                  </Text>
                </TouchableOpacity>
                {entreesBudgetOuvert && (
                  <View style={styles.statImpactTiroir}>
                    {entreesBudgetTriees.map(({ env: e, statut }) => {
                      const recue = statut === "recue";
                      return (
                        <View key={e.id} style={styles.statImpactLigne}>
                          <Text
                            style={[styles.statImpactLigneNom, { color: C.texte }]}
                            numberOfLines={1}
                          >
                            {e.nom}
                          </Text>
                          <Text
                            style={[
                              styles.statImpactLigneDetail,
                              { color: recue ? C.vertText : C.texteMuted },
                            ]}
                          >
                            {recue ? "+" : ""}
                            {formaterEuros(recue ? e.depense : e.budget)}
                            {e.dateFixe
                              ? ` · ${recue ? "reçu" : "à venir"} ${formaterDateLongue(e.dateFixe)}`
                              : ""}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </>
            )}

            <TouchableOpacity
              style={styles.budgetAjouterBouton}
              activeOpacity={0.7}
              onPress={() => {
                // Compte invité en lecture seule (trouvé en revue sécurité
                // le 2026-10-10 : ce bouton ouvrait le formulaire sans garde).
                if (bloquerSiInvite(isGuest, router)) return;
                setDateEntreeBudget(dateVersISO(new Date()));
                setMoisComptageEntreeBudget(premierJourMoisISO(new Date()));
                setCouleurEntreeBudget(
                  couleurLaPlusDistincte(
                    PALETTE_COULEURS,
                    enveloppes.map((e) => e.couleur),
                  ),
                );
                setModalAjoutEntreeBudgetVisible(true);
              }}
            >
              <Text style={[styles.budgetAjouterTexte, { color: C.purple }]}>
                + Ajouter une entrée
              </Text>
            </TouchableOpacity>

            <View style={styles.budgetReportRow}>
              <View style={styles.budgetReportLabelLigne}>
                <Text
                  style={[styles.budgetReportTexte, { color: C.texteMuted }]}
                >
                  Reporter le reste non dépensé
                </Text>
                <InfoBulle
                  titre="Reporter le reste"
                  texte="Le reste non dépensé de ce mois (Budget moins dépenses moins épargne) est ajouté automatiquement au Budget du mois suivant, sous forme d'une entrée « Report du mois précédent »."
                />
              </View>
              <Switch
                value={objStore.argentDisponibleReportAuto}
                onValueChange={(v) => {
                  // Compte invité en lecture seule (revue sécurité du 2026-10-10).
                  if (bloquerSiInvite(isGuest, router)) return;
                  objStore.modifierReportAutoBudget(v);
                }}
                {...couleursInterrupteur(C)}
              />
            </View>
          </View>
          </SurvolBureau>
          </CibleTutoriel>
        </View>
        </>
  );
  const rendreBlocEpargne = () => (
        <>
        <CibleTutoriel
          id="objectif"
          onMesure={mesurerCibleTutoriel}
          cleFocus={cleFocusTutoriel}
        >
        <SurvolBureau actif={estBureauWeb}>
        <TouchableOpacity
          style={[
            styles.epargneCard,
            theme === "sombre"
              ? {
                  backgroundColor: C.carte,
                  borderColor: C.carteBorder,
                  borderLeftWidth: 3,
                  borderLeftColor: C.purple,
                }
              : {
                  backgroundColor: "#FFFFFF",
                  borderColor: "#E4E6EA",
                  borderLeftWidth: 3,
                  borderLeftColor: C.purple,
                },
          ]}
          activeOpacity={0.7}
          onPress={ouvrirModalEpargne}
        >
          <View
            style={[styles.epargneIconBox, { backgroundColor: C.accentLight }]}
          >
            <Ionicons name="wallet-outline" size={22} color={C.accentText} />
          </View>
          <View style={styles.epargneTexte}>
            <Text style={[styles.epargneLabel, { color: C.texte }]}>
              Mis de côté ce mois
            </Text>
            <Text style={[styles.epargneSub, { color: C.texteMuted }]}>
              {objectifsEnCours.length > 0
                ? `${objectifsEnCours.length} objectif${objectifsEnCours.length > 1 ? "s" : ""} en cours`
                : "Créer un objectif d'épargne"}
            </Text>
          </View>
          <Text style={[styles.epargneMontantAffiche, { color: C.accent }]}>
            {formaterEuros(objStore.epargneMois)}
          </Text>
        </TouchableOpacity>
        </SurvolBureau>
        </CibleTutoriel>
        </>
  );
  // RÈGLE À NE JAMAIS CASSER — TOP 3 + "AUTRE", AFFICHAGE UNIQUEMENT
  // (2026-11-28, cf. utils/regroupementCategories.ts) : donut et légende de
  // "Vue d'ensemble des dépenses" seulement — totalDepenseEnveloppes (base
  // des pourcentages) et toutes les autres lectures gardent les catégories
  // réelles. Catégories à 0 € exclues (n'ajoutaient ni arc ni ligne utile).
  const segmentsDonutDepenses = regrouperTopCategories(
    enveloppesActivesSansEntree
      .filter((e) => e.depense > 0)
      .map((e) => ({
        cle: e.id,
        nom: e.nom,
        couleur: e.couleur,
        valeur: e.depense,
      })),
    (seg) => seg.valeur,
    (seg) => seg.nom,
    (reste, libelle) => ({
      cle: CLE_AUTRE,
      nom: libelle,
      couleur: COULEUR_AUTRE,
      valeur: reste.reduce((acc, seg) => acc + seg.valeur, 0),
    }),
  );
  const rendreBlocGraphique = () => (
        <>
        <SurvolBureau actif={estBureauWeb}>
        <View
          style={[
            styles.graphCard,
            estBureauWeb && styles.graphCardBureau,
            { backgroundColor: C.carte, borderColor: C.carteBorder },
          ]}
        >
          <Text style={[styles.cardTitre, { color: C.texte }]}>
            Vue d'ensemble des dépenses
          </Text>
          <Text style={[styles.graphSousTitre, { color: C.texteMuted }]}>
            L'épargne n'est pas comptée ici, c'est de l'argent mis de côté
          </Text>
          <View
            style={[
              styles.graphContent,
              estBureauWeb && styles.graphContentBureau,
            ]}
          >
            <DonutChart
              couleurs={C}
              taille={estBureauWeb ? 200 : 140}
              survolBureau={estBureauWeb}
              data={segmentsDonutDepenses.map((seg) => ({
                couleur: seg.couleur,
                valeur: seg.valeur,
                nom: seg.nom,
              }))}
            />
            <View
              style={[
                styles.graphLegende,
                estBureauWeb && styles.graphLegendeBureau,
              ]}
            >
              {segmentsDonutDepenses.map((seg) => (
                  <View key={seg.cle} style={styles.legendeItem}>
                    <View
                      style={[
                        styles.legendeDot,
                        { backgroundColor: seg.couleur },
                      ]}
                    />
                    <Text
                      style={[styles.legendeNom, { color: C.texte }]}
                      numberOfLines={1}
                    >
                      {seg.nom}
                    </Text>
                    <Text style={[styles.legendePct, { color: C.texteMuted }]}>
                      {totalDepenseEnveloppes > 0
                        ? Math.round((seg.valeur / totalDepenseEnveloppes) * 100)
                        : 0}
                      %
                    </Text>
                  </View>
                ))}
            </View>
          </View>
        </View>
        </SurvolBureau>
        </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: C.fondPage }}>
      <AlerteBudgetBanner />
      <BandeauContexteFixe
        visible={bandeauVisible}
        libelleMois={`${MOIS_LABELS_COMPLETS[new Date().getMonth()]} ${new Date().getFullYear()}`}
      />
      <ScrollView
        ref={scrollRef}
        style={[
          styles.container,
          estBureauWeb && styles.containerBureau,
          { backgroundColor: C.fondPage },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScroll={gererScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={rafraichissementEnCours}
            onRefresh={gererRafraichissement}
            tintColor={C.accent}
          />
        }
      >
        <ConteneurLargeurBureau actif={estBureauWeb}>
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
            {/* Bureau web : logo + mois masqués, la sidebar affiche déjà
                "Vista" (cf. components/SidebarWeb.tsx). */}
            {!estBureauWeb && (
            <View>
              <View style={styles.appNameRow}>
                <Image
                  source={require("../../assets/images/vista-logo-mark.png")}
                  style={styles.appLogo}
                  contentFit="contain"
                />
                <Text style={[styles.appName, { color: C.texte }]}>Vista</Text>
              </View>
              <Text style={[styles.subtitle, { color: C.texteMuted }]}>
                {new Date().toLocaleDateString("fr-FR", {
                  month: "long",
                  year: "numeric",
                })}
              </Text>
            </View>
            )}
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
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            {/* RÈGLE À NE JAMAIS CASSER — BUREAU WEB UNIQUEMENT (2026-11-27) :
                remplace le bouton "+" flottant (masqué en bureau web, cf.
                plus bas). MÊME menu à 2 choix, MÊMES handlers
                (ouvrirAjoutDepenseDepuisFab/ouvrirAjoutEntreeDepuisFab, garde
                invité incluse), MÊME state fabMenuOuvert — jamais un
                troisième chemin d'ajout. Porte la cible tutoriel "fab" à la
                place du bouton flottant (une étape dont la cible n'est pas
                montée serait sautée, cf. TutorielOverlay.tsx). */}
            {estBureauWeb && (
              <View style={styles.ajoutBureauAncre}>
                <CibleTutoriel
                  id="fab"
                  onMesure={mesurerCibleTutoriel}
                  cleFocus={cleFocusTutoriel}
                >
                  <TouchableOpacity
                    style={[
                      styles.btnAjoutEnveloppe,
                      styles.btnHeaderBureau,
                      { backgroundColor: C.purpleLight },
                    ]}
                    onPress={() => setFabMenuOuvert((v) => !v)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel="Ajouter une transaction"
                    accessibilityState={{ expanded: fabMenuOuvert }}
                  >
                    <Text
                      style={[
                        styles.btnAjoutTexte,
                        styles.btnHeaderTexteBureau,
                        { color: C.purple },
                      ]}
                    >
                      + Ajouter une transaction
                    </Text>
                  </TouchableOpacity>
                </CibleTutoriel>
                {fabMenuOuvert && (
                  <View
                    style={[
                      styles.menuAjoutBureau,
                      { backgroundColor: C.carte, borderColor: C.carteBorder },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.menuAjoutBureauItem}
                      activeOpacity={0.7}
                      onPress={ouvrirAjoutDepenseDepuisFab}
                      accessibilityRole="button"
                      accessibilityLabel="Ajouter une dépense"
                    >
                      <View
                        style={[
                          styles.menuAjoutBureauPastille,
                          { backgroundColor: C.peachLight },
                        ]}
                      >
                        <Ionicons name="remove" size={14} color={C.peachText} />
                      </View>
                      <Text style={[styles.menuAjoutBureauTexte, { color: C.texte }]}>
                        Dépense
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.menuAjoutBureauItem}
                      activeOpacity={0.7}
                      onPress={ouvrirAjoutEntreeDepuisFab}
                      accessibilityRole="button"
                      accessibilityLabel="Ajouter une entrée d'argent"
                    >
                      <View
                        style={[
                          styles.menuAjoutBureauPastille,
                          { backgroundColor: C.accentLight },
                        ]}
                      >
                        <Ionicons name="add" size={14} color={C.accentText} />
                      </View>
                      <Text style={[styles.menuAjoutBureauTexte, { color: C.texte }]}>
                        Entrée d&apos;argent
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}
            {/* Bascule de thème locale : mobile/tablette uniquement — sur
                bureau web, BoutonThemeBureau (fin de cet en-tête) la
                remplace ; les deux ensemble affichaient deux lunes. */}
            {!estBureauWeb && (
            <TouchableOpacity
              style={[
                styles.themeBouton,
                { backgroundColor: C.iconeBoutonFond },
              ]}
              onPress={toggleTheme}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Changer de thème"
            >
              <Ionicons
                name={theme === "clair" ? "moon-outline" : "sunny-outline"}
                size={18}
                color={C.iconeBouton}
              />
            </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[
                styles.avatar,
                estBureauWeb && styles.avatarBureau,
                { backgroundColor: C.hero },
                // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-13 (bug
                // trouvé en test, "aucune mention de premium visible pour
                // l'utilisateur") : `premium` SEUL ne doit JAMAIS suffire à
                // afficher l'anneau — TESTFLIGHT_MODE le rend vrai pour
                // TOUT compte non-admin/non-invité (cf. estComptePremium,
                // utils/premium.ts), donc n'importe quel testeur régulier
                // se voyait afficher un anneau doré "Premium" pendant toute
                // la bêta. `(objStore.isAdmin || estPremium)` restreint
                // l'anneau aux seuls cas où il a un sens : un admin, ou un
                // compte réellement Premium (estPremium — aujourd'hui
                // réservé au toggle "Simuler Premium", admin uniquement,
                // cf. RÈGLE sur CLE_PREMIUM_SIMULE ; représentera un vrai
                // abonnement RevenueCat le jour où il sera branché, sans
                // qu'aucun consommateur n'ait besoin de changer). `premium`
                // reste nécessaire en plus : un admin avec "Simuler compte
                // non-premium" actif (premium=false) ne doit toujours voir
                // aucun anneau. La COULEUR distingue ensuite deux cas :
                // admin "par défaut" (isAdmin vrai, "Simuler Premium" PAS
                // actif) → anneau admin lavande ; toute autre situation
                // premium (admin avec "Simuler Premium" actif, ou vrai
                // compte Premium non-admin) → anneau doré.
                (objStore.isAdmin || estPremium) && premium
                  ? objStore.isAdmin && !estPremium
                    ? { borderWidth: 2.5, borderColor: "#7C6FAD" }
                    : { borderWidth: 2, borderColor: "#C9A84C" }
                  : null,
              ]}
              onPress={() => router.push("/profil")}
              activeOpacity={0.7}
            >
              {objStore.avatarUrl ? (
                <Image
                  source={{ uri: objStore.avatarUrl }}
                  style={[styles.avatarImage, estBureauWeb && styles.avatarBureau]}
                  contentFit="cover"
                />
              ) : (
                <Text
                  style={[styles.avatarText, estBureauWeb && styles.avatarTexteBureau]}
                >
                  {getInitiales(objStore.prenom, objStore.nom)}
                </Text>
              )}
            </TouchableOpacity>
            {/* Bureau web : bascule clair/sombre, à droite (2026-11-29). */}
            {estBureauWeb && <BoutonThemeBureau />}
          </View>
        </View>
        </TaillesExactes>

        {/* RÈGLE À NE JAMAIS CASSER — MÊME JSX POUR "MOI" ET "PARTAGÉ",
            SEULES LES DONNÉES INJECTÉES CHANGENT : décision du 2026-09-04 —
            hero/jauge/"Nos conseils"/graphique/cartes catégorie sont un seul
            et même bloc ci-dessous, piloté par enveloppesAffichees/
            epargneMoisAffiche (calculées en tête de composant). Ne jamais
            réintroduire deux blocs JSX séparés ici — la seule branche encore
            nécessaire est l'attente du chargement des données du
            partenaire.

            RÈGLE : `|| !donneesPartenaire` ajouté le 2026-09-12 (bug de
            flash corrigé) — chargementPartenaire est posé à `true` DANS
            l'effet de EspacePartageContext.tsx qui réagit au changement de
            vueActive, donc un cran APRÈS le rendu qui suit immédiatement le
            passage à "partage" (React ne commite l'effet qu'après ce
            premier rendu). Sur ce rendu-là, chargementPartenaire vaut encore
            sa valeur précédente (false) alors que enveloppesAffichees
            bascule déjà sur categoriesFusionnees — qui retombe sur [] tant
            que donneesPartenaire n'a jamais été chargé cette session (cf.
            RÈGLE sur categoriesFusionnees, EspacePartageContext.tsx),
            produisant un instant de chiffres calculés sur un budget vide
            plutôt que la vraie attente. `!donneesPartenaire` couvre
            exactement cette fenêtre sans attendre le prochain rendu. */}
        {affichagePartage && (chargementPartenaire || !donneesPartenaire) ? (
          <View style={styles.chargementPartageBox}>
            <ActivityIndicator color={C.accent} />
            <Text
              style={[styles.chargementPartageTexte, { color: C.texteMuted }]}
            >
              Chargement des données partagées…
            </Text>
          </View>
        ) : (
        <>
        {estBureauWeb ? (
          <>
          {/* Bandeau KPI (résumé) — les blocs détaillés restent dessous,
              cf. RÈGLE dans components/BandeauKpiBureau.tsx. */}
          <BandeauKpiBureau
            tuiles={[
              {
                cle: "reste",
                libelle: "Reste estimé",
                valeur: `${formaterEuros(resteEstimeHero)}`,
                // Teal ; rouge si le reste estimé est négatif (dépassement).
                accent: resteEstimeHero < 0 ? ACCENTS_KPI.rouge : ACCENTS_KPI.teal,
                icone: "TrendingUp",
                onPress: pulserBarreHero,
                infobulle: infobulleResteBureau,
                libelleAccessible: "Reste estimé — mettre en évidence la barre de progression",
                detail:
                  deltaReste !== null
                    ? `${formaterEuros(deltaReste, { signe: true })} vs mois dernier`
                    : "Fin de mois",
              },
              // "Dépenses du mois" et "Économies" retirées (2026-11-28) :
              // déjà dans le bandeau KPI de Budget (Dépensé / Épargné ce
              // mois) — Aperçu ne garde que ce qui lui est propre.
              {
                cle: "score",
                libelle: "Mon score",
                accent: ACCENTS_KPI.ambre,
                icone: "ActivitySquare",
                // → Statistiques, onglet "Santé" de "Ton bilan", défilement
                // jusqu'à la carte (utils/cibleDefilement.ts, clé
                // AsyncStorage pendingScrollTarget).
                onPress: () => {
                  void deposerCibleDefilement("ton-bilan-sante").finally(() =>
                    router.push("/analytics"),
                  );
                },
                infobulle: infobulleScoreBureau,
                libelleAccessible: "Mon score — voir Ton bilan dans Statistiques",
                // Carte élargie (2026-11-29) : score à gauche, séparateur,
                // puis point fort / à surveiller à droite — remplit le
                // reste de la largeur du bandeau.
                colonnes: 2,
                contenuDroit: (
              resumeScoreBureau && (
                <View style={styles.resumeScoreBureau}>
                  <View style={styles.resumeScoreLigne}>
                    <View style={[styles.resumeScorePoint, { backgroundColor: "#1D9E75" }]} />
                    <Text
                      style={[styles.resumeScoreTexte, { color: couleursTexteVista.texte }]}
                      numberOfLines={2}
                    >
                      Point fort : {resumeScoreBureau.fort.libelle} (
                      {resumeScoreBureau.fort.points}/{resumeScoreBureau.fort.max})
                    </Text>
                  </View>
                  {resumeScoreBureau.faible && (
                    <View style={styles.resumeScoreLigne}>
                      <View
                        style={[
                          styles.resumeScorePoint,
                          {
                            backgroundColor:
                              resumeScoreBureau.faible.ratio >= 0.5 ? "#D47C3A" : "#E05C4B",
                          },
                        ]}
                      />
                      <Text
                      style={[styles.resumeScoreTexte, { color: couleursTexteVista.texte }]}
                      numberOfLines={2}
                    >
                        À surveiller : {resumeScoreBureau.faible.libelle} (
                        {resumeScoreBureau.faible.points}/{resumeScoreBureau.faible.max})
                      </Text>
                    </View>
                  )}
                </View>
              )
                ),
                valeur:
                  scoreSanteBureau !== null
                    ? `${scoreSanteBureau.score}/100`
                    : "—",
                detail: scoreSanteBureau?.mot ?? null,
              },
            ]}
          />
          <View style={styles.bureauDeuxColonnes}>
            <View style={styles.bureauColonneGauche}>
              {rendreBlocHero()}
              {rendreBlocStats()}
              {/* Bureau web (2026-11-28, demande de Maëlys) : ligne compacte
                  "Mis de côté ce mois" juste sous le budget — plus de bande
                  pleine largeur isolée. */}
              {rendreBlocEpargne()}
            </View>
            <View style={styles.bureauColonneDroite}>
              {rendreBlocConseils()}
              {rendreBlocGraphique()}
            </View>
          </View>
          </>
        ) : (
          <>
            {rendreBlocHero()}
            {rendreBlocConseils()}
            {rendreBlocStats()}
            {rendreBlocEpargne()}
          </>
        )}

        {depensesNonCategorisees > 0 && (
          <TouchableOpacity
            style={styles.indicateurNonCategorise}
            activeOpacity={0.7}
            onPress={() =>
              router.push({
                pathname: "/budget",
                params: { section: "autres-depenses" },
              })
            }
          >
            <Ionicons
              name="information-circle-outline"
              size={14}
              color={C.texteMuted}
            />
            <Text
              style={[
                styles.indicateurNonCategoriseTexte,
                { color: C.texteMuted },
              ]}
            >
              {formaterEuros(depensesNonCategorisees)} de dépenses non catégorisées
            </Text>
          </TouchableOpacity>
        )}

        <View
          style={[
            styles.sectionHeader,
            styleSeparateurSectionBureau(estBureauWeb, C.carteBorder),
          ]}
        >
          <View style={styles.sectionTitreEtTri}>
            <Text style={[styles.sectionTitle, estBureauWeb && styles.sectionTitleBureau, { color: C.texteMuted }]}>
              CATÉGORIES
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
          <TouchableOpacity
            style={[
              styles.btnAjoutEnveloppe,
              { backgroundColor: C.purpleLight },
            ]}
            onPress={() => {
              // Compte invité en lecture seule (trouvé en revue sécurité
              // le 2026-10-10 : ce bouton ouvrait le formulaire sans garde).
              if (bloquerSiInvite(isGuest, router)) return;
              setNouvelleDate(dateVersISO(new Date()));
              setNouvelleCouleur(
                couleurLaPlusDistincte(
                  PALETTE_COULEURS,
                  enveloppes.map((e) => e.couleur),
                ),
              );
              setModalAjoutVisible(true);
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.btnAjoutTexte, { color: C.purple }]}>
              + Ajouter
            </Text>
          </TouchableOpacity>
        </View>

        {/* RÈGLE À NE JAMAIS CASSER — CLÔT P016/P035 (AUDIT_V1.md,
            2026-09-18), même RÈGLE que app/(tabs)/budget.tsx : sans ce
            garde, `objStore.enveloppes` vide (ETAT_INITIAL, le temps que le
            premier Promise.all de _layout.tsx se résolve après un
            démarrage à froid) faisait disparaître les DEUX sections
            entièrement (aucun header, aucun repli) — indiscernable d'un
            compte réellement sans catégorie. `chargementInitialTermine`
            distingue les deux cas, cf. EtatStore.chargementInitialTermine
            (app/store.ts). */}
        {!objStore.chargementInitialTermine ? (
          <View style={styles.chargementPartageBox}>
            <ActivityIndicator color={C.accent} />
          </View>
        ) : enveloppesTrieesEntrees.length === 0 &&
          enveloppesTrieesDepenses.length === 0 ? (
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
        ) : estBureauWeb && affichagePartage ? (
          // Bureau web, vue partagée (2026-11-28) : Commun | Moi |
          // Partenaire, cf. components/ColonnesPartageBureau.tsx. Mêmes
          // cartes (renderCarteEnveloppe), mêmes listes triées.
          <ColonnesPartageBureau
            elements={[...enveloppesTrieesEntrees, ...enveloppesTrieesDepenses]}
            rendreCarte={(e) => renderCarteEnveloppe(e, true)}
            objectifsMoi={objectifsEnCours}
            survolObjectif={survolObjectif}
            prenomPartenaire={membrePartenaire?.prenom || "Partenaire"}
            couleurMoi={couleurMoi}
            couleurPartenaire={couleurPartenaire}
          />
        ) : (
          <>
            {enveloppesTrieesEntrees.length > 0 && (
              <SectionCollapsable
                titre="ENTRÉES D'ARGENT"
                cleStockage={
                  objStore.userId
                    ? `vista_section_ouverte_entrees_${objStore.userId}`
                    : null
                }
                ouvertParDefaut={true}
              >
                <View style={grilleTablette ? styles.grilleTablette : undefined}>
                  {enveloppesTrieesEntrees.map((e) => renderCarteEnveloppe(e))}
                </View>
              </SectionCollapsable>
            )}

            {enveloppesTrieesDepenses.length > 0 && (
              <View
                style={{ marginTop: enveloppesTrieesEntrees.length > 0 ? 16 : 0 }}
              >
                <SectionCollapsable
                  titre="DÉPENSES"
                  cleStockage={
                    objStore.userId
                      ? `vista_section_ouverte_depenses_${objStore.userId}`
                      : null
                  }
                  ouvertParDefaut={true}
                >
                  <View style={grilleTablette ? styles.grilleTablette : undefined}>
                    {enveloppesTrieesDepenses.map((e) => renderCarteEnveloppe(e))}
                  </View>
                </SectionCollapsable>
              </View>
            )}
          </>
        )}

        {/* RÈGLE : décision produit du 2026-09-18 (P052, suppression douce)
            — une catégorie supprimée ce mois-ci disparaît de
            enveloppesTriees/enveloppesTrieesDepenses ci-dessus
            (estCategorieActiveCeMois), donc invisible sans ce composant
            dédié. Vue perso uniquement (!affichagePartage), même RÈGLE que
            app/(tabs)/budget.tsx. */}
        {!affichagePartage && (
          <CartesCategoriesSupprimees
            annee={maintenant.getFullYear()}
            mois={maintenant.getMonth()}
          />
        )}

        {!estBureauWeb && rendreBlocGraphique()}
        </>
        )}

        {/* Dégage le bouton "+" flottant — absent en bureau web. */}
        <View style={{ height: estBureauWeb ? 32 : 90 }} />
        </ConteneurLargeurBureau>
      </ScrollView>

      {/* Bouton "+" flottant : mobile/iPad/web étroit uniquement — en bureau
          web, remplacé par "Ajouter une transaction" dans le header (cf.
          RÈGLE au site d'appel). */}
      {!estBureauWeb && (
      <View style={styles.fabContainer} pointerEvents="box-none">
        {fabMenuOuvert && (
          <View style={styles.fabMenu}>
            <TouchableOpacity
              style={styles.fabMenuItem}
              activeOpacity={0.7}
              onPress={ouvrirAjoutDepenseDepuisFab}
              accessibilityRole="button"
              accessibilityLabel="Ajouter une dépense"
            >
              <Text style={styles.fabMenuLabel}>
                Dépense
              </Text>
              <View
                style={[styles.fabMenuPastille, { backgroundColor: C.peachLight }]}
              >
                <Ionicons name="remove" size={16} color={C.peachText} />
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.fabMenuItem}
              activeOpacity={0.7}
              onPress={ouvrirAjoutEntreeDepuisFab}
              accessibilityRole="button"
              accessibilityLabel="Ajouter une entrée d'argent"
            >
              <Text style={styles.fabMenuLabel}>
                Entrée d&apos;argent
              </Text>
              <View
                style={[styles.fabMenuPastille, { backgroundColor: C.accentLight }]}
              >
                <Ionicons name="add" size={16} color={C.accentText} />
              </View>
            </TouchableOpacity>
          </View>
        )}
        <CibleTutoriel
          id="fab"
          onMesure={mesurerCibleTutoriel}
          cleFocus={cleFocusTutoriel}
        >
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: C.purple }]}
          activeOpacity={0.8}
          onPress={() => setFabMenuOuvert((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={fabMenuOuvert ? "Fermer le menu d'ajout" : "Ajouter"}
        >
          <Text style={styles.fabTexte}>{fabMenuOuvert ? "×" : "+"}</Text>
        </TouchableOpacity>
        </CibleTutoriel>
      </View>
      )}

      <TutorielOverlay
        actif={!tutorielApercuVu}
        etapes={ETAPES_APERCU}
        positions={posCiblesTutoriel}
        onTerminer={() => {
          marquerTutorielVu("apercu");
          router.push("/(tabs)/budget");
        }}
        // Croix = "non merci" : tous les tutoriels marqués vus (cf. RÈGLE
        // sur toutMarquerVu, TutorielContext.tsx).
        onFermer={toutMarquerTutorielsVus}
      />

      {/* Bureau web : choix manuel d'icône d'une carte "pilule". */}
      {estBureauWeb && (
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
      )}

      {Platform.OS === "ios" && (
        <InputAccessoryView nativeID={ACCESSORY_ID}>
          <View
            style={[
              styles.accessoryBar,
              { backgroundColor: C.fondSecondaire, borderTopColor: C.separateur },
            ]}
          >
            <TouchableOpacity onPress={() => Keyboard.dismiss()}>
              <Text style={[styles.accessoryTexte, { color: C.purple }]}>
                Terminé
              </Text>
            </TouchableOpacity>
          </View>
        </InputAccessoryView>
      )}

      <Modal
        visible={modalAjoutEntreeBudgetVisible}
        animationType={reduireAnimations ? "none" : "slide"}
        transparent
        onRequestClose={() => setModalAjoutEntreeBudgetVisible(false)}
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
            onPress={fermerModalAjoutEntreeBudgetAvecSauvegarde}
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
                Nouvelle entrée de Budget
              </Text>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  Nom
                </Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: C.fondSecondaire, color: C.texte },
                  ]}
                  placeholder="Ex : Salaire, Prime..."
                  placeholderTextColor={C.texteMuted}
                  value={nomEntreeBudget}
                  onChangeText={setNomEntreeBudget}
                  returnKeyType="done"
                />

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  Montant
                </Text>
                <View style={styles.modalInputRow}>
                  <TextInput
                    style={[
                      styles.input,
                      { flex: 1, backgroundColor: C.fondSecondaire, color: C.texte },
                    ]}
                    placeholder="0"
                    placeholderTextColor={C.texteMuted}
                    keyboardType="decimal-pad"
                    value={montantEntreeBudget}
                    onChangeText={(text) =>
                      setMontantEntreeBudget(sanitizeMontantInput(text))
                    }
                    returnKeyType="done"
                    inputAccessoryViewID={ACCESSORY_ID}
                  />
                  <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                </View>

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  Date réelle
                </Text>
                <View style={[styles.calendarWrap, { borderColor: C.separateur }]}>
                  <Calendar
                    current={dateEntreeBudget}
                    onDayPress={(day) => {
                      setDateEntreeBudget(day.dateString);
                      // Cf. RÈGLE "PAS D'ENTRÉE COMPTÉE POUR UN MOIS PASSÉ".
                      setMoisComptageEntreeBudget(
                        premierJourMoisISO(
                          estDansUnMoisPasse(day.dateString)
                            ? new Date()
                            : parseDateFixeLocale(day.dateString),
                        ),
                      );
                    }}
                    markedDates={{
                      [dateEntreeBudget]: { selected: true, selectedColor: C.purple },
                    }}
                    theme={{
                      calendarBackground: C.carte,
                      dayTextColor: C.texte,
                      monthTextColor: C.texte,
                      textDisabledColor: C.texteMuted,
                      textSectionTitleColor: C.texteMuted,
                      selectedDayTextColor: "#FFFFFF",
                      selectedDayBackgroundColor: C.purple,
                      todayTextColor: C.purple,
                      arrowColor: C.purple,
                    }}
                  />
                </View>
                {estDansUnMoisPasse(dateEntreeBudget) && (
                  <Text style={[styles.messageMoisPasse, { color: C.texteMuted }]}>
                    {messageMoisPasse()}
                  </Text>
                )}

                <View style={styles.switchLabelLigne}>
                  <Text style={[styles.modalLabel, { color: C.texteMuted, marginBottom: 0 }]}>
                    Compter pour le mois de
                  </Text>
                  <InfoBulle
                    titre="Compter pour le mois de"
                    texte="Par défaut, le mois calendaire de la date réelle. Change-le si tu veux qu'un montant reçu en fin de mois soit compté pour le mois suivant."
                  />
                </View>
                <View style={styles.typeRow}>
                  {Array.from({ length: 4 }, (_, i) => {
                    const d = new Date(
                      maintenant.getFullYear(),
                      maintenant.getMonth() + i,
                      1,
                    );
                    const iso = premierJourMoisISO(d);
                    const selectionne = moisComptageEntreeBudget === iso;
                    return (
                      <TouchableOpacity
                        key={iso}
                        style={[
                          styles.typeChip,
                          { backgroundColor: C.fondSecondaire },
                          selectionne && { backgroundColor: C.purple },
                        ]}
                        onPress={() => setMoisComptageEntreeBudget(iso)}
                        activeOpacity={0.7}
                      >
                        <Text
                          style={[
                            styles.typeChipTexte,
                            { color: C.texteMuted },
                            selectionne && styles.typeChipTexteActif,
                          ]}
                        >
                          {d.toLocaleDateString("fr-FR", { month: "long" })}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  Couleur
                </Text>
                <TouchableOpacity
                  style={[
                    styles.couleurTiroirBouton,
                    { backgroundColor: C.fondSecondaire },
                  ]}
                  onPress={() =>
                    setPaletteOuverteEntreeBudget(!paletteOuverteEntreeBudget)
                  }
                  activeOpacity={0.7}
                >
                  <View
                    style={[
                      styles.couleurRond,
                      { backgroundColor: couleurEntreeBudget },
                    ]}
                  />
                  <Text style={[styles.couleurTiroirTexte, { color: C.texte }]}>
                    Choisir une couleur
                  </Text>
                  <Text style={[styles.couleurChevron, { color: C.texteMuted }]}>
                    {paletteOuverteEntreeBudget ? "▾" : "▸"}
                  </Text>
                </TouchableOpacity>
                {paletteOuverteEntreeBudget && (
                  <ColorPicker
                    value={couleurEntreeBudget}
                    onChange={(c) => {
                      setCouleurEntreeBudget(c);
                      setPaletteOuverteEntreeBudget(false);
                    }}
                    borderColor={C.texte}
                    couleursUtilisees={enveloppes.map((e) => e.couleur)}
                  />
                )}

                <View style={styles.switchRow}>
                  <View style={styles.switchRowLabel}>
                    <Text style={[styles.switchLabel, { color: C.texte }]}>
                      Répéter ce montant chaque mois
                    </Text>
                    <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                      Une nouvelle entrée identique sera créée automatiquement
                      le mois suivant
                    </Text>
                  </View>
                  <Switch
                    value={recurrenteEntreeBudget}
                    onValueChange={setRecurrenteEntreeBudget}
                    {...couleursInterrupteur(C)}
                  />
                </View>

                {/* RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel
                    (app/store.ts), même garde que les 2 autres formulaires
                    de catégorie Entrée. */}
                {recurrenteEntreeBudget && (
                  <>
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                      Montant habituel (optionnel)
                    </Text>
                    <View style={styles.modalInputRow}>
                      <TextInput
                        style={[
                          styles.input,
                          { flex: 1, backgroundColor: C.fondSecondaire, color: C.texte },
                        ]}
                        placeholder="Laisser vide si le montant varie"
                        placeholderTextColor={C.texteMuted}
                        keyboardType="decimal-pad"
                        value={montantHabituelEntreeBudget}
                        onChangeText={(text) =>
                          setMontantHabituelEntreeBudget(sanitizeMontantInput(text))
                        }
                        returnKeyType="done"
                        inputAccessoryViewID={ACCESSORY_ID}
                      />
                      <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                    </View>
                    <Text style={[styles.switchSub, { color: C.texteMuted, marginTop: -8, marginBottom: 12 }]}>
                      Si renseigné, ce montant sera automatiquement compté comme reçu chaque mois — sinon tu le confirmeras toi-même.
                    </Text>
                  </>
                )}

                <TouchableOpacity
                  style={[
                    styles.btnAjouter,
                    {
                      backgroundColor: C.hero,
                      opacity: creationEntreeBudgetEnCours ? 0.6 : 1,
                    },
                  ]}
                  onPress={ajouterEntreeBudget}
                  activeOpacity={0.7}
                  disabled={creationEntreeBudgetEnCours}
                >
                  {creationEntreeBudgetEnCours ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.btnAjouterTexte}>Ajouter</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnAnnuler}
                  onPress={() => setModalAjoutEntreeBudgetVisible(false)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                    Annuler
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={modalEnveloppeVisible}
        animationType={reduireAnimations ? "none" : "slide"}
        transparent
        onRequestClose={() => setModalEnveloppeVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {/* RÈGLE À NE JAMAIS CASSER — View SIMPLE, PAS TouchableOpacity :
              même correctif que la modale "Ton bilan" (app/(tabs)/analytics.tsx)
              — un TouchableOpacity ici (même avec un onPress no-op côté carte
              pour absorber le tap) interfère avec la négociation de geste du
              ScrollView (symptôme confirmé : scroll peu fluide/qui répond
              mal). La fermeture au tap sur le fond n'existe donc plus ici —
              "Enregistrer", "Annuler", la croix et onRequestClose (bouton
              retour Android) restent les 4 façons de fermer cette modale. */}
          <View
            style={[
              styles.modalOverlayTouch,
              estTablette && styles.modalOverlayTouchTablette,
              estBureauWeb && styles.modalOverlayTouchBureau,
            ]}
          >
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: C.carte,
                  paddingHorizontal: 0,
                  // RÈGLE À NE JAMAIS CASSER — height FIXE, JAMAIS maxHeight
                  // SEUL AVEC UN ENFANT flex:1 : bug corrigé (même cause,
                  // même correctif que "Ton bilan" dans
                  // app/(tabs)/analytics.tsx, cf. RÈGLE là-bas) —
                  // styles.modalCard n'a qu'un maxHeight ("90%"), pas de
                  // height propre ; un ScrollView enfant en flex:1 (juste en
                  // dessous) n'a alors aucune base de hauteur à partir de
                  // laquelle se dimensionner et s'effondre, laissant la
                  // modale n'occuper qu'une bande en bas de l'écran au lieu
                  // du formulaire complet. Une height CALCULÉE (pas
                  // pourcentage CSS) donne cette base.
                  height: HAUTEUR_MODALE_ENVELOPPE,
                },
                styleModaleTablette(estTablette),
                estBureauWeb && styles.modalCardBureau,
              ]}
            >
              <View style={[styles.modalHeader, { paddingHorizontal: 26 }]}>
                <Text style={[styles.modalTitre, { color: C.texte }]}>Modifier la catégorie</Text>
                <TouchableOpacity
                  onPress={fermerModalEnveloppeAvecSauvegarde}
                  activeOpacity={0.6}
                  accessibilityRole="button"
                  accessibilityLabel="Fermer"
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                >
                  <Ionicons name="close" size={28} color={C.texteMuted} />
                </TouchableOpacity>
              </View>
              <ScrollView
                style={{ flex: 1, width: "100%" }}
                contentContainerStyle={{ paddingHorizontal: 26 }}
                showsVerticalScrollIndicator={true}
                scrollEnabled
                bounces
                keyboardShouldPersistTaps="handled"
              >
                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Nom</Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: C.fondSecondaire, color: C.texte },
                  ]}
                  value={nomTemp}
                  onChangeText={setNomTemp}
                  returnKeyType="done"
                />
                {/* RÈGLE (demande du 2026-10-10) : jour de prélèvement /
                    réception toujours visible pour une catégorie récurrente,
                    calculé EN DIRECT depuis la date choisie (dateTemp) —
                    suit la modification, ne disparaît jamais tant que la
                    catégorie se répète chaque mois. */}
                {(typeTemp === "Fixe" || typeTemp === "Entrée") &&
                  repeteChaqueMoisTemp &&
                  !Number.isNaN(parseDateFixeLocale(dateTemp).getTime()) && (
                    <Text style={[styles.jourRecurrenceTexte, { color: C.texteMuted }]}>
                      {typeTemp === "Fixe" ? "Prélevé" : "Reçu"} le{" "}
                      {parseDateFixeLocale(dateTemp).getDate()} de chaque mois
                    </Text>
                  )}

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Type</Text>
                <View style={styles.typeRow}>
                  <TouchableOpacity
                    style={[
                      styles.typeChip,
                      { backgroundColor: C.fondSecondaire },
                      typeTemp === "Variable" && { backgroundColor: C.purple },
                    ]}
                    onPress={() => setTypeTemp("Variable")}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.typeChipTexte,
                        { color: C.texteMuted },
                        typeTemp === "Variable" && styles.typeChipTexteActif,
                      ]}
                    >
                      Variable
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.typeChip,
                      { backgroundColor: C.fondSecondaire },
                      typeTemp === "Fixe" && { backgroundColor: C.purple },
                    ]}
                    onPress={() => setTypeTemp("Fixe")}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.typeChipTexte,
                        { color: C.texteMuted },
                        typeTemp === "Fixe" && styles.typeChipTexteActif,
                      ]}
                    >
                      Fixe
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.typeChip,
                      { backgroundColor: C.fondSecondaire },
                      typeTemp === "Entrée" && { backgroundColor: C.vert },
                    ]}
                    onPress={() => setTypeTemp("Entrée")}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.typeChipTexte,
                        { color: C.texteMuted },
                        typeTemp === "Entrée" && styles.typeChipTexteActif,
                      ]}
                    >
                      Entrée d&apos;argent
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                  {typeTemp === "Entrée" ? "Montant prévu" : "Budget de la catégorie"}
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
                    keyboardType="decimal-pad"
                    value={budgetTemp}
                    onChangeText={(text) => setBudgetTemp(sanitizeMontantInput(text))}
                    returnKeyType="done"
                    inputAccessoryViewID={ACCESSORY_ID}
                  />
                  <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                </View>

                {typeTemp === "Entrée" &&
                  enveloppeEnEdition?.type === "Entrée" &&
                  enveloppeEnEdition.depense !== 0 && (
                    <>
                      <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                        Montant réellement reçu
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
                          keyboardType="decimal-pad"
                          value={montantRecuTemp}
                          onChangeText={(text) =>
                            setMontantRecuTemp(sanitizeMontantInput(text))
                          }
                          returnKeyType="done"
                          inputAccessoryViewID={ACCESSORY_ID}
                          accessibilityLabel="Montant réellement reçu"
                        />
                        <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                      </View>
                    </>
                  )}

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Couleur</Text>
                <TouchableOpacity
                  style={[styles.couleurTiroirBouton, { backgroundColor: C.fondSecondaire }]}
                  onPress={() => setPaletteOuverteTemp(!paletteOuverteTemp)}
                  activeOpacity={0.7}
                >
                  <View
                    style={[
                      styles.couleurRond,
                      { backgroundColor: couleurTemp },
                    ]}
                  />
                  <Text style={[styles.couleurTiroirTexte, { color: C.texte }]}>
                    Choisir une couleur
                  </Text>
                  <Text style={[styles.couleurChevron, { color: C.texteMuted }]}>
                    {paletteOuverteTemp ? "▾" : "▸"}
                  </Text>
                </TouchableOpacity>
                {paletteOuverteTemp && (
                  <ColorPicker
                    value={couleurTemp}
                    onChange={(c) => {
                      setCouleurTemp(c);
                      setPaletteOuverteTemp(false);
                    }}
                    borderColor={C.texte}
                    couleursUtilisees={enveloppes
                      .filter((e) => e.id !== enveloppeEnEdition?.id)
                      .map((e) => e.couleur)}
                  />
                )}

                {typeTemp === "Variable" && (
                  <View style={styles.switchRow}>
                    <View>
                      <Text style={[styles.switchLabel, { color: C.texte }]}>Récurrente</Text>
                      <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                        Se répète chaque mois
                      </Text>
                    </View>
                    <Switch
                      value={recurrenteTemp}
                      onValueChange={setRecurrenteTemp}
                      {...couleursInterrupteur(C)}
                    />
                  </View>
                )}

                {typeTemp === "Entrée" && (
                  <>
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Date prévue</Text>
                    <View style={[styles.calendarWrap, { borderColor: C.separateur }]}>
                      <Calendar
                        current={dateAffichageCalendrierEdition(dateTemp)}
                        onDayPress={(day) => setDateTemp(day.dateString)}
                        markedDates={{
                          [dateAffichageCalendrierEdition(dateTemp)]: {
                            selected: true,
                            selectedColor: C.vert,
                          },
                        }}
                        theme={{
                          calendarBackground: C.carte,
                          dayTextColor: C.texte,
                          monthTextColor: C.texte,
                          textDisabledColor: C.texteMuted,
                          textSectionTitleColor: C.texteMuted,
                          selectedDayTextColor: "#FFFFFF",
                          selectedDayBackgroundColor: C.vert,
                          todayTextColor: C.vert,
                          arrowColor: C.vert,
                        }}
                      />
                    </View>
                    {/* Demande du 2026-10-10 : la date affichée est une
                        projection (cf. dateAffichageCalendrierEdition) — on
                        rappelle la date réellement enregistrée. */}
                    {dateAffichageCalendrierEdition(dateTemp) !== dateTemp && (
                      <Text style={[styles.messageMoisPasse, { color: C.texteMuted }]}>
                        La réception est enregistrée le{" "}
                        {formaterDateLongue(dateTemp)}. Touche un jour pour la
                        modifier.
                      </Text>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Se répète chaque mois
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Comme un salaire ou une allocation
                        </Text>
                      </View>
                      <Switch
                        value={repeteChaqueMoisTemp}
                        onValueChange={setRepeteChaqueMoisTemp}
                        {...couleursInterrupteur(C)}
                      />
                    </View>

                    {/* RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel
                        (app/store.ts) — visible UNIQUEMENT si repeteChaqueMoisTemp,
                        jamais pour une Entrée ponctuelle (aucun sens à "pré-remplir
                        le mois suivant" pour une entrée qui ne se reconduit pas). */}
                    {repeteChaqueMoisTemp && (
                      <>
                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          Montant habituel (optionnel)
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
                            placeholder="Laisser vide si le montant varie"
                            placeholderTextColor={C.texteMuted}
                            keyboardType="decimal-pad"
                            value={montantHabituelTemp}
                            onChangeText={(text) =>
                              setMontantHabituelTemp(sanitizeMontantInput(text))
                            }
                            returnKeyType="done"
                            inputAccessoryViewID={ACCESSORY_ID}
                          />
                          <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                        </View>
                        <Text style={[styles.switchSub, { color: C.texteMuted, marginTop: -8, marginBottom: 12 }]}>
                          Si renseigné, ce montant sera automatiquement compté comme reçu chaque mois — sinon tu le confirmeras toi-même.
                        </Text>
                      </>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Afficher dans Planning
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Visible aussi dans ton agenda
                        </Text>
                      </View>
                      <Switch
                        value={afficherPlanningTemp}
                        onValueChange={setAfficherPlanningTemp}
                        {...couleursInterrupteur(C)}
                      />
                    </View>
                  </>
                )}

                {typeTemp === "Fixe" && (
                  <>
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Date de paiement</Text>
                    <View style={[styles.calendarWrap, { borderColor: C.separateur }]}>
                      <Calendar
                        current={dateAffichageCalendrierEdition(dateTemp)}
                        onDayPress={(day) => setDateTemp(day.dateString)}
                        markedDates={{
                          [dateAffichageCalendrierEdition(dateTemp)]: {
                            selected: true,
                            selectedColor: C.purple,
                          },
                        }}
                        theme={{
                          calendarBackground: C.carte,
                          dayTextColor: C.texte,
                          monthTextColor: C.texte,
                          textDisabledColor: C.texteMuted,
                          textSectionTitleColor: C.texteMuted,
                          selectedDayTextColor: "#FFFFFF",
                          selectedDayBackgroundColor: C.purple,
                          todayTextColor: C.purple,
                          arrowColor: C.purple,
                        }}
                      />
                    </View>
                    {/* Demande du 2026-10-10 : la date affichée est une
                        projection (cf. dateAffichageCalendrierEdition) — on
                        rappelle la date réellement enregistrée. */}
                    {dateAffichageCalendrierEdition(dateTemp) !== dateTemp && (
                      <Text style={[styles.messageMoisPasse, { color: C.texteMuted }]}>
                        Le prélèvement est enregistré le{" "}
                        {formaterDateLongue(dateTemp)}. Touche un jour pour le
                        modifier.
                      </Text>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Se répète tous les mois
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Comme un loyer ou un abonnement
                        </Text>
                      </View>
                      <Switch
                        value={repeteChaqueMoisTemp}
                        onValueChange={setRepeteChaqueMoisTemp}
                        {...couleursInterrupteur(C)}
                      />
                    </View>

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Afficher dans Planning
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Visible aussi dans ton agenda
                        </Text>
                      </View>
                      <Switch
                        value={afficherPlanningTemp}
                        onValueChange={setAfficherPlanningTemp}
                        {...couleursInterrupteur(C)}
                      />
                    </View>
                  </>
                )}

                <TouchableOpacity
                  style={[styles.btnAjouter, { backgroundColor: C.purple }]}
                  onPress={sauvegarderEnveloppe}
                  activeOpacity={0.7}
                >
                  <Text style={styles.btnAjouterTexte}>Enregistrer</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnSupprimerTexte}
                  onPress={supprimerEnveloppe}
                  activeOpacity={0.7}
                >
                  <Text style={styles.btnSupprimerTexteLabel}>
                    Supprimer la catégorie
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnAnnuler}
                  onPress={() => setModalEnveloppeVisible(false)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>Annuler</Text>
                </TouchableOpacity>
              </ScrollView>
              {/* P085 : choix de la catégorie de destination, en surcouche
                  de la carte (cf. RÈGLE sur supprimerEnveloppe). */}
              {choixDeplacementVisible && enveloppeEnEdition && (
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      backgroundColor: C.carte,
                      borderTopLeftRadius: 26,
                      borderTopRightRadius: 26,
                      paddingHorizontal: 26,
                      paddingTop: 26,
                      paddingBottom: 30,
                    },
                  ]}
                >
                  <Text style={[styles.modalTitre, { color: C.texte }]}>
                    Déplacer vers…
                  </Text>
                  <Text style={[styles.modalAide, { color: C.texteMuted, marginTop: 8 }]}>
                    Les dépenses de ce mois de « {enveloppeEnEdition.nom} » seront
                    déplacées, puis la catégorie sera supprimée.
                  </Text>
                  <ScrollView style={{ flex: 1 }}>
                    {destinationsDeplacement.map((dest) => (
                      <TouchableOpacity
                        key={dest.id}
                        style={[
                          styles.typeChip,
                          {
                            backgroundColor: bgClair(dest.couleur),
                            marginBottom: 8,
                            alignItems: "flex-start",
                          },
                        ]}
                        disabled={suppressionEnCours}
                        onPress={() => deplacerPuisSupprimer(dest)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`Déplacer vers ${dest.nom}`}
                      >
                        <Text style={{ color: C.texte, fontWeight: "600" }}>
                          {dest.nom}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  <TouchableOpacity
                    style={styles.btnAnnuler}
                    onPress={() => setChoixDeplacementVisible(false)}
                    disabled={suppressionEnCours}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                      {suppressionEnCours ? "Déplacement…" : "Annuler"}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={modalAjoutVisible}
        animationType={reduireAnimations ? "none" : "slide"}
        transparent
        onRequestClose={() => setModalAjoutVisible(false)}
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
              <Text style={[styles.modalTitre, { color: C.texte }]}>Nouvelle catégorie</Text>

              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Nom</Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: C.fondSecondaire, color: C.texte },
                  ]}
                  placeholder="Ex : Vacances, Sport..."
                  placeholderTextColor={C.texteMuted}
                  value={nouveauNom}
                  onChangeText={setNouveauNom}
                  returnKeyType="done"
                />

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Type</Text>
                <View style={styles.typeRow}>
                  <TouchableOpacity
                    style={[
                      styles.typeChip,
                      { backgroundColor: C.fondSecondaire },
                      nouveauType === "Variable" && {
                        backgroundColor: C.purple,
                      },
                    ]}
                    onPress={() => setNouveauType("Variable")}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.typeChipTexte,
                        { color: C.texteMuted },
                        nouveauType === "Variable" && styles.typeChipTexteActif,
                      ]}
                    >
                      Variable
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.typeChip,
                      { backgroundColor: C.fondSecondaire },
                      nouveauType === "Fixe" && { backgroundColor: C.purple },
                    ]}
                    onPress={() => setNouveauType("Fixe")}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.typeChipTexte,
                        { color: C.texteMuted },
                        nouveauType === "Fixe" && styles.typeChipTexteActif,
                      ]}
                    >
                      Fixe
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.typeChip,
                      styles.typeChipAvecInfo,
                      styles.typeChipEntree,
                      { backgroundColor: C.fondSecondaire },
                      nouveauType === "Entrée" && { backgroundColor: C.vert },
                    ]}
                    onPress={() => {
                      setNouveauType("Entrée");
                      // RÈGLE (2026-10-09) : une Entrée datée apparaît dans
                      // Planning par défaut — l'utilisateur peut toujours
                      // couper l'interrupteur juste en dessous.
                      setNouveauAfficherPlanning(true);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.typeChipTexte,
                        { color: C.texteMuted },
                        nouveauType === "Entrée" && styles.typeChipTexteActif,
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      Entrée d&apos;argent
                    </Text>
                    <InfoBulle
                      titre="Entrée d'argent"
                      texte="Une catégorie de type Entrée d'argent s'additionne à ton Budget au lieu de s'en soustraire, contrairement à une catégorie de dépense classique."
                      taille={13}
                      couleur={
                        nouveauType === "Entrée" ? "#FFFFFF" : C.texteMuted
                      }
                    />
                  </TouchableOpacity>
                </View>
                <Text style={[styles.modalAide, { color: C.texteMuted }]}>
                  {nouveauType === "Variable"
                    ? "Une dépense courante comme Courses ou Loisirs"
                    : nouveauType === "Fixe"
                      ? "Une dépense payée à une date précise, ponctuelle ou chaque mois"
                      : "Une entrée d'argent qui s'ajoute à ton Budget, comme un salaire ou un remboursement"}
                </Text>

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Budget mensuel</Text>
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
                    value={nouveauBudget}
                    onChangeText={(text) => setNouveauBudget(sanitizeMontantInput(text))}
                    returnKeyType="done"
                    inputAccessoryViewID={ACCESSORY_ID}
                  />
                  <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                </View>

                <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Couleur</Text>
                <TouchableOpacity
                  style={[styles.couleurTiroirBouton, { backgroundColor: C.fondSecondaire }]}
                  onPress={() =>
                    setPaletteOuverteNouvelle(!paletteOuverteNouvelle)
                  }
                  activeOpacity={0.7}
                >
                  <View
                    style={[
                      styles.couleurRond,
                      { backgroundColor: nouvelleCouleur },
                    ]}
                  />
                  <Text style={[styles.couleurTiroirTexte, { color: C.texte }]}>
                    Choisir une couleur
                  </Text>
                  <Text style={[styles.couleurChevron, { color: C.texteMuted }]}>
                    {paletteOuverteNouvelle ? "▾" : "▸"}
                  </Text>
                </TouchableOpacity>
                {paletteOuverteNouvelle && (
                  <ColorPicker
                    value={nouvelleCouleur}
                    onChange={(c) => {
                      setNouvelleCouleur(c);
                      setPaletteOuverteNouvelle(false);
                    }}
                    borderColor={C.texte}
                    couleursUtilisees={enveloppes.map((e) => e.couleur)}
                  />
                )}

                {nouveauType === "Variable" && (
                  <View style={styles.switchRow}>
                    <View>
                      <Text style={[styles.switchLabel, { color: C.texte }]}>Récurrente</Text>
                      <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                        Se répète chaque mois
                      </Text>
                    </View>
                    <Switch
                      value={estRecurrente}
                      onValueChange={setEstRecurrente}
                      {...couleursInterrupteur(C)}
                    />
                  </View>
                )}

                {nouveauType === "Entrée" && (
                  <>
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Date prévue</Text>
                    <View style={[styles.calendarWrap, { borderColor: C.separateur }]}>
                      <Calendar
                        current={nouvelleDate}
                        onDayPress={(day) => setNouvelleDate(day.dateString)}
                        markedDates={{
                          [nouvelleDate]: {
                            selected: true,
                            selectedColor: C.vert,
                          },
                        }}
                        theme={{
                          calendarBackground: C.carte,
                          dayTextColor: C.texte,
                          monthTextColor: C.texte,
                          textDisabledColor: C.texteMuted,
                          textSectionTitleColor: C.texteMuted,
                          selectedDayTextColor: "#FFFFFF",
                          selectedDayBackgroundColor: C.vert,
                          todayTextColor: C.vert,
                          arrowColor: C.vert,
                        }}
                      />
                    </View>
                    {estDansUnMoisPasse(nouvelleDate) && (
                      <Text
                        style={[styles.messageMoisPasse, { color: C.texteMuted }]}
                      >
                        {messageMoisPasse()}
                      </Text>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Se répète chaque mois
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Comme un salaire ou une allocation
                        </Text>
                      </View>
                      <Switch
                        value={nouveauRepeteChaqueMois}
                        onValueChange={setNouveauRepeteChaqueMois}
                        {...couleursInterrupteur(C)}
                      />
                    </View>

                    {/* RÈGLE : cf. RÈGLE sur Enveloppe.montantHabituel
                        (app/store.ts), même garde que la modale d'édition. */}
                    {nouveauRepeteChaqueMois && (
                      <>
                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          Montant habituel (optionnel)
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
                            placeholder="Laisser vide si le montant varie"
                            placeholderTextColor={C.texteMuted}
                            keyboardType="decimal-pad"
                            value={nouveauMontantHabituel}
                            onChangeText={(text) =>
                              setNouveauMontantHabituel(sanitizeMontantInput(text))
                            }
                            returnKeyType="done"
                            inputAccessoryViewID={ACCESSORY_ID}
                          />
                          <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                        </View>
                        <Text style={[styles.switchSub, { color: C.texteMuted, marginTop: -8, marginBottom: 12 }]}>
                          Si renseigné, ce montant sera automatiquement compté comme reçu chaque mois — sinon tu le confirmeras toi-même.
                        </Text>
                      </>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Afficher dans Planning
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Visible aussi dans ton agenda
                        </Text>
                      </View>
                      <Switch
                        value={nouveauAfficherPlanning}
                        onValueChange={setNouveauAfficherPlanning}
                        {...couleursInterrupteur(C)}
                      />
                    </View>
                  </>
                )}

                {nouveauType === "Fixe" && (
                  <>
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Date de paiement</Text>
                    <View style={[styles.calendarWrap, { borderColor: C.separateur }]}>
                      <Calendar
                        current={nouvelleDate}
                        onDayPress={(day) => setNouvelleDate(day.dateString)}
                        markedDates={{
                          [nouvelleDate]: {
                            selected: true,
                            selectedColor: C.purple,
                          },
                        }}
                        theme={{
                          calendarBackground: C.carte,
                          dayTextColor: C.texte,
                          monthTextColor: C.texte,
                          textDisabledColor: C.texteMuted,
                          textSectionTitleColor: C.texteMuted,
                          selectedDayTextColor: "#FFFFFF",
                          selectedDayBackgroundColor: C.purple,
                          todayTextColor: C.purple,
                          arrowColor: C.purple,
                        }}
                      />
                    </View>

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Se répète tous les mois
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Comme un loyer ou un abonnement
                        </Text>
                      </View>
                      <Switch
                        value={nouveauRepeteChaqueMois}
                        onValueChange={setNouveauRepeteChaqueMois}
                        {...couleursInterrupteur(C)}
                      />
                    </View>

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Afficher dans Planning
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Visible aussi dans ton agenda
                        </Text>
                      </View>
                      <Switch
                        value={nouveauAfficherPlanning}
                        onValueChange={setNouveauAfficherPlanning}
                        {...couleursInterrupteur(C)}
                      />
                    </View>
                  </>
                )}

                <TouchableOpacity
                  style={[
                    styles.btnAjouter,
                    {
                      backgroundColor: C.purple,
                      opacity: creationEnveloppeEnCours ? 0.6 : 1,
                    },
                  ]}
                  onPress={ajouterEnveloppe}
                  activeOpacity={0.7}
                  disabled={creationEnveloppeEnCours}
                >
                  {creationEnveloppeEnCours ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.btnAjouterTexte}>
                      Créer la catégorie
                    </Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnAnnuler}
                  onPress={() => setModalAjoutVisible(false)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>Annuler</Text>
                </TouchableOpacity>
              </ScrollView>
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={modalEpargneVisible}
        animationType={reduireAnimations ? "none" : "slide"}
        transparent
        onRequestClose={() => setModalEpargneVisible(false)}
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
            onPress={fermerModalEpargneAvecSauvegarde}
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
              {vueModal === "liste" ? (
                objectifPourVersement ? (
                  <>
                    <View style={styles.modalHeader}>
                      <Text style={[styles.modalTitre, { color: C.texte }]}>
                        Ajouter un versement
                      </Text>
                      <TouchableOpacity
                        onPress={fermerVersementPonctuel}
                        activeOpacity={0.6}
                        accessibilityRole="button"
                        accessibilityLabel="Fermer"
                      >
                        <Ionicons name="close" size={20} color={C.texteMuted} />
                      </TouchableOpacity>
                    </View>

                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                      Montant à ajouter à « {objectifPourVersement.nom} »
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
                        value={montantVersementPonctuel}
                        onChangeText={(text) =>
                          setMontantVersementPonctuel(sanitizeMontantInput(text))
                        }
                        returnKeyType="done"
                        autoFocus
                        inputAccessoryViewID={ACCESSORY_ID}
                      />
                      <Text style={[styles.modalEuro, { color: C.texteMuted }]}>
                        €
                      </Text>
                    </View>

                    <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                      <TouchableOpacity
                        style={[styles.btnAnnuler, { flex: 1, marginTop: 0 }]}
                        onPress={fermerVersementPonctuel}
                        activeOpacity={0.7}
                      >
                        <Text
                          style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}
                        >
                          Annuler
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.btnAjouter,
                          {
                            flex: 1,
                            marginTop: 0,
                            backgroundColor: C.purple,
                            opacity:
                              (parseMontant(montantVersementPonctuel) || 0) <= 0
                                ? 0.5
                                : 1,
                          },
                        ]}
                        onPress={confirmerVersementPonctuel}
                        activeOpacity={0.7}
                        disabled={
                          (parseMontant(montantVersementPonctuel) || 0) <= 0
                        }
                      >
                        <Text style={styles.btnAjouterTexte}>Confirmer</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : (
                <>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitre, { color: C.texte }]}>
                      Épargne
                    </Text>
                    <TouchableOpacity
                      onPress={() => setModalEpargneVisible(false)}
                      activeOpacity={0.6}
                      accessibilityRole="button"
                      accessibilityLabel="Fermer"
                    >
                      <Ionicons name="close" size={20} color={C.texteMuted} />
                    </TouchableOpacity>
                  </View>

                  <ScrollView
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                  >
                    <Text style={[styles.sectionTitle, { color: C.texteMuted }]}>
                      CE MOIS-CI
                    </Text>
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                      Épargne libre (hors objectifs)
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
                        keyboardType="decimal-pad"
                        value={epargneTemp}
                        // Compte invité : consultable, jamais modifiable (garde
                        // à l'ouverture de l'édition, cf. RÈGLE de guestGate.ts).
                        editable={!isGuest}
                        onChangeText={(text) => setEpargneTemp(sanitizeMontantInput(text))}
                        returnKeyType="done"
                        inputAccessoryViewID={ACCESSORY_ID}
                      />
                      <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                    </View>
                    {versementsObjectifsDuMois > 0 && (
                      <Text style={[styles.messageMoisPasse, { color: C.texteMuted }]}>
                        + {formaterEuros(versementsObjectifsDuMois)} versés à tes
                        objectifs ce mois-ci, comptés en plus.
                      </Text>
                    )}

                    <View style={[styles.separateur, { backgroundColor: C.separateur }]} />

                    <Text
                      style={[
                        styles.sectionTitle,
                        { color: C.texteMuted, marginBottom: 12 },
                      ]}
                    >
                      TES OBJECTIFS
                    </Text>
                    {objectifsActifs.length === 0 && (
                      <Text style={[styles.modalVideTexte, { color: C.texteMuted }]}>
                        Aucun objectif pour le moment
                      </Text>
                    )}
                    {objectifsActifs.map((obj) => {
                      const pct =
                        obj.cible > 0
                          ? Math.min((obj.actuel / obj.cible) * 100, 100)
                          : 0;
                      const atteint = obj.actuel >= obj.cible && obj.cible > 0;
                      return (
                        <TouchableOpacity
                          key={obj.id}
                          style={[styles.objectifModalItem, { backgroundColor: C.fondSecondaire }]}
                          onPress={() => ouvrirEditionObjectif(obj)}
                          activeOpacity={0.7}
                        >
                          <LigneSurvolInline
                            actif={estBureauWeb}
                            texte={survolObjectif(obj.id)?.texte ?? null}
                            couleur={survolObjectif(obj.id)?.couleur ?? C.texteMuted}
                          >
                          <View style={styles.objectifModalHeader}>
                            <View style={styles.envNomRow}>
                              <Text
                                style={[styles.objectifModalNom, { color: C.texte }]}
                                numberOfLines={1}
                              >
                                {obj.nom}
                              </Text>
                              {obj.recurrent && (
                                <Ionicons name="repeat" size={13} color={C.texteMuted} />
                              )}
                              {atteint && (
                                <View
                                  style={[
                                    styles.badgeAtteint,
                                    {
                                      backgroundColor: C.vertLight,
                                      flexDirection: "row",
                                      alignItems: "center",
                                      gap: 3,
                                    },
                                  ]}
                                >
                                  <CocheAnimee taille={10} couleur={C.vertText} epaisseurTrait={2.5} />
                                  <Text
                                    style={[
                                      styles.badgeAtteintTexte,
                                      { color: C.vertText },
                                    ]}
                                  >
                                    Atteint
                                  </Text>
                                </View>
                              )}
                            </View>
                            <TouchableOpacity
                              onPress={() =>
                                confirmerSuppressionObjectif(obj.id, obj.nom)
                              }
                              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                              accessibilityRole="button"
                              accessibilityLabel={`Supprimer l'objectif ${obj.nom}`}
                            >
                              <Ionicons name="close" size={16} color={C.texteMuted} />
                            </TouchableOpacity>
                          </View>
                          <Text
                            style={[
                              styles.objectifModalMontant,
                              { color: C.texte },
                            ]}
                          >
                            {formaterEuros(obj.actuel)} / {formaterEuros(obj.cible)}
                          </Text>
                          <BarreProgression
                            pourcentage={pct}
                            couleur={obj.couleur}
                            couleurFond={C.separateur}
                            hauteur={6}
                          />
                          </LigneSurvolInline>
                          <TouchableOpacity
                            style={styles.btnVersementPonctuel}
                            onPress={() => ouvrirVersementPonctuel(obj)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel={`Ajouter un versement à ${obj.nom}`}
                          >
                            <Ionicons
                              name="add-circle-outline"
                              size={13}
                              color={obj.couleur}
                            />
                            <Text
                              style={[
                                styles.btnVersementPonctuelTexte,
                                { color: obj.couleur },
                              ]}
                            >
                              Ajouter un versement
                            </Text>
                          </TouchableOpacity>
                        </TouchableOpacity>
                      );
                    })}

                    {objectifsClotures.length > 0 && (
                      <View style={{ marginBottom: 12 }}>
                        <TouchableOpacity
                          style={[
                            styles.couleurTiroirBouton,
                            { backgroundColor: C.fondSecondaire },
                          ]}
                          onPress={() =>
                            setObjectifsCloturesOuvert(!objectifsCloturesOuvert)
                          }
                          activeOpacity={0.7}
                        >
                          <View style={styles.objectifsClotureesTitreLigne}>
                            <Text
                              style={[
                                styles.couleurTiroirTexte,
                                { color: C.texte, flex: 0 },
                              ]}
                            >
                              Objectifs clôturés ({objectifsClotures.length})
                            </Text>
                            <InfoBulle
                              titre="Objectifs clôturés"
                              texte="Un objectif clôturé n'est plus alimenté automatiquement chaque mois. C'est une action manuelle et définitive : il n'existe aucun moyen de le rouvrir, tu peux seulement le supprimer si besoin."
                            />
                          </View>
                          <Text style={[styles.couleurChevron, { color: C.texteMuted }]}>
                            {objectifsCloturesOuvert ? "▾" : "▸"}
                          </Text>
                        </TouchableOpacity>
                        {objectifsCloturesOuvert &&
                          objectifsClotures.map((obj) => {
                            const pct =
                              obj.cible > 0
                                ? Math.min((obj.actuel / obj.cible) * 100, 100)
                                : 0;
                            return (
                              <View
                                key={obj.id}
                                style={[
                                  styles.objectifModalItem,
                                  { backgroundColor: C.fondSecondaire, opacity: 0.7 },
                                ]}
                              >
                                <View style={styles.objectifModalHeader}>
                                  <Text
                                    style={[styles.objectifModalNom, { color: C.texte }]}
                                    numberOfLines={1}
                                  >
                                    {obj.nom}
                                  </Text>
                                  <TouchableOpacity
                                    onPress={() =>
                                      confirmerSuppressionObjectif(obj.id, obj.nom)
                                    }
                                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Supprimer l'objectif ${obj.nom}`}
                                  >
                                    <Ionicons name="close" size={16} color={C.texteMuted} />
                                  </TouchableOpacity>
                                </View>
                                <Text
                                  style={[
                                    styles.objectifModalMontant,
                                    { color: C.texte },
                                  ]}
                                >
                                  {formaterEuros(obj.actuel)} / {formaterEuros(obj.cible)}
                                </Text>
                                <BarreProgression
                                  pourcentage={pct}
                                  couleur={obj.couleur}
                                  couleurFond={C.separateur}
                                  hauteur={6}
                                />
                              </View>
                            );
                          })}
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.btnNouvelObjectifBouton}
                      onPress={ouvrirCreationObjectif}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.btnNouvelObjectif, { color: C.purple }]}>
                        + Ajouter
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.btnAjouter, { backgroundColor: C.purple }]}
                      onPress={sauvegarderEtFermerEpargne}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.btnAjouterTexte}>Enregistrer</Text>
                    </TouchableOpacity>
                  </ScrollView>
                </>
                )
              ) : (
                <>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitre, { color: C.texte }]}>
                      {objectifEnEdition ? "Modifier l'objectif" : "Nouvel objectif"}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setVueModal("liste")}
                      activeOpacity={0.6}
                      accessibilityRole="button"
                      accessibilityLabel="Fermer"
                    >
                      <Ionicons name="close" size={20} color={C.texteMuted} />
                    </TouchableOpacity>
                  </View>

                  <ScrollView
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                  >
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Nom de l'objectif</Text>
                    <TextInput
                      style={[
                    styles.input,
                    { backgroundColor: C.fondSecondaire, color: C.texte },
                  ]}
                      placeholder="Ex : MacBook, Vacances..."
                      placeholderTextColor={C.texteMuted}
                      value={nomObjectif}
                      onChangeText={setNomObjectif}
                      returnKeyType="done"
                    />

                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Montant cible</Text>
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
                        placeholder="Ex : 1500"
                        placeholderTextColor={C.texteMuted}
                        keyboardType="decimal-pad"
                        value={cibleObjectif}
                        onChangeText={(text) => setCibleObjectif(sanitizeMontantInput(text))}
                        returnKeyType="done"
                        inputAccessoryViewID={ACCESSORY_ID}
                      />
                      <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                    </View>

                    {!objectifEnEdition && (
                      <>
                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          Déjà mis de côté (optionnel)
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
                            value={montantInitialObjectif}
                            onChangeText={(text) => setMontantInitialObjectif(sanitizeMontantInput(text))}
                            returnKeyType="done"
                            inputAccessoryViewID={ACCESSORY_ID}
                          />
                          <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                        </View>
                      </>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Montant fixe chaque mois
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Versement automatique récurrent
                        </Text>
                      </View>
                      <Switch
                        value={recurrentObjectif}
                        onValueChange={setRecurrentObjectif}
                        {...couleursInterrupteur(C)}
                      />
                    </View>

                    {recurrentObjectif && (
                      <>
                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          Montant mensuel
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
                            placeholder="Ex : 100"
                            placeholderTextColor={C.texteMuted}
                            keyboardType="decimal-pad"
                            value={montantMensuelObjectif}
                            onChangeText={(text) => setMontantMensuelObjectif(sanitizeMontantInput(text))}
                            returnKeyType="done"
                            inputAccessoryViewID={ACCESSORY_ID}
                          />
                          <Text style={[styles.modalEuro, { color: C.texteMuted }]}>€</Text>
                        </View>

                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          Jour du mois
                        </Text>
                        <TouchableOpacity
                          style={[
                            styles.dateChamp,
                            { backgroundColor: C.fondSecondaire },
                          ]}
                          onPress={() =>
                            setCalendrierJourOuvert(!calendrierJourOuvert)
                          }
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[styles.dateChampTexte, { color: C.texte }]}
                          >
                            Le {jourDuMoisObjectif} de chaque mois
                          </Text>
                          <Ionicons
                            name="calendar-outline"
                            size={18}
                            color={C.texteMuted}
                          />
                        </TouchableOpacity>
                        {calendrierJourOuvert &&
                          (() => {
                            const jourSelectionne = Math.min(
                              28,
                              Math.max(1, parseInt(jourDuMoisObjectif, 10) || 1),
                            );
                            const maintenantObjectif = new Date();
                            const dateAffichee = dateVersISO(
                              new Date(
                                maintenantObjectif.getFullYear(),
                                maintenantObjectif.getMonth(),
                                jourSelectionne,
                              ),
                            );
                            return (
                              <View
                                style={[
                                  styles.calendarWrap,
                                  { borderColor: C.separateur },
                                ]}
                              >
                                <Calendar
                                  current={dateAffichee}
                                  onDayPress={(day) => {
                                    setJourDuMoisObjectif(
                                      String(Math.min(28, day.day)),
                                    );
                                    setCalendrierJourOuvert(false);
                                  }}
                                  markedDates={{
                                    [dateAffichee]: {
                                      selected: true,
                                      selectedColor: C.purple,
                                    },
                                  }}
                                  theme={{
                                    calendarBackground: C.carte,
                                    dayTextColor: C.texte,
                                    monthTextColor: C.texte,
                                    textDisabledColor: C.texteMuted,
                                    textSectionTitleColor: C.texteMuted,
                                    selectedDayTextColor: "#FFFFFF",
                                    selectedDayBackgroundColor: C.purple,
                                    todayTextColor: C.purple,
                                    arrowColor: C.purple,
                                  }}
                                />
                              </View>
                            );
                          })()}
                      </>
                    )}

                    {objectifEnEdition && !recurrentObjectif && (
                      <>
                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          Ajouter un montant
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
                            value={montantAjoutObjectif}
                            onChangeText={(text) => setMontantAjoutObjectif(sanitizeMontantInput(text))}
                            returnKeyType="done"
                            inputAccessoryViewID={ACCESSORY_ID}
                          />
                          <TouchableOpacity
                            style={[styles.btnAjoutRapide, { backgroundColor: C.purple }]}
                            onPress={ajouterFondsObjectif}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.btnAjoutRapideTexte}>Ajouter</Text>
                          </TouchableOpacity>
                        </View>
                      </>
                    )}

                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>Couleur</Text>
                    <ColorPicker
                      value={couleurObjectif}
                      onChange={setCouleurObjectif}
                      borderColor={C.texte}
                    />

                    <TouchableOpacity
                      style={[
                        styles.btnAjouter,
                        {
                          backgroundColor: C.purple,
                          opacity: sauvegardeObjectifEnCours ? 0.6 : 1,
                        },
                      ]}
                      onPress={sauvegarderObjectif}
                      activeOpacity={0.7}
                      disabled={sauvegardeObjectifEnCours}
                    >
                      {sauvegardeObjectifEnCours ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={styles.btnAjouterTexte}>
                          Enregistrer
                        </Text>
                      )}
                    </TouchableOpacity>
                    {objectifEnEdition &&
                      !objectifEnEdition.ferme &&
                      objectifEnEdition.actuel >= objectifEnEdition.cible &&
                      objectifEnEdition.cible > 0 && (
                        <TouchableOpacity
                          style={[
                            styles.btnAjouter,
                            { backgroundColor: C.vert },
                          ]}
                          onPress={() => {
                            objStore.cloturerObjectif(objectifEnEdition.id);
                            setVueModal("liste");
                          }}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.btnAjouterTexte}>
                            Clôturer cet objectif
                          </Text>
                        </TouchableOpacity>
                      )}
                    {objectifEnEdition && (
                      <TouchableOpacity
                        style={styles.btnSupprimerTexte}
                        onPress={() =>
                          confirmerSuppressionObjectif(
                            objectifEnEdition.id,
                            objectifEnEdition.nom,
                            () => setVueModal("liste"),
                          )
                        }
                        activeOpacity={0.7}
                      >
                        <Text style={styles.btnSupprimerTexteLabel}>
                          Supprimer l'objectif
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={styles.btnAnnuler}
                      onPress={() => setVueModal("liste")}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>Retour</Text>
                    </TouchableOpacity>
                  </ScrollView>
                </>
              )}
            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20 },
  // Bureau web uniquement (cf. components/ConteneurLargeurBureau.tsx).
  containerBureau: { paddingHorizontal: 32 },
  indicateurNonCategorise: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 10,
    marginBottom: 4,
    alignSelf: "flex-start",
  },
  indicateurNonCategoriseTexte: { fontSize: 12, fontWeight: "500" },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 60,
    marginBottom: 24,
  },
  chargementPartageBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
    gap: 10,
  },
  chargementPartageTexte: { fontSize: 13 },
  // RÈGLE : clôt P016/P035 (AUDIT_V1.md, 2026-09-18) — même gabarit que
  // app/(tabs)/budget.tsx::styles.videContainer/videTexte, pour une
  // cohérence visuelle entre les deux écrans qui partageaient le même gap.
  videContainer: {
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    marginBottom: 10,
    borderWidth: 0.5,
  },
  videTexte: { fontSize: 13 },
  badgePartageMini: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  badgePartageMiniTexte: { fontSize: 9, fontWeight: "700", color: "#FFFFFF" },
  contributionTexteDiscret: {
    fontSize: 11,
    fontWeight: "600",
    marginTop: 6,
  },
  contributionBarreMiniFond: {
    flexDirection: "row",
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
    marginTop: 5,
  },
  // Bureau web uniquement : pas de barre de statut à dégager (marginTop 60
  // mobile), header au-dessus du contenu pour que le menu d'ajout déroulant
  // passe par-dessus la carte hero.
  // Bureau web (2026-11-28, direction "web") : en-tête compact (≤ 56px),
  // séparé du contenu par une bordure (couleur posée au site d'appel).
  headerBureau: {
    marginTop: 8,
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    alignItems: "center",
    zIndex: 10,
  },
  // Bureau web : boutons d'action du header 30px / 12.5px.
  btnHeaderBureau: {
    height: 30,
    paddingVertical: 0,
    paddingHorizontal: 12,
    justifyContent: "center",
  },
  btnHeaderTexteBureau: { fontSize: 12.5, fontWeight: "600" },
  avatarBureau: { width: 30, height: 30, borderRadius: 15 },
  avatarTexteBureau: { fontSize: 12 },
  ajoutBureauAncre: { position: "relative" },
  menuAjoutBureau: {
    position: "absolute",
    top: 40,
    right: 0,
    minWidth: 200,
    borderRadius: 14,
    borderWidth: 0.5,
    padding: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
  },
  menuAjoutBureauItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
  },
  menuAjoutBureauPastille: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  menuAjoutBureauTexte: { fontSize: 14, fontWeight: "600" },
  appNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  appLogo: {
    width: 22,
    height: 22,
  },
  appName: {
    fontSize: 23,
    fontWeight: "700",
    color: "#1A1A1A",
    letterSpacing: 2,
  },
  subtitle: { fontSize: 14, color: "#999", marginTop: 2 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarText: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 },
  avatarImage: { width: 38, height: 38 },
  hero: {
    borderRadius: 22,
    padding: 26,
    marginBottom: 18,
  },
  // Bureau web uniquement (densité, 2026-11-28).
  heroBureau: { paddingVertical: 16, paddingHorizontal: 20, marginBottom: 12 },
  jourRecurrenceTexte: { fontSize: 13, marginTop: -4, marginBottom: 12 },
  messageMoisPasse: {
    fontSize: 12,
    fontStyle: "italic",
    marginTop: -4,
    marginBottom: 12,
  },
  heroLabelLigne: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  heroLabelDansLigne: { marginBottom: 0 },
  heroLabel: {
    fontSize: 12,
    color: "rgba(255,255,255,0.6)",
    letterSpacing: 1,
    marginBottom: 8,
    fontWeight: "600",
  },
  themeBouton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  heroAmount: {
    fontSize: 50,
    fontWeight: "700",
    color: "#FFFFFF",
    marginBottom: 20,
  },
  barBg: {
    height: 6,
    backgroundColor: "rgba(255,255,255,0.2)",
    borderRadius: 3,
    marginBottom: 12,
    flexDirection: "row",
    position: "relative",
  },
  barFill: {
    height: "100%",
    borderRadius: 3,
    position: "absolute",
    left: 0,
  },
  barFillEpargne: {
    height: "100%",
    borderRadius: 3,
    position: "absolute",
  },
  heroLegende: {
    flexDirection: "row",
    gap: 16,
    marginBottom: 10,
    flexWrap: "wrap",
  },
  heroLegendeItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  heroLegendeDot: { width: 7, height: 7, borderRadius: 4 },
  heroSub: { fontSize: 14, color: "rgba(255,255,255,0.7)" },
  // Bloc sous le chiffre principal du hero (à recevoir, reste estimé,
  // delta) — remonte dans la marge basse de heroAmount, comme heroDeltaRow.
  heroResteDetails: {
    marginTop: -14,
    marginBottom: 14,
    gap: 2,
  },
  heroARecevoir: { fontSize: 13, fontWeight: "600" },
  heroDeltaRowDetails: { marginTop: 2, marginBottom: 0 },
  heroDeltaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: -12,
    marginBottom: 12,
  },
  heroDeltaTexte: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  heroHistoriqueBouton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    alignSelf: "flex-start",
  },
  heroHistoriqueTexte: { fontSize: 11, fontWeight: "600" },
  heroHistoriqueListe: { marginTop: 6, gap: 3 },
  heroHistoriqueLigne: { fontSize: 11 },
  barSegment: { height: "100%" },
  lectureBanner: { borderRadius: 12, padding: 12, marginTop: 6 },
  lectureTexte: { fontSize: 14, fontWeight: "700", textAlign: "center" },
  conseilsCard: {
    borderRadius: 18,
    borderWidth: 0.5,
    padding: 16,
    marginBottom: 18,
  },
  conseilsLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  attenteInsightsRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  attenteInsightsTexte: { flex: 1, gap: 4 },
  attenteInsightsTitre: { fontSize: 14, fontWeight: "700" },
  attenteInsightsDescription: { fontSize: 13, lineHeight: 19 },
  conseilItem: { flexDirection: "row", gap: 10, paddingVertical: 8 },
  conseilItemBorder: { borderTopWidth: 0.5 },
  conseilDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 5,
    flexShrink: 0,
  },
  conseilTexte: { fontSize: 13, lineHeight: 19 },
  conseilContenu: { flex: 1, gap: 4 },
  conseilBadge: {
    alignSelf: "flex-start",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  conseilBadgeTexte: { fontSize: 10, fontWeight: "700" },
  statsRow: { flexDirection: "row", gap: 10, marginBottom: 16 },
  statCard: {
    flex: 1,
    borderRadius: 16,
    padding: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 72,
  },
  statLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 5,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.5,
    textAlign: "center",
  },
  statValue: { fontSize: 19, fontWeight: "700" },
  statImpactRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    marginTop: 4,
  },
  statImpactTexte: {
    fontSize: 11,
    fontWeight: "600",
    textAlign: "center",
  },
  statImpactChevron: { fontSize: 11 },
  statImpactTiroir: {
    alignSelf: "stretch",
    marginTop: 8,
    gap: 6,
  },
  statImpactLigne: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  statImpactLigneNom: { flex: 1, fontSize: 12, fontWeight: "600" },
  statImpactLigneDetail: { fontSize: 12, fontWeight: "600" },
  budgetAjouterBouton: {
    alignSelf: "stretch",
    alignItems: "center",
    marginTop: 10,
    paddingVertical: 6,
  },
  budgetAjouterTexte: { fontSize: 13, fontWeight: "700" },
  budgetReportRow: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(128,128,128,0.25)",
  },
  budgetReportLabelLigne: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
    marginRight: 10,
  },
  budgetReportTexte: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  epargneCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 18,
    padding: 16,
    marginBottom: 26,
    borderWidth: 0.5,
    gap: 14,
  },
  epargneIconBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  epargneTexte: { flex: 1 },
  epargneLabel: { fontSize: 15, fontWeight: "700" },
  epargneSub: { fontSize: 12, marginTop: 2 },
  epargneMontantAffiche: { fontSize: 18, fontWeight: "700" },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
  },
  // Bureau web (2026-11-28) : titres de section 12.5px, 600, majuscules,
  // espacement 0.05em (déjà en majuscules dans le JSX).
  sectionTitleBureau: { fontSize: 12.5, fontWeight: "600", letterSpacing: 0.6 },
  sectionCollapsableHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  sectionCollapsableAction: { flexDirection: "row", alignItems: "center", gap: 4 },
  sectionCollapsableActionTexte: { fontSize: 13, fontWeight: "600" },
  sectionTitreEtTri: { flexDirection: "row", alignItems: "center", gap: 10 },
  triBouton: { flexDirection: "row", alignItems: "center", gap: 3 },
  triTexte: { fontSize: 11, fontWeight: "600" },
  btnAjoutEnveloppe: {
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  btnAjoutTexte: { fontSize: 13, fontWeight: "700" },
  envCard: {
    borderRadius: 16,
    padding: 18,
    marginBottom: 10,
    position: "relative",
  },
  // RÈGLE — iPad : 2 colonnes plutôt qu'une pile de cartes pleine largeur
  // sur un écran large. `gap` sur le conteneur (grilleTablette) espace les
  // colonnes ET les lignes ; chaque carte passe de "pleine largeur
  // implicite" (empilement classique, aucun style requis) à une largeur
  // explicite de ~48% (row + flexWrap n'étirent pas automatiquement les
  // enfants comme le fait un empilement en colonne).
  grilleTablette: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  envCardTablette: {
    width: "48%",
    marginBottom: 0,
  },
  envRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 11,
    paddingRight: 26,
  },
  typePastille: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  envNomRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flexShrink: 1,
    marginRight: 8,
  },
  badgesRow: { flexDirection: "row", gap: 4, flexShrink: 0 },
  envNom: { fontSize: 16, fontWeight: "700", flexShrink: 1 },
  recurrenceBadge: {
    width: 19,
    height: 19,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeAtteint: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 20 },
  badgeAtteintTexte: { fontSize: 10, fontWeight: "700" },
  envMontant: { fontSize: 14, fontWeight: "700", flexShrink: 0 },
  envPctBudget: { fontSize: 12, fontWeight: "600", marginTop: 6 },
  // Bureau web (2026-11-29) : résumé du score dans le bandeau KPI (sans
  // carte ni bordure).
  resumeScoreBureau: { justifyContent: "center", gap: 8, paddingHorizontal: 4 },
  resumeScoreLigne: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  resumeScorePoint: { width: 8, height: 8, borderRadius: 4, marginTop: 4 },
  // Couleur posée au site d'appel (thème, app/couleursTexteVista.ts).
  resumeScoreTexte: { flex: 1, fontSize: 12, lineHeight: 16 },
  // Carte "pilule" (bureau web 2026-11-29, mobile depuis le 2026-12-13), cf. components/PiluleEnveloppe.tsx.
  piluleCarteBureau: { padding: 0, borderRadius: 12, overflow: "hidden" },
  // Bureau web, colonnes de la vue partagée : bascule personnel/commun en
  // icône seule (étiquette retirée).
  basculePartageIcone: { paddingHorizontal: 4, paddingVertical: 2 },
  envBarBg: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  envBarFill: { height: "100%", borderRadius: 3 },
  graphCard: {
    borderRadius: 22,
    padding: 20,
    marginTop: 18,
    borderWidth: 0.5,
  },
  cardTitre: {
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 4,
  },
  graphSousTitre: { fontSize: 12, marginBottom: 18 },
  graphContent: { flexDirection: "row", alignItems: "center" },
  // Bureau web uniquement : colonne de droite étroite → donut au-dessus de
  // la légende plutôt qu'à côté.
  graphCardBureau: { marginTop: 0 },
  graphContentBureau: { flexDirection: "column", alignItems: "center" },
  graphLegendeBureau: { alignSelf: "stretch", paddingLeft: 0, marginTop: 18 },
  // Bureau web uniquement (cf. RÈGLE "BLOCS D'APERÇU RÉORGANISÉS").
  bureauDeuxColonnes: {
    flexDirection: "row",
    alignItems: "flex-start",
    // Densité bureau (2026-11-28) : 24 → 12.
    gap: 12,
    marginBottom: 8,
  },
  bureauColonneGauche: { flex: 2, minWidth: 0 },
  bureauColonneDroite: { flex: 1, minWidth: 280 },
  graphLegende: { flex: 1, paddingLeft: 16, gap: 11 },
  legendeItem: { flexDirection: "row", alignItems: "center", gap: 7 },
  legendeDot: { width: 10, height: 10, borderRadius: 5 },
  // Graisse alignée sur les tuiles KPI (cf. utils/policeGraphiques.ts).
  legendeNom: { flex: 1, fontSize: 14, fontWeight: "600" },
  legendePct: { fontSize: 14, fontWeight: "600" },
  modalOverlay: { flex: 1, justifyContent: "flex-end" },
  modalOverlayTouch: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.3)",
    justifyContent: "flex-end",
  },
  // RÈGLE — iPad : centre horizontalement une modale bottom-sheet plutôt
  // que de la laisser s'étirer sur toute la largeur d'un iPad — combinée à
  // styleModaleTablette() sur styles.modalCard, cf. même pattern dans
  // app/(tabs)/analytics.tsx.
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
    paddingBottom: 30,
    maxHeight: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  modalTitre: { fontSize: 21, fontWeight: "700" },
  modalLabel: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginBottom: 9,
    marginTop: 6,
  },
  modalInputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  modalEuro: { fontSize: 17, marginBottom: 12 },
  modalAide: { fontSize: 12, lineHeight: 18, marginBottom: 14 },
  input: {
    borderRadius: 13,
    padding: 16,
    fontSize: 17,
    marginBottom: 12,
  },
  couleurTiroirBouton: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 13,
    padding: 14,
    marginBottom: 10,
    gap: 10,
  },
  couleurRond: { width: 24, height: 24, borderRadius: 12 },
  couleurTiroirTexte: {
    flex: 1,
    fontSize: 15,
    fontWeight: "500",
  },
  couleurChevron: { fontSize: 14 },
  objectifsClotureesTitreLigne: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  typeRow: { flexDirection: "row", gap: 8, marginBottom: 8 },
  typeChip: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 12,
    alignItems: "center",
  },
  typeChipTexte: { fontSize: 14, fontWeight: "600" },
  typeChipTexteActif: { color: "#FFFFFF" },
  typeChipEntree: { flex: 2 },
  typeChipAvecInfo: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 3,
  },
  calendarWrap: {
    borderRadius: 14,
    overflow: "hidden",
    marginBottom: 12,
    borderWidth: 0.5,
  },
  dateChamp: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 13,
    padding: 16,
    marginBottom: 8,
  },
  dateChampTexte: { fontSize: 15, fontWeight: "600" },
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 18,
    marginTop: 8,
  },
  switchRowLabel: { flex: 1, marginRight: 12 },
  switchLabel: { fontSize: 16, fontWeight: "600" },
  switchLabelLigne: { flexDirection: "row", alignItems: "center", gap: 6 },
  switchSub: { fontSize: 13, marginTop: 2 },
  btnAjouter: {
    borderRadius: 16,
    padding: 17,
    alignItems: "center",
    marginTop: 10,
  },
  btnAjouterTexte: { fontSize: 17, color: "#FFFFFF", fontWeight: "700" },
  btnAjoutRapide: {
    borderRadius: 13,
    paddingHorizontal: 16,
    justifyContent: "center",
    marginBottom: 12,
  },
  btnAjoutRapideTexte: { fontSize: 14, color: "#FFFFFF", fontWeight: "700" },
  btnSupprimerTexte: {
    padding: 14,
    alignItems: "center",
    marginTop: 6,
  },
  btnSupprimerTexteLabel: {
    fontSize: 15,
    color: "#E24B4A",
    fontWeight: "600",
  },
  btnAnnuler: {
    padding: 15,
    alignItems: "center",
    marginTop: 4,
    marginBottom: 6,
  },
  btnAnnulerTexte: { fontSize: 15, fontWeight: "600" },
  separateur: { height: 1, marginVertical: 20 },
  modalVideTexte: {
    fontSize: 14,
    textAlign: "center",
    paddingVertical: 14,
  },
  objectifModalItem: {
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
  },
  objectifModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  objectifModalNom: { fontSize: 15, fontWeight: "700", flexShrink: 1 },
  objectifModalMontant: { fontSize: 14, fontWeight: "700", marginBottom: 8 },
  btnVersementPonctuel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 10,
    alignSelf: "flex-start",
  },
  btnVersementPonctuelTexte: { fontSize: 12, fontWeight: "600" },
  catBarBg: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  catBarFill: { height: "100%", borderRadius: 3 },
  btnNouvelObjectifBouton: {
    padding: 14,
    alignItems: "center",
    marginTop: 6,
    marginBottom: 10,
  },
  btnNouvelObjectif: { fontSize: 15, fontWeight: "700" },
  accessoryBar: {
    padding: 10,
    alignItems: "flex-end",
    borderTopWidth: 0.5,
  },
  accessoryTexte: { fontSize: 17, fontWeight: "700" },
  fabContainer: {
    position: "absolute",
    right: 20,
    bottom: 20,
    alignItems: "flex-end",
  },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 6,
  },
  fabTexte: {
    fontSize: 28,
    color: "#FFFFFF",
    fontWeight: "300",
    lineHeight: 32,
  },
  fabMenu: {
    marginBottom: 14,
    gap: 10,
    alignItems: "flex-end",
  },
  fabMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  fabMenuLabel: {
    fontSize: 14,
    fontWeight: "600",
    backgroundColor: "rgba(0,0,0,0.75)",
    color: "#FFFFFF",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    overflow: "hidden",
  },
  fabMenuPastille: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
});
