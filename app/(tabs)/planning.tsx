import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseMontant, sanitizeMontantInput, formaterEuros } from "../../utils/montant";
import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
  ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { Calendar } from "react-native-calendars";
import {
  calculerDisponibleMaintenant,
  calculerResteEstimeCourant,
  entreesAffichablesDuMois,
  moisComptageEffectif,
  revenusDuMoisHero,
} from "../../utils/budget";
import { bornerGauche, InfobulleSombre } from "../../components/InfobulleSombre";
import { ColorPicker, PALETTE_COULEURS } from "../ColorPicker";
import { couleurLaPlusDistincte } from "../../utils/couleurs";
import { usePagerSwipe } from "../PagerSwipeContext";
import {
  annulerNotificationsEvenement,
  demanderPermissionNotifications,
  programmerNotificationsEvenement,
} from "../notifications";
import {
  Enveloppe,
  Evenement,
  parseDateFixeLocale,
  useObjectifs,
} from "../store";
import {
  styleModaleTablette,
  useEstBureauWeb,
  useEstTablette,
} from "../useTablette";
import { ConteneurLargeurBureau } from "../../components/ConteneurLargeurBureau";
import { useTheme } from "../ThemeContext";
import { useAccessibilite } from "../AccessibiliteContext";
import { useGuest } from "../GuestContext";
import { bloquerSiInvite } from "../guestGate";
import { BoutonPrincipal } from "../BoutonPrincipal";
import { Text } from "../Texte";
import { TaillesExactes } from "../EchelleBureauContext";
import { TextInput } from "../TexteInput";
import { CibleTutoriel, useCiblesTutoriel } from "../CibleTutoriel";
import { EtapeTutoriel, TutorielOverlay } from "../TutorielOverlay";
import { useTutoriel } from "../TutorielContext";
import { FrequenceEvenement, genererOccurrencesEvenement } from "../../utils/evenements";
import { getJoursFeries } from "../../utils/joursFeries";
import { SwitcherEspacePartage } from "../SwitcherEspacePartage";
import { BandeauContexteFixe } from "../BandeauContexteFixe";
import { BoutonReglagesBureau } from "../BoutonReglagesBureau";
import { BoutonThemeBureau } from "../../components/BoutonThemeBureau";
import { SurvolBureau } from "../../components/SurvolBureau";
import {
  CibleDeplacement,
  formaterMinutes,
  SelectionPlageHoraire,
} from "../../components/SelectionPlageHoraire";
import { useEspacePartage } from "../EspacePartageContext";
import {
  EvenementPartenaire,
  fusionnerEvenements,
  modifierEvenementPartenaire,
  supprimerEvenementPartenaire,
} from "../../utils/espacePartage";
import { couleursInterrupteur } from "../../utils/couleursInterrupteur";

const JOURS_SEMAINE = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const HEURES = Array.from({ length: 24 }, (_, i) => `${i}h`);
const HEURE_DEBUT = 0;
const HAUTEUR_HEURE = 56;
// Bureau web uniquement : colonne des heures élargie (32 sur mobile, cf.
// styles.heuresCol) — les 2 espaceurs d'alignement de la vue Semaine
// (en-tête des jours, ligne "toute la journée") suivent cette valeur.
const LARGEUR_COL_HEURES_BUREAU = 48;
const ORDRE_VUES = ["jour", "semaine", "mois"] as const;

// Décalage de défilement initial pour ouvrir la grille sur les heures de
// la journée plutôt qu'à minuit — la grille reste entièrement scrollable
// vers 0h-8h et 20h-23h59.
const HEURE_SCROLL_INITIAL = 8;

const ACCESSORY_ID = "numericDone";
const AUJOURDHUI = new Date();
// Vert teal — distingue visuellement les entrées d'argent prévues (cf.
// bloc de génération dans Planning) des dépenses, toutes les autres
// couleurs d'événements synthétiques venant de la catégorie/l'objectif liés.
const COULEUR_ENTREE_PLANNING = "#1D9E75";

function heureEnMinutes(heure: string): number {
  const [h, m] = heure.replace("h", ":").split(":");
  return parseInt(h) * 60 + (parseInt(m) || 0);
}

// RÈGLE À NE JAMAIS CASSER — DURÉE EN HEURES ENTIÈRES (2026-12-13) :
// `evenements.duree` est un INTEGER en production — une durée décimale
// ("1.5") était refusée à la sauvegarde, sans message. Toute durée saisie
// passe par cette fonction (à la sortie du champ, visiblement, ET à
// l'enregistrement) : arrondi à l'heure la plus proche, 1 h minimum,
// virgule acceptée. À retirer seulement après une migration integer →
// numeric de la colonne.
function dureeHeuresEntiere(texte: string): number {
  const valeur = parseFloat(texte.replace(",", "."));
  if (!Number.isFinite(valeur) || valeur <= 0) return 1;
  return Math.max(1, Math.round(valeur));
}

function dateVersISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function premierJourMoisISO(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
}

function formaterDateCourte(date: Date): string {
  const texte = date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

function formaterDateAffichage(date: Date) {
  const jours = [
    "dimanche",
    "lundi",
    "mardi",
    "mercredi",
    "jeudi",
    "vendredi",
    "samedi",
  ];
  const mois = [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
  ];
  const nomJour = jours[date.getDay()];
  return `${nomJour.charAt(0).toUpperCase() + nomJour.slice(1)} ${date.getDate()} ${mois[date.getMonth()]}`;
}

function memeJour(d1: Date, d2: Date) {
  return (
    d1.getDate() === d2.getDate() &&
    d1.getMonth() === d2.getMonth() &&
    d1.getFullYear() === d2.getFullYear()
  );
}

function debutSemaine(date: Date) {
  const d = new Date(date);
  const jourSemaine = d.getDay();
  const decalage = jourSemaine === 0 ? -6 : 1 - jourSemaine;
  d.setDate(d.getDate() + decalage);
  return d;
}

function obtenirGrilleMoisComplete(date: Date) {
  const annee = date.getFullYear();
  const mois = date.getMonth();
  const premierJour = new Date(annee, mois, 1);
  const dernierJour = new Date(annee, mois + 1, 0);
  const decalageDebut =
    premierJour.getDay() === 0 ? 6 : premierJour.getDay() - 1;

  const jours: Date[] = [];
  for (let i = decalageDebut; i > 0; i--) {
    const d = new Date(annee, mois, 1 - i);
    jours.push(d);
  }
  for (let i = 1; i <= dernierJour.getDate(); i++) {
    jours.push(new Date(annee, mois, i));
  }
  while (jours.length % 7 !== 0 || jours.length < 35) {
    const dernier = jours[jours.length - 1];
    const suivant = new Date(dernier);
    suivant.setDate(dernier.getDate() + 1);
    jours.push(suivant);
  }
  return jours;
}

function decouperEnSemaines(jours: Date[]): Date[][] {
  const semaines: Date[][] = [];
  for (let i = 0; i < jours.length; i += 7) {
    semaines.push(jours.slice(i, i + 7));
  }
  return semaines;
}

type EvenementUnifie = {
  id: string;
  nom: string;
  heure: string;
  duree: number;
  couleur: string;
  estFinancier: boolean;
  montant?: number;
  touteLaJournee: boolean;
  date: Date;
  modifiable: boolean;
  evenementId?: string;
  // RÈGLE À NE JAMAIS CASSER — PLANNING PARTAGÉ : "moi" par défaut pour tout
  // ce qui vient de objStore.evenements/jours fériés (jamais recalculé au
  // cas par cas) ; "partenaire" uniquement pour les lignes ajoutées depuis
  // evenementsPartenaire (cf. EspacePartageContext). `visibilite` n'est
  // significative QUE pour distinguer un commun d'un personnel affiché
  // (jamais lue pour les jours fériés/échéances Fixe, qui n'ont pas de vraie
  // ligne `evenements`) — cf. RÈGLE sur `modifiable` déjà en place.
  proprietaire: "moi" | "partenaire";
  visibilite: "commun" | "personnel";
};

// RÈGLE À NE JAMAIS CASSER — DÉTECTION DE DOUBLONS SUR LES LISTES BRUTES,
// JAMAIS LES OCCURRENCES DÉPLIÉES : monEvenement/evenementPartenaire viennent
// directement de objStore.evenements/evenementsPartenaire (une ligne par
// événement récurrent, pas une par occurrence affichée) — comparer après
// dépliage produirait une suggestion par occurrence au lieu d'une seule par
// paire d'événements.
type SuggestionFusion = {
  monEvenement: Evenement;
  evenementPartenaire: EvenementPartenaire;
};

/**
 * Remplace TouchableOpacity dans les zones où un tap doit être distingué
 * d'un swipe (grille de Planning, sélecteur Jour/Semaine/Mois) :
 * TouchableOpacity gère le tap via l'ancien système de responder RN,
 * indépendamment des gestes RNGH, et peut déclencher onPress même après un
 * déplacement net. `.maxDistance()`/`.maxDuration()` bornent le tap
 * lui-même (un swipe rapide/brusque — a fortiori celui destiné au pager
 * natif de changement d'onglet — dépasse ces seuils et ne se déclenche
 * jamais comme création d'événement), sans dépendre d'un autre geste.
 * `gesteExterne`, optionnel, ajoute une exigence supplémentaire pour les
 * zones qui partagent effectivement leur emprise tactile avec un Pan dédié
 * (ex: le sélecteur de vue et son geste de swipe interne).
 */
function TapZone({
  onTap,
  gesteExterne,
  style,
  opaciteAuToucher = 1,
  children,
}: {
  onTap: () => void;
  gesteExterne?: ReturnType<typeof Gesture.Pan>;
  style?: StyleProp<ViewStyle>;
  opaciteAuToucher?: number;
  children?: ReactNode;
}) {
  const [presse, setPresse] = useState(false);

  let geste = Gesture.Tap()
    .runOnJS(true)
    .maxDistance(12)
    .maxDuration(200);
  if (gesteExterne) {
    geste = geste.requireExternalGestureToFail(gesteExterne);
  }
  geste = geste
    .onBegin(() => {
      scheduleOnRN(setPresse, true);
    })
    .onFinalize(() => {
      scheduleOnRN(setPresse, false);
    })
    .onEnd((_e, succes) => {
      if (succes) scheduleOnRN(onTap);
    });

  return (
    <GestureDetector gesture={geste}>
      <View style={[style, presse && { opacity: opaciteAuToucher }]}>
        {children}
      </View>
    </GestureDetector>
  );
}

export default function Planning() {
  const objStore = useObjectifs();
  const estTablette = useEstTablette();
  // Bureau web : cf. RÈGLE "MODE BUREAU WEB", app/useTablette.ts.
  const estBureauWeb = useEstBureauWeb();
  const { theme, couleurs: C } = useTheme();
  const { reduireAnimations } = useAccessibilite();
  const router = useRouter();
  const { isGuest } = useGuest();
  const {
    estDansUnEspace,
    vueActive,
    membrePartenaire,
    evenementsPartenaire,
    rafraichirEvenementsPartenaire,
    couleurMoi,
    couleurPartenaire,
    rafraichirEspace,
    chargementPartenaire,
  } = useEspacePartage();

  // RÈGLE : cf. RÈGLE identique dans app/(tabs)/index.tsx — mêmes chargeurs
  // que ceux déjà appelés au montage/périodiquement, jamais un second
  // pipeline de fetch. rafraichirEvenementsPartenaire (pas
  // rafraichirDonneesPartenaire : Planning ne consomme jamais
  // donneesPartenaire, cf. RÈGLE dans EspacePartageContext.tsx) est un no-op
  // silencieux hors espace actif (garde interne sur membrePartenaire).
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
        rafraichirEvenementsPartenaire(),
      ]);
    } finally {
      setRafraichissementEnCours(false);
    }
  };
  const affichagePartage = estDansUnEspace && vueActive === "partage";
  const params = useLocalSearchParams<{
    editEventId?: string;
    dateNotif?: string;
  }>();
  const {
    planning: tutorielPlanningVu,
    marquerVu: marquerTutorielVu,
    toutMarquerVu: toutMarquerTutorielsVus,
  } = useTutoriel();
  const {
    positions: posCiblesTutoriel,
    mesurer: mesurerCibleTutoriel,
    cleFocus: cleFocusTutoriel,
  } = useCiblesTutoriel();
  const { setSwipeOngletsActif } = usePagerSwipe();

  // RÈGLE À NE JAMAIS CASSER — VUE PAR DÉFAUT (2026-11-27) : "semaine" en
  // bureau web (meilleur usage de la largeur), "jour" partout ailleurs
  // (mobile inchangé). EXCEPTION : tant que le tutoriel Planning n'a pas été
  // vu, toujours "jour" — sa cible "grille" n'existe QUE dans la vue Jour,
  // et TutorielOverlay exige que TOUTES les cibles soient mesurées
  // (toutesCiblesActivesMesurees, TutorielOverlay.tsx) : ouvrir en Semaine
  // ferait disparaître silencieusement le tutoriel Planning ET bloquerait
  // l'enchaînement vers celui de Statistiques. tutorielPlanningVu est déjà
  // chargé depuis le profil à ce stade (app/_layout.tsx, avant le montage
  // des onglets) — valeur initiale uniquement, jamais réimposée ensuite.
  const [vue, setVue] = useState<"jour" | "semaine" | "mois">(() =>
    estBureauWeb && tutorielPlanningVu ? "semaine" : "jour",
  );
  // Bureau web : si les tutoriels sont relancés (Profil) alors que Planning
  // est déjà monté hors vue Jour, y revenir pour que la cible "grille"
  // existe — même raison que ci-dessus. Mobile : inchangé (aucun effet).
  // Ajustement pendant le rendu sur CHANGEMENT de tutorielPlanningVu
  // (motif React recommandé), jamais un setState dans un useEffect
  // (react-hooks/set-state-in-effect, baseline lint).
  const [tutorielPlanningVuPrecedent, setTutorielPlanningVuPrecedent] =
    useState(tutorielPlanningVu);
  if (tutorielPlanningVuPrecedent !== tutorielPlanningVu) {
    setTutorielPlanningVuPrecedent(tutorielPlanningVu);
    if (estBureauWeb && !tutorielPlanningVu) setVue("jour");
  }
  const [dateActuelle, setDateActuelle] = useState(new Date());
  const [maintenant, setMaintenant] = useState(() => new Date());

  useEffect(() => {
    const intervalle = setInterval(() => setMaintenant(new Date()), 60000);
    return () => clearInterval(intervalle);
  }, []);

  // RÈGLE À NE JAMAIS CASSER — NOTIFICATION IN-APP "ÉVÉNEMENT COMMUN AJOUTÉ
  // PAR LE PARTENAIRE" (demande du 2026-09-06) : bandeau discret, JAMAIS une
  // vraie notification push. Détection par DIFF entre deux valeurs
  // successives de evenementsPartenaire (contexte, seul consommateur ce
  // fichier, cf. RÈGLE dans EspacePartageContext.tsx) — jamais un second
  // pipeline de chargement. `notifsEvenementsVus` (persisté AsyncStorage) est
  // la SEULE source de vérité pour "déjà notifié" ; le ref ci-dessous ne sert
  // qu'à ignorer le PREMIER chargement réel de la session (sinon chaque
  // événement commun préexistant redéclencherait une notif à l'ouverture de
  // l'app/au passage en vue Partagée, jamais seulement les vraiment
  // nouveaux) — gardé à `null` tant que chargementPartenaire est vrai, pour
  // ne jamais capturer le tableau vide transitoire du tout début de
  // chargement comme s'il s'agissait de la vraie liste.
  const evenementsPartenairePrecedentsRef = useRef<EvenementPartenaire[] | null>(
    null,
  );
  const [notifsEvenementsVus, setNotifsEvenementsVus] = useState<Set<string>>(
    new Set(),
  );
  const [banniereNotifEvenement, setBanniereNotifEvenement] = useState<{
    id: string;
    texte: string;
  } | null>(null);

  useEffect(() => {
    if (!objStore.userId) return;
    let annule = false;
    AsyncStorage.getItem(`vista_notifs_evenements_${objStore.userId}`)
      .then((valeur) => {
        if (annule || !valeur) return;
        try {
          setNotifsEvenementsVus(new Set(JSON.parse(valeur)));
        } catch {
          // JSON corrompu : retombe sur un Set vide, déjà la valeur initiale.
        }
      })
      .catch(() => {
        // Best-effort : une erreur de lecture locale retombe simplement sur
        // un Set vide (au pire, un événement déjà vu redéclenche une notif
        // une fois, jamais l'inverse).
      });
    return () => {
      annule = true;
    };
  }, [objStore.userId]);

  useEffect(() => {
    if (chargementPartenaire) return;
    const precedents = evenementsPartenairePrecedentsRef.current;
    evenementsPartenairePrecedentsRef.current = evenementsPartenaire;
    if (precedents === null) return;
    const idsPrecedents = new Set(precedents.map((e) => e.id));
    const nouveaux = evenementsPartenaire.filter(
      (e) =>
        e.visibilite === "commun" &&
        !idsPrecedents.has(e.id) &&
        !notifsEvenementsVus.has(e.id),
    );
    if (nouveaux.length === 0) return;
    const ev = nouveaux[0];
    const dateFormatee = parseDateFixeLocale(ev.date).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
    });
    setBanniereNotifEvenement({
      id: ev.id,
      texte: `${membrePartenaire?.prenom || "Ton/ta partenaire"} a partagé un événement avec toi : ${ev.nom} le ${dateFormatee} à ${ev.heure}`,
    });
    setNotifsEvenementsVus((prev) => {
      const suivant = new Set(prev);
      nouveaux.forEach((e) => suivant.add(e.id));
      if (objStore.userId) {
        AsyncStorage.setItem(
          `vista_notifs_evenements_${objStore.userId}`,
          JSON.stringify([...suivant]),
        ).catch(() => {
          // Best-effort : une erreur d'écriture locale ne doit jamais
          // empêcher l'affichage du bandeau (déjà posé ci-dessus), juste
          // faire réafficher cette même notif après un redémarrage de l'app.
        });
      }
      return suivant;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- notifsEvenementsVus/membrePartenaire/objStore.userId lus mais volontairement absents des deps : ce diff ne doit se redéclencher que quand evenementsPartenaire (ou la fin d'un chargement) change, jamais à cause de notifsEvenementsVus lui-même (modifié juste au-dessus), sous peine de boucle.
  }, [evenementsPartenaire, chargementPartenaire]);

  // Fermeture automatique après 5 secondes (cf. RÈGLE ci-dessus) — tap manuel
  // géré directement au site de rendu du bandeau.
  useEffect(() => {
    if (!banniereNotifEvenement) return;
    const minuteur = setTimeout(() => setBanniereNotifEvenement(null), 5000);
    return () => clearTimeout(minuteur);
  }, [banniereNotifEvenement]);

  const [modalCreationVisible, setModalCreationVisible] = useState(false);
  const [nomEvent, setNomEvent] = useState("");
  const [heureEvent, setHeureEvent] = useState("9h00");
  const [dureeEvent, setDureeEvent] = useState("1");
  const [dateEvent, setDateEvent] = useState(new Date());
  const [multiJoursEvent, setMultiJoursEvent] = useState(false);
  const [dateFinEvent, setDateFinEvent] = useState(new Date());
  const [calendrierOuvert, setCalendrierOuvert] = useState<
    "aucun" | "debut" | "fin"
  >("aucun");
  const [couleurEvent, setCouleurEvent] = useState(PALETTE_COULEURS[0]);
  const [estFinancierEvent, setEstFinancierEvent] = useState(false);
  const [typeFinancierEvent, setTypeFinancierEvent] = useState<
    "depense" | "entree"
  >("depense");
  const [montantEvent, setMontantEvent] = useState("");
  const [categorieEvent, setCategorieEvent] = useState("");
  const [creationCategorieOuverte, setCreationCategorieOuverte] =
    useState(false);
  const [nomNouvelleCategorie, setNomNouvelleCategorie] = useState("");
  const [creationCategorieEnCours, setCreationCategorieEnCours] =
    useState(false);
  const [recurrentEvent, setRecurrentEvent] = useState(false);
  const [frequenceEvent, setFrequenceEvent] =
    useState<FrequenceEvenement>("semaine");
  const [journeeEntiereEvent, setJourneeEntiereEvent] = useState(false);
  const [notifierEvent, setNotifierEvent] = useState(false);
  const [visibiliteEvent, setVisibiliteEvent] = useState<
    "commun" | "personnel"
  >("commun");
  const [evenementEnEditionId, setEvenementEnEditionId] = useState<
    string | null
  >(null);
  // RÈGLE À NE JAMAIS CASSER — DISTINGUE L'ÉCRITURE : un événement du
  // partenaire n'existe jamais dans etat.evenements (cf. RÈGLE sur
  // modifierEvenementPartenaire/supprimerEvenementPartenaire, utils/
  // espacePartage.ts) — sauvegarderModificationEvenement/
  // supprimerEvenementEnEdition doivent donc emprunter un chemin d'écriture
  // différent quand ce flag est vrai, jamais objStore.modifierEvenement/
  // supprimerEvenement (qui ne trouveraient rien à modifier).
  const [evenementEnEditionEstPartenaire, setEvenementEnEditionEstPartenaire] =
    useState(false);
  const [creationEvenementEnCours, setCreationEvenementEnCours] =
    useState(false);

  const [suggestionsFusion, setSuggestionsFusion] = useState<
    SuggestionFusion[]
  >([]);
  const [pairesFusionIgnorees, setPairesFusionIgnorees] = useState<
    Set<string>
  >(new Set());

  const tousLesEvenements: EvenementUnifie[] = [];

  const anneeVue = dateActuelle.getFullYear();
  const moisVue = dateActuelle.getMonth();
  const debutFenetreRecurrence = new Date(anneeVue, moisVue - 2, 1);
  const finFenetreRecurrence = new Date(anneeVue, moisVue + 3, 0);
  finFenetreRecurrence.setHours(23, 59, 59, 999);

  // RÈGLE : jours fériés fusionnés AVANT la boucle de construction de
  // tousLesEvenements, traités par le MÊME code que les événements réels —
  // seule leur id (préfixée `ferie_`, cf. utils/joursFeries.ts) les
  // distingue plus bas pour les rendre non modifiables/non supprimables et
  // sans lien vers un vrai Evenement en base (evenementId). Générés pour
  // toutes les années couvertes par la fenêtre affichée (celle-ci peut
  // chevaucher deux années civiles, ex: vue de décembre à mars) — jamais
  // persistés, jamais envoyés à Supabase (cf. RÈGLE dans
  // utils/joursFeries.ts). TOUJOURS affichés depuis le 2026-10-10 (demande
  // explicite) : l'ancien réglage "Jours fériés français" de Profil a été
  // supprimé — ne jamais réintroduire de condition ici (une ancienne
  // préférence "false" restée en AsyncStorage est volontairement ignorée).
  const anneesFenetreFeries = new Set([
    debutFenetreRecurrence.getFullYear(),
    finFenetreRecurrence.getFullYear(),
  ]);
  const joursFeries = [...anneesFenetreFeries].flatMap((annee) =>
    getJoursFeries(annee),
  );
  // RÈGLE À NE JAMAIS CASSER — PLANNING PARTAGÉ : evenementsPartenaire
  // (EvenementPartenaire[], cf. EspacePartageContext) rejoint le MÊME
  // pipeline de construction que jours fériés/événements réels (jamais un
  // second pipeline de rendu parallèle) — seul `proprietaire`, porté par ce
  // wrapper plutôt que par le champ `visibilite` (qui, lui, distingue
  // commun/personnel indépendamment de qui l'a créé), permet de retrouver
  // qui possède chaque ligne plus bas (badges, permissions d'édition).
  const evenementsSource: {
    evenement: Evenement | EvenementPartenaire;
    proprietaire: "moi" | "partenaire";
  }[] = [
    ...objStore.evenements.map((e) => ({
      evenement: e,
      proprietaire: "moi" as const,
    })),
    ...(affichagePartage
      ? evenementsPartenaire.map((e) => ({
          evenement: e,
          proprietaire: "partenaire" as const,
        }))
      : []),
    ...joursFeries.map((e) => ({ evenement: e, proprietaire: "moi" as const })),
  ];

  // RÈGLE (2026-11-29, demande explicite, mobile + web) : un événement LIÉ
  // à une catégorie (categorieLiee) s'affiche dans la couleur ENREGISTRÉE
  // de cette catégorie (enveloppes.couleur, palette en vigueur) — jamais sa
  // propre couleur figée à la création (souvent l'ancienne palette). Sans
  // catégorie liée (ou catégorie introuvable) : sa propre couleur, comme
  // avant. Les événements issus d'une catégorie (Fixe, plus bas) utilisent
  // déjà sa couleur ; les entrées gardent leur vert dédié
  // (COULEUR_ENTREE_PLANNING). Affichage uniquement, aucune écriture.
  // Mes catégories (Planning ne charge pas celles du partenaire) : un
  // événement du partenaire lié à une catégorie absente chez moi garde sa
  // propre couleur.
  const couleurParCategorie = new Map(
    objStore.enveloppes
      .filter((x) => !x.supprimeeLe)
      .map((x) => [x.nom.trim().toLowerCase(), x.couleur] as const),
  );
  const couleurEvenementAffichee = (ev: { couleur: string; categorieLiee?: string }) => {
    const cat = ev.categorieLiee?.trim().toLowerCase();
    if (!cat || cat === "aucune") return ev.couleur;
    return couleurParCategorie.get(cat) ?? ev.couleur;
  };
  evenementsSource.forEach(({ evenement: e, proprietaire }) => {
    const estFerie = e.id.startsWith("ferie_");
    const dateDebut = parseDateFixeLocale(e.date);
    dateDebut.setHours(0, 0, 0, 0);
    const dateFinBase = e.dateFin ? parseDateFixeLocale(e.dateFin) : null;
    if (dateFinBase) dateFinBase.setHours(0, 0, 0, 0);
    const nbJoursSupplementaires = dateFinBase
      ? Math.round((dateFinBase.getTime() - dateDebut.getTime()) / 86400000)
      : 0;

    const pousserOccurrence = (debutOccurrence: Date) => {
      const jours =
        nbJoursSupplementaires > 0
          ? Array.from({ length: nbJoursSupplementaires + 1 }, (_, k) => {
              const d = new Date(debutOccurrence);
              d.setDate(d.getDate() + k);
              return d;
            })
          : [debutOccurrence];

      jours.forEach((d, k) => {
        tousLesEvenements.push({
          id: `manuel-${e.id}-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`,
          nom: e.nom,
          heure: e.heure,
          duree: e.duree,
          couleur: couleurEvenementAffichee(e),
          // Le montant n'est compté qu'une fois, le premier jour de l'événement.
          estFinancier: k === 0 ? e.estFinancier : false,
          montant: k === 0 ? e.montant : undefined,
          touteLaJournee: nbJoursSupplementaires > 0 ? true : e.touteLaJournee ?? false,
          date: d,
          // RÈGLE : un jour férié n'est jamais modifiable/supprimable
          // (pas un vrai Evenement en base) — cf. gererClicEvenement plus
          // bas, qui ignore déjà tout ev.modifiable === false.
          modifiable: !estFerie,
          evenementId: estFerie ? undefined : e.id,
          proprietaire,
          visibilite: e.visibilite ?? "commun",
        });
      });
    };

    if (e.recurrent && e.frequence) {
      const occurrences = genererOccurrencesEvenement(
        dateDebut,
        e.frequence,
        debutFenetreRecurrence,
        finFenetreRecurrence,
      );
      occurrences.forEach((d) => pousserOccurrence(d));
    } else {
      pousserOccurrence(dateDebut);
    }
  });

  // Déduplique par NOM avant de générer les échéances : une catégorie
  // supprimée puis recréée (même nom, id différent) peut laisser deux lignes
  // "Fixe" vivantes en base pour ce qui est conceptuellement une seule
  // catégorie — sans ce filtre, chacune générait sa propre échéance le même
  // jour, affichant "Loyer" en double dans la grille (et gonflant son total
  // dans le Top dépenses de Stats, qui regroupe aussi par nom).
  //
  // RÈGLE À NE JAMAIS CASSER — CATÉGORIE SUPPRIMÉE (bug corrigé le
  // 2026-09-18) : `!e.supprimeeLe` ajouté en tête du filtre — depuis la
  // suppression douce (P052), une catégorie supprimée reste en base avec
  // `dateFixe`/`afficherDansPlanning` intacts. Sans ce filtre, l'échéance
  // synthétique générée ci-dessous réapparaissait indéfiniment dans
  // Planning après suppression (chaque mois pour une récurrente) — un vrai
  // "rendez-vous fantôme" au sens de CLAUDE.md. Accessoirement, exclure ces
  // lignes ici élimine aussi tout risque que la déduplication par nom
  // ci-dessus choisisse par erreur l'ancienne ligne supprimée plutôt qu'une
  // catégorie recréée sous le même nom.
  const enveloppesFixesUniques = new Map<string, Enveloppe>();
  objStore.enveloppes
    .filter(
      (e) => !e.supprimeeLe && e.type === "Fixe" && e.afficherDansPlanning && e.dateFixe,
    )
    .forEach((e) => {
      if (!enveloppesFixesUniques.has(e.nom)) enveloppesFixesUniques.set(e.nom, e);
    });
  [...enveloppesFixesUniques.values()]
    .forEach((e) => {
      const dateOrigine = parseDateFixeLocale(e.dateFixe!);
      if (e.repeteChaqueMois) {
        const jour = dateOrigine.getDate();
        for (let offset = -2; offset <= 2; offset++) {
          const d = new Date(anneeVue, moisVue + offset, jour);
          const dejaPayeeCeMois = objStore.historiquePaiements.some(
            (p) =>
              p.enveloppeId === e.id &&
              parseDateFixeLocale(p.date).getMonth() === d.getMonth() &&
              parseDateFixeLocale(p.date).getFullYear() === d.getFullYear(),
          );
          if (dejaPayeeCeMois) continue;
          tousLesEvenements.push({
            id: `env-${e.id}-${d.getFullYear()}-${d.getMonth()}`,
            nom: e.nom,
            heure: "",
            duree: 0,
            couleur: e.couleur,
            estFinancier: true,
            montant: e.budget,
            touteLaJournee: true,
            date: d,
            modifiable: false,
            proprietaire: "moi",
            visibilite: "commun",
          });
        }
      } else {
        tousLesEvenements.push({
          id: `env-${e.id}`,
          nom: e.nom,
          heure: "",
          duree: 0,
          couleur: e.couleur,
          estFinancier: true,
          montant: e.budget,
          touteLaJournee: true,
          date: dateOrigine,
          modifiable: false,
          proprietaire: "moi",
          visibilite: "commun",
        });
      }
    });

  // Entrées d'argent affichées comme événements "toute la journée", couleur
  // fixe COULEUR_ENTREE_PLANNING (distingue une entrée d'une dépense).
  // Contrôle par enveloppe (e.afficherDansPlanning), jamais par réglage
  // global — un ancien toggle dans Profil → Paramètres a été retiré à la
  // demande explicite de l'utilisateur.
  // RÈGLE À NE JAMAIS CASSER — ENTRÉES DANS PLANNING (refonte du
  // 2026-10-09, "Salaire n'apparaît pas dans le Planning") :
  // 1. Affichée dès qu'elle a une date (dateFixe), SAUF si l'utilisateur a
  //    explicitement coupé "Afficher dans Planning" (`=== false`). Un champ
  //    absent (null en base : onboarding, ancien formulaire dédié, lignes
  //    reconduites par l'archivage) vaut "affichée" — c'était la cause du
  //    bug : seul `true` était accepté.
  // 2. Contrairement à une Fixe (une seule ligne, dateFixe avancée), une
  //    Entrée récurrente laisse UNE LIGNE PAR MOIS (reconduction mensuelle).
  //    Chaque ligne non supprimée s'affiche à SA propre date (son mois réel,
  //    historique compris) ; seule la ligne la PLUS RÉCENTE de chaque nom est
  //    projetée sur les mois suivants (si récurrente), et jamais si elle est
  //    supprimée — sinon supprimer "Salaire" (qui ne marque que la ligne du
  //    mois) laissait les lignes passées le projeter encore (rendez-vous
  //    fantôme), avec en plus un jour/montant périmé.
  // 3. Jour borné au mois projeté : un "31" en février débordait sur le
  //    3 mars (2 occurrences en mars, aucune en février).
  // 4. La ligne la plus récente est choisie parmi TOUTES les Entrées datées,
  //    AVANT d'appliquer l'interrupteur (bug trouvé en revue le 2026-10-09) :
  //    filtrer d'abord faisait d'une ligne passée la "plus récente" dès que
  //    l'utilisateur coupait l'affichage sur celle du mois — elle était
  //    alors projetée à sa place, impossible à masquer. Noms comparés
  //    trimés/insensibles à la casse (même convention que le garde-fou
  //    anti-doublon).
  const entreesPlanning = objStore.enveloppes.filter(
    (e) => e.type === "Entrée" && !!e.dateFixe,
  );
  const estAfficheeDansPlanning = (e: Enveloppe) =>
    !e.supprimeeLe && e.afficherDansPlanning !== false;
  const evenementEntree = (
    e: Enveloppe,
    date: Date,
    id: string,
  ): EvenementUnifie => ({
    id,
    nom: e.nom,
    heure: "",
    duree: 0,
    couleur: COULEUR_ENTREE_PLANNING,
    estFinancier: true,
    montant: e.depense > 0 ? e.depense : e.budget,
    touteLaJournee: true,
    date,
    modifiable: false,
    proprietaire: "moi",
    visibilite: "commun",
  });
  const derniereEntreeParNom = new Map<string, Enveloppe>();
  entreesPlanning.forEach((e) => {
    if (estAfficheeDansPlanning(e)) {
      tousLesEvenements.push(
        evenementEntree(e, parseDateFixeLocale(e.dateFixe!), `entree_${e.id}`),
      );
    }
    const cleNom = e.nom.trim().toLowerCase();
    const actuelle = derniereEntreeParNom.get(cleNom);
    const moisE = moisComptageEffectif(e) ?? "";
    const moisActuelle = actuelle ? (moisComptageEffectif(actuelle) ?? "") : "";
    if (
      !actuelle ||
      moisE > moisActuelle ||
      (moisE === moisActuelle && actuelle.supprimeeLe && !e.supprimeeLe)
    ) {
      derniereEntreeParNom.set(cleNom, e);
    }
  });
  [...derniereEntreeParNom.values()]
    .filter(
      (e) => estAfficheeDansPlanning(e) && (e.recurrente || e.repeteChaqueMois),
    )
    .forEach((e) => {
      const dateOrigine = parseDateFixeLocale(e.dateFixe!);
      const jour = dateOrigine.getDate();
      for (let offset = -2; offset <= 2; offset++) {
        const premier = new Date(anneeVue, moisVue + offset, 1);
        // Uniquement APRÈS le mois de la ligne : son propre mois est déjà
        // affiché ci-dessus, et les mois passés ont leur propre ligne.
        if (
          premier.getFullYear() * 12 + premier.getMonth() <=
          dateOrigine.getFullYear() * 12 + dateOrigine.getMonth()
        ) {
          continue;
        }
        const d = new Date(
          premier.getFullYear(),
          premier.getMonth(),
          Math.min(
            jour,
            new Date(premier.getFullYear(), premier.getMonth() + 1, 0).getDate(),
          ),
        );
        tousLesEvenements.push(
          evenementEntree(e, d, `entree_${e.id}-${d.getFullYear()}-${d.getMonth()}`),
        );
      }
    });

  objStore.objectifs
    .filter((o) => o.recurrent && o.montantMensuel && o.jourDuMois)
    .forEach((o) => {
      for (let offset = -2; offset <= 2; offset++) {
        const d = new Date(anneeVue, moisVue + offset, o.jourDuMois!);
        tousLesEvenements.push({
          id: `objectif-${o.id}-${d.getFullYear()}-${d.getMonth()}`,
          nom: `Épargne : ${o.nom}`,
          heure: "",
          duree: 0,
          couleur: o.couleur,
          estFinancier: true,
          montant: o.montantMensuel,
          touteLaJournee: true,
          date: d,
          modifiable: false,
          proprietaire: "moi",
          visibilite: "commun",
        });
      }
    });

  // RÈGLE À NE JAMAIS CASSER — DÉDUPLICATION PAR CATÉGORIE + DATE, JAMAIS
  // PAR PRÉSENCE D'UNE TRANSACTION : un historiquePaiements est créé par
  // verifierEcheancesFixesInterne() (app/store.ts) quand l'échéance d'une
  // catégorie Fixe passe — CE MÉCANISME N'INSÈRE JAMAIS DE LIGNE
  // `transactions` correspondante (aucun appel à ajouterTransaction dans
  // cette fonction, vérifié). Exiger une transaction correspondante avant
  // d'afficher un histo- ferait donc disparaître TOUS ces événements sans
  // exception, pas seulement les doublons — les catégories Fixe payées
  // automatiquement ne passent structurellement jamais par `transactions`
  // (cf. RÈGLE "4 CAS DE FLUX" dans GraphiqueFlux.tsx : Fixe = Cas 2,
  // jamais de détail transaction). La vraie protection contre un doublon
  // (ex: verifierEcheancesFixesInterne qui se redéclenche avant que
  // etat.historiquePaiements ait eu le temps de refléter l'ajout
  // précédent, cf. RÈGLE sur les déclenchements multiples dans
  // (tabs)/_layout.tsx) est une déduplication PAR ENVELOPPE + JOUR
  // CALENDAIRE, appliquée ici au rendu.
  // RÈGLE À NE JAMAIS CASSER — SOURCE (enveloppeId) DOIT ENCORE EXISTER,
  // JAMAIS DE VÉRIFICATION SUR LE MONTANT : un historiquePaiements orphelin
  // (enveloppeId ne correspondant plus à aucune enveloppe vivante, ex:
  // catégorie supprimée puis recréée sous un nouvel id) est un vrai
  // fantôme — filtré ici. Le MONTANT, en revanche, n'est JAMAIS comparé à
  // la valeur actuelle de l'enveloppe : `p.montant` est un instantané du
  // budget au moment du paiement (cf. verifierEcheancesFixesInterne,
  // `montant: env.budget` capturé à l'échéance), c'est tout l'intérêt d'un
  // historique — modifier le loyer aujourd'hui ne doit jamais faire
  // disparaître les paiements passés au montant d'avant. Exiger une
  // correspondance de montant ferait disparaître TOUT l'historique dès la
  // moindre modification de budget sur la catégorie, pas seulement les
  // entrées orphelines.
  const idsEnveloppesVivantes = new Set(objStore.enveloppes.map((e) => e.id));
  const clesHistoDejaAffichees = new Set<string>();
  objStore.historiquePaiements
    .filter((p) => idsEnveloppesVivantes.has(p.enveloppeId))
    .forEach((p) => {
    const d = parseDateFixeLocale(p.date);
    const cle = `${p.enveloppeId}-${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (clesHistoDejaAffichees.has(cle)) return;
    clesHistoDejaAffichees.add(cle);
    tousLesEvenements.push({
      id: `histo-${p.id}`,
      nom: p.nom,
      heure: "",
      duree: 0,
      couleur: "#BBBBBB",
      estFinancier: true,
      montant: p.montant,
      touteLaJournee: true,
      date: d,
      modifiable: false,
      proprietaire: "moi",
      visibilite: "commun",
    });
  });

  // RÈGLE À NE JAMAIS CASSER — AUCUN ÉVÉNEMENT FANTÔME, JAMAIS AUX DÉPENS
  // DES SOURCES SYNTHÉTIQUES CONNUES : un événement construit depuis
  // evenementsSource (evenementId défini, cf. boucle plus haut) doit
  // TOUJOURS avoir sa source réelle encore présente dans
  // objStore.evenements (ou evenementsPartenaire, cf. RÈGLE PLANNING
  // PARTAGÉ juste au-dessus) au moment du rendu — sinon (transaction/onglet
  // désynchronisé, suppression pas encore répercutée) il est retiré ici en
  // dernier filtre plutôt que laissé affiché sans rien de réel derrière.
  // Ce filtre NE TOUCHE JAMAIS les entrées synthétiques (Fixe, objectif,
  // historique de paiement, entree_, ferie_) : elles ont `evenementId:
  // undefined` PAR CONSTRUCTION (jamais une vraie ligne `evenements` en
  // base, cf. RÈGLE sur les blocs Fixe/entrées/jours fériés plus haut) —
  // leur appliquer ce même test les ferait toutes disparaître à tort.
  // RÈGLE À NE JAMAIS CASSER — UNION AVEC evenementsPartenaire, JAMAIS
  // objStore.evenements SEUL : une ligne du partenaire a bien un
  // evenementId défini (son propre id réel, cf. boucle evenementsSource)
  // mais n'apparaît évidemment jamais dans objStore.evenements (qui ne
  // contient que MES lignes) — sans cette union, ce filtre "anti-fantôme"
  // retirait silencieusement TOUTES les pastilles du partenaire, quel que
  // soit leur statut réel en base.
  const idsEvenementsReels = new Set([
    ...objStore.evenements.map((e) => e.id),
    ...evenementsPartenaire.map((e) => e.id),
  ]);
  const tousLesEvenementsValides = tousLesEvenements.filter(
    (ev) => ev.evenementId === undefined || idsEvenementsReels.has(ev.evenementId),
  );

  // RÈGLE À NE JAMAIS CASSER — PAIRES IGNORÉES PERSISTÉES EN LOCAL
  // (AsyncStorage), PAS UNE NOUVELLE TABLE SERVEUR : même famille que
  // vista_info_fusion_categories_vue_* (SwitcherEspacePartage.tsx) —
  // "Garder séparé" est une préférence mineure, par appareil, jamais
  // synchronisée entre comptes ni entre appareils. Limite assumée : la
  // suggestion peut réapparaître côté partenaire ou sur un autre appareil.
  useEffect(() => {
    if (!affichagePartage) return;
    const userId = objStore.userId;
    if (!userId) return;
    let annule = false;
    AsyncStorage.getItem(`vista_paires_ignorees_${userId}`)
      .then((brut) => {
        if (annule || !brut) return;
        setPairesFusionIgnorees(new Set(JSON.parse(brut) as string[]));
      })
      .catch(() => {
        // Best-effort : une erreur de lecture locale ne bloque jamais la
        // détection de doublons, juste la mémoire des paires ignorées.
      });
    return () => {
      annule = true;
    };
  }, [affichagePartage, objStore.userId]);

  // RÈGLE À NE JAMAIS CASSER — CLÔT P025 (AUDIT_V1.md, 2026-09-18,
  // correction de sécurité des données, priorité maximale) : cette
  // fonction fusionnait auparavant AUTOMATIQUEMENT, sans confirmation, les
  // paires "signal fort" (même nom/date + même heure ou l'un des deux
  // "toute la journée") — jugé à tort "sans ambiguïté". En réalité, deux
  // événements RÉELLEMENT distincts partageant juste le même nom+date
  // (ex: deux "Anniversaire" le même jour, un par personne) fusionnaient
  // de force : la RPC fusionner_evenements() ne garde QUE les champs de
  // l'appelant (v_mon_event) — quel que soit celui des 2 comptes dont
  // l'appareil détecte la paire en premier (pure course, aucun ordre
  // garanti) — et supprime les 2 lignes d'origine. Toute divergence entre
  // les deux (couleur/durée/volet financier — montant/categorieLiee/
  // montantApplique/notifierActif/recurrence/toute_la_journee) était donc
  // perdue silencieusement, sans confirmation ni trace, dès que l'un des 2
  // appareils exécutait le check — ce que ce correctif interdit
  // désormais : PLUS AUCUNE fusion n'a lieu sans un tap explicite d'un des
  // 2 comptes. Toute paire correspondante (nom/date exacts, ET même heure
  // OU l'un des deux "toute la journée", ET écart < 60 min) tombe
  // désormais dans la MÊME carte de confirmation "Fusionner"/"Garder
  // séparé" (confirmerSuggestionFusion/ignorerSuggestionFusion plus bas),
  // avec la même logique pairesFusionIgnorees — un seul chemin de fusion
  // dans tout le fichier, jamais deux. La RPC fusionner_evenements()
  // elle-même reste inchangée (sa protection serveur contre une vraie
  // course entre 2 confirmations quasi simultanées était déjà saine,
  // cf. AUDIT_V1.md §5.1 — le problème était entièrement côté
  // déclenchement client, jamais la protection serveur).
  //
  // RÈGLE À NE JAMAIS CASSER — COMPARAISON SUR LES LISTES BRUTES, JAMAIS
  // tousLesEvenements (qui déplie les récurrences) : cf. RÈGLE sur
  // SuggestionFusion plus haut. Nom insensible casse/espaces + même date
  // exacte (champ `date`, jamais dateFin).
  useEffect(() => {
    if (!affichagePartage) return;

    const suggestions: SuggestionFusion[] = [];

    objStore.evenements.forEach((monEvenement) => {
      evenementsPartenaire.forEach((evenementPartenaire) => {
        if (
          monEvenement.nom.trim().toLowerCase() !==
          evenementPartenaire.nom.trim().toLowerCase()
        )
          return;
        if (monEvenement.date !== evenementPartenaire.date) return;

        const cle = `${monEvenement.id}:${evenementPartenaire.id}`;
        const uneDesDeuxTouteLaJournee =
          (monEvenement.touteLaJournee ?? false) ||
          (evenementPartenaire.touteLaJournee ?? false);
        const ecartMinutes = Math.abs(
          heureEnMinutes(monEvenement.heure) -
            heureEnMinutes(evenementPartenaire.heure),
        );

        if (
          (uneDesDeuxTouteLaJournee || ecartMinutes < 60) &&
          !pairesFusionIgnorees.has(cle)
        ) {
          suggestions.push({ monEvenement, evenementPartenaire });
        }
      });
    });

    // Dérive suggestionsFusion depuis objStore.evenements/evenementsPartenaire,
    // qui changent en dehors du contrôle de ce composant (chargement local +
    // partenaire) — exactement le rôle d'un effet de synchronisation, pas un
    // calcul évitable au rendu. Retiré du chemin d'écriture (fusionnerEvenements)
    // depuis le correctif P025 (2026-09-18) : ne fait plus que dériver un
    // état d'affichage en lecture seule, jamais un déclenchement d'action.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSuggestionsFusion(suggestions);
  }, [
    affichagePartage,
    objStore.evenements,
    evenementsPartenaire,
    pairesFusionIgnorees,
  ]);

  const confirmerSuggestionFusion = async (suggestion: SuggestionFusion) => {
    const statut = await fusionnerEvenements(
      suggestion.monEvenement.id,
      suggestion.evenementPartenaire.id,
    );
    if (statut === "succes" || statut === "deja_fusionne") {
      setSuggestionsFusion((liste) =>
        liste.filter(
          (s) =>
            !(
              s.monEvenement.id === suggestion.monEvenement.id &&
              s.evenementPartenaire.id === suggestion.evenementPartenaire.id
            ),
        ),
      );
      objStore.chargerEvenements();
      rafraichirEvenementsPartenaire();
    }
  };

  const ignorerSuggestionFusion = (suggestion: SuggestionFusion) => {
    const cle = `${suggestion.monEvenement.id}:${suggestion.evenementPartenaire.id}`;
    setSuggestionsFusion((liste) =>
      liste.filter(
        (s) =>
          !(
            s.monEvenement.id === suggestion.monEvenement.id &&
            s.evenementPartenaire.id === suggestion.evenementPartenaire.id
          ),
      ),
    );
    setPairesFusionIgnorees((precedentes) => {
      const suivantes = new Set(precedentes);
      suivantes.add(cle);
      const userId = objStore.userId;
      if (userId) {
        AsyncStorage.setItem(
          `vista_paires_ignorees_${userId}`,
          JSON.stringify([...suivantes]),
        ).catch(() => {
          // Best-effort : cf. RÈGLE sur le chargement initial plus haut.
        });
      }
      return suivantes;
    });
  };

  // RÈGLE À NE JAMAIS CASSER — MÊME CONVENTION COULEUR QUE CategorieFusionnee
  // (utils/espacePartage.ts, badges Moi/[Prénom]/Commun déjà utilisés sur
  // Aperçu/Budget) : couleurMoi/couleurPartenaire (EspacePartageContext,
  // choisies par chaque compte dans profil.tsx) pour "Moi"/"[Prénom]", teal
  // fixe #1D9E75 "Commun" — jamais une palette différente ici, la cohérence
  // visuelle entre les 3 écrans partagés est le but explicite de ce
  // chantier. Retourne null hors vue partagée (badge sans objet : tout est
  // "à moi" par construction quand affichagePartage est faux).
  const infoBadgeProprietaire = (
    ev: EvenementUnifie,
  ): { texte: string; couleur: string } | null => {
    if (!affichagePartage) return null;
    if (ev.visibilite === "commun") return { texte: "C", couleur: "#1D9E75" };
    if (ev.proprietaire === "partenaire") {
      return {
        texte: (membrePartenaire?.prenom || "P").charAt(0).toUpperCase(),
        couleur: couleurPartenaire,
      };
    }
    return {
      texte: (objStore.prenom || "M").charAt(0).toUpperCase(),
      couleur: couleurMoi,
    };
  };

  const renderBadgeProprietaire = (ev: EvenementUnifie): ReactNode => {
    const info = infoBadgeProprietaire(ev);
    if (!info) return null;
    return (
      <View
        style={[styles.badgeProprietaire, { backgroundColor: info.couleur }]}
      >
        <Text style={styles.badgeProprietaireTexte}>{info.texte}</Text>
      </View>
    );
  };

  // RÈGLE : pastille sans initiale (juste la couleur), pour semaine/mois —
  // cf. RÈGLE sur badgeProprietaireMini (styles) : le badge complet à 14px
  // dominerait un texte d'événement descendu à 8-10px dans ces vues.
  const renderBadgeProprietaireMini = (ev: EvenementUnifie): ReactNode => {
    const info = infoBadgeProprietaire(ev);
    if (!info) return null;
    return (
      <View
        style={[
          styles.badgeProprietaireMini,
          { backgroundColor: info.couleur },
        ]}
      />
    );
  };

  const evsJour = (date: Date) =>
    tousLesEvenementsValides.filter((e) => memeJour(e.date, date));
  const evsToutLaJourneeJour = (date: Date) =>
    evsJour(date).filter((e) => e.touteLaJournee);
  const evsHorairesJour = (date: Date) =>
    evsJour(date).filter((e) => !e.touteLaJournee);

  // RÈGLE À NE JAMAIS CASSER — SOLDE PRÉVU AU SURVOL D'UN JOUR, VUE MOIS,
  // BUREAU WEB (2026-11-29, demande explicite) : point de départ = le
  // "Disponible maintenant" (revenus REÇUS − dépenses réelles − argent
  // immobilisé, mêmes fonctions de utils/budget.ts) calculé sur MES
  // catégories seules — en vue partagée il diffère donc du Disponible
  // consolidé de Budget (le solde affiché est le mien). Puis, jour par
  // jour D'AUJOURD'HUI (inclus) au jour survolé, mois en cours uniquement,
  // les mouvements du calendrier PAS ENCORE comptés dans ce disponible :
  //   + entrée d'argent pas encore reçue (depense à 0 ; reçue = déjà dans
  //     les revenus reçus) ;
  //   − échéance Fixe pas encore payée : payee faux et depense à 0, pour
  //     la ligne non récurrente ET pour l'occurrence du mois en cours d'une
  //     récurrente (payée en avance par une transaction, elle n'a pas
  //     encore de paiement historisé et reste dans le calendrier — sans ce
  //     test elle était soustraite deux fois). Une Fixe partiellement
  //     payée compte 0 (choix conservateur, solde légèrement optimiste) ;
  //   ± événement financier non appliqué (signe selon sa catégorie liée ;
  //     démo ignorée).
  // Événements du partenaire jamais comptés. Jour passé / autre mois :
  // seulement le nombre de mouvements planifiés. "Aujourd'hui" = date
  // relevée au survol (jamais la constante de module AUJOURDHUI, figée au
  // chargement : un onglet web resté ouvert après minuit calculait sur la
  // veille). Lecture seule, aucune écriture.
  const [survolJourMois, setSurvolJourMois] = useState<{
    date: Date;
    rect: DOMRect;
    maintenant: Date;
  } | null>(null);
  const nomsEntrees = new Set(
    objStore.enveloppes
      .filter((e) => e.type === "Entrée")
      .map((e) => e.nom.trim().toLowerCase()),
  );
  const mouvementsPrevusJour = (date: Date) =>
    evsJour(date).filter((ev) => ev.estFinancier && (ev.montant ?? 0) > 0);
  const enveloppeDeMouvement = (ev: EvenementUnifie, prefixe: "entree_" | "env-") =>
    objStore.enveloppes.find(
      (e) => ev.id === `${prefixe}${e.id}` || ev.id.startsWith(`${prefixe}${e.id}-`),
    );
  const montantSigneMouvement = (ev: EvenementUnifie, maintenant: Date): number => {
    if (ev.proprietaire !== "moi") return 0;
    const montant = ev.montant ?? 0;
    if (ev.id.startsWith("entree_")) {
      const env = enveloppeDeMouvement(ev, "entree_");
      // Ligne du mois déjà reçue : déjà dans les revenus reçus. Une
      // occurrence projetée (id suffixé) n'est jamais reçue.
      return env && ev.id === `entree_${env.id}` && env.depense !== 0 ? 0 : montant;
    }
    if (ev.id.startsWith("env-")) {
      const env = enveloppeDeMouvement(ev, "env-");
      const ligneDuMois =
        !!env &&
        (ev.id === `env-${env.id}` ||
          ev.id === `env-${env.id}-${maintenant.getFullYear()}-${maintenant.getMonth()}`);
      return env && ligneDuMois && (env.payee || env.depense > 0) ? 0 : -montant;
    }
    if (!ev.evenementId) return 0;
    const source = objStore.evenements.find((e) => e.id === ev.evenementId);
    if (!source || source.montantApplique || source.estDemo) return 0;
    const cat = source.categorieLiee?.trim().toLowerCase();
    return cat && nomsEntrees.has(cat) ? montant : -montant;
  };
  const infobulleJourMois = (date: Date, maintenant: Date): string[] | null => {
    const nb = mouvementsPrevusJour(date).length;
    const ligneNb = `${nb} transaction${nb > 1 ? "s" : ""} planifiée${nb > 1 ? "s" : ""}`;
    const jour = new Date(date);
    jour.setHours(0, 0, 0, 0);
    const debutAujourdhui = new Date(maintenant);
    debutAujourdhui.setHours(0, 0, 0, 0);
    const moisEnCours =
      jour.getMonth() === maintenant.getMonth() &&
      jour.getFullYear() === maintenant.getFullYear();
    if (!moisEnCours || jour < debutAujourdhui) return nb > 0 ? [ligneNb] : null;
    let solde = calculerDisponibleMaintenant({
      revenusRecus: revenusDuMoisHero(
        entreesAffichablesDuMois(
          objStore.enveloppes,
          maintenant.getFullYear(),
          maintenant.getMonth(),
          maintenant,
        ),
        maintenant,
      ).recu,
      depensesActuelles: calculerResteEstimeCourant(
        objStore.enveloppes,
        objStore.epargneMois,
        maintenant.getFullYear(),
        maintenant.getMonth(),
      ).totalDepenseEnveloppes,
      argentImmobilise: objStore.epargneMois,
    });
    const d = new Date(debutAujourdhui);
    while (d <= jour) {
      mouvementsPrevusJour(d).forEach((ev) => {
        solde += montantSigneMouvement(ev, maintenant);
      });
      d.setDate(d.getDate() + 1);
    }
    return [`Solde prévu : ${formaterEuros(solde, { signe: true })}`, ligneNb];
  };
  const lignesSurvolJourMois = survolJourMois
    ? infobulleJourMois(survolJourMois.date, survolJourMois.maintenant)
    : null;

  const allerPrecedent = () => {
    const d = new Date(dateActuelle);
    if (vue === "jour") d.setDate(d.getDate() - 1);
    else if (vue === "semaine") d.setDate(d.getDate() - 7);
    else d.setMonth(d.getMonth() - 1);
    setDateActuelle(d);
  };
  const allerSuivant = () => {
    const d = new Date(dateActuelle);
    if (vue === "jour") d.setDate(d.getDate() + 1);
    else if (vue === "semaine") d.setDate(d.getDate() + 7);
    else d.setMonth(d.getMonth() + 1);
    setDateActuelle(d);
  };

  // Le changement d'onglet par swipe (vers Budget/Statistiques) est
  // entièrement délégué au pager natif de material-top-tabs, exactement
  // comme sur les autres pages (Aperçu/Budget/Statistiques) : la grille n'a
  // plus aucun Gesture.Pan qui intercepte le swipe horizontal avant lui, un
  // seul geste fluide suffit donc pour changer d'onglet, sans le
  // délai/la course entre deux reconnaisseurs de gestes qui obligeait
  // auparavant à swiper deux fois. Distinguer "swipe lent → change de vue"
  // de "swipe rapide → change d'onglet" sur la même zone tactile (ancienne
  // approche, un seul Gesture.Pan pleine grille décidant après coup dans
  // onEnd) s'est révélé peu fiable en usage réel : la vélocité n'est connue
  // qu'après que le Pan a déjà capté le toucher et désactivé le pager natif,
  // ce qui retardait/cassait le swipe d'onglet. Séparer par ZONE plutôt que
  // par vitesse est bien plus robuste : le changement de vue par swipe reste
  // possible, mais uniquement sur le sélecteur dédié (tabsRow, geste
  // ci-dessous), une zone étroite qui ne dispute jamais le swipe d'onglet
  // fait sur le reste de l'écran.
  // RÈGLE À NE JAMAIS CASSER : ce onBegin/onFinalize doit toujours
  // désactiver puis réactiver swipeOngletsActif (via usePagerSwipe, cf.
  // PagerSwipeContext.tsx) autour du geste. Sans le onBegin, le pager natif
  // de material-top-tabs (app/(tabs)/_layout.tsx, swipeEnabled) capte le
  // même geste horizontal en parallèle de ce Gesture.Pan — les deux
  // reconnaisseurs se disputent le toucher. Sans le onFinalize (qui se
  // déclenche aussi bien en cas de succès que d'annulation du geste), le
  // swipe entre onglets resterait bloqué en permanence après le premier
  // swipe de vue.
  // Bureau web : swipe désactivé (un glisser horizontal à la souris
  // changeait de vue par accident) — le sélecteur Jour/Semaine/Mois reste
  // le seul moyen d'en changer. Mobile : inchangé (enabled(true)).
  const gesteSwipeVue = Gesture.Pan()
    .enabled(!estBureauWeb)
    .runOnJS(true)
    .activeOffsetX([-40, 40])
    .failOffsetY([-12, 12])
    .minDistance(40)
    .onBegin(() => {
      scheduleOnRN(setSwipeOngletsActif, false);
    })
    .onFinalize(() => {
      scheduleOnRN(setSwipeOngletsActif, true);
    })
    .onEnd((e) => {
      const vitesseOk = Math.abs(e.velocityX) > 200;
      const indexActuel = ORDRE_VUES.indexOf(vue);
      if (
        vitesseOk &&
        e.translationX < -70 &&
        indexActuel < ORDRE_VUES.length - 1
      ) {
        scheduleOnRN(setVue, ORDRE_VUES[indexActuel + 1]);
      } else if (vitesseOk && e.translationX > 70 && indexActuel > 0) {
        scheduleOnRN(setVue, ORDRE_VUES[indexActuel - 1]);
      }
    });

  const ouvrirJour = (date: Date) => {
    setDateActuelle(date);
    setVue("jour");
  };

  const ouvrirCreationComplete = () => {
    if (bloquerSiInvite(isGuest, router)) return;
    setNomEvent("");
    setHeureEvent("9h00");
    setDureeEvent("1");
    setDateEvent(dateActuelle);
    setMultiJoursEvent(false);
    setDateFinEvent(dateActuelle);
    setCalendrierOuvert("aucun");
    setCouleurEvent(PALETTE_COULEURS[0]);
    setEstFinancierEvent(false);
    setTypeFinancierEvent("depense");
    setMontantEvent("");
    setCategorieEvent("");
    setCreationCategorieOuverte(false);
    setNomNouvelleCategorie("");
    setRecurrentEvent(false);
    setFrequenceEvent("semaine");
    setJourneeEntiereEvent(false);
    // Activé par défaut si les notifications globales le sont — l'utilisateur
    // reste libre de désactiver pour CET événement précis via le switch.
    setNotifierEvent(objStore.notificationsActives);
    setVisibiliteEvent("commun");
    setEvenementEnEditionId(null);
    setEvenementEnEditionEstPartenaire(false);
    setModalCreationVisible(true);
  };

  const ouvrirCreationRapide = (
    heureTexte: string,
    date: Date = dateActuelle,
    dureeHeures: number = 1,
  ) => {
    if (bloquerSiInvite(isGuest, router)) return;
    setNomEvent("");
    setHeureEvent(heureTexte);
    setDureeEvent(String(dureeHeures));
    setDateEvent(date);
    setMultiJoursEvent(false);
    setDateFinEvent(date);
    setCalendrierOuvert("aucun");
    setCouleurEvent(PALETTE_COULEURS[0]);
    setEstFinancierEvent(false);
    setTypeFinancierEvent("depense");
    setMontantEvent("");
    setCategorieEvent("");
    setCreationCategorieOuverte(false);
    setNomNouvelleCategorie("");
    setRecurrentEvent(false);
    setFrequenceEvent("semaine");
    setJourneeEntiereEvent(false);
    setNotifierEvent(objStore.notificationsActives);
    setVisibiliteEvent("commun");
    setEvenementEnEditionId(null);
    setEvenementEnEditionEstPartenaire(false);
    setModalCreationVisible(true);
  };

  // Sélection d'une plage horaire (components/SelectionPlageHoraire.tsx,
  // 2026-12-13) : défilement de la grille et swipe d'onglet coupés pendant
  // la sélection ; le tap d'une ligne (ouvrirCreationRapide) est ignoré
  // pendant et juste après, pour qu'un relâchement ne crée pas deux fois.
  const [selectionPlageEnCours, setSelectionPlageEnCours] = useState(false);
  // `bloque` : vrai pendant la sélection et 500 ms après (setTimeout, pas
  // Date.now — impur au sens du React Compiler).
  const selectionPlageRef = useRef({ bloque: false, minuterie: null as ReturnType<typeof setTimeout> | null });
  const decalageScrollJourRef = useRef(HEURE_SCROLL_INITIAL * HAUTEUR_HEURE);
  const decalageScrollSemaineRef = useRef(HEURE_SCROLL_INITIAL * HAUTEUR_HEURE);
  const debuterSelectionPlage = () => {
    const r = selectionPlageRef.current;
    if (r.minuterie) clearTimeout(r.minuterie);
    r.minuterie = null;
    r.bloque = true;
    setSelectionPlageEnCours(true);
    setSwipeOngletsActif(false);
  };
  const terminerSelectionPlage = () => {
    const r = selectionPlageRef.current;
    if (r.minuterie) clearTimeout(r.minuterie);
    r.minuterie = setTimeout(() => {
      r.bloque = false;
      r.minuterie = null;
    }, 500);
    setSelectionPlageEnCours(false);
    setSwipeOngletsActif(true);
  };
  const tapLigneAutorise = () => !selectionPlageRef.current.bloque;
  const mesurerScroll = (
    vue: ScrollView | null,
    rappel: (haut: number, hauteur: number) => void,
  ) => {
    (vue as unknown as View | null)?.measureInWindow?.((_x, y, _l, h) => rappel(y, h));
  };
  const creerDepuisPlage = (debutMinutes: number, dureeHeures: number, date: Date) => {
    ouvrirCreationRapide(formaterMinutes(debutMinutes), date, dureeHeures);
  };

  // RÈGLE À NE JAMAIS CASSER — ACCEPTE UN ÉVÉNEMENT DU PARTENAIRE : `ev` peut
  // être une EvenementPartenaire (visibilite forcément 'commun' à ce stade,
  // cf. gererClicEvenement plus bas qui ne route ici que pour un commun —
  // un personnel du partenaire n'est jamais modifiable, RLS l'interdit de
  // toute façon). `estPartenaire` pilote le chemin d'écriture utilisé par
  // sauvegarderModificationEvenement/supprimerEvenementEnEdition, jamais
  // déduit une seconde fois ailleurs.
  const ouvrirEditionEvenement = (
    ev: Evenement | EvenementPartenaire,
    estPartenaire = false,
  ) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    setEvenementEnEditionId(ev.id);
    setEvenementEnEditionEstPartenaire(estPartenaire);
    setNomEvent(ev.nom);
    setDateEvent(parseDateFixeLocale(ev.date));
    setMultiJoursEvent(!!ev.dateFin);
    setDateFinEvent(parseDateFixeLocale(ev.dateFin ?? ev.date));
    setCalendrierOuvert("aucun");
    setHeureEvent(ev.heure || "9h00");
    setDureeEvent(String(ev.duree || 1));
    setCouleurEvent(ev.couleur);
    setJourneeEntiereEvent(ev.touteLaJournee ?? false);
    setEstFinancierEvent(ev.estFinancier);
    const enveloppeLiee = objStore.enveloppes.find(
      (env) => env.nom === ev.categorieLiee,
    );
    setTypeFinancierEvent(enveloppeLiee?.type === "Entrée" ? "entree" : "depense");
    setMontantEvent(ev.montant ? String(ev.montant) : "");
    setCategorieEvent(ev.categorieLiee ?? "");
    setCreationCategorieOuverte(false);
    setNomNouvelleCategorie("");
    setRecurrentEvent(ev.recurrent ?? false);
    setFrequenceEvent(ev.frequence ?? "semaine");
    setNotifierEvent(ev.notifierActif ?? false);
    setVisibiliteEvent(ev.visibilite ?? "commun");
    setModalCreationVisible(true);
  };

  useFocusEffect(
    useCallback(() => {
      if (!params.editEventId) return;
      const source = objStore.evenements.find(
        (e) => e.id === params.editEventId,
      );
      if (source) ouvrirEditionEvenement(source);
      router.setParams({ editEventId: undefined });
    }, [params.editEventId]),
  );

  // RÈGLE À NE JAMAIS CASSER — TAP SUR UNE NOTIFICATION PUSH D'ÉVÉNEMENT
  // COMMUN (demande du 2026-09-13) : consommé une seule fois puis nettoyé
  // (même geste que params.editEventId ci-dessus) — ouvre la vue Jour sur
  // la date reçue via app/_layout.tsx (addNotificationResponseReceivedListener).
  useFocusEffect(
    useCallback(() => {
      if (!params.dateNotif) return;
      // parseDateFixeLocale, jamais new Date("YYYY-MM-DD") : ce dernier lit
      // la date en UTC et ouvrait la veille sur un fuseau en retard sur UTC.
      const date = parseDateFixeLocale(params.dateNotif);
      if (!Number.isNaN(date.getTime())) ouvrirJour(date);
      router.setParams({ dateNotif: undefined });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- même geste que l'effet params.editEventId juste au-dessus : ne réagir QU'au changement de dateNotif, jamais à router/ouvrirJour qui changeraient de référence sans rapport avec l'arrivée d'une notification.
    }, [params.dateNotif]),
  );

  // RÈGLE : rechargement forcé depuis Supabase à CHAQUE focus de l'onglet
  // Planning (pas seulement au montage initial de (tabs)/_layout.tsx) —
  // garantit que les événements affichés reflètent l'état réel en base
  // même si une suppression/modification a eu lieu ailleurs (autre onglet,
  // autre appareil, session précédente) pendant que Planning était en
  // arrière-plan. Effet séparé du useFocusEffect ci-dessus (dépendances et
  // responsabilités différentes) plutôt que fusionné dedans.
  useFocusEffect(
    useCallback(() => {
      objStore.chargerEvenements();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug P029) : même
  // garde que finaliserCreationEvenement (creationEvenementEnCours), qui
  // n'était jusqu'ici jamais posée sur ce chemin d'édition — un double-tap
  // ne peut pas dupliquer l'événement (UPDATE idempotent), mais pouvait
  // entrelacer 2 passages de annulerNotificationsEvenement/
  // programmerNotificationsEvenement (notification incohérente ou absente).
  const sauvegarderModificationEvenement = async () => {
    if (!nomEvent || evenementEnEditionId === null) return;
    if (creationEvenementEnCours) return;
    setCreationEvenementEnCours(true);
    const montant = estFinancierEvent ? parseMontant(montantEvent) || 0 : undefined;
    const champs = {
      nom: nomEvent,
      date: dateVersISO(dateEvent),
      dateFin: multiJoursEvent ? dateVersISO(dateFinEvent) : undefined,
      heure: heureEvent,
      duree: dureeHeuresEntiere(dureeEvent),
      couleur: couleurEvent,
      touteLaJournee: journeeEntiereEvent || multiJoursEvent,
      estFinancier: estFinancierEvent,
      montant,
      categorieLiee: estFinancierEvent ? categorieEvent : undefined,
      recurrent: recurrentEvent,
      frequence: recurrentEvent ? frequenceEvent : undefined,
      notifierActif: notifierEvent,
      visibilite: visibiliteEvent,
    };

    // RÈGLE À NE JAMAIS CASSER — CHEMIN D'ÉCRITURE DIRECT POUR UN ÉVÉNEMENT
    // DU PARTENAIRE : ni notification (n'a de sens que pour MES propres
    // rappels), ni objStore.modifierEvenement (la ligne n'existe pas dans
    // etat.evenements) — cf. RÈGLE sur modifierEvenementPartenaire,
    // utils/espacePartage.ts. La RLS evenements_update_espace_partage
    // rejette de toute façon tout changement de visibilite vers 'personnel'
    // (WITH CHECK exige 'commun'), donc `visibilite` envoyé ici n'a aucun
    // effet néfaste même si le toggle restait visible par erreur.
    if (evenementEnEditionEstPartenaire) {
      const ok = await modifierEvenementPartenaire(
        evenementEnEditionId,
        champs as Omit<Evenement, "id">,
      );
      if (ok) await rafraichirEvenementsPartenaire();
      setCreationEvenementEnCours(false);
      setModalCreationVisible(false);
      return;
    }

    objStore.modifierEvenement(evenementEnEditionId, champs);
    // Les notifications déjà programmées pour cet événement (sous son
    // ancien type/date/heure) sont toujours annulées, même si notifierEvent
    // est maintenant false — sinon une notification obsolète (mauvaise
    // heure, mauvais texte "toute la journée" vs horaire précis) partirait
    // quand même. Reprogrammées ensuite seulement si notifierActif est vrai
    // sur le nouvel état — mêmes conditions que finaliserCreationEvenement
    // (pas d'événement récurrent, notifications globales activées).
    await annulerNotificationsEvenement(evenementEnEditionId);
    if (notifierEvent && !recurrentEvent && objStore.notificationsActives) {
      const autorise = await demanderPermissionNotifications();
      if (autorise) {
        await programmerNotificationsEvenement(
          evenementEnEditionId,
          nomEvent,
          dateEvent,
          heureEvent,
          journeeEntiereEvent || multiJoursEvent,
        );
      }
    }
    setCreationEvenementEnCours(false);
    setModalCreationVisible(false);
  };

  const supprimerEvenementEnEdition = () => {
    if (evenementEnEditionId === null) return;
    const id = evenementEnEditionId;
    const executerSuppression = async () => {
      if (evenementEnEditionEstPartenaire) {
        const ok = await supprimerEvenementPartenaire(id);
        if (ok) await rafraichirEvenementsPartenaire();
      } else {
        objStore.supprimerEvenement(id);
      }
      setModalCreationVisible(false);
    };
    // RÈGLE À NE JAMAIS CASSER — CONFIRMATION SPÉCIFIQUE POUR UN COMMUN :
    // supprimer un événement 'commun' (le mien ou celui du partenaire,
    // les deux passent par ici) le retire pour les DEUX comptes — texte
    // dédié qui prévient explicitement de cet impact partagé.
    if (visibiliteEvent === "commun" && estDansUnEspace) {
      Alert.alert(
        "Événement partagé",
        `Cet événement est partagé avec ${membrePartenaire?.prenom || "ton/ta partenaire"}. Supprimer pour vous deux ?`,
        [
          { text: "Annuler", style: "cancel" },
          {
            text: "Supprimer",
            style: "destructive",
            onPress: executerSuppression,
          },
        ],
      );
      return;
    }
    // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug P042) : un
    // événement PERSONNEL (le cas de loin le plus fréquent, puisque
    // ESPACE_PARTAGE_ACTIF=false en production) était supprimé directement
    // au tap, sans confirmation — violation directe de la règle CLAUDE.md
    // sur les suppressions visibles (catégorie, transaction, objectif,
    // événement). Même geste que le cas "commun" ci-dessus, texte adapté.
    Alert.alert(
      "Supprimer cet événement ?",
      "Cette action est définitive.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: executerSuppression,
        },
      ],
    );
  };

  const dupliquerEvenement = () => {
    setEvenementEnEditionId(null);
    setEvenementEnEditionEstPartenaire(false);
    setDateEvent(dateActuelle);
    setMultiJoursEvent(false);
    setDateFinEvent(dateActuelle);
    setCalendrierOuvert("aucun");
  };

  // RÈGLE À NE JAMAIS CASSER — ROUTE VERS LA BONNE SOURCE SELON proprietaire :
  // un événement du partenaire n'est jamais dans objStore.evenements — cf.
  // RÈGLE sur EvenementUnifie.proprietaire plus haut dans ce fichier. Un
  // événement 'personnel' du partenaire n'apparaît jamais ici de toute
  // façon (RLS ne le charge que si 'commun', ou 'personnel' non masqué —
  // mais même dans ce dernier cas il n'est affiché qu'en lecture, jamais
  // modifiable : cf. condition ci-dessous, un clic dessus ne fait rien).
  const gererClicEvenement = (ev: EvenementUnifie) => {
    // Bureau web : un clic légèrement glissé sur une carte peut démarrer
    // une sélection de plage — pas d'ouverture d'édition en plus.
    if (!tapLigneAutorise()) return;
    // Non modifiable = généré à partir d'une catégorie Fixe, d'un objectif
    // récurrent ou d'un historique de paiement (pas un vrai Evenement en
    // base) — rien à éditer ici. On ne navigue plus ailleurs dans ce cas :
    // ça sortait l'utilisateur de Planning de façon inattendue sans qu'il
    // ait demandé à changer d'onglet.
    if (!ev.modifiable) return;
    if (ev.proprietaire === "partenaire") {
      // Un personnel du partenaire est affiché (si non masqué) mais jamais
      // éditable depuis mon compte — seul un commun l'est (RLS UPDATE/
      // DELETE le confirme de toute façon, ceci évite juste d'ouvrir un
      // formulaire pour rien).
      if (ev.visibilite !== "commun") return;
      const source = evenementsPartenaire.find((e) => e.id === ev.evenementId);
      if (!source) return;
      ouvrirEditionEvenement(source, true);
      return;
    }
    const source = objStore.evenements.find((e) => e.id === ev.evenementId);
    if (!source) return;
    ouvrirEditionEvenement(source);
  };

  const finaliserCreationEvenement = async () => {
    if (creationEvenementEnCours) return;
    setCreationEvenementEnCours(true);
    const montant = estFinancierEvent ? parseMontant(montantEvent) || 0 : undefined;
    const nouvel = await objStore.ajouterEvenement({
      nom: nomEvent,
      date: dateVersISO(dateEvent),
      dateFin: multiJoursEvent ? dateVersISO(dateFinEvent) : undefined,
      heure: heureEvent,
      duree: dureeHeuresEntiere(dureeEvent),
      couleur: couleurEvent,
      estFinancier: estFinancierEvent,
      montant,
      categorieLiee: estFinancierEvent ? categorieEvent : undefined,
      recurrent: recurrentEvent,
      frequence: recurrentEvent ? frequenceEvent : undefined,
      touteLaJournee: journeeEntiereEvent || multiJoursEvent,
      notifierActif: notifierEvent,
      visibilite: visibiliteEvent,
    });
    setCreationEvenementEnCours(false);
    if (!nouvel) return;
    if (notifierEvent && !recurrentEvent && objStore.notificationsActives) {
      const autorise = await demanderPermissionNotifications();
      if (autorise) {
        await programmerNotificationsEvenement(
          nouvel.id,
          nomEvent,
          dateEvent,
          heureEvent,
          journeeEntiereEvent || multiJoursEvent,
        );
      }
    }
    setModalCreationVisible(false);
  };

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
      budget: parseMontant(montantEvent) || 0,
      couleur: choisirCouleurAutomatique(),
      type: typeFinancierEvent === "entree" ? "Entrée" : "Variable",
      recurrente: false,
      // Une catégorie Variable non récurrente n'a pas de date naturelle —
      // rattachée à son mois de création pour expirer correctement de "Tes
      // catégories" (cf. utils/budget.ts:estCategorieActiveCeMois).
      moisComptage:
        typeFinancierEvent === "entree" ? undefined : premierJourMoisISO(new Date()),
    });
    setCreationCategorieEnCours(false);
    if (!nouvelle) return;
    setCategorieEvent(nouvelle.nom);
    setNomNouvelleCategorie("");
    setCreationCategorieOuverte(false);
  };

  const validerInfos = () => {
    if (!nomEvent) return;
    if (estFinancierEvent && !montantEvent) return;
    if (estFinancierEvent && !categorieEvent) return;
    if (evenementEnEditionId !== null) {
      sauvegarderModificationEvenement();
      return;
    }
    finaliserCreationEvenement();
  };

  const fermerModalCreationAvecSauvegarde = () => {
    validerInfos();
    setModalCreationVisible(false);
  };

  // RÈGLE : "événement important" (Timeline premium, demande du 2026-09-06)
  // = financier OU récurrent — un événement récurrent n'a pas son propre
  // champ sur EvenementUnifie (type partagé par toutes les origines :
  // manuel, jour férié, échéance Fixe, entrée d'argent, cf. RÈGLE à sa
  // définition), donc résolu ici par LOOKUP vers la ligne source
  // (objStore.evenements pour "moi", evenementsPartenaire pour
  // "partenaire") plutôt que d'ajouter un champ à threader dans les 8 sites
  // de construction de EvenementUnifie (jour férié/échéance Fixe/entrée
  // n'ont d'ailleurs aucun sens "récurrent" au sens `recurrent`/`frequence`).
  const estEvenementRecurrent = (ev: EvenementUnifie): boolean => {
    if (!ev.evenementId) return false;
    if (ev.proprietaire === "partenaire") {
      return !!evenementsPartenaire.find((e) => e.id === ev.evenementId)
        ?.recurrent;
    }
    return !!objStore.evenements.find((e) => e.id === ev.evenementId)
      ?.recurrent;
  };

  // "Durée en petit" (Timeline premium) — ev.duree est en HEURES (entières
  // à l'écriture, cf. dureeHeuresEntiere ; lu comme un nombre, cf.
  // calculerPositions plus bas : `ev.duree * 60` pour convertir en
  // minutes), jamais en minutes directement.
  const formaterDureeCourte = (dureeHeures: number): string => {
    const minutes = Math.round(dureeHeures * 60);
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
  };

  // RÈGLE : "jours fériés en gris discret" (vue Mois, demande du 2026-09-06)
  // — détection par id, JAMAIS par modifiable/evenementId (aussi vrais pour
  // les échéances Fixe/Entrée/Objectif, cf. leurs sites de construction plus
  // haut — ambigu). L'id final d'un jour férié reste "manuel-ferie_..."
  // (préfixe `ferie_` posé par utils/joursFeries.ts, cf. RÈGLE à
  // pousserOccurrence plus haut — jamais un autre id ne contient ce motif).
  const estJourFerie = (ev: EvenementUnifie): boolean =>
    ev.id.includes("ferie_");

  function calculerPositions(evs: EvenementUnifie[]) {
    const groupes: EvenementUnifie[][] = [];
    const tries = [...evs].sort(
      (a, b) => heureEnMinutes(a.heure) - heureEnMinutes(b.heure),
    );

    tries.forEach((ev) => {
      const debut = heureEnMinutes(ev.heure);
      const fin = debut + ev.duree * 60;
      let placeDansGroupe = false;
      for (const groupe of groupes) {
        const chevauche = groupe.some((autre) => {
          const aDebut = heureEnMinutes(autre.heure);
          const aFin = aDebut + autre.duree * 60;
          return debut < aFin && fin > aDebut;
        });
        if (chevauche) {
          groupe.push(ev);
          placeDansGroupe = true;
          break;
        }
      }
      if (!placeDansGroupe) groupes.push([ev]);
    });

    const positions: {
      ev: EvenementUnifie;
      top: number;
      height: number;
      left: string;
      width: string;
    }[] = [];
    groupes.forEach((groupe) => {
      const nb = groupe.length;
      groupe.forEach((ev, i) => {
        const debut = heureEnMinutes(ev.heure);
        const offsetMinutes = debut - HEURE_DEBUT * 60;
        const top = (offsetMinutes / 60) * HAUTEUR_HEURE;
        const height = Math.max(ev.duree * HAUTEUR_HEURE - 4, 36);
        const largeurPct = 100 / nb;
        positions.push({
          ev,
          top,
          height,
          left: `${i * largeurPct}%`,
          width: `${largeurPct - 2}%`,
        });
      });
    });
    return positions;
  }

  const libelleEnTete = () => {
    if (vue === "jour") return formaterDateAffichage(dateActuelle);
    if (vue === "semaine") {
      const debut = debutSemaine(dateActuelle);
      const fin = new Date(debut);
      fin.setDate(debut.getDate() + 6);
      const mois = [
        "janvier",
        "février",
        "mars",
        "avril",
        "mai",
        "juin",
        "juillet",
        "août",
        "septembre",
        "octobre",
        "novembre",
        "décembre",
      ];
      const memeMois =
        debut.getMonth() === fin.getMonth() &&
        debut.getFullYear() === fin.getFullYear();
      if (memeMois) {
        return `${debut.getDate()} – ${fin.getDate()} ${mois[fin.getMonth()]}`;
      }
      return `${debut.getDate()} ${mois[debut.getMonth()]} – ${fin.getDate()} ${mois[fin.getMonth()]}`;
    }
    return dateActuelle.toLocaleDateString("fr-FR", {
      month: "long",
      year: "numeric",
    });
  };

  // RÈGLE À NE JAMAIS CASSER — DÉPLACEMENT D'UN ÉVÉNEMENT PAR GLISSER
  // (2026-12-13, demande explicite) : seuls MES événements simples sont
  // déplaçables. Bloqués (fantôme gris verrouillé, rien n'est écrit) :
  //   - compte invité (lecture seule) ;
  //   - événement automatique (échéance Fixe, entrée prévue, objectif,
  //     jour férié — pas de ligne `evenements`) ;
  //   - événement du partenaire, commun compris (modifiable via le pop-up,
  //     jamais par glisser) ;
  //   - événement FINANCIER : changer sa date retire/réapplique son montant
  //     (montantApplique, store.modifierEvenement) et peut le faire changer
  //     de mois — un glisser ne doit jamais fausser un budget ;
  //   - événement RÉCURRENT : une occurrence vient d'une seule ligne, la
  //     déplacer déplacerait toute la série ;
  //   - événement sur plusieurs jours / toute la journée (hors grille).
  // Revérifié dans deplacerEvenement avant toute écriture.
  const raisonBlocageDeplacement = (ev: EvenementUnifie): string | null => {
    if (isGuest) return "Compte d'essai";
    if (!ev.modifiable || !ev.evenementId) return "Événement automatique";
    if (ev.proprietaire !== "moi") return "Événement du partenaire";
    const source = objStore.evenements.find((e) => e.id === ev.evenementId);
    if (!source) return "Événement automatique";
    if (source.estFinancier) return "Événement financier";
    if (source.recurrent) return "Événement récurrent";
    if (source.dateFin || source.touteLaJournee) return "Sur plusieurs jours";
    return null;
  };
  const ciblesDepuisPositions = (
    positions: ReturnType<typeof calculerPositions>,
  ): CibleDeplacement[] =>
    positions.map(({ ev, top, height, left, width }) => ({
      id: ev.id,
      evenementId: ev.evenementId,
      top,
      height,
      left,
      width,
      debutMinutes: heureEnMinutes(ev.heure),
      dureeHeures: ev.duree || 1,
      nom: ev.nom,
      couleur: ev.couleur,
      blocage: raisonBlocageDeplacement(ev),
    }));
  const deplacementEnCoursRef = useRef(false);
  const deplacerEvenement = async (
    cible: CibleDeplacement,
    debutMinutes: number,
    date: Date,
  ) => {
    // Même garde que creationEvenementEnCours (P029) : deux relâchements
    // rapprochés n'entrelacent jamais annulation/programmation des rappels.
    if (deplacementEnCoursRef.current) return;
    deplacementEnCoursRef.current = true;
    try {
      await deplacerEvenementInterne(cible, debutMinutes, date);
    } finally {
      deplacementEnCoursRef.current = false;
    }
  };
  const deplacerEvenementInterne = async (
    cible: CibleDeplacement,
    debutMinutes: number,
    date: Date,
  ) => {
    const source = objStore.evenements.find((e) => e.id === cible.evenementId);
    if (
      !source ||
      isGuest ||
      // Défensif : objStore.evenements ne contient que MES lignes
      // aujourd'hui ; jamais d'écriture si l'id est aussi celui d'un
      // événement du partenaire.
      evenementsPartenaire.some((e) => e.id === source.id) ||
      source.estFinancier ||
      source.recurrent ||
      source.dateFin ||
      source.touteLaJournee
    ) {
      return;
    }
    const heure = formaterMinutes(debutMinutes);
    const dateISO = dateVersISO(date);
    if (dateISO === source.date && heureEnMinutes(heure) === heureEnMinutes(source.heure)) return;
    objStore.modifierEvenement(source.id, { date: dateISO, heure });
    // Notifications : mêmes règles que sauvegarderModificationEvenement —
    // toujours annulées, reprogrammées seulement si actives pour cet
    // événement (jamais pour un récurrent, exclu ici de toute façon).
    await annulerNotificationsEvenement(source.id);
    if (source.notifierActif && objStore.notificationsActives) {
      const autorise = await demanderPermissionNotifications();
      if (autorise) {
        await programmerNotificationsEvenement(source.id, source.nom, date, heure, false);
      }
    }
  };
  const positionsJour = calculerPositions(evsHorairesJour(dateActuelle));

  const debutSemaineVue = debutSemaine(dateActuelle);
  const joursSemaineVue = Array.from({ length: 7 }, (_, i) => {
    const jourDate = new Date(debutSemaineVue);
    jourDate.setDate(debutSemaineVue.getDate() + i);
    return {
      jourDate,
      estAujourdhui: memeJour(jourDate, AUJOURDHUI),
      evsToutLaJournee: evsToutLaJourneeJour(jourDate),
      positions: calculerPositions(evsHorairesJour(jourDate)),
    };
  });
  const semaineADesEvenementsJourEntier = joursSemaineVue.some(
    (j) => j.evsToutLaJournee.length > 0,
  );

  const minutesActuelles = maintenant.getHours() * 60 + maintenant.getMinutes();
  const ligneActuelleVisible =
    minutesActuelles >= HEURE_DEBUT * 60 &&
    minutesActuelles <= (HEURE_DEBUT + HEURES.length) * 60;
  const topLigneActuelle =
    ((minutesActuelles - HEURE_DEBUT * 60) / 60) * HAUTEUR_HEURE;
  const teinteAujourdhui =
    theme === "sombre" ? "rgba(139,111,232,0.3)" : "#E3DDFB";
  // RÈGLE : surbrillance heure actuelle (vue Jour, demande du 2026-09-12) —
  // -1 (jamais égal à un index HEURES réel) tant que dateActuelle n'est pas
  // aujourd'hui, même garde que ligneActuelle (memeJour(dateActuelle,
  // AUJOURDHUI)) : la surbrillance n'a de sens que pour le jour affiché
  // réellement en cours.
  const heureActuelleIndex = memeJour(dateActuelle, AUJOURDHUI)
    ? maintenant.getHours()
    : -1;
  // RÈGLE À NE JAMAIS CASSER — QUADRILLAGE PLUS VISIBLE EN MODE CLAIR
  // (demande du 2026-09-12) : C.separateur reste utilisé tel quel en mode
  // sombre (contraste déjà correct), mais en mode clair il est jugé trop
  // discret pour les lignes du quadrillage Planning (Jour/Semaine/Mois) —
  // noir à 8% d'opacité à la place, plus visible sans être une bordure
  // agressive. UNE SEULE variable pour les 3 vues (remplace l'ancien helper
  // appliquerOpacite(C.separateur, 0.8), qui ne visait que la vue Mois) —
  // ne jamais utiliser C.separateur directement pour une ligne de grille
  // Planning, toujours couleurGrillePlanning, pour que les 3 vues restent
  // visuellement identiques sur ce point.
  const couleurGrillePlanning =
    theme === "sombre" ? C.separateur : "rgba(0,0,0,0.08)";
  // RÈGLE À NE JAMAIS CASSER — TYPOGRAPHIE UNIFORMISÉE (demande du
  // 2026-09-12) : C.texteMuted est une teinte du thème (ex: #6B8CAE en
  // sombre, un bleu-gris moyen), pas du blanc/noir clair — remplacé ici par
  // du blanc/noir littéral à opacité fixe pour les heures (Jour/Semaine) et
  // les chiffres de jour (Mois), afin qu'ils restent lisibles en mode
  // sombre sans dépendre de la teinte "muted" du thème. Trois paliers,
  // mêmes 3 vues : 0.9 = élément principal (chiffre du jour, Mois), 0.7 =
  // élément secondaire (heure, Jour/Semaine), 0.3 = atténué (jour hors mois
  // actuel, Mois). Ne s'applique PAS aux headers de colonnes — hors
  // périmètre de cette demande.
  //
  // RÈGLE : noms de jours (L M M J V S D) — CORRECTIF du 2026-09-13,
  // vue Mois seulement (monthDayHead) : fond retiré (transparent, plus de
  // bande C.fondSecondaire) et texte passé en noir/blanc littéral PLEIN
  // (`#000000`/`#FFFFFF`, pas une opacité comme ci-dessus) + gras (700).
  // vue Semaine (weekHeadNom) volontairement INCHANGÉE ici (reste
  // C.texteMuted, hors périmètre de cette demande précise, qui ne visait
  // que la vue Mois) — donc les deux vues n'ont plus le même traitement
  // visuel sur ce point, une divergence désormais réelle et assumée,
  // jamais un oubli.
  const couleurTexteGrillePrincipal =
    theme === "sombre" ? "rgba(255,255,255,0.9)" : "rgba(0,0,0,0.9)";
  const couleurTexteGrilleSecondaire =
    theme === "sombre" ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.7)";
  const couleurTexteGrilleAttenue =
    theme === "sombre" ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.3)";

  // RÈGLE À NE JAMAIS CASSER — SCROLL AUTOMATIQUE SUR L'HEURE ACTUELLE,
  // VUE JOUR (demande du 2026-09-13) : centre l'heure actuelle dans
  // l'écran visible à l'ouverture de la vue Jour, UNIQUEMENT quand le jour
  // affiché est réellement aujourd'hui (memeJour(dateActuelle,
  // AUJOURDHUI)) — jamais pour un autre jour, qui garde le comportement
  // existant (contentOffset statique sur HEURE_SCROLL_INITIAL, cf. site
  // d'appel du ScrollView vue Jour). Dépendance [vue] volontairement seule
  // (demande explicite) : ce scroll se déclenche à l'ENTRÉE dans la vue
  // Jour, pas à chaque changement de jour affiché à l'intérieur de cette
  // vue — naviguer vers un autre jour puis revenir à aujourd'hui sans
  // quitter la vue Jour ne redéclenche pas ce recentrage.
  //
  // RÈGLE : HAUTEUR_CHROME (ajustement du 2026-09-13) — Dimensions.get
  // ("window").height est la hauteur de L'ÉCRAN ENTIER, pas celle,
  // réellement plus petite, de la zone visible du ScrollView : le header
  // (titre + sélecteur Jour/Semaine/Mois) au-dessus et la tab bar en
  // dessous grignotent tous deux de l'espace, sans quoi l'heure actuelle
  // atterrissait visiblement sous le centre réel de l'écran (bug confirmé
  // par l'utilisatrice). Valeur approximative posée en dur (pas mesurée
  // dynamiquement via onLayout) — à ajuster à nouveau si un futur
  // changement de mise en page du header/de la tab bar la rend imprécise.
  // Bureau web : pas de tab bar en bas (sidebar à gauche) → on retire sa
  // hauteur (~49px). Mobile : 220, inchangé.
  const HAUTEUR_CHROME = estBureauWeb ? 220 - 49 : 220; // header + sélecteur Jour/Semaine/Mois + tab bar
  const scrollJourRef = useRef<ScrollView>(null);
  useEffect(() => {
    // Bureau web : remplacé par l'effet "heure actuelle − 1h" juste dessous.
    if (estBureauWeb) return;
    if (vue !== "jour" || !memeJour(dateActuelle, AUJOURDHUI)) return;
    const hauteurEcran = Dimensions.get("window").height;
    const heureActuelle = maintenant.getHours() + maintenant.getMinutes() / 60;
    const positionY = heureActuelle * HAUTEUR_HEURE;
    const positionCentree = positionY - hauteurEcran / 2 + HAUTEUR_CHROME / 2;
    scrollJourRef.current?.scrollTo({
      y: Math.max(0, positionCentree),
      animated: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vue]);

  // RÈGLE À NE JAMAIS CASSER — BUREAU WEB UNIQUEMENT (2026-11-28) : au
  // montage et à chaque passage en vue Jour ou Semaine, la grille s'ouvre
  // sur l'heure actuelle − 1h en HAUT de la zone visible (17h50 → ~16h50),
  // quel que soit le jour affiché. Mobile : effet ci-dessus, inchangé.
  // requestAnimationFrame : laisse le ScrollView fraîchement monté (vue
  // Semaine) être mis en page avant le scrollTo.
  const scrollSemaineRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (!estBureauWeb || (vue !== "jour" && vue !== "semaine")) return;
    const ref = vue === "jour" ? scrollJourRef : scrollSemaineRef;
    const heure = new Date();
    const y = Math.max(
      0,
      (heure.getHours() + heure.getMinutes() / 60 - 1 - HEURE_DEBUT) *
        HAUTEUR_HEURE,
    );
    const id = requestAnimationFrame(() =>
      ref.current?.scrollTo({ y, animated: false }),
    );
    return () => cancelAnimationFrame(id);
  }, [vue, estBureauWeb]);

  // "vue" et "grille" sont toutes deux TOUJOURS montées (contrairement à
  // l'ancienne étape "evenement", retirée : elle dépendait de la présence
  // d'un événement le jour affiché, un cas absent dès qu'un compte est
  // fraîchement créé) — le tutoriel Planning fonctionne donc sans exception
  // dès la première visite, aucun filtrage nécessaire.
  const ETAPES_PLANNING_ACTIVES: EtapeTutoriel[] = [
    {
      id: "vue",
      texte:
        "Change de vue selon ce que tu veux voir : ta journée, ta semaine ou ton mois.",
    },
    {
      id: "grille",
      texte:
        "Appuie sur un créneau pour créer un événement. Les événements financiers se déduiront automatiquement de ton budget.",
    },
  ];

  // RÈGLE À NE JAMAIS CASSER — BARRE UNIQUE BUREAU WEB (2026-11-28) :
  // en-tête, sélecteur Jour/Semaine/Mois et ligne de date sont 3 blocs
  // JSX nommés, rendus dans leur ordre d'origine sur mobile (arbre
  // strictement inchangé) et réunis en UNE barre compacte (≤ 48px) en
  // bureau web, la grille prenant tout le reste (flex: 1). Cibles
  // tutoriel ("vue") conservées telles quelles. Jamais dupliquer ces blocs.
  const enTetePlanning = (
    <>
      {/* Bureau web : tailles exactes (en-tête compact), cf. EchelleBureauContext. */}
      <TaillesExactes>
      <View
        style={[
          styles.header,
          estBureauWeb && [
            styles.headerBureau,
            { borderBottomColor: C.carteBorder },
          ],
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text
            style={[
              styles.titre,
              estBureauWeb && styles.titreBureau,
              { color: C.texte },
            ]}
          >
            Planning
          </Text>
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
        <TouchableOpacity
          style={[
            styles.btnPlus,
            estBureauWeb && styles.btnPlusBureau,
            { backgroundColor: C.purple },
          ]}
          activeOpacity={0.7}
          onPress={ouvrirCreationComplete}
          accessibilityRole="button"
          accessibilityLabel="Créer un événement"
        >
          <Text style={styles.btnPlusTexte}>+</Text>
        </TouchableOpacity>
      </View>
      </TaillesExactes>
    </>
  );
  const selecteurVuePlanning = (
    <>
      {/* GestureDetector doit envelopper directement une View native (pas
          CibleTutoriel, qui n'est pas un forwardRef) pour pouvoir attacher
          son gestionnaire de geste — CibleTutoriel reste donc à l'extérieur,
          simple mesure de position, sans rôle dans la reconnaissance du
          geste. Les TouchableOpacity sont remplacées par TapZone : un
          TouchableOpacity ordinaire ignore gesteSwipeVue (ancien système de
          responder RN) et peut déclencher onPress même après un swipe net —
          exactement le conflit qui a bloqué cette fonctionnalité jusqu'ici. */}
      {/* RÈGLE À NE JAMAIS CASSER : id="vue" est une cible du tutoriel
          Planning (étape "Change de vue"). Si ce CibleTutoriel est retiré,
          déplacé, ou son id changé, sa position n'est plus jamais mesurée
          (posCiblesTutoriel["vue"] reste undefined) — TutorielOverlay
          attend cette position pour TOUTES les étapes
          (ETAPES_PLANNING_ACTIVES.every(...) dans le <TutorielOverlay>
          plus bas), donc le tutoriel entier de Planning ne s'affiche plus
          du tout, silencieusement, sans erreur visible. */}
      <CibleTutoriel
        id="vue"
        onMesure={mesurerCibleTutoriel}
        cleFocus={cleFocusTutoriel}
        // Bureau web : sélecteur à largeur fixe aligné à gauche — posé sur
        // la cible tutoriel (et pas seulement sur tabsRow) pour que le trou
        // du tutoriel épouse le sélecteur, pas toute la largeur.
        style={estBureauWeb ? styles.selecteurVueBureau : undefined}
      >
        <GestureDetector gesture={gesteSwipeVue}>
          <View
            style={[
              styles.tabsRow,
              estBureauWeb && styles.tabsRowBureau,
              { backgroundColor: C.fondSecondaire },
            ]}
          >
            {(["jour", "semaine", "mois"] as const).map((v) => (
              <TapZone
                key={v}
                // Bureau web : swipe désactivé (.enabled(false)) — un tap qui
                // attend l'échec d'un geste désactivé n'est jamais relâché
                // par RNGH web (GestureHandlerOrchestrator, onHandlerStateChange
                // ignore les handlers désactivés) : onglets morts. Mobile :
                // inchangé.
                gesteExterne={estBureauWeb ? undefined : gesteSwipeVue}
                style={[
                  styles.tabBtn,
                  estBureauWeb && styles.tabBtnBureau,
                  vue === v && [styles.tabBtnActif, { backgroundColor: C.carte }],
                ]}
                opaciteAuToucher={0.7}
                onTap={() => setVue(v)}
              >
                <Text
                  style={[
                    styles.tabTexte,
                    { color: C.texteMuted },
                    vue === v && { color: C.purple },
                  ]}
                >
                  {v.charAt(0).toUpperCase() + v.slice(1)}
                </Text>
              </TapZone>
            ))}
          </View>
        </GestureDetector>
      </CibleTutoriel>
    </>
  );
  const ligneDatePlanning = (
    <>
      <View style={[styles.dayHeader, estBureauWeb && styles.dayHeaderBureau]}>
        {/* RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug P044) :
            tap sur le titre de période = retour direct à aujourd'hui, pour
            éviter de devoir retaper "‹" autant de fois qu'on a avancé/reculé
            — aucun nouveau bouton visible ajouté, juste une affordance sur
            un élément déjà là. */}
        <TouchableOpacity
          onPress={() => setDateActuelle(new Date())}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Revenir à aujourd'hui"
        >
          <Text
            style={[
              styles.dayTitle,
              { color: C.texte },
              vue === "mois" && { textTransform: "capitalize" },
            ]}
          >
            {libelleEnTete()}
          </Text>
        </TouchableOpacity>
        <View style={styles.dayNav}>
          <TouchableOpacity
            style={[styles.navArrow, { backgroundColor: C.fondSecondaire }]}
            onPress={allerPrecedent}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Période précédente"
          >
            <Text style={[styles.navArrowTexte, { color: C.purple }]}>‹</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.navArrow, { backgroundColor: C.fondSecondaire }]}
            onPress={allerSuivant}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Période suivante"
          >
            <Text style={[styles.navArrowTexte, { color: C.purple }]}>›</Text>
          </TouchableOpacity>
        </View>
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
      {/* En-tête déjà hors ScrollView (switcher + date fixes) : seul le
          liseré permanent du mode Partagé est ajouté, cf. RÈGLE dans
          app/BandeauContexteFixe.tsx. */}
      <BandeauContexteFixe visible={false} />
      {/* Bureau web : tout l'écran (header, sélecteur, vues) plafonné à
          1200px et centré ; etirer car les vues Jour/Semaine/Mois occupent
          toute la hauteur. Mobile : simple fragment. */}
      <ConteneurLargeurBureau actif={estBureauWeb} etirer>
      {estBureauWeb ? (
        <View
          style={[
            styles.barreBureau,
            { borderBottomColor: C.carteBorder },
          ]}
        >
          {enTetePlanning}
          {selecteurVuePlanning}
          {ligneDatePlanning}
          {/* Bascule clair/sombre, à droite (2026-11-29). */}
          <BoutonThemeBureau />
        </View>
      ) : (
        enTetePlanning
      )}

      {/* RÈGLE : cf. RÈGLE détaillée plus haut sur banniereNotifEvenement —
          bandeau discret, jamais une notification push. */}
      {banniereNotifEvenement && (
        <TouchableOpacity
          style={[
            styles.banniereNotifEvenement,
            { backgroundColor: C.carte, borderColor: C.carteBorder },
          ]}
          activeOpacity={0.8}
          onPress={() => setBanniereNotifEvenement(null)}
        >
          <Ionicons name="calendar" size={16} color={C.purple} />
          <Text
            style={[styles.banniereNotifEvenementTexte, { color: C.texte }]}
          >
            {banniereNotifEvenement.texte}
          </Text>
        </TouchableOpacity>
      )}

      {affichagePartage &&
        suggestionsFusion.map((suggestion) => (
          <SurvolBureau key={`${suggestion.monEvenement.id}:${suggestion.evenementPartenaire.id}`} actif={estBureauWeb}>
          <View
            key={`${suggestion.monEvenement.id}:${suggestion.evenementPartenaire.id}`}
            style={[
              styles.suggestionFusionCarte,
              { backgroundColor: C.carte, borderColor: C.carteBorder },
            ]}
          >
            <Ionicons name="people-outline" size={16} color={C.texte} />
            <View style={styles.suggestionFusionTexte}>
              <Text style={[styles.suggestionFusionLabel, { color: C.texte }]}>
                {`"${suggestion.monEvenement.nom}" ressemble à un événement de ${membrePartenaire?.prenom || "ton/ta partenaire"} — Fusionner ?`}
              </Text>
              <View style={styles.suggestionFusionBoutons}>
                <TouchableOpacity
                  style={[
                    styles.suggestionFusionBouton,
                    { backgroundColor: C.purple },
                  ]}
                  activeOpacity={0.7}
                  onPress={() => confirmerSuggestionFusion(suggestion)}
                  accessibilityRole="button"
                  accessibilityLabel="Fusionner ces deux événements"
                >
                  <Text
                    style={[
                      styles.suggestionFusionBoutonTexte,
                      { color: "#FFFFFF" },
                    ]}
                  >
                    Fusionner
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.suggestionFusionBouton,
                    { backgroundColor: C.fondSecondaire },
                  ]}
                  activeOpacity={0.7}
                  onPress={() => ignorerSuggestionFusion(suggestion)}
                  accessibilityRole="button"
                  accessibilityLabel="Garder ces événements séparés"
                >
                  <Text
                    style={[
                      styles.suggestionFusionBoutonTexte,
                      { color: C.texteMuted },
                    ]}
                  >
                    Garder séparé
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
          </SurvolBureau>
        ))}

      {!estBureauWeb && selecteurVuePlanning}

      {!estBureauWeb && ligneDatePlanning}

      <View style={{ flex: 1 }}>
          {vue === "jour" && (
            // RÈGLE : fond Timeline premium (blanc/sombre spécifique,
            // demande du 2026-09-06) RETIRÉ le 2026-09-12 (demande explicite)
            // — Jour/Semaine reviennent au fond de page par défaut
            // (C.fondPage, hérité du conteneur racine ligne ~1621), comme
            // Mois qui n'avait jamais eu ce traitement (cf. RÈGLE conservée
            // sur la vue Semaine ci-dessous). Les 3 vues sont maintenant
            // uniformes sur ce point.
            // RÈGLE : height: "100%" en plus de flex: 1 (bug du 2026-09-06,
            // constaté uniquement sur device iOS physique, jamais reproduit
            // en web) — flex:1 seul ne se résolvait pas de façon fiable ici,
            // laissant une zone vide en bas de la vue Jour/Semaine. Toujours
            // valable indépendamment du fond retiré ci-dessus.
            <View
              style={{
                flex: 1,
                height: "100%",
              }}
            >
              {evsToutLaJourneeJour(dateActuelle).length > 0 && (
                <View
                  style={[styles.alldayZone, { borderColor: couleurGrillePlanning }]}
                >
                  {evsToutLaJourneeJour(dateActuelle).map((ev) => (
                    <TouchableOpacity
                      key={ev.id}
                      style={[
                        styles.alldayPill,
                        { backgroundColor: ev.couleur + "22" },
                      ]}
                      activeOpacity={0.7}
                      onPress={() => gererClicEvenement(ev)}
                    >
                      <Ionicons
                        name="pin-outline"
                        size={12}
                        color={C.texte}
                        style={styles.alldayPin}
                      />
                      {renderBadgeProprietaire(ev)}
                      <Text style={[styles.alldayNom, { color: ev.couleur }]}>
                        {ev.nom} — toute la journée
                      </Text>
                      {ev.montant && (
                        <Text
                          style={[styles.alldayMontant, { color: C.texte }]}
                        >
                          {/* RÈGLE : "+" uniquement pour une entrée d'argent
                              (id préfixé entree_, cf. bloc de génération
                              plus haut) — jamais pour une dépense, même
                              affichée toute-la-journée (Fixe, objectif,
                              jour férié...). */}
                          {ev.id.startsWith("entree_") ? "+" : ""}
                          {formaterEuros(ev.montant)}
                        </Text>
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* La cible tutoriel "grille" est le ScrollView lui-même (taille
                  bornée = viewport visible), PAS eventsCol : eventsCol contient
                  les 24h de contenu (~1344px, bien plus haut que l'écran) et
                  vit à l'intérieur du ScrollView qui a un contentOffset initial
                  (scroll sur ~8h). measureInWindow sur eventsCol renverrait
                  alors la position/hauteur du contenu SCROLLABLE complet (avec
                  un y potentiellement négatif, décalé par le scroll initial),
                  pas la zone réellement visible à l'écran — d'où un trou et
                  une bulle complètement mal placés. Mesurer le ScrollView
                  contourne le problème : sa propre boîte ne bouge jamais,
                  quel que soit le défilement de son contenu interne.

                  RÈGLE À NE JAMAIS CASSER : id="grille" est une cible du
                  tutoriel Planning (étape "Appuie sur un créneau..."). La
                  retirer, la déplacer, ou changer son id fait que
                  posCiblesTutoriel["grille"] ne se met plus jamais à jour —
                  comme "vue", c'est une condition requise par
                  ETAPES_PLANNING_ACTIVES.every(...) pour que
                  <TutorielOverlay> devienne visible : le tutoriel entier de
                  Planning disparaît, silencieusement. */}
              <CibleTutoriel
                id="grille"
                onMesure={mesurerCibleTutoriel}
                cleFocus={cleFocusTutoriel}
                style={{ flex: 1 }}
              >
              <ScrollView
                ref={scrollJourRef}
                style={styles.timeline}
                scrollEnabled={!selectionPlageEnCours}
                scrollEventThrottle={16}
                onScroll={(e) => {
                  decalageScrollJourRef.current = e.nativeEvent.contentOffset.y;
                }}
                // RÈGLE : flexGrow:1 (bug du 2026-09-06, device iOS physique,
                // cf. RÈGLE sur le wrapper flex/height ci-dessus) — garantit
                // que le contenu du ScrollView s'étire au moins jusqu'au bas
                // du viewport visible même les jours où la grille d'heures
                // (24 × HAUTEUR_HEURE, normalement plus haute que l'écran)
                // ne suffirait pas à elle seule.
                contentContainerStyle={{ flexGrow: 1 }}
                showsVerticalScrollIndicator={false}
                // RÈGLE : contentOffset reste le comportement par défaut
                // (jour différent d'aujourd'hui) — l'effet sur
                // scrollJourRef (cf. sa RÈGLE plus haut) le SURCHARGE avec
                // un scroll centré sur l'heure actuelle, uniquement quand le
                // jour affiché est réellement aujourd'hui.
                contentOffset={{ x: 0, y: HEURE_SCROLL_INITIAL * HAUTEUR_HEURE }}
                refreshControl={
                  <RefreshControl
                    refreshing={rafraichissementEnCours}
                    onRefresh={gererRafraichissement}
                    tintColor={C.accent}
                  />
                }
              >
                <View style={styles.timelineInner}>
                  <View style={[styles.heuresCol, estBureauWeb && styles.heuresColBureau]}>
                    {HEURES.map((h, i) => {
                      const estHeureActuelle = i === heureActuelleIndex;
                      return (
                        <View
                          key={h}
                          style={[
                            styles.heureRow,
                            { borderBottomColor: couleurGrillePlanning },
                            // RÈGLE : violet #c084fc26 (demande du
                            // 2026-09-12) — remplace le teal, même famille
                            // violette que teinteAujourdhui (la surbrillance
                            // déjà en place sur la vue Semaine), mais une
                            // constante fixe ici, pas adaptée clair/sombre
                            // comme teinteAujourdhui (même limite que
                            // l'ancien #1D9E7519 qu'elle remplace). Le
                            // cercle teal #1D9E75 autour de la date du jour
                            // (vue Mois, header weekHeadNumAujourdhui)
                            // n'est PAS concerné, seule cette surbrillance
                            // de ligne.
                            estHeureActuelle && {
                              backgroundColor: "#c084fc26",
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.heureTexte,
                              estBureauWeb && styles.heureTexteBureau,
                              {
                                color: estHeureActuelle
                                  ? "#c084fc"
                                  : couleurTexteGrilleSecondaire,
                              },
                            ]}
                          >
                            {h}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                  <SelectionPlageHoraire
                    style={styles.eventsCol}
                    hauteurHeure={HAUTEUR_HEURE}
                    appuiLong={!estBureauWeb}
                    lireDecalageScroll={() => decalageScrollJourRef.current}
                    defilerVers={(y) => scrollJourRef.current?.scrollTo({ y, animated: false })}
                    mesurerVue={(rappel) => mesurerScroll(scrollJourRef.current, rappel)}
                    couleur={C.purple}
                    onDebutSelection={debuterSelectionPlage}
                    onFinSelection={terminerSelectionPlage}
                    onSelection={(debut, duree) => creerDepuisPlage(debut, duree, dateActuelle)}
                    cibles={ciblesDepuisPositions(positionsJour)}
                    onDeplacer={(cible, debut) => {
                      deplacerEvenement(cible, debut, dateActuelle).catch(() => {});
                    }}
                  >
                    {/* RÈGLE : "ligne verticale fine et continue" (Timeline
                        premium) — hauteur posée explicitement (jamais
                        top:0/bottom:0) : eventsCol n'a pas de hauteur propre
                        déclarée, seulement celle induite par ses enfants
                        (lignes ligneFond empilées + eventCard en position
                        absolue), un bottom:0 n'aurait donc aucune référence
                        fiable. */}
                    <View
                      style={[
                        styles.timelineSpine,
                        {
                          height: HEURES.length * HAUTEUR_HEURE,
                          backgroundColor: couleurGrillePlanning,
                        },
                      ]}
                    />
                    {HEURES.map((h, i) => (
                      <TouchableOpacity
                        key={h}
                        style={[
                          styles.ligneFond,
                          { borderBottomColor: couleurGrillePlanning },
                          // RÈGLE : violet #c084fc26, cf. RÈGLE identique
                          // sur heureRow (colonne des heures) — même
                          // surbrillance appliquée aux deux colonnes pour
                          // une bande continue sur toute la largeur.
                          i === heureActuelleIndex && {
                            backgroundColor: "#c084fc26",
                          },
                        ]}
                        activeOpacity={0.5}
                        onPress={() => {
                          if (!tapLigneAutorise()) return;
                          ouvrirCreationRapide(`${HEURE_DEBUT + i}h00`);
                        }}
                      />
                    ))}
                    {positionsJour.map(
                      ({ ev, top, height, left, width }) => {
                        const important =
                          ev.estFinancier || estEvenementRecurrent(ev);
                        return (
                          <SurvolBureau key={ev.id} actif={estBureauWeb}>
                          <TouchableOpacity
                            key={ev.id}
                            style={[
                              styles.eventCard,
                              {
                                top,
                                height,
                                left: left as any,
                                width: width as any,
                              },
                              {
                                backgroundColor:
                                  ev.couleur + (important ? "26" : "14"),
                                borderLeftColor: ev.couleur,
                                borderLeftWidth: important ? 4 : 2,
                              },
                            ]}
                            activeOpacity={0.7}
                            onPress={() => gererClicEvenement(ev)}
                          >
                            {/* RÈGLE : badge propriétaire en overlay absolu
                                (coin), JAMAIS inline dans eventTopRow — demande
                                du 2026-09-06 : inline, il grignotait ~18px sur
                                la largeur dispo pour eventTitre (badge 14px +
                                gap 4), donnant l'impression que le bloc entier
                                avait rétréci alors que ses dimensions propres
                                (calculerPositions) n'ont jamais changé. */}
                            {renderBadgeProprietaire(ev) && (
                              <View style={styles.badgeProprietaireCoin}>
                                {renderBadgeProprietaire(ev)}
                              </View>
                            )}
                            <View style={styles.eventTopRow}>
                              <Text
                                style={[styles.eventTitre, { color: ev.couleur }]}
                                numberOfLines={1}
                              >
                                {ev.nom}
                              </Text>
                              {ev.estFinancier && (
                                <View
                                  style={[
                                    styles.badgeFinancier,
                                    { backgroundColor: ev.couleur },
                                  ]}
                                >
                                  <Text style={styles.badgeFinancierTexte}>
                                    {formaterEuros(ev.montant ?? 0)}
                                  </Text>
                                </View>
                              )}
                            </View>
                            <Text
                              style={[styles.eventHeure, { color: C.texteMuted }]}
                            >
                              {ev.heure} · {formaterDureeCourte(ev.duree)}
                            </Text>
                          </TouchableOpacity>
                          </SurvolBureau>
                        );
                      },
                    )}
                    {memeJour(dateActuelle, AUJOURDHUI) &&
                      ligneActuelleVisible && (
                        <View
                          style={[
                            styles.ligneActuelle,
                            { top: topLigneActuelle },
                          ]}
                        >
                          <View style={styles.ligneActuellePoint} />
                        </View>
                      )}
                  </SelectionPlageHoraire>
                </View>
                <View style={{ height: 40 }} />
              </ScrollView>
              </CibleTutoriel>

              {/* RÈGLE : bouton "+" flottant (Timeline premium, demande du
                  2026-09-06) — vue Jour uniquement, cf. point 1 de la
                  demande. N'enlève rien : le "+" du header reste actif sur
                  toutes les vues (point 4, "toujours accessible"), celui-ci
                  s'y ajoute. */}
              {/* Bureau web : masqué, le "+" du header suffit (même
                  décision que le "+" flottant d'Aperçu). */}
              {!estBureauWeb && (
              <TouchableOpacity
                style={[styles.fabPlanning, { backgroundColor: C.purple }]}
                activeOpacity={0.8}
                onPress={ouvrirCreationComplete}
                accessibilityRole="button"
                accessibilityLabel="Créer un événement"
              >
                <Text style={styles.fabPlanningTexte}>+</Text>
              </TouchableOpacity>
              )}
            </View>
          )}

          {vue === "semaine" && (
            // RÈGLE : fond Timeline premium retiré le 2026-09-12, cf. RÈGLE
            // détaillée sur la vue Jour — les 3 vues (Jour/Semaine/Mois)
            // utilisent maintenant toutes le fond de page par défaut
            // (C.fondPage). height: "100%" : cf. RÈGLE identique sur la vue
            // Jour (bug du 2026-09-06, device iOS physique) — toujours
            // valable indépendamment du fond retiré ci-dessus.
            <View
              style={{
                flex: 1,
                height: "100%",
              }}
            >
              <View style={styles.weekHeadRow}>
                <View style={{ width: estBureauWeb ? LARGEUR_COL_HEURES_BUREAU : 32 }} />
                {joursSemaineVue.map(({ jourDate, estAujourdhui }, i) => (
                  <TouchableOpacity
                    key={i}
                    style={[
                      styles.weekHeadCol,
                      estAujourdhui && { backgroundColor: teinteAujourdhui },
                    ]}
                    activeOpacity={0.7}
                    onPress={() => ouvrirJour(jourDate)}
                  >
                    <Text
                      style={[
                        styles.weekHeadNom,
                        estBureauWeb && styles.weekHeadNomBureau,
                        { color: C.texteMuted },
                      ]}
                    >
                      {JOURS_SEMAINE[i]}
                    </Text>
                    <Text
                      style={[
                        styles.weekHeadNum,
                        { color: C.texte },
                        // RÈGLE : accent teal #1D9E75 (Timeline premium,
                        // demande du 2026-09-06) — remplace C.purple, ce
                        // hex spécifique est celui donné explicitement,
                        // jamais une teinte du thème.
                        estAujourdhui && [
                          styles.weekHeadNumAujourdhui,
                          { backgroundColor: "#1D9E75", color: "#FFFFFF" },
                        ],
                      ]}
                    >
                      {jourDate.getDate()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {semaineADesEvenementsJourEntier && (
                <View
                  style={[styles.weekAlldayRow, { borderColor: couleurGrillePlanning }]}
                >
                  <View style={{ width: estBureauWeb ? LARGEUR_COL_HEURES_BUREAU : 32 }} />
                  {joursSemaineVue.map(({ evsToutLaJournee }, i) => (
                    <View key={i} style={styles.weekAlldayCol}>
                      {evsToutLaJournee.map((ev) => (
                        <TouchableOpacity
                          key={ev.id}
                          style={[
                            styles.weekAlldayPill,
                            { backgroundColor: ev.couleur + "33" },
                          ]}
                          activeOpacity={0.7}
                          onPress={() => gererClicEvenement(ev)}
                        >
                          {renderBadgeProprietaireMini(ev)}
                          <Text
                            style={[
                              styles.weekAlldayTexte,
                              estBureauWeb && styles.weekAlldayTexteBureau,
                              { color: ev.couleur },
                            ]}
                            numberOfLines={1}
                          >
                            {ev.nom}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ))}
                </View>
              )}

              <ScrollView
                ref={scrollSemaineRef}
                style={styles.timeline}
                scrollEnabled={!selectionPlageEnCours}
                scrollEventThrottle={16}
                onScroll={(e) => {
                  decalageScrollSemaineRef.current = e.nativeEvent.contentOffset.y;
                }}
                // RÈGLE : flexGrow:1 (bug du 2026-09-06, device iOS physique,
                // cf. RÈGLE sur le wrapper flex/height ci-dessus) — garantit
                // que le contenu du ScrollView s'étire au moins jusqu'au bas
                // du viewport visible même les jours où la grille d'heures
                // (24 × HAUTEUR_HEURE, normalement plus haute que l'écran)
                // ne suffirait pas à elle seule.
                contentContainerStyle={{ flexGrow: 1 }}
                showsVerticalScrollIndicator={false}
                contentOffset={{ x: 0, y: HEURE_SCROLL_INITIAL * HAUTEUR_HEURE }}
                refreshControl={
                  <RefreshControl
                    refreshing={rafraichissementEnCours}
                    onRefresh={gererRafraichissement}
                    tintColor={C.accent}
                  />
                }
              >
              <View
                style={[
                  styles.timelineInner,
                  styles.weekTimelineInner,
                  { borderColor: couleurGrillePlanning },
                ]}
              >
                <View style={[styles.heuresCol, estBureauWeb && styles.heuresColBureau]}>
                  {HEURES.map((h) => (
                    <View
                      key={h}
                      style={[
                        styles.heureRow,
                        { borderBottomColor: couleurGrillePlanning },
                      ]}
                    >
                      <Text
                        style={[
                          styles.heureTexte,
                          estBureauWeb && styles.heureTexteBureau,
                          { color: couleurTexteGrilleSecondaire },
                        ]}
                      >
                        {h}
                      </Text>
                    </View>
                  ))}
                </View>

                {joursSemaineVue.map(
                  ({ jourDate, estAujourdhui, positions }, i) => (
                    <SelectionPlageHoraire
                      key={i}
                      style={[
                        styles.weekDayTimelineCol,
                        { borderLeftColor: couleurGrillePlanning },
                        estAujourdhui && {
                          backgroundColor: teinteAujourdhui,
                        },
                      ]}
                      hauteurHeure={HAUTEUR_HEURE}
                      appuiLong={!estBureauWeb}
                      lireDecalageScroll={() => decalageScrollSemaineRef.current}
                      defilerVers={(y) => scrollSemaineRef.current?.scrollTo({ y, animated: false })}
                      mesurerVue={(rappel) => mesurerScroll(scrollSemaineRef.current, rappel)}
                      couleur={C.purple}
                      onDebutSelection={debuterSelectionPlage}
                      onFinSelection={terminerSelectionPlage}
                      onSelection={(debut, duree) => {
                        setDateActuelle(jourDate);
                        creerDepuisPlage(debut, duree, jourDate);
                      }}
                      cibles={ciblesDepuisPositions(positions)}
                      decalagesJoursPermis={[-i, 6 - i]}
                      libelleJour={(decalage) => {
                        const d = new Date(jourDate);
                        d.setDate(d.getDate() + decalage);
                        return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" });
                      }}
                      onDeplacer={(cible, debut, decalage) => {
                        const d = new Date(jourDate);
                        d.setDate(d.getDate() + decalage);
                        deplacerEvenement(cible, debut, d).catch(() => {});
                      }}
                    >
                      {HEURES.map((h, hi) => (
                        <TouchableOpacity
                          key={h}
                          style={[
                            styles.ligneFondSemaine,
                            { borderTopColor: couleurGrillePlanning },
                          ]}
                          activeOpacity={0.5}
                          onPress={() => {
                            if (!tapLigneAutorise()) return;
                            setDateActuelle(jourDate);
                            ouvrirCreationRapide(
                              `${HEURE_DEBUT + hi}h00`,
                              jourDate,
                            );
                          }}
                        />
                      ))}
                      {positions.map(({ ev, top, height, left, width }) => {
                        // RÈGLE : cf. RÈGLE identique sur eventCard (vue
                        // jour) — même distinction "important" (financier ou
                        // récurrent), même style plus léger.
                        const important =
                          ev.estFinancier || estEvenementRecurrent(ev);
                        return (
                          <SurvolBureau key={ev.id} actif={estBureauWeb}>
                          <TouchableOpacity
                            key={ev.id}
                            style={[
                              styles.weekEventBlock,
                              {
                                top,
                                height,
                                left: left as any,
                                width: width as any,
                                backgroundColor:
                                  ev.couleur + (important ? "26" : "14"),
                                borderLeftColor: ev.couleur,
                                borderLeftWidth: important ? 3 : 1.5,
                              },
                            ]}
                            activeOpacity={0.7}
                            onPress={() => gererClicEvenement(ev)}
                          >
                            {/* RÈGLE : badge en overlay absolu, jamais
                                inline : en semaine, le texte tombe déjà à
                                9px sur 2 lignes (weekEventBlockTexte), la
                                moindre largeur perdue au profit du badge le
                                fait paraître tronqué/le bloc plus petit. */}
                            {renderBadgeProprietaireMini(ev) && (
                              <View style={styles.badgeProprietaireMiniCoin}>
                                {renderBadgeProprietaireMini(ev)}
                              </View>
                            )}
                            <Text
                              style={[
                                styles.weekEventBlockTexte,
                                estBureauWeb && styles.weekEventBlockTexteBureau,
                                { color: ev.couleur },
                              ]}
                              numberOfLines={2}
                            >
                              {ev.nom}
                            </Text>
                          </TouchableOpacity>
                          </SurvolBureau>
                        );
                      })}
                      {estAujourdhui && ligneActuelleVisible && (
                        <View
                          style={[
                            styles.ligneActuelle,
                            { top: topLigneActuelle },
                          ]}
                        >
                          <View style={styles.ligneActuellePoint} />
                        </View>
                      )}
                    </SelectionPlageHoraire>
                  ),
                )}
              </View>
              <View style={{ height: 40 }} />
            </ScrollView>
            </View>
          )}

          {vue === "mois" && (
            <ScrollView
              style={{ flex: 1 }}
              // RÈGLE : flexGrow:1 (bug du 2026-09-06, device iOS physique,
              // cf. RÈGLE identique sur les ScrollView Jour/Semaine) —
              // monthGrid/monthRow/monthCell (flex:1, inchangés) ne se
              // résolvaient pas contre le viewport sans ça : un flex:1 posé
              // sur un enfant direct d'une ScrollView n'a pas de hauteur de
              // référence fiable, seul contentContainerStyle en a une.
              contentContainerStyle={{ flexGrow: 1 }}
              showsVerticalScrollIndicator={false}
              refreshControl={
                <RefreshControl
                  refreshing={rafraichissementEnCours}
                  onRefresh={gererRafraichissement}
                  tintColor={C.accent}
                />
              }
            >
              <View style={styles.monthDayHeadRow}>
                {JOURS_SEMAINE.map((j) => (
                  <Text
                    key={j}
                    style={[
                      styles.monthDayHead,
                      { color: theme === "sombre" ? "#FFFFFF" : "#000000" },
                    ]}
                  >
                    {j.charAt(0)}
                  </Text>
                ))}
              </View>
              <View style={[styles.monthGrid, { borderColor: couleurGrillePlanning }]}>
                {decouperEnSemaines(obtenirGrilleMoisComplete(dateActuelle)).map(
                  (semaine, si) => (
                    <View key={si} style={styles.monthRow}>
                      {semaine.map((jourDate, di) => {
                        const estAujourdhui = memeJour(jourDate, AUJOURDHUI);
                        const estMoisActuel =
                          jourDate.getMonth() === dateActuelle.getMonth();
                        const evsToutLaJourneeMois =
                          evsToutLaJourneeJour(jourDate);
                        const evsHorairesMois = evsHorairesJour(jourDate);
                        const evs = [...evsToutLaJourneeMois, ...evsHorairesMois];
                        // Bureau web : 5 événements par case (cases plus grandes), 3 ailleurs.
                        const evsVisibles = evs.slice(0, estBureauWeb ? 5 : 3);
                        const nbSupplementaires = evs.length - evsVisibles.length;

                        return (
                          <TouchableOpacity
                            key={di}
                            style={[
                              styles.monthCell,
                              { borderBottomColor: couleurGrillePlanning },
                              // RÈGLE : fond de cellule "aujourd'hui" —
                              // RÉINTRODUIT le 2026-09-12 (demande explicite),
                              // en plus du cercle ci-dessous. Reversait la
                              // RÈGLE du 2026-09-06 qui l'excluait
                              // volontairement ("jamais un fond de
                              // cellule") ; les deux se combinent
                              // maintenant, cf. site d'appel du cercle.
                              // Couleur passée de teal à violet #c084fc26
                              // le même jour (même famille que Jour/
                              // Semaine, cf. RÈGLE sur heureRow) — le
                              // cercle autour du chiffre RESTE teal
                              // #1D9E75, seul le fond de cellule change.
                              estAujourdhui && { backgroundColor: "#c084fc26" },
                            ]}
                            activeOpacity={0.7}
                            onPress={() => ouvrirJour(jourDate)}
                            {...(estBureauWeb
                              ? ({
                                  onMouseEnter: (e: { currentTarget: unknown }) => {
                                    const el = e.currentTarget as {
                                      getBoundingClientRect?: () => DOMRect;
                                    } | null;
                                    const rect = el?.getBoundingClientRect?.();
                                    if (rect)
                                      setSurvolJourMois({
                                        date: jourDate,
                                        rect,
                                        maintenant: new Date(),
                                      });
                                  },
                                  onMouseLeave: () => setSurvolJourMois(null),
                                } as object)
                              : {})}
                          >
                            {/* RÈGLE : "jour actuel cerclé en teal" (demande
                                du 2026-09-06) — cercle autour du numéro,
                                combiné depuis le 2026-09-12 avec le fond de
                                cellule ci-dessus (cf. sa RÈGLE). */}
                            <View
                              style={[
                                styles.monthNumCercle,
                                estAujourdhui && {
                                  borderWidth: 2,
                                  borderColor: "#1D9E75",
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.monthNum,
                                  {
                                    color: estMoisActuel
                                      ? couleurTexteGrillePrincipal
                                      : couleurTexteGrilleAttenue,
                                  },
                                ]}
                              >
                                {jourDate.getDate()}
                              </Text>
                            </View>
                            {evsVisibles.map((ev) => {
                              // RÈGLE : "jours fériés en gris discret"
                              // (demande du 2026-09-06) — remplace la
                              // couleur propre du jour férié (souvent vive),
                              // jamais pour un événement financier/
                              // récurrent/partagé.
                              const ferie = estJourFerie(ev);
                              const couleurAffichee = ferie
                                ? C.texteMuted
                                : ev.couleur;
                              return (
                                <View
                                  key={ev.id}
                                  style={[
                                    styles.monthEventLine,
                                    {
                                      backgroundColor: ferie
                                        ? C.separateur
                                        : couleurAffichee + "18",
                                    },
                                  ]}
                                >
                                  {renderBadgeProprietaireMini(ev)}
                                  <Text
                                    style={[
                                      styles.monthEventTexte,
                                      { color: couleurAffichee },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {ev.nom}
                                  </Text>
                                </View>
                              );
                            })}
                            {nbSupplementaires > 0 && (
                              <Text
                                style={[
                                  styles.monthEventPlus,
                                  { color: C.texteMuted },
                                ]}
                              >
                                +{nbSupplementaires}
                              </Text>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ),
                )}
              </View>
              {estBureauWeb && (
                <InfobulleSombre
                  visible={!!lignesSurvolJourMois}
                  lignes={lignesSurvolJourMois ?? undefined}
                  largeur={200}
                  fleche="bas"
                  position={
                    survolJourMois && lignesSurvolJourMois
                      ? {
                          left: bornerGauche(
                            survolJourMois.rect.left + survolJourMois.rect.width / 2 - 100,
                            200,
                          ),
                          bottom:
                            (typeof window !== "undefined" ? window.innerHeight : 800) -
                            survolJourMois.rect.top +
                            8,
                        }
                      : null
                  }
                />
              )}
            </ScrollView>
          )}
      </View>
      </ConteneurLargeurBureau>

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
        visible={modalCreationVisible}
        animationType={reduireAnimations ? "none" : "slide"}
        transparent
        onRequestClose={() => setModalCreationVisible(false)}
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
            onPress={fermerModalCreationAvecSauvegarde}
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
              <>
                  <View style={styles.modalHeader}>
                    <Text style={[styles.modalTitre, { color: C.texte }]}>
                      {evenementEnEditionId !== null
                        ? "Modifier l'événement"
                        : "Nouvel événement"}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setModalCreationVisible(false)}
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
                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                      Nom de l&apos;événement
                    </Text>
                    <TextInput
                      style={[
                        styles.input,
                        { backgroundColor: C.fondSecondaire, color: C.texte },
                      ]}
                      placeholder="Ex : Anniversaire de Camille"
                      placeholderTextColor={C.texteMuted}
                      value={nomEvent}
                      onChangeText={setNomEvent}
                      returnKeyType="done"
                      autoFocus
                    />

                    {!multiJoursEvent ? (
                      <>
                        <Text
                          style={[styles.modalLabel, { color: C.texteMuted }]}
                        >
                          Date
                        </Text>
                        <TouchableOpacity
                          style={[
                            styles.dateChamp,
                            { backgroundColor: C.fondSecondaire },
                          ]}
                          onPress={() =>
                            setCalendrierOuvert(
                              calendrierOuvert === "debut" ? "aucun" : "debut",
                            )
                          }
                          activeOpacity={0.7}
                        >
                          <Text style={[styles.dateChampTexte, { color: C.texte }]}>
                            {formaterDateCourte(dateEvent)}
                          </Text>
                          <Ionicons
                            name="calendar-outline"
                            size={18}
                            color={C.texteMuted}
                          />
                        </TouchableOpacity>
                        {calendrierOuvert === "debut" && (
                          <View
                            style={[
                              styles.calendarWrap,
                              { borderColor: C.separateur },
                            ]}
                          >
                            <Calendar
                              current={dateVersISO(dateEvent)}
                              onDayPress={(day) => {
                                setDateEvent(parseDateFixeLocale(day.dateString));
                                setCalendrierOuvert("aucun");
                              }}
                              markedDates={{
                                [dateVersISO(dateEvent)]: {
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
                        )}
                        <TouchableOpacity
                          onPress={() => {
                            setMultiJoursEvent(true);
                            setDateFinEvent(dateEvent);
                            setJourneeEntiereEvent(true);
                            setCalendrierOuvert("aucun");
                          }}
                          activeOpacity={0.6}
                        >
                          <Text style={[styles.lienDiscret, { color: C.purple }]}>
                            Sur plusieurs jours
                          </Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      <>
                        <View style={styles.dateDuAuRow}>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.modalLabel,
                                { color: C.texteMuted },
                              ]}
                            >
                              Du
                            </Text>
                            <TouchableOpacity
                              style={[
                                styles.dateChamp,
                                { backgroundColor: C.fondSecondaire },
                              ]}
                              onPress={() =>
                                setCalendrierOuvert(
                                  calendrierOuvert === "debut"
                                    ? "aucun"
                                    : "debut",
                                )
                              }
                              activeOpacity={0.7}
                            >
                              <Text
                                style={[
                                  styles.dateChampTexte,
                                  { color: C.texte },
                                ]}
                                numberOfLines={1}
                              >
                                {formaterDateCourte(dateEvent)}
                              </Text>
                            </TouchableOpacity>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.modalLabel,
                                { color: C.texteMuted },
                              ]}
                            >
                              Au
                            </Text>
                            <TouchableOpacity
                              style={[
                                styles.dateChamp,
                                { backgroundColor: C.fondSecondaire },
                              ]}
                              onPress={() =>
                                setCalendrierOuvert(
                                  calendrierOuvert === "fin" ? "aucun" : "fin",
                                )
                              }
                              activeOpacity={0.7}
                            >
                              <Text
                                style={[
                                  styles.dateChampTexte,
                                  { color: C.texte },
                                ]}
                                numberOfLines={1}
                              >
                                {formaterDateCourte(dateFinEvent)}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                        {calendrierOuvert === "debut" && (
                          <View
                            style={[
                              styles.calendarWrap,
                              { borderColor: C.separateur },
                            ]}
                          >
                            <Calendar
                              current={dateVersISO(dateEvent)}
                              onDayPress={(day) => {
                                const d = parseDateFixeLocale(day.dateString);
                                setDateEvent(d);
                                if (dateFinEvent < d) setDateFinEvent(d);
                                setCalendrierOuvert("aucun");
                              }}
                              markedDates={{
                                [dateVersISO(dateEvent)]: {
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
                        )}
                        {calendrierOuvert === "fin" && (
                          <View
                            style={[
                              styles.calendarWrap,
                              { borderColor: C.separateur },
                            ]}
                          >
                            <Calendar
                              current={dateVersISO(dateFinEvent)}
                              minDate={dateVersISO(dateEvent)}
                              onDayPress={(day) => {
                                const d = parseDateFixeLocale(day.dateString);
                                if (d < dateEvent) return;
                                setDateFinEvent(d);
                                setCalendrierOuvert("aucun");
                              }}
                              markedDates={{
                                [dateVersISO(dateFinEvent)]: {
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
                        )}
                        <TouchableOpacity
                          onPress={() => {
                            setMultiJoursEvent(false);
                            setCalendrierOuvert("aucun");
                          }}
                          activeOpacity={0.6}
                        >
                          <Text style={[styles.lienDiscret, { color: C.purple }]}>
                            Revenir à un seul jour
                          </Text>
                        </TouchableOpacity>
                      </>
                    )}

                    {!multiJoursEvent && (
                      <>
                        <View style={styles.switchRow}>
                          <View>
                            <Text
                              style={[styles.switchLabel, { color: C.texte }]}
                            >
                              Toute la journée
                            </Text>
                            <Text
                              style={[
                                styles.switchSub,
                                { color: C.texteMuted },
                              ]}
                            >
                              Sans horaire précis
                            </Text>
                          </View>
                          <Switch
                            value={journeeEntiereEvent}
                            onValueChange={setJourneeEntiereEvent}
                            {...couleursInterrupteur(C)}
                          />
                        </View>

                        {!journeeEntiereEvent && (
                          <>
                            <Text
                              style={[
                                styles.modalLabel,
                                { color: C.texteMuted },
                              ]}
                            >
                              Heure
                            </Text>
                            <TextInput
                              style={[
                                styles.input,
                                {
                                  backgroundColor: C.fondSecondaire,
                                  color: C.texte,
                                },
                              ]}
                              placeholder="Ex : 14h30"
                              placeholderTextColor={C.texteMuted}
                              value={heureEvent}
                              onChangeText={setHeureEvent}
                              returnKeyType="done"
                            />

                            <Text
                              style={[
                                styles.modalLabel,
                                { color: C.texteMuted },
                              ]}
                            >
                              Durée (en heures entières)
                            </Text>
                            <TextInput
                              style={[
                                styles.input,
                                {
                                  backgroundColor: C.fondSecondaire,
                                  color: C.texte,
                                },
                              ]}
                              keyboardType="number-pad"
                              value={dureeEvent}
                              onChangeText={setDureeEvent}
                              // Arrondi visible à l'heure entière (cf.
                              // dureeHeuresEntiere) : "1.5" devient "2".
                              onBlur={() =>
                                setDureeEvent(String(dureeHeuresEntiere(dureeEvent)))
                              }
                              returnKeyType="done"
                              inputAccessoryViewID={ACCESSORY_ID}
                            />
                          </>
                        )}
                      </>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Ajouter une entrée ou dépense
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Sera ajouté à ton budget
                        </Text>
                      </View>
                      <Switch
                        value={estFinancierEvent}
                        onValueChange={setEstFinancierEvent}
                        {...couleursInterrupteur(C)}
                      />
                    </View>

                    {estFinancierEvent && (
                      <>
                        <View style={styles.segmentRow}>
                          <TouchableOpacity
                            style={[
                              styles.segmentBtn,
                              { backgroundColor: C.fondSecondaire },
                              typeFinancierEvent === "depense" && {
                                backgroundColor: C.purple,
                              },
                            ]}
                            onPress={() => {
                              setTypeFinancierEvent("depense");
                              setCategorieEvent("");
                              setCreationCategorieOuverte(false);
                              setNomNouvelleCategorie("");
                            }}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.segmentBtnTexte,
                                { color: C.texteMuted },
                                typeFinancierEvent === "depense" && {
                                  color: "#FFFFFF",
                                },
                              ]}
                            >
                              En moins
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[
                              styles.segmentBtn,
                              { backgroundColor: C.fondSecondaire },
                              typeFinancierEvent === "entree" && {
                                backgroundColor: C.vert,
                              },
                            ]}
                            onPress={() => {
                              setTypeFinancierEvent("entree");
                              setCategorieEvent("");
                              setCreationCategorieOuverte(false);
                              setNomNouvelleCategorie("");
                            }}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.segmentBtnTexte,
                                { color: C.texteMuted },
                                typeFinancierEvent === "entree" && {
                                  color: "#FFFFFF",
                                },
                              ]}
                            >
                              En plus
                            </Text>
                          </TouchableOpacity>
                        </View>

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
                            placeholder="Ex : 30"
                            placeholderTextColor={C.texteMuted}
                            keyboardType="decimal-pad"
                            value={montantEvent}
                            onChangeText={(text) => setMontantEvent(sanitizeMontantInput(text))}
                            returnKeyType="done"
                            inputAccessoryViewID={ACCESSORY_ID}
                          />
                          <Text style={[styles.modalEuro, { color: C.texteMuted }]}>
                            €
                          </Text>
                        </View>

                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          {typeFinancierEvent === "entree"
                            ? "Lier à une catégorie d'entrée d'argent"
                            : "Lier à une catégorie"}
                        </Text>
                        {/* RÈGLE À NE JAMAIS CASSER — CATÉGORIE SUPPRIMÉE (bug
                            corrigé le 2026-09-18) : `!env.supprimeeLe` — une
                            catégorie supprimée ne doit plus jamais apparaître
                            dans un picker de création (cf. RÈGLE dans
                            utils/budget.ts:estCategorieActiveCeMois), or ce
                            picker filtrait uniquement par type, sans jamais
                            vérifier supprimeeLe. */}
                        <View style={styles.categorieGrid}>
                          {objStore.enveloppes
                            .filter((env) =>
                              !env.supprimeeLe &&
                              (typeFinancierEvent === "entree"
                                ? env.type === "Entrée"
                                : env.type !== "Entrée"),
                            )
                            .map((env) => (
                            <TouchableOpacity
                              key={env.id}
                              style={[
                                styles.categorieChip,
                                { backgroundColor: C.fondSecondaire },
                                categorieEvent === env.nom && {
                                  backgroundColor: env.couleur,
                                },
                              ]}
                              onPress={() => setCategorieEvent(env.nom)}
                              activeOpacity={0.7}
                            >
                              <Text
                                style={[
                                  styles.categorieChipTexte,
                                  { color: C.texteMuted },
                                  categorieEvent === env.nom && {
                                    color: "#FFFFFF",
                                  },
                                ]}
                              >
                                {env.nom}
                              </Text>
                            </TouchableOpacity>
                          ))}
                          {!creationCategorieOuverte && (
                            <TouchableOpacity
                              style={[
                                styles.categorieChip,
                                styles.categorieChipNouvelle,
                                { borderColor: C.purple },
                              ]}
                              onPress={() => setCreationCategorieOuverte(true)}
                              activeOpacity={0.7}
                            >
                              <Ionicons name="add" size={14} color={C.purple} />
                              <Text
                                style={[
                                  styles.categorieChipTexte,
                                  { color: C.purple },
                                ]}
                              >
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
                                    nomNouvelleCategorie.trim() &&
                                    !creationCategorieEnCours
                                      ? 1
                                      : 0.5,
                                },
                              ]}
                              onPress={creerNouvelleCategorieInline}
                              activeOpacity={0.7}
                              disabled={
                                !nomNouvelleCategorie.trim() ||
                                creationCategorieEnCours
                              }
                              accessibilityRole="button"
                              accessibilityLabel="Valider la nouvelle catégorie"
                            >
                              {creationCategorieEnCours ? (
                                <ActivityIndicator color="#FFFFFF" size="small" />
                              ) : (
                                <Ionicons
                                  name="checkmark"
                                  size={20}
                                  color="#FFFFFF"
                                />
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

                        {categorieEvent !== "" && (
                          <Text
                            style={[styles.modalAide, { color: C.texteMuted }]}
                          >
                            {typeFinancierEvent === "entree"
                              ? `Le montant sera ajouté à ton entrée d'argent "${categorieEvent}".`
                              : `Le montant sera ajouté à ta dépense "${categorieEvent}".`}
                          </Text>
                        )}
                      </>
                    )}

                    <View style={styles.switchRow}>
                      <View>
                        <Text style={[styles.switchLabel, { color: C.texte }]}>
                          Répéter cet événement
                        </Text>
                        <Text style={[styles.switchSub, { color: C.texteMuted }]}>
                          Se reproduit automatiquement
                        </Text>
                      </View>
                      <Switch
                        value={recurrentEvent}
                        onValueChange={setRecurrentEvent}
                        {...couleursInterrupteur(C)}
                      />
                    </View>

                    {recurrentEvent && (
                      <View style={styles.categorieGrid}>
                        {(
                          [
                            { valeur: "jour", label: "Tous les jours" },
                            { valeur: "semaine", label: "Toutes les semaines" },
                            { valeur: "mois", label: "Tous les mois" },
                            { valeur: "an", label: "Tous les ans" },
                          ] as { valeur: FrequenceEvenement; label: string }[]
                        ).map((f) => (
                          <TouchableOpacity
                            key={f.valeur}
                            style={[
                              styles.categorieChip,
                              { backgroundColor: C.fondSecondaire },
                              frequenceEvent === f.valeur && {
                                backgroundColor: C.purple,
                              },
                            ]}
                            onPress={() => setFrequenceEvent(f.valeur)}
                            activeOpacity={0.7}
                          >
                            <Text
                              style={[
                                styles.categorieChipTexte,
                                { color: C.texteMuted },
                                frequenceEvent === f.valeur &&
                                  styles.categorieChipTexteActif,
                              ]}
                            >
                              {f.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {!recurrentEvent && (
                      <>
                        <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                          Notifications
                        </Text>
                        <View style={styles.switchRow}>
                          <View>
                            <Text style={[styles.switchLabel, { color: C.texte }]}>
                              Activer les notifications pour cet événement
                            </Text>
                            {/* RÈGLE À NE JAMAIS CASSER : ce texte doit rester
                                synchronisé avec les règles réelles de
                                app/notifications.ts (programmerNotificationsEvenement)
                                — c'est une promesse faite à l'utilisateur sur ce
                                qu'il va recevoir, pas juste une décoration. */}
                            <Text
                              style={[styles.switchSub, { color: C.texteMuted }]}
                            >
                              {journeeEntiereEvent || multiJoursEvent
                                ? "Tu seras notifié la veille à 20h et le jour même à 9h"
                                : "Tu seras notifié 15 min avant et au moment du début"}
                            </Text>
                          </View>
                          <Switch
                            value={notifierEvent}
                            onValueChange={setNotifierEvent}
                            {...couleursInterrupteur(C)}
                          />
                        </View>
                      </>
                    )}

                    {estDansUnEspace && (
                      <View style={styles.switchRow}>
                        <View>
                          <Text style={[styles.switchLabel, { color: C.texte }]}>
                            Événement commun
                          </Text>
                          {/* RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17
                              (bug P031) : sur un événement du PARTENAIRE,
                              modifierEvenementPartenaire (utils/espacePartage.ts)
                              n'envoie jamais visibilite à Supabase — la RLS
                              rejetterait de toute façon tout passage vers
                              'personnel' (WITH CHECK exige 'commun'), donc ce
                              switch restait interactif mais son changement
                              n'était jamais persisté (no-op silencieux,
                              aucune explication à l'utilisateur). Désactivé
                              + texte explicite sur un événement du
                              partenaire plutôt qu'un silence trompeur. */}
                          <Text
                            style={[styles.switchSub, { color: C.texteMuted }]}
                          >
                            {evenementEnEditionEstPartenaire
                              ? `Seul·e ${membrePartenaire?.prenom || "ton/ta partenaire"} peut rendre cet événement personnel`
                              : visibiliteEvent === "commun"
                                ? `Visible par ${membrePartenaire?.prenom || "ton/ta partenaire"}`
                                : "Visible par toi seulement"}
                          </Text>
                        </View>
                        <Switch
                          value={visibiliteEvent === "commun"}
                          onValueChange={(val) =>
                            setVisibiliteEvent(val ? "commun" : "personnel")
                          }
                          disabled={evenementEnEditionEstPartenaire}
                          {...couleursInterrupteur(C)}
                        />
                      </View>
                    )}

                    <Text style={[styles.modalLabel, { color: C.texteMuted }]}>
                      Couleur
                    </Text>
                    <ColorPicker
                      value={couleurEvent}
                      onChange={setCouleurEvent}
                      borderColor={C.texte}
                    />

                    <BoutonPrincipal
                      style={[
                        styles.btnSuivant,
                        {
                          backgroundColor: C.purple,
                          opacity: creationEvenementEnCours ? 0.6 : 1,
                        },
                      ]}
                      onPress={validerInfos}
                      activeOpacity={0.7}
                      disabled={creationEvenementEnCours}
                    >
                      {creationEvenementEnCours ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text style={styles.btnSuivantTexte}>
                          {evenementEnEditionId !== null
                            ? "Enregistrer les modifications"
                            : "Créer l'événement"}
                        </Text>
                      )}
                    </BoutonPrincipal>
                    {evenementEnEditionId !== null && (
                      <TouchableOpacity
                        style={[
                          styles.btnDupliquer,
                          { backgroundColor: C.fondSecondaire },
                        ]}
                        onPress={dupliquerEvenement}
                        activeOpacity={0.7}
                      >
                        <Ionicons
                          name="copy-outline"
                          size={16}
                          color={C.texte}
                        />
                        <Text style={[styles.btnDupliquerTexte, { color: C.texte }]}>
                          Dupliquer
                        </Text>
                      </TouchableOpacity>
                    )}
                    {evenementEnEditionId !== null && (
                      <TouchableOpacity
                        style={styles.btnSupprimerTexte}
                        onPress={supprimerEvenementEnEdition}
                        activeOpacity={0.7}
                      >
                        <Text style={styles.btnSupprimerTexteLabel}>
                          Supprimer l'événement
                        </Text>
                      </TouchableOpacity>
                    )}
                  </ScrollView>
                </>

            </TouchableOpacity>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </Modal>

      <TutorielOverlay
        actif={!tutorielPlanningVu}
        etapes={ETAPES_PLANNING_ACTIVES}
        positions={posCiblesTutoriel}
        onTerminer={() => {
          marquerTutorielVu("planning");
          router.push("/(tabs)/analytics");
        }}
        // Croix = "non merci" : tous les tutoriels marqués vus (cf. RÈGLE
        // sur toutMarquerVu, TutorielContext.tsx).
        onFermer={toutMarquerTutorielsVus}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  // Bureau web uniquement : marges plus larges, pas de barre de statut à
  // dégager (marginTop 60 mobile).
  containerBureau: { paddingHorizontal: 32 },
  // Bureau web (2026-11-28) : header, sélecteur Jour/Semaine/Mois et ligne
  // de date compactés pour laisser plus de hauteur à la grille (timeline,
  // flex: 1, prend tout le reste).
  // Bureau web (2026-11-28, direction "web") : en-tête compact (≤ 56px),
  // séparé du contenu par une bordure (couleur posée au site d'appel).
  // Dans la barre unique bureau (barreBureau) : plus de marges ni de
  // bordure propres, titre et "+" côte à côte.
  headerBureau: {
    marginTop: 0,
    marginBottom: 0,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
  },
  barreBureau: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    height: 48,
    marginTop: 8,
    marginBottom: 10,
    borderBottomWidth: 1,
  },
  // Bureau web : titre d'en-tête 16px / 600 (tailles exactes).
  titreBureau: { fontSize: 16, fontWeight: "600", letterSpacing: 0 },
  sousTitreBureau: { fontSize: 12.5, marginTop: 0 },
  btnPlusBureau: { width: 30, height: 30, borderRadius: 15 },
  tabsRowBureau: { padding: 3, marginBottom: 0, borderRadius: 10 },
  tabBtnBureau: { paddingVertical: 5, borderRadius: 8 },
  dayHeaderBureau: { marginBottom: 0, flex: 1, minWidth: 0 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 60,
    marginBottom: 16,
  },
  titre: {
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: 1,
  },
  btnPlus: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  btnPlusTexte: {
    fontSize: 24,
    color: "#FFFFFF",
    fontWeight: "300",
    lineHeight: 28,
  },
  tabsRow: {
    flexDirection: "row",
    borderRadius: 14,
    padding: 4,
    marginBottom: 14,
    gap: 4,
  },
  // Bureau web uniquement (cf. site d'appel, cible tutoriel "vue").
  selecteurVueBureau: { width: 260, alignSelf: "center" },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: "center",
  },
  tabBtnActif: {},
  tabTexte: { fontSize: 13, fontWeight: "600" },
  dayHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  dayTitle: { fontSize: 16, fontWeight: "600" },
  dayNav: { flexDirection: "row", gap: 8 },
  navArrow: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  navArrowTexte: { fontSize: 18, fontWeight: "700" },
  alldayZone: {
    borderWidth: 0.5,
    borderBottomWidth: 0,
    borderRadius: 14,
    padding: 8,
    paddingBottom: 4,
  },
  alldayPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 10,
    padding: 8,
    marginBottom: 4,
  },
  alldayPin: { fontSize: 11 },
  alldayNom: { flex: 1, fontSize: 12, fontWeight: "600" },
  alldayMontant: { fontSize: 12, fontWeight: "700" },
  timeline: { flex: 1 },
  timelineInner: { flexDirection: "row" },
  weekTimelineInner: {
    borderWidth: 0.5,
    borderRadius: 14,
    overflow: "hidden",
  },
  heuresCol: { width: 32 },
  // Bureau web uniquement (lisibilité, cf. LARGEUR_COL_HEURES_BUREAU).
  heuresColBureau: { width: LARGEUR_COL_HEURES_BUREAU },
  heureTexteBureau: { fontSize: 12 },
  weekHeadNomBureau: { fontSize: 12 },
  weekAlldayTexteBureau: { fontSize: 11 },
  weekEventBlockTexteBureau: { fontSize: 12 },
  heureRow: {
    height: HAUTEUR_HEURE,
    justifyContent: "flex-start",
    paddingTop: 4,
    borderBottomWidth: 0.5,
  },
  heureTexte: {
    fontSize: 10,
    textAlign: "right",
    paddingRight: 4,
  },
  eventsCol: { flex: 1, position: "relative" },
  // RÈGLE : séparateurs horizontaux entre chaque heure réintroduits le
  // 2026-09-12 (demande explicite) — la Timeline premium du 2026-09-06 les
  // avait retirés au profit de timelineSpine seule (ligne verticale
  // continue) ; Semaine avait cependant gardé les siens (ligneFondSemaine,
  // borderTopWidth), rendant Jour incohérent avec Semaine entre-temps. Reste
  // par ailleurs un TouchableOpacity, cible de tap (ouvrirCreationRapide, cf.
  // site d'appel) — la couleur de bordure est posée inline
  // (couleurGrillePlanning depuis le 2026-09-12, cf. RÈGLE à sa définition),
  // jamais ici (cf. convention du fichier, couleurs jamais statiques).
  ligneFond: { height: HAUTEUR_HEURE, borderBottomWidth: 0.5 },
  // Ligne verticale fine et continue, à gauche de la colonne d'événements
  // ("Heures affichées à gauche de la ligne, événements accrochés à droite",
  // cf. demande) — hauteur posée par le site d'appel (HEURES.length *
  // HAUTEUR_HEURE), jamais top:0/bottom:0 (eventsCol n'a pas de hauteur
  // propre déclarée pour servir de référence).
  timelineSpine: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 1.5,
  },
  eventCard: {
    position: "absolute",
    borderRadius: 8,
    padding: 6,
    justifyContent: "center",
  },
  eventTopRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  eventTitre: { fontSize: 11, fontWeight: "600", flex: 1 },
  badgeFinancier: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: 6 },
  badgeFinancierTexte: { fontSize: 9, fontWeight: "700", color: "#FFFFFF" },
  eventHeure: { fontSize: 9 },
  ligneActuelle: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 1.5,
    backgroundColor: "#E24B4A",
    zIndex: 5,
  },
  ligneActuellePoint: {
    position: "absolute",
    left: -4,
    top: -3.5,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#E24B4A",
  },
  weekHeadRow: { flexDirection: "row", marginBottom: 4 },
  weekHeadCol: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
    borderRadius: 10,
  },
  weekHeadNom: { fontSize: 9 },
  weekHeadNum: {
    fontSize: 13,
    fontWeight: "600",
    marginTop: 2,
  },
  weekHeadNumAujourdhui: {
    width: 22,
    height: 22,
    borderRadius: 11,
    textAlign: "center",
    lineHeight: 22,
    overflow: "hidden",
  },
  weekDayTimelineCol: {
    flex: 1,
    position: "relative",
    borderLeftWidth: 0.5,
  },
  weekAlldayRow: {
    flexDirection: "row",
    borderTopWidth: 0.5,
    borderBottomWidth: 0.5,
    paddingVertical: 4,
    marginBottom: 6,
  },
  weekAlldayCol: { flex: 1, paddingHorizontal: 2, gap: 2 },
  weekAlldayPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 4,
    paddingHorizontal: 3,
    paddingVertical: 2,
    marginBottom: 2,
  },
  weekAlldayTexte: { fontSize: 8, fontWeight: "700" },
  ligneFondSemaine: {
    height: HAUTEUR_HEURE,
    borderTopWidth: 0.5,
  },
  weekEventBlock: {
    position: "absolute",
    borderRadius: 6,
    padding: 3,
    justifyContent: "center",
  },
  weekEventBlockTexte: { fontSize: 9, fontWeight: "600" },
  monthDayHeadRow: {
    flexDirection: "row",
    marginBottom: 6,
    paddingVertical: 4,
  },
  monthDayHead: { flex: 1, textAlign: "center", fontSize: 11, fontWeight: "700" },
  monthGrid: {
    flex: 1,
    borderWidth: 0.5,
    borderRadius: 14,
    overflow: "hidden",
  },
  monthRow: { flex: 1, flexDirection: "row" },
  // RÈGLE : plus de bordure verticale entre les jours (demande du
  // 2026-09-12, "même style que Semaine") — seule une ligne horizontale
  // sous chaque semaine, même principe que les séparateurs d'heures de
  // Jour/Semaine (borderBottomWidth seul, jamais un borderWidth sur les 4
  // côtés) ; la délimitation extérieure de la grille reste assurée par
  // monthGrid (bordure entière, inchangée).
  monthCell: {
    flex: 1,
    borderBottomWidth: 0.5,
    padding: 5,
  },
  // fontSize/fontWeight relevés le 2026-09-12 (13→16, 600→700) — "mettre en
  // valeur les chiffres de chaque jour, plus grands, plus lisibles".
  monthNum: { fontSize: 16, fontWeight: "700" },
  // RÈGLE : plus de style monthNumHorsMois (2026-09-12) — l'opacité fixe sur
  // C.texteMuted ne donnait pas un vrai "blanc/noir atténué" en mode sombre
  // ; remplacé par couleurTexteGrilleAttenue appliqué directement comme
  // couleur de texte (cf. site d'appel), jamais un opacity RN superposé à
  // une autre couleur.
  // Cercle autour du numéro du jour (vue Mois, demande du 2026-09-06) —
  // bordure teal posée inline uniquement pour "aujourd'hui" (cf. site
  // d'appel), transparent sinon : garde la même taille de cellule qu'un
  // jour normal. Agrandi le 2026-09-12 (24→28) pour accompagner monthNum.
  monthNumCercle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  monthEventLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 6,
    paddingHorizontal: 3,
    paddingVertical: 1,
    marginTop: 3,
  },
  monthEventTexte: { fontSize: 10, fontWeight: "600" },
  monthEventPlus: { fontSize: 9, fontWeight: "600", marginTop: 2 },
  accessoryBar: {
    padding: 10,
    alignItems: "flex-end",
    borderTopWidth: 0.5,
  },
  accessoryTexte: { fontSize: 17, fontWeight: "700" },
  modalOverlay: { flex: 1, justifyContent: "flex-end" },
  modalOverlayTouch: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.3)",
    justifyContent: "flex-end",
  },
  // RÈGLE — iPad : cf. même pattern dans app/(tabs)/analytics.tsx.
  modalOverlayTouchTablette: {
    alignItems: "center",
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
  modalTitre: { fontSize: 21, fontWeight: "700", flex: 1 },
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
  dateChamp: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 13,
    padding: 16,
    marginBottom: 8,
  },
  dateChampTexte: { fontSize: 15, fontWeight: "600" },
  dateDuAuRow: { flexDirection: "row", gap: 10 },
  calendarWrap: {
    borderRadius: 13,
    borderWidth: 0.5,
    overflow: "hidden",
    marginBottom: 12,
  },
  lienDiscret: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 14,
    marginTop: 2,
  },
  input: {
    borderRadius: 13,
    padding: 16,
    fontSize: 17,
    marginBottom: 12,
  },
  btnSuivant: {
    borderRadius: 16,
    padding: 17,
    alignItems: "center",
    marginTop: 10,
  },
  btnSuivantTexte: { fontSize: 17, color: "#FFFFFF", fontWeight: "700" },
  btnAnnuler: {
    padding: 15,
    alignItems: "center",
    marginTop: 4,
    marginBottom: 6,
  },
  btnAnnulerTexte: { fontSize: 15, fontWeight: "600" },
  btnDupliquer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    padding: 14,
    marginTop: 10,
  },
  btnDupliquerTexte: { fontSize: 15, fontWeight: "600" },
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
  questionFinanciere: {
    fontSize: 16,
    fontWeight: "600",
    marginBottom: 16,
    textAlign: "center",
  },
  choixCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
  },
  choixEmoji: { fontSize: 26 },
  choixTitre: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 2,
  },
  choixSousTitre: { fontSize: 12 },
  categorieGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 6,
  },
  categorieChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
  },
  categorieChipTexte: { fontSize: 13, fontWeight: "600" },
  categorieChipTexteActif: { color: "#FFFFFF" },
  categorieChipNouvelle: {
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
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    marginTop: 6,
  },
  switchLabel: { fontSize: 15, fontWeight: "600" },
  switchSub: { fontSize: 12, marginTop: 2 },
  segmentRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 16,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: "center",
  },
  segmentBtnTexte: { fontSize: 14, fontWeight: "600" },
  suggestionFusionCarte: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderRadius: 13,
    padding: 14,
    marginBottom: 12,
    borderWidth: 0.5,
  },
  suggestionFusionTexte: { flex: 1 },
  suggestionFusionLabel: { fontSize: 13, lineHeight: 19 },
  suggestionFusionBoutons: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  suggestionFusionBouton: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  suggestionFusionBoutonTexte: { fontSize: 13, fontWeight: "600" },
  badgeProprietaire: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeProprietaireTexte: {
    fontSize: 8,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  // RÈGLE : variante minuscule (simple pastille, sans initiale) pour les
  // contextes trop denses pour le badge complet (14px) — semaine/mois, où le
  // texte de l'événement lui-même descend déjà à 8-10px. Cf. RÈGLE sur
  // renderBadgeProprietaireMini.
  badgeProprietaireMini: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  // RÈGLE : overlays en coin (vue jour/semaine, demande du 2026-09-06) —
  // jamais inline dans la ligne de texte, cf. RÈGLE aux 2 sites d'appel
  // (eventCard/weekEventBlock) : restaure la largeur de texte d'origine.
  badgeProprietaireCoin: { position: "absolute", top: 3, right: 3, zIndex: 1 },
  badgeProprietaireMiniCoin: {
    position: "absolute",
    top: 3,
    right: 3,
    zIndex: 1,
  },
  // Bandeau "événement commun ajouté par le partenaire" (demande du
  // 2026-09-06) — même gabarit que app/RecurrenceSuggestionBanner.tsx
  // (carte arrondie, bordée, position absolue sous le header).
  banniereNotifEvenement: {
    position: "absolute",
    top: 60,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: 0.5,
    padding: 14,
    zIndex: 999,
  },
  banniereNotifEvenementTexte: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 18,
  },
  // Bouton "+" flottant, vue Jour Timeline (demande du 2026-09-06).
  fabPlanning: {
    position: "absolute",
    bottom: 24,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  fabPlanningTexte: {
    fontSize: 28,
    fontWeight: "300",
    color: "#FFFFFF",
    marginTop: -2,
  },
});
