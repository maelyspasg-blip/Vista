import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as Notifications from "expo-notifications";
import { Alert, AppState, Platform } from "react-native";
import {
  CategorieFusionnee,
  chargerDonneesPartenaire,
  chargerEvenementsPartenaire,
  chargerHistoriqueMoisPartenaire,
  DonneesPartenaire,
  epargneMoisPartenaire,
  EvenementPartenaire,
  fusionnerCategoriesParNom,
  getMembreEspace,
  ModeBalance,
  modifierModeBalanceEspace,
  SnapshotMoisPartenaire,
} from "../utils/espacePartage";
import { TYPE_NOTIF_JONCTION_ESPACE } from "./notifications";
import { useObjectifs } from "./store";

// RÈGLE À NE JAMAIS CASSER — RESTE DERRIÈRE estEspacePartageActif : ce
// Provider n'est monté dans app/_layout.tsx que si
// utils/premium.ts:estEspacePartageActif(isAdmin) est vrai (ESPACE_PARTAGE_ACTIF
// pour tout le monde, ou compte admin même en bêta) — pour tout autre
// compte, ce contexte n'existe pas du tout dans l'arbre, aucun écran ne
// peut donc en dépendre par accident. Un écran qui utilise useEspacePartage()
// hors de ce Provider retombe silencieusement sur les valeurs par défaut
// ci-dessous (estDansUnEspace: false) plutôt que de planter — jamais de
// throw, cf. RÈGLE générale du projet (CLAUDE.md).

export type VueEspacePartage = "personnel" | "partage";

export type MembrePartenaire = {
  id: string;
  prenom: string | null;
};

type EspacePartageContextType = {
  estDansUnEspace: boolean;
  espaceId: string | null;
  membrePartenaire: MembrePartenaire | null;
  vueActive: VueEspacePartage;
  setVueActive: (vue: VueEspacePartage) => void;
  // RÈGLE : recharge impérative de estDansUnEspace/espaceId/membrePartenaire
  // depuis Supabase — nécessaire car le Provider ne les charge qu'au
  // montage/changement de userId (cf. useEffect plus bas) ; un événement
  // qui change l'appartenance à un espace APRÈS le montage (rejoindre/
  // quitter depuis profil.tsx, ou l'app qui revient au premier plan après
  // que le partenaire a rejoint pendant qu'elle était en arrière-plan) ne
  // déclenche jamais cet effet tout seul. À appeler explicitement après ce
  // type d'action plutôt que d'attendre un remount.
  rafraichirEspace: () => Promise<void>;
  // RÈGLE À NE JAMAIS CASSER — CHARGÉES UNE SEULE FOIS, ICI, JAMAIS PAR
  // ÉCRAN : vueActive est désormais un switcher global (cf. correction qui
  // a retiré le doublon de Budget) — les données du partenaire doivent donc
  // suivre la même logique : un seul chargement partagé par tout l'arbre
  // (Aperçu, Stats, futur Planning) plutôt qu'un fetch dupliqué par écran à
  // chaque changement d'onglet. `null` tant que non chargé/vue "personnel".
  donneesPartenaire: DonneesPartenaire | null;
  chargementPartenaire: boolean;
  // RÈGLE : chargés EN MÊME TEMPS que donneesPartenaire (même effet, même
  // chargementPartenaire) plutôt qu'un second cycle de chargement séparé —
  // cf. app/(tabs)/planning.tsx, seul consommateur actuel. Tableau vide hors
  // vue "partage"/hors espace actif, jamais `null`.
  evenementsPartenaire: EvenementPartenaire[];
  // RÈGLE : à appeler après une fusion/modification/suppression d'un
  // événement du partenaire (app/(tabs)/planning.tsx) — ces écritures
  // passent par utils/espacePartage.ts (modifierEvenementPartenaire/
  // supprimerEvenementPartenaire/fusionnerEvenements), jamais par le store
  // local, donc rien ne redéclenche l'effet de chargement ci-dessus tout
  // seul. Recharge uniquement les événements (pas les enveloppes), plus
  // léger qu'attendre un aller-retour complet de vueActive.
  rafraichirEvenementsPartenaire: () => Promise<void>;
  // RÈGLE : pendant du pull-to-refresh (Aperçu/Budget/Stats, cf. RÈGLE sur
  // rafraichirEvenementsPartenaire ci-dessus pour Planning) — recharge
  // donneesPartenaire/historiqueMoisPartenaire à l'identique de l'effet de
  // chargement plus bas, jamais un second pipeline de fetch. No-op silencieux
  // hors vue "partage"/hors espace actif (mêmes gardes que cet effet).
  rafraichirDonneesPartenaire: () => Promise<void>;
  // RÈGLE À NE JAMAIS CASSER — SOURCE UNIQUE DE LA FUSION PAR NOM, CALCULÉE
  // ICI ET NULLE PART AILLEURS : cf. RÈGLE détaillée sur
  // fusionnerCategoriesParNom (utils/espacePartage.ts). Mémoïsée, recalculée
  // uniquement quand ses entrées changent — jamais recalculée localement par
  // un écran consommateur (Aperçu, Budget...). Tableau vide hors vue
  // "partage"/hors espace actif, jamais `null` (simplifie les consommateurs :
  // toujours un tableau à mapper).
  categoriesFusionnees: CategorieFusionnee[];
  // RÈGLE À NE JAMAIS CASSER — SOURCE UNIQUE, CALCULÉES ICI ET NULLE PART
  // AILLEURS : couleur personnelle de chaque compte dans l'espace partagé
  // (palette choisie dans app/profil.tsx, persistée sur
  // profils.couleur_espace_partage). Remplacent les anciennes couleurs fixes
  // #60a5fa (Moi) / #c084fc (Partenaire) partout où la vue partagée
  // distingue les deux comptes (Aperçu, Budget, Stats, Planning) — jamais
  // recalculées/re-fallback localement par un écran consommateur. Toujours
  // une couleur valide (jamais `null`) : repli sur le défaut de palette
  // (#1D9E75) si non chargée/non choisie, même hors espace.
  couleurMoi: string;
  couleurPartenaire: string;
  // RÈGLE : chargé EN MÊME TEMPS que donneesPartenaire/evenementsPartenaire
  // (même Promise.all, même chargementPartenaire) — cf. RÈGLE détaillée sur
  // chargerHistoriqueMoisPartenaire (utils/espacePartage.ts). Tableau vide
  // hors vue "partage"/hors espace actif, jamais `null`, même convention que
  // evenementsPartenaire/categoriesFusionnees.
  historiqueMoisPartenaire: SnapshotMoisPartenaire[];
  // RÈGLE À NE JAMAIS CASSER — ÉPARGNE DU MOIS EN COURS DU PARTENAIRE,
  // SOURCE UNIQUE (déplacé le 2026-09-12 depuis un state local à
  // app/(tabs)/analytics.tsx, qui en était l'unique consommateur à
  // l'origine — Aperçu en a maintenant besoin aussi pour "Argent
  // immobilisé" en vue partagée). historiqueMoisPartenaire ci-dessus
  // couvre déjà les mois ARCHIVÉS (snapshots_mois.epargne), mais le mois en
  // cours n'a par définition pas encore de snapshot — d'où ce champ séparé,
  // chargé via la RPC epargne_mois_partenaire (utils/espacePartage.ts::
  // epargneMoisPartenaire, profils n'exposant jamais epargne_mois en
  // lecture cross-compte directe). Chargé DANS LE MÊME Promise.all que
  // donneesPartenaire/evenementsPartenaire/historiqueMoisPartenaire (cf.
  // effet plus bas) — jamais un second cycle de chargement séparé, qui
  // laisserait cette valeur visiblement en retard sur les autres pendant un
  // instant. `null` tant que non chargé/hors vue "partage".
  epargneMoisPartenaireActuelle: number | null;
  // RÈGLE À NE JAMAIS CASSER : réglage DU COUPLE (posé sur espaces_partages),
  // jamais par compte — cf. RÈGLE détaillée sur ModeBalance (utils/
  // espacePartage.ts). "50_50" par défaut tant que non chargé/hors espace.
  modeBalance: ModeBalance;
  ratioPersonnalise: number;
  // RÈGLE : passe par la RPC modifier_mode_balance_espace (jamais un update
  // direct) — met à jour l'état local de façon optimiste après succès,
  // jamais avant (pour ne pas afficher un mode qui pourrait échouer à
  // s'enregistrer côté serveur).
  changerModeBalance: (mode: ModeBalance, ratio: number) => Promise<boolean>;
  // RÈGLE À NE JAMAIS CASSER — DISSOLUTION D'ESPACE PENDANT UNE SESSION
  // ACTIVE (décision produit du 2026-09-18) : passe à `true` UNIQUEMENT sur
  // la transition estDansUnEspace true → false détectée par rafraichirEspace
  // (jamais au premier chargement, où il n'y a simplement jamais eu
  // d'espace — cf. RÈGLE détaillée dans rafraichirEspace). Consommé par
  // EspaceDissousBanner.tsx pour afficher une notification in-app discrète,
  // puis acquitté (jamais remis à `false` automatiquement après un délai —
  // le composant qui l'affiche décide de son propre timing).
  espaceVientDEtreDissous: boolean;
  acquitterDissolutionEspace: () => void;
};

const EspacePartageContext = createContext<EspacePartageContextType>({
  estDansUnEspace: false,
  espaceId: null,
  membrePartenaire: null,
  vueActive: "personnel",
  setVueActive: () => {},
  rafraichirEspace: async () => {},
  donneesPartenaire: null,
  chargementPartenaire: false,
  evenementsPartenaire: [],
  rafraichirEvenementsPartenaire: async () => {},
  rafraichirDonneesPartenaire: async () => {},
  categoriesFusionnees: [],
  couleurMoi: "#1D9E75",
  couleurPartenaire: "#1D9E75",
  historiqueMoisPartenaire: [],
  epargneMoisPartenaireActuelle: null,
  modeBalance: "50_50",
  ratioPersonnalise: 0.5,
  changerModeBalance: async () => false,
  espaceVientDEtreDissous: false,
  acquitterDissolutionEspace: () => {},
});

function cleVueActive(userId: string): string {
  return `vista_vue_active_${userId}`;
}

export function EspacePartageProvider({
  userId,
  children,
}: {
  // RÈGLE : `null` tant que la session n'est pas résolue (même convention
  // que etat.userId dans app/store.ts) — le Provider attend un userId
  // réel avant d'aller chercher quoi que ce soit, jamais un appel
  // Supabase à l'aveugle.
  userId: string | null;
  children: React.ReactNode;
}) {
  const [estDansUnEspace, setEstDansUnEspace] = useState(false);
  const [espaceId, setEspaceId] = useState<string | null>(null);
  const [membrePartenaire, setMembrePartenaire] =
    useState<MembrePartenaire | null>(null);
  const [vueActive, setVueActiveState] = useState<VueEspacePartage>("personnel");
  const [donneesPartenaire, setDonneesPartenaire] =
    useState<DonneesPartenaire | null>(null);
  const [evenementsPartenaire, setEvenementsPartenaire] = useState<
    EvenementPartenaire[]
  >([]);
  const [historiqueMoisPartenaire, setHistoriqueMoisPartenaire] = useState<
    SnapshotMoisPartenaire[]
  >([]);
  const [epargneMoisPartenaireActuelle, setEpargneMoisPartenaireActuelle] =
    useState<number | null>(null);
  const [chargementPartenaire, setChargementPartenaire] = useState(false);
  const [modeBalance, setModeBalance] = useState<ModeBalance>("50_50");
  const [ratioPersonnalise, setRatioPersonnalise] = useState(0.5);
  // RÈGLE À NE JAMAIS CASSER — SENS DU RATIO PERSONNALISÉ (P080 revu en
  // P088, 2026-11-10) : le state `ratioPersonnalise` exposé aux écrans est
  // TOUJOURS "part attendue de MON partenaire".
  //   - Lecture : ratio_part_invite (absolu, part de l'invité, rempli par le
  //     trigger trg_maj_ratio_part_invite) converti selon mon rôle ; s'il est
  //     vide (personne n'a réglé le ratio depuis la migration, ou migration
  //     pas encore exécutée), ratio_personnalise brut, lu exactement comme
  //     avant P080.
  //   - Écriture : "part de mon partenaire", comme avant P080 et comme
  //     l'ancienne version de l'app — c'est le trigger qui en déduit la part
  //     de l'invité à partir de l'auteur (auth.uid()). Ne JAMAIS convertir
  //     ici : le trigger convertirait une seconde fois.
  const jeSuisProprietaireRef = useRef(true);
  const ratioVuParMoi = (etat: {
    ratioPersonnalise: number;
    ratioPartInvite: number | null;
  }) =>
    etat.ratioPartInvite === null
      ? etat.ratioPersonnalise
      : jeSuisProprietaireRef.current
        ? etat.ratioPartInvite
        : 1 - etat.ratioPartInvite;
  const [espaceVientDEtreDissous, setEspaceVientDEtreDissous] = useState(false);
  const acquitterDissolutionEspace = useCallback(() => {
    setEspaceVientDEtreDissous(false);
  }, []);
  // RÈGLE : ref plutôt qu'une dépendance directe de rafraichirEspace sur
  // estDansUnEspace — rafraichirEspace doit garder une identité stable
  // (useCallback([userId]) uniquement) pour ne pas redéclencher l'effet
  // AppState ci-dessous à chaque bascule d'espace ; la ref donne accès à la
  // valeur COURANTE sans figurer dans les dépendances du callback.
  const estDansUnEspaceRef = useRef(estDansUnEspace);
  useEffect(() => {
    estDansUnEspaceRef.current = estDansUnEspace;
  }, [estDansUnEspace]);
  const objStore = useObjectifs();

  // RÈGLE À NE JAMAIS CASSER — TOUT RÉINITIALISER SI userId CHANGE (jamais
  // seulement au premier montage) : un changement de userId signifie soit
  // une déconnexion (userId → null : tout doit revenir aux valeurs par
  // défaut, jamais laisser les données de l'ancien compte visibles) soit
  // une reconnexion sur un AUTRE compte — même risque de fuite entre
  // comptes déjà traité pour etat.userId dans app/store.ts
  // (reinitialiserEtatUtilisateur). `annule` protège contre une réponse
  // tardive d'un ancien effet qui écraserait l'état du nouveau compte.
  useEffect(() => {
    if (!userId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- réinitialisation synchrone volontaire à la déconnexion (userId passe à null), même besoin que reinitialiserEtatUtilisateur dans app/store.ts : jamais laisser les données d'un compte précédent visibles, même une frame.
      setEstDansUnEspace(false);
      setEspaceId(null);
      setMembrePartenaire(null);
      setVueActiveState("personnel");
      setModeBalance("50_50");
      setRatioPersonnalise(0.5);
      return;
    }

    let annule = false;

    AsyncStorage.getItem(cleVueActive(userId))
      .then((valeur) => {
        if (annule) return;
        if (valeur === "partage" || valeur === "personnel") {
          setVueActiveState(valeur);
        }
      })
      .catch(() => {
        // Best-effort : une erreur de lecture locale retombe simplement
        // sur "personnel" (déjà la valeur par défaut de ce state).
      });

    getMembreEspace()
      .then((etat) => {
        if (annule) return;
        // RÈGLE À NE JAMAIS CASSER — "erreur" (réseau/Supabase, cf. RÈGLE
        // dans utils/espacePartage.ts) : ne rien faire, on garde les valeurs
        // par défaut déjà posées (état initial du Provider) plutôt que de
        // les écraser sur un statut inconnu — jamais conclure "pas
        // d'espace" à partir d'une simple erreur transitoire.
        if (etat?.statut === "erreur") return;
        // RÈGLE À NE JAMAIS CASSER : "en_attente" (créateur seul, personne
        // n'a encore rejoint) compte comme PAS ENCORE dans un espace pour
        // le reste de l'app — le switcher "Partagé" et toute la logique de
        // fusion n'ont aucun sens tant qu'il n'y a personne avec qui
        // fusionner. Seul "actif" (2 membres) active estDansUnEspace.
        if (!etat || etat.statut === "en_attente") {
          setEstDansUnEspace(false);
          setEspaceId(null);
          setMembrePartenaire(null);
          setModeBalance("50_50");
          setRatioPersonnalise(0.5);
          return;
        }
        setEstDansUnEspace(true);
        setEspaceId(etat.espaceId);
        const autreMembre = etat.membres.find((m) => m.userId !== userId);
        setMembrePartenaire(
          autreMembre
            ? { id: autreMembre.userId, prenom: autreMembre.prenom }
            : null,
        );
        setModeBalance(etat.modeBalance);
        jeSuisProprietaireRef.current =
          etat.membres.find((m) => m.userId === userId)?.role ===
          "proprietaire";
        setRatioPersonnalise(ratioVuParMoi(etat));
      })
      .catch(() => {
        // getMembreEspace() ne throw déjà jamais (cf. RÈGLE dans
        // utils/espacePartage.ts) — filet de sécurité pur.
      });

    return () => {
      annule = true;
    };
  }, [userId]);

  // RÈGLE : recharge impérative — volontairement une fonction SÉPARÉE de
  // l'effet de montage ci-dessus (qui reste protégé par `annule` contre une
  // réponse tardive lors d'un changement rapide de compte) plutôt qu'une
  // factorisation complète : un appel impératif (après une action locale,
  // ou depuis le listener AppState ci-dessous) n'a pas besoin de ce
  // garde-fou — l'appelant sait déjà que `userId` est le bon au moment de
  // l'appel. Même logique de statut "en_attente"/"actif" que l'effet de
  // montage, cf. RÈGLE juste au-dessus. Enveloppée dans useCallback([userId])
  // pour garder une identité stable entre deux rendus tant que userId ne
  // change pas — nécessaire pour satisfaire exhaustive-deps sur l'effet
  // AppState ci-dessous sans le re-abonner à chaque rendu.
  const rafraichirEspace = useCallback(async () => {
    if (!userId) return;
    try {
      const etat = await getMembreEspace();
      // RÈGLE À NE JAMAIS CASSER — "erreur" NE DOIT JAMAIS DÉCLENCHER LA
      // DISSOLUTION (revue code-reviewer du 2026-09-18, cf. RÈGLE détaillée
      // dans utils/espacePartage.ts::EtatEspacePartage) : un hoquet réseau
      // pendant que l'espace est réellement toujours actif ne doit ni
      // afficher "L'espace partagé a été dissous", ni basculer la vue en
      // personnel — on ne touche à rien et on réessaiera au prochain appel
      // (60s/retour au premier plan/pull-to-refresh).
      if (etat?.statut === "erreur") return;
      if (!etat || etat.statut === "en_attente") {
        // RÈGLE À NE JAMAIS CASSER — DISSOLUTION D'ESPACE PENDANT UNE
        // SESSION ACTIVE (décision produit du 2026-09-18) : rafraichirEspace
        // est le seul point d'entrée appelé APRÈS un montage initial déjà
        // résolu (retour au premier plan, pull-to-refresh, vérification
        // périodique) — si estDansUnEspaceRef.current était `true` juste
        // avant cet appel, ça signifie que l'espace existait à l'instant
        // d'avant et vient de disparaître (dissous par le partenaire, ou
        // par moi depuis un autre appareil) : bascule automatique en vue
        // "personnel" (persistée, comme un choix explicite de
        // l'utilisateur) + notification in-app discrète (consommée par
        // EspaceDissousBanner.tsx). Ne se déclenche JAMAIS au premier
        // chargement (effet de montage plus haut, pas cette fonction) : un
        // compte qui n'a simplement jamais eu d'espace ne doit jamais voir
        // ce message.
        if (estDansUnEspaceRef.current) {
          setVueActiveState("personnel");
          AsyncStorage.setItem(cleVueActive(userId), "personnel").catch(
            () => {},
          );
          setEspaceVientDEtreDissous(true);
        }
        setEstDansUnEspace(false);
        setEspaceId(null);
        setMembrePartenaire(null);
        setModeBalance("50_50");
        setRatioPersonnalise(0.5);
        return;
      }
      setEstDansUnEspace(true);
      setEspaceId(etat.espaceId);
      const autreMembre = etat.membres.find((m) => m.userId !== userId);
      setMembrePartenaire(
        autreMembre
          ? { id: autreMembre.userId, prenom: autreMembre.prenom }
          : null,
      );
      setModeBalance(etat.modeBalance);
      jeSuisProprietaireRef.current =
        etat.membres.find((m) => m.userId === userId)?.role ===
        "proprietaire";
      setRatioPersonnalise(ratioVuParMoi(etat));
    } catch (e) {
      // getMembreEspace() ne throw déjà jamais (cf. RÈGLE dans
      // utils/espacePartage.ts) — filet de sécurité pur.
      console.error("rafraichirEspace a échoué :", e);
    }
  }, [userId]);

  // Recharge automatiquement quand l'app revient au premier plan — cas
  // typique : le partenaire rejoint l'espace pendant que cette app est en
  // arrière-plan, rien ne le saurait sinon avant un remount complet. Même
  // pattern etatAppRef que app/(tabs)/budget.tsx (réalignement sur le mois
  // courant au retour au premier plan) — repris ici à l'identique.
  const etatAppRef = useRef(AppState.currentState);
  useEffect(() => {
    const abonnement = AppState.addEventListener("change", (etatSuivant) => {
      if (
        etatAppRef.current.match(/inactive|background/) &&
        etatSuivant === "active"
      ) {
        rafraichirEspace();
      }
      etatAppRef.current = etatSuivant;
    });
    return () => abonnement.remove();
  }, [rafraichirEspace]);

  // RÈGLE À NE JAMAIS CASSER — PARTENAIRE QUI VIENT DE REJOINDRE, APP
  // OUVERTE (P074, 2026-10-11) : la bannière push est masquée dans ce cas
  // (setNotificationHandler, app/notifications.ts), remplacée par cette
  // Alert in-app. L'espace est rechargé tout de suite : "en attente" →
  // "actif" sans relancer l'app. App fermée ou en arrière-plan : c'est la
  // notification push qui s'affiche, et le retour au premier plan
  // rafraîchit déjà l'espace (effet AppState ci-dessus). Pas sur web
  // (aucune notification push).
  useEffect(() => {
    if (Platform.OS === "web") return;
    const abonnement = Notifications.addNotificationReceivedListener(
      (notification) => {
        const donnees = notification.request.content.data as
          | { type?: string; prenom?: string }
          | undefined;
        if (donnees?.type !== TYPE_NOTIF_JONCTION_ESPACE) return;
        // Tronqué : `data` vient du réseau et pourrait être falsifié par
        // quelqu'un qui connaît le token push (texte arbitraire ou géant).
        const prenom = donnees.prenom?.trim().slice(0, 50) || "Ton partenaire";
        // P090 : même texte que la notification push.
        Alert.alert(`${prenom} a rejoint ton espace partagé`);
        rafraichirEspace();
      },
    );
    return () => abonnement.remove();
  }, [rafraichirEspace]);

  // Charge les enveloppes/transactions ET les événements 'commun' (ou
  // 'personnel' non masqué) du partenaire au passage en vue "Partagé"
  // (jamais en vue "Moi", jamais sans espace actif) — cf.
  // utils/espacePartage.ts::chargerDonneesPartenaire/
  // chargerEvenementsPartenaire, seules fonctions autorisées à lire les
  // données d'un autre compte. Centralisé ici (plutôt que dans chaque
  // écran) pour ne charger qu'une fois par passage en vue Partagé, partagé
  // ensuite par Aperçu/Budget/Stats/Planning. Un seul Promise.all, un seul
  // chargementPartenaire pour les deux — jamais deux cycles de chargement
  // séparés qui pourraient laisser l'un des deux visiblement en retard.
  useEffect(() => {
    if (vueActive !== "partage" || !estDansUnEspace || !membrePartenaire) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- réinitialisation synchrone volontaire en quittant la vue Partagé, même précédent que la remise à zéro de userId plus haut dans ce fichier.
      setDonneesPartenaire(null);
      setEvenementsPartenaire([]);
      setHistoriqueMoisPartenaire([]);
      setEpargneMoisPartenaireActuelle(null);
      return;
    }
    let annule = false;
    (async () => {
      setChargementPartenaire(true);
      const [donnees, evenements, historique, epargneActuelle] = await Promise.all([
        chargerDonneesPartenaire(membrePartenaire.id),
        chargerEvenementsPartenaire(membrePartenaire.id),
        chargerHistoriqueMoisPartenaire(membrePartenaire.id),
        epargneMoisPartenaire(),
      ]);
      if (annule) return;
      setDonneesPartenaire(donnees);
      setEvenementsPartenaire(evenements);
      setHistoriqueMoisPartenaire(historique);
      setEpargneMoisPartenaireActuelle(epargneActuelle);
      setChargementPartenaire(false);
    })();
    return () => {
      annule = true;
    };
  }, [vueActive, estDansUnEspace, membrePartenaire]);

  // RÈGLE : cf. RÈGLE détaillée sur rafraichirEvenementsPartenaire
  // ci-dessus. useCallback pour une identité stable (même besoin que
  // rafraichirEspace) — évite de re-déclencher un effet consommateur à
  // chaque rendu si un écran l'ajoute un jour à un tableau de dépendances.
  const rafraichirEvenementsPartenaire = useCallback(async () => {
    if (!membrePartenaire) return;
    const evenements = await chargerEvenementsPartenaire(membrePartenaire.id);
    setEvenementsPartenaire(evenements);
  }, [membrePartenaire]);

  // RÈGLE : cf. RÈGLE détaillée sur rafraichirDonneesPartenaire ci-dessus —
  // mêmes deux chargements que l'effet de passage en vue "Partagé" plus bas
  // (Promise.all), rejoués à l'identique sur demande explicite (pull-to-
  // refresh) plutôt que d'attendre un changement de vueActive/membrePartenaire.
  const rafraichirDonneesPartenaire = useCallback(async () => {
    if (vueActive !== "partage" || !estDansUnEspace || !membrePartenaire) {
      return;
    }
    const [donnees, historique, epargneActuelle] = await Promise.all([
      chargerDonneesPartenaire(membrePartenaire.id),
      chargerHistoriqueMoisPartenaire(membrePartenaire.id),
      epargneMoisPartenaire(),
    ]);
    setDonneesPartenaire(donnees);
    setHistoriqueMoisPartenaire(historique);
    setEpargneMoisPartenaireActuelle(epargneActuelle);
  }, [vueActive, estDansUnEspace, membrePartenaire]);

  // RÈGLE : mAj locale UNIQUEMENT après succès de la RPC, jamais avant
  // (optimiste mais pas aveugle) — un échec réseau ne doit jamais laisser
  // l'UI afficher un mode différent de ce qui est réellement enregistré.
  const changerModeBalance = useCallback(
    async (mode: ModeBalance, ratio: number) => {
      const ok = await modifierModeBalanceEspace(mode, ratio);
      if (ok) {
        setModeBalance(mode);
        setRatioPersonnalise(ratio);
      }
      return ok;
    },
    [],
  );

  // RÈGLE À NE JAMAIS CASSER : cf. RÈGLE détaillée sur couleurMoi/
  // couleurPartenaire ci-dessus — repli sur le défaut de palette tant que
  // non chargée (compte jamais passé par le sélecteur) ou hors espace,
  // jamais `undefined`/chaîne vide propagé aux consommateurs.
  const couleurMoi = objStore.couleurEspacePartage || "#1D9E75";
  const couleurPartenaire = donneesPartenaire?.couleurEspacePartage || "#1D9E75";

  // RÈGLE À NE JAMAIS CASSER : cf. RÈGLE détaillée sur categoriesFusionnees
  // ci-dessus — calculée UNE SEULE FOIS ici, jamais dans un écran
  // consommateur. `maintenant` lu directement dans le corps du composant
  // (jamais Date.now() mémorisé dans un state) — même convention que
  // `maintenant`/`MOIS_ACTUEL` dans app/(tabs)/index.tsx, purement pour
  // dériver annee/mois, aucun effet de bord.
  const categoriesFusionnees = useMemo<CategorieFusionnee[]>(() => {
    if (vueActive !== "partage" || !estDansUnEspace || !donneesPartenaire) {
      return [];
    }
    const maintenant = new Date();
    return fusionnerCategoriesParNom(
      objStore.enveloppes,
      donneesPartenaire.enveloppes,
      membrePartenaire?.prenom ?? null,
      couleurMoi,
      couleurPartenaire,
      maintenant.getFullYear(),
      maintenant.getMonth(),
    );
  }, [
    vueActive,
    estDansUnEspace,
    donneesPartenaire,
    objStore.enveloppes,
    membrePartenaire,
    couleurMoi,
    couleurPartenaire,
  ]);

  const setVueActive = (vue: VueEspacePartage) => {
    setVueActiveState(vue);
    if (userId) {
      AsyncStorage.setItem(cleVueActive(userId), vue).catch(() => {
        // Best-effort : une erreur d'écriture locale ne doit jamais
        // empêcher le changement de vue lui-même (déjà appliqué en
        // mémoire ci-dessus), juste faire perdre la persistance.
      });
    }
  };

  return (
    <EspacePartageContext.Provider
      value={{
        estDansUnEspace,
        espaceId,
        membrePartenaire,
        vueActive,
        setVueActive,
        rafraichirEspace,
        donneesPartenaire,
        chargementPartenaire,
        evenementsPartenaire,
        rafraichirEvenementsPartenaire,
        rafraichirDonneesPartenaire,
        categoriesFusionnees,
        couleurMoi,
        couleurPartenaire,
        historiqueMoisPartenaire,
        epargneMoisPartenaireActuelle,
        modeBalance,
        ratioPersonnalise,
        changerModeBalance,
        espaceVientDEtreDissous,
        acquitterDissolutionEspace,
      }}
    >
      {children}
    </EspacePartageContext.Provider>
  );
}

export function useEspacePartage() {
  return useContext(EspacePartageContext);
}
