import { useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../supabaseClient";
import {
  annulerToutesNotifications,
  envoyerNotificationEvenementCommun,
} from "./notifications";
import { determinerAlerteBudget, type AlerteBudget } from "./alertesBudget";
import { purgerDonneesInsights } from "../utils/conseils";
import { parseDateFixeLocale } from "../utils/dateOnly";
import {
  synchroniserWidgetAjoutRapide,
  synchroniserWidgetPlanning,
} from "../utils/widgetsSync";

// ============================================================================
// RÈGLE À NE JAMAIS CASSER — QUI A LE DROIT DE MODIFIER depense SUR UNE
// ENVELOPPE : `depense` sur une enveloppe ne peut être modifié que par (1)
// ajouterTransaction/modifierTransaction/supprimerTransaction, (2)
// archiverMoisActuelInterne (remise à 0 en fin de mois — SEULE remise à
// zéro légitime de ce champ), (3) une action explicite de l'utilisateur
// (édition manuelle d'une catégorie). Jamais par un rechargement, une
// reconnexion ou un hot-reload.
//
// Pourquoi ce n'est pas théorique : `etat` (plus bas dans ce fichier) est
// une variable de MODULE, pas un state React — un hot-reload du bundler
// (Fast Refresh) déclenché par une édition de CE fichier en développement
// réexécute son code au niveau module, ce qui réinitialise `etat` à
// ETAT_INITIAL (enveloppes: []). chargerEnveloppes() (plus bas) NE PASSE
// PAS par appliquerEnveloppes() — c'est une lecture directe depuis
// Supabase, jamais elle-même la cause d'une perte de donnée EN BASE. Le
// risque réel est double : (a) un affichage local vide/incohérent tant que
// chargerEnveloppes() n'a pas re-tourné après un hot-reload (cosmétique,
// se corrige tout seul dès le prochain chargement), et (b) si un appel
// d'écriture legitime survient PENDANT cette fenêtre avec un état local
// partiellement reconstruit, appliquerEnveloppes() pourrait recevoir un
// tableau incohérent. Deux filets de secours indépendants protègent contre
// ce risque : un garde-fou dans appliquerEnveloppes() contre toute remise à
// zéro en masse non explicite (cf. RÈGLE locale à cette fonction), et un
// cache local (AsyncStorage, cf. sauvegarderDepenseCache/lireDepenseCache)
// qui permet à chargerEnveloppes() de détecter et corriger une incohérence
// base=0/cache>0 récente. Ce risque concerne UNIQUEMENT le développement
// (Fast Refresh n'existe pas dans un build TestFlight/App Store, qui
// n'inclut aucun serveur de développement) — ces filets restent actifs en
// production par défense en profondeur, sans coût réel puisqu'ils ne se
// déclenchent jamais en usage normal.
// ============================================================================

// ============================================================================
// RÈGLE DE SÉCURITÉ — SUPPRESSIONS EN BASE (à lire avant de toucher à toute
// fonction ci-dessous qui appelle .delete()) :
//
// Fonctions qui suppriment des lignes Supabase, et leurs conditions :
//   - appliquerEnveloppes() [interne] : supprime toute enveloppe absente du
//     tableau reçu. Bloquée si le tableau est vide alors que l'état
//     précédent ne l'était pas (cf. RÈGLE locale à la fonction — supprimer
//     TOUTES les catégories d'un coup n'a aucun parcours UI légitime dans
//     l'app). Sauvegarde AsyncStorage best-effort + re-vérification
//     user_id explicite avant chaque suppression individuelle.
//   - supprimerObjectif() : 1 objectif par id — suppression DOUCE depuis le
//     2026-10-11 (P071 : UPDATE supprime_le, plus jamais de DELETE, les
//     snapshots passés restent intacts), protégé par un filtre double
//     id + user_id explicite côté client (même niveau de protection qu'appliquerEnveloppes) ET par
//     une sauvegarde AsyncStorage best-effort AVANT toute suppression
//     réelle (cf. sauvegarderObjectifsSupprimes) — un objectif est de
//     l'argent mis de côté par l'utilisateur, jamais moins protégé qu'une
//     catégorie de dépense. Aucune autre fonction touchant à
//     etat.objectifs ne doit jamais réduire la longueur du tableau — elles
//     ne font toutes que .map() (même longueur) ou .filter() UNIQUEMENT
//     dans cette fonction précise ; si un futur changement ajoute un
//     .filter()/.slice() sur etat.objectifs ailleurs, c'est un signal
//     d'alerte à traiter comme une suppression et à protéger pareillement.
//   - supprimerEnveloppe() : 1 catégorie + ses transactions/événements
//     liés, même protection FK.
//   - supprimerEvenement() / supprimerTransaction() / supprimerModeleDepense() :
//     1 ligne par id.
//
// RÈGLE À NE JAMAIS CASSER : toute suppression doit rester scopée à
// l'utilisateur courant. Ce scoping repose sur les policies RLS Supabase —
// un audit de sécurité a confirmé leur ABSENCE dans supabase/migrations/ et
// une migration (20260825120000_rls_policies.sql) les ajoute pour TOUTES
// les tables listées ci-dessus, mais cette migration doit être appliquée
// MANUELLEMENT (dashboard Supabase ou `supabase db push`, cf. le rapport
// d'audit) — ne jamais supposer qu'elle est déjà active sans vérification
// directe dans le dashboard. `appliquerEnveloppes()` et `supprimerObjectif()`
// ajoutent en plus un filtre `user_id` explicite côté client, en défense en
// profondeur — les autres fonctions listées ci-dessus n'ont pas encore ce
// filtre client, à étendre si l'audit RLS révèle un manque réel côté
// serveur.
//
// RÈGLE À NE JAMAIS CASSER : appliquerEnveloppes() ne doit JAMAIS recevoir
// un tableau vide en provenance d'un état précédent non vide sans que ce
// soit explicitement voulu (cf. le garde-fou dans la fonction elle-même) —
// une suppression légitime (une catégorie) reste toujours un tableau non
// vide, seul le cas catastrophique (tout a disparu) est bloqué.
//
// RÈGLE (process — aucune infra de test automatisé dans ce repo à ce jour,
// pas de suite à faire tourner en CI) : avant tout commit touchant ce
// fichier, vérifier MANUELLEMENT que le nombre d'enveloppes et de
// transactions en base n'a pas diminué sans action explicite de
// l'utilisateur (suppression d'une catégorie/dépense précise dans l'UI),
// et qu'aucun nouvel appel .delete()/.update()/.upsert() n'a été ajouté
// sans un filtre d'appartenance explicite (id précis + idéalement user_id).
// ============================================================================

// Couleur de secours si une ligne existante a `couleur` vide/null en base
// (donnée legacy, colonne nullable côté Supabase malgré le type non-null ici)
// — sans ça, `couleur` vaut `undefined`/`null` à l'exécution et tout ce qui
// en dérive une couleur de fond (ex: `couleur + "22"`) rend un carré noir ou
// transparent au lieu de la pastille attendue.
const COULEUR_PAR_DEFAUT = "#E63946";

// Couleur des entrées "Report du mois précédent" auto-générées par
// l'archivage mensuel (cf. archiverMoisActuelInterne).
const COULEUR_REPORT = "#6BCB77";

function dateVersISOInterne(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// RÈGLE À NE JAMAIS CASSER — MÊME JOUR LE MOIS SUIVANT, BORNÉ (bug corrigé
// le 2026-10-10) : seule façon d'avancer une date d'échéance/de réception
// d'un mois (reconduction des Entrées, avancement des Fixe mensuelles).
// `date.setMonth(+1)` débordait sur les mois courts (31 janvier → 3 mars,
// 31 août → 1er octobre) ; le jour est ici borné au dernier jour du mois
// suivant. Limite connue : 31 janvier → 28 février → 28 mars (le jour
// d'origine n'est pas mémorisé, pas de retour au 31). Jamais `new Date(iso)`
// (piège UTC, cf. utils/dateOnly.ts) : `dateIso` est relue via
// parseDateFixeLocale.
function memeJourMoisSuivantISO(dateIso: string): string {
  const d = parseDateFixeLocale(dateIso);
  // Date stockée malformée : renvoyée telle quelle plutôt que "NaN-NaN-NaN"
  // (trouvé en revue sécurité, 2026-10-10).
  if (Number.isNaN(d.getTime())) return dateIso;
  return memeJourDansMoisISO(
    dateIso,
    dateVersISOInterne(new Date(d.getFullYear(), d.getMonth() + 1, 1)),
  );
}

// Même jour que `dateIso`, placé dans le mois de `moisCibleIso`
// ("AAAA-MM-01"), borné au dernier jour de ce mois — cf. RÈGLE sur
// memeJourMoisSuivantISO ci-dessus (mêmes garanties : parseDateFixeLocale,
// jamais new Date(iso), date malformée renvoyée telle quelle).
function memeJourDansMoisISO(dateIso: string, moisCibleIso: string): string {
  const d = parseDateFixeLocale(dateIso);
  const cible = parseDateFixeLocale(moisCibleIso);
  if (Number.isNaN(d.getTime()) || Number.isNaN(cible.getTime())) {
    return dateIso;
  }
  const dernierJour = new Date(
    cible.getFullYear(),
    cible.getMonth() + 1,
    0,
  ).getDate();
  return dateVersISOInterne(
    new Date(
      cible.getFullYear(),
      cible.getMonth(),
      Math.min(d.getDate(), dernierJour),
    ),
  );
}

function premierJourMoisISO(annee: number, mois: number): string {
  return dateVersISOInterne(new Date(annee, mois, 1));
}

// Ré-exportée pour les écrans qui l'importent depuis "./store"/"../store"
// (moins de churn que de faire pointer chaque site vers "utils/dateOnly"
// directement) — définie dans utils/dateOnly.ts, SANS dépendance vers ce
// fichier, précisément pour éviter un cycle d'imports avec
// app/notifications.ts (qui importe des choses depuis store.ts ET a besoin
// de cette fonction) — cf. commentaire complet dans utils/dateOnly.ts.
export { parseDateFixeLocale };

// Mois auquel une enveloppe "Entrée" est comptée : moisComptage si défini,
// sinon le mois calendaire de dateFixe (compat des lignes créées avant
// l'introduction de ce champ).
function moisComptageEffectif(env: Enveloppe): string | undefined {
  if (env.moisComptage) return env.moisComptage;
  if (env.dateFixe) {
    const d = parseDateFixeLocale(env.dateFixe);
    return premierJourMoisISO(d.getFullYear(), d.getMonth());
  }
  return undefined;
}

export type Objectif = {
  id: string;
  nom: string;
  cible: number;
  actuel: number;
  couleur: string;
  recurrent?: boolean;
  montantMensuel?: number;
  jourDuMois?: number;
  dernierVersement?: { mois: number; annee: number } | null;
  contributionMois: number;
  ferme?: boolean;
};

export type Enveloppe = {
  id: string;
  nom: string;
  depense: number;
  budget: number;
  couleur: string;
  recurrente: boolean;
  frequenceJours?: number;
  type: "Fixe" | "Variable" | "Entrée";
  dateFixe?: string;
  payee?: boolean;
  repeteChaqueMois?: boolean;
  afficherDansPlanning?: boolean;
  // Uniquement pour type "Entrée" : mois auquel ce montant est compté
  // (1er jour du mois, ex. "2026-08-01"), indépendant de dateFixe — permet
  // de recevoir un salaire le 28 juillet mais de le compter pour août.
  moisComptage?: string;
  // RÈGLE À NE JAMAIS CASSER — MONTANT HABITUEL (ajouté le 2026-10-02,
  // demande explicite) : uniquement pertinent pour une catégorie "Entrée"
  // récurrente (recurrente === true). `undefined` = montant variable,
  // l'utilisateur renseigne chaque mois manuellement (comportement
  // historique, inchangé). Une valeur = montant pré-rempli AUTOMATIQUEMENT
  // (depense ET payee, cf. RÈGLE dans archiverMoisActuelInterneCoeur) à la
  // reconduction mensuelle — pour un salaire fixe qui ne nécessite jamais
  // de confirmation manuelle. Distinct de `budget` (qui reste le montant
  // "attendu"/affiché même pour une Entrée variable, et sert aussi de
  // valeur par défaut affichée avant la première reconduction) : ce champ
  // ne pilote QUE le comportement automatique au changement de mois,
  // jamais l'affichage du mois en cours tel quel.
  montantHabituel?: number;
  // Mode espace partagé : cette catégorie est-elle visible du partenaire
  // (vue "Partagé" d'Aperçu/Budget) ? Réglable uniquement via la modale
  // "Gérer mes catégories partagées" (app/profil.tsx) — jamais déduit d'une
  // transaction individuelle (cf. RÈGLE dans la migration
  // 20260831150000_espace_partage_partage_par_categorie.sql). `false` par
  // défaut (colonne DB par défaut à false).
  partage?: boolean;
  // RÈGLE À NE JAMAIS CASSER — SUPPRESSION DOUCE (décision produit du
  // 2026-09-18, P052, migration 20260918090000_enveloppes_soft_delete.sql) :
  // `undefined`/`null` = catégorie active. Non-null = "supprimée" par
  // l'utilisateur — supprimerEnveloppe (app/store.ts) ne fait plus de
  // DELETE Supabase, seulement cette UPDATE. La ligne reste en base
  // exprès : ses transactions restent valablement liées (plus jamais
  // "orphelines") et sa dépense réelle continue de compter dans tous les
  // totaux qui somment enveloppe.depense — seule
  // utils/budget.ts::estCategorieActiveCeMois la masque de "Tes
  // catégories"/des pickers de création. Ne JAMAIS confondre avec un champ
  // de tri/filtre applicatif : c'est un timestamp Supabase, source de
  // vérité unique de "cette catégorie a-t-elle été supprimée, et quand".
  supprimeeLe?: string | null;
};

export type PaiementHistorique = {
  id: string;
  enveloppeId: string;
  nom: string;
  montant: number;
  date: string;
  couleur: string;
};

export type Evenement = {
  id: string;
  nom: string;
  date: string;
  dateFin?: string;
  heure: string;
  duree: number;
  couleur: string;
  estFinancier: boolean;
  montant?: number;
  categorieLiee?: string;
  recurrent?: boolean;
  frequence?: "jour" | "semaine" | "mois" | "an";
  touteLaJournee?: boolean;
  notifierActif?: boolean;
  montantApplique?: boolean;
  // P093 : événement créé par le seed des comptes invités
  // (setup_guest_account) — son montant est déjà compté dans les
  // transactions d'exemple, jamais additionné par
  // montantEvenementsAppliquesDuMois. Repasse à false dès que l'utilisateur
  // modifie son montant/sa catégorie (cf. modifierEvenement).
  estDemo?: boolean;
  // Mode Planning partagé : "commun" (défaut serveur) rend l'événement
  // visible par le partenaire et modifiable/supprimable par les deux ;
  // "personnel" reste visible du partenaire SAUF si celui-ci a activé
  // "Masquer mes événements personnels" (cf. profils.masquer_evenements_
  // personnels, RLS evenements_select_espace_partage). Absent traité comme
  // "commun", jamais comme "personnel" — cf. RÈGLE sur le défaut serveur
  // dans supabase/migrations/20260905090000_planning_partage_schema.sql.
  visibilite?: "commun" | "personnel";
};

export type Transaction = {
  id: string;
  nom: string;
  montant: number;
  enveloppeId: string;
  date: string;
  // Mode espace partagé (étape 4) : "commun" rend la dépense visible par le
  // partenaire (cf. attribue_a côté enveloppes, migration 20260831120000) —
  // absent/"personnel" tant que ESPACE_PARTAGE_ACTIF est à false ou hors
  // espace, jamais None/undefined traité différemment de "personnel".
  attribueA?: "personnel" | "commun";
};

export type ModeleDepense = {
  id: string;
  nom: string;
  montant: number | null;
  enveloppeId: string;
};

export type SnapshotEnveloppe = {
  id: string;
  nom: string;
  depense: number;
  budget: number;
  couleur: string;
  type: "Fixe" | "Variable" | "Entrée";
};

export type SnapshotObjectif = {
  id: string;
  nom: string;
  actuel: number;
  cible: number;
};

export type PropositionReport = {
  enveloppeId: string;
  // Mois (0-indexé) / année où se trouve le report (le mois en cours).
  mois: number;
  annee: number;
  ancien: number;
  nouveau: number;
};

export type SnapshotMois = {
  id: string;
  mois: number;
  annee: number;
  enveloppes: SnapshotEnveloppe[];
  objectifs: SnapshotObjectif[];
  epargne: number;
  disponible: number;
  totalDepense: number;
};

export type SuggestionRecurrence = {
  enveloppeId: string;
  nom: string;
  couleur: string;
  montantMoyen: number;
};

type EtatStore = {
  // RÈGLE À NE JAMAIS CASSER — SOURCE DE VÉRITÉ POUR "SESSION RÉSOLUE" :
  // maintenu par le listener supabase.auth.onAuthStateChange (voir plus
  // bas), jamais reconstruit à la volée via un appel ponctuel à
  // supabase.auth.getUser() — c'est justement cette re-vérification
  // ponctuelle, faite avant que la session persistée ait fini d'être
  // restaurée au tout premier lancement, qui causait "Archivage du mois
  // refusé : aucun utilisateur connecté" au démarrage (verifierArchivageMois
  // déclenché par app/(tabs)/_layout.tsx dès le montage, potentiellement
  // avant que ce listener n'ait reçu son premier événement). null tant que
  // l'état d'auth n'est pas encore connu OU si l'utilisateur est déconnecté.
  userId: string | null;
  // Même source unique que userId ci-dessus (posé par le même listener
  // onAuthStateChange, jamais recalculé ailleurs) — `session.user.created_at`
  // est toujours renseigné par Supabase Auth (y compris pour un compte
  // invité anonyme). Sert uniquement à utils/conseils.ts::aAssezDeDonnees
  // (maturité du compte pour les "insights de démarrage") ; ne conditionne
  // aucun calcul financier.
  dateCreationCompte: string | null;
  objectifs: Objectif[];
  epargneMois: number;
  enveloppes: Enveloppe[];
  argentDisponibleReportAuto: boolean;
  // P089 : proposition de mise à jour du "Report du mois précédent" après
  // une correction du mois précédent (cf. RÈGLE sur
  // proposerMajReportApresCorrection) — jamais appliquée sans accord.
  propositionReport: PropositionReport | null;
  seuilEpargneConstante: number | null;
  // Planning partagé : masque MES événements 'personnel' aux yeux de mon
  // partenaire (cf. RLS evenements_select_espace_partage) — ne concerne
  // jamais mes événements 'commun', toujours visibles. Défaut false (rien
  // de masqué).
  masquerEvenementsPersonnels: boolean;
  // Couleur personnelle affichée dans l'espace partagé (Aperçu/Budget/Stats/
  // Planning en vue "Partagé"), choisie parmi une palette fixe de 8 teintes
  // — cf. EspacePartageContext.couleurMoi. Défaut teal, même valeur que la
  // couleur fixe "Commun" (volontaire, cf. migration 20260906090000).
  couleurEspacePartage: string;
  prenom: string;
  nom: string;
  avatarUrl: string | null;
  isAdmin: boolean;
  notificationsActives: boolean;
  alertesBudget: boolean;
  // RÈGLE : bandeau in-app (pas une notification push) — au plus UNE alerte
  // à la fois, cf. RÈGLE détaillée dans app/alertesBudget.ts. `null` = pas
  // de bandeau à afficher actuellement.
  alerteBudgetActuelle: AlerteBudget | null;
  transactions: Transaction[];
  modelesDepenses: ModeleDepense[];
  evenements: Evenement[];
  historiquePaiements: PaiementHistorique[];
  historiquesMois: SnapshotMois[];
  dernierMoisArchive: { mois: number; annee: number } | null;
  erreurSync: string | null;
  // RÈGLE : distinct d'erreurSync (bannière rouge, auto-effacée après 5s,
  // générique à toute écriture Supabase) — demande explicite du 2026-10-02,
  // point 2 : une bannière SOBRE et PERSISTANTE dédiée à l'archivage mensuel
  // spécifiquement, qui reste affichée tant que l'archivage n'a pas abouti
  // (jamais de timeout d'auto-effacement ici), posée uniquement après
  // épuisement des réessais automatiques (cf. DELAIS_RETRY_ARCHIVAGE_MS et
  // RÈGLE sur verifierArchivageMoisInterne) — jamais sur le tout premier
  // échec, qui est une situation réseau normale et déjà invisible pour
  // l'utilisateur la plupart du temps.
  archivageEnDifficulte: boolean;
  suggestionsIgnorees: string[];
  suggestionRecurrence: SuggestionRecurrence | null;
  // RÈGLE À NE JAMAIS CASSER — DISTINGUER "PAS ENCORE CHARGÉ" DE "RÉELLEMENT
  // VIDE" : enveloppes/transactions valent `[]` (ETAT_INITIAL) aussi bien
  // pour un compte réellement neuf que pour n'importe quel compte le temps
  // que le Promise.all de app/(tabs)/_layout.tsx se résolve après un
  // démarrage à froid — les deux cas sont indiscernables en ne regardant que
  // `.length === 0`. Posé une seule fois à `true` par _layout.tsx juste après
  // ce premier chargement, jamais remis à `false` ailleurs qu'au passage par
  // ETAT_INITIAL (déconnexion) — utils/conseils.ts::genererConseils s'appuie
  // dessus pour ne jamais proposer le message de bienvenue "compte neuf" à un
  // compte établi simplement parce que ses données n'ont pas fini d'arriver
  // (bug confirmé en revue le 2026-09-12, jamais publié).
  chargementInitialTermine: boolean;
};

// RÈGLE À NE JAMAIS CASSER — PROTECTION CONTRE LES DONNÉES QUI FUITENT
// D'UN COMPTE À L'AUTRE : `etat` est un objet de niveau MODULE (`let`, pas
// un state React) — il survit à n'importe quel démontage/remontage de
// composant, y compris un retour à l'écran de connexion après déconnexion.
// Sans réinitialisation explicite, un `??`/fallback dans un chargeur (ex:
// `avatarUrl: profil?.avatar_url ?? etat.avatarUrl`) peut faire réapparaître
// la photo/le nom du compte PRÉCÉDENT pour un nouveau compte dont la colonne
// est légitimement `null` — c'est exactement le bug corrigé ici :
// `reinitialiserEtatUtilisateur` (cf. plus bas) doit être appelée à CHAQUE
// déconnexion (voir ses sites d'appel : profil.tsx, app/_layout.tsx) AVANT
// qu'un nouveau compte ne charge ses propres données, jamais après.
const ETAT_INITIAL: EtatStore = {
  userId: null,
  dateCreationCompte: null,
  objectifs: [],
  epargneMois: 0,
  enveloppes: [],
  argentDisponibleReportAuto: false,
  propositionReport: null,
  seuilEpargneConstante: null,
  masquerEvenementsPersonnels: false,
  couleurEspacePartage: "#1D9E75",
  prenom: "",
  nom: "",
  avatarUrl: null,
  isAdmin: false,
  notificationsActives: true,
  alertesBudget: true,
  alerteBudgetActuelle: null,
  transactions: [],
  modelesDepenses: [],
  evenements: [],
  historiquePaiements: [],
  historiquesMois: [],
  dernierMoisArchive: null,
  erreurSync: null,
  archivageEnDifficulte: false,
  suggestionsIgnorees: [],
  suggestionRecurrence: null,
  chargementInitialTermine: false,
};

let etat: EtatStore = { ...ETAT_INITIAL };

type Ecouteur = (etat: EtatStore) => void;
let ecouteurs: Ecouteur[] = [];

function setEtat(nouvelEtat: Partial<EtatStore>) {
  etat = { ...etat, ...nouvelEtat };
  ecouteurs.forEach((fn) => fn(etat));
}

// RÈGLE À NE JAMAIS CASSER — POINT D'ENTRÉE UNIQUE POUR RÉINITIALISER LE
// STORE À LA DÉCONNEXION : remet CHAQUE champ à sa valeur par défaut
// (ETAT_INITIAL, cf. RÈGLE plus haut) — photo, prénom, nom, catégories,
// transactions, objectifs, tout. Idempotent (rappelable plusieurs fois sans
// risque) : appelée à la fois réactivement (onAuthStateChange ci-dessous,
// SEULE source fiable puisque active au niveau module, indépendamment de
// tout composant React monté) ET explicitement à chaque site d'appel de
// supabase.auth.signOut() (app/_layout.tsx, app/profil.tsx) en défense en
// profondeur — jamais un seul de ces deux mécanismes considéré suffisant
// seul.
export function reinitialiserEtatUtilisateur() {
  // RÈGLE À NE JAMAIS CASSER — PURGE COMPLÈTE, PAS SEULEMENT LE STATE
  // MÉMOIRE : capturé AVANT le setEtat ci-dessous puisque celui-ci remet
  // etat.userId à null — sans ce userId sortant, impossible de cibler les
  // clés AsyncStorage namespacées par compte (insights) pour les purger.
  // Best-effort et fire-and-forget (jamais awaité par l'appelant, qui doit
  // rester synchrone) : une purge manquée dans de très rares cas d'erreur
  // AsyncStorage est un moindre mal comparé à retarder la déconnexion.
  const userIdSortant = etat.userId;
  setEtat(ETAT_INITIAL);
  if (userIdSortant) {
    purgerDonneesInsights(userIdSortant).catch(() => {});
  }
  // RÈGLE À NE JAMAIS CASSER — ISOLATION ENTRE COMPTES : ces deux clés ne
  // sont PAS namespacées par userId (slot unique, cf. leurs RÈGLE
  // respectives plus haut) — sans purge ici, une donnée personnelle
  // (catégorie/objectif supprimé du compte sortant) resterait lisible en
  // AsyncStorage même après déconnexion.
  AsyncStorage.multiRemove([
    CLE_BACKUP_ENVELOPPES_SUPPRIMEES,
    CLE_BACKUP_OBJECTIFS_SUPPRIMES,
  ]).catch(() => {});
}

// RÈGLE À NE JAMAIS CASSER — SEULE SOURCE QUI ÉCRIT etat.userId : ce
// listener est notifié une première fois dès son abonnement avec la session
// déjà restaurée (ou son absence), PUIS à chaque changement réel (connexion,
// déconnexion, refresh de token). C'est ce premier appel, et lui seul, qui
// garantit que etat.userId reflète la réalité même juste après le démarrage
// de l'app — jamais un appel ponctuel à supabase.auth.getUser() ailleurs
// dans ce fichier, qui peut retourner un utilisateur null s'il est fait
// avant que ce premier événement n'ait eu lieu.
//
// RÈGLE À NE JAMAIS CASSER — RÉINITIALISATION SUR SIGNED_OUT : cf. RÈGLE
// détaillée sur reinitialiserEtatUtilisateur ci-dessus — c'est ICI, dans ce
// listener toujours actif au niveau module (pas dans un composant React qui
// pourrait ne pas être monté au moment de la déconnexion), que la
// réinitialisation est GARANTIE de se produire.
supabase.auth.onAuthStateChange((evenement, session) => {
  if (evenement === "SIGNED_OUT") {
    reinitialiserEtatUtilisateur();
    return;
  }
  setEtat({
    userId: session?.user?.id ?? null,
    dateCreationCompte: session?.user?.created_at ?? null,
  });
});

let minuteurErreurSync: ReturnType<typeof setTimeout> | null = null;

// RÈGLE À NE JAMAIS CASSER : COPIE CONFORME de utils/budget.ts::
// nomReservePar (voir sa RÈGLE détaillée et __tests__/nomReservePar.test.ts)
// — dupliquée ici, pas importée : utils/ ne dépend pas de store.ts et
// l'inverse non plus (même convention que estPermanente/
// estSupprimeeCeMoisArchive). Toute modification doit être reportée dans
// les DEUX fonctions.
function nomReserveParInterne(
  env: Enveloppe,
  annee: number,
  mois: number,
): boolean {
  if (env.supprimeeLe) return false;
  if (env.type === "Fixe" ? !!env.repeteChaqueMois : env.type === "Variable" && !!env.recurrente) {
    return true;
  }
  let moisCategorie = env.moisComptage;
  if (!moisCategorie && env.dateFixe) {
    const d = parseDateFixeLocale(env.dateFixe);
    moisCategorie = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  }
  if (!moisCategorie) return true;
  const moisISO = `${annee}-${String(mois + 1).padStart(2, "0")}-01`;
  return moisCategorie >= moisISO;
}

// RÈGLE À NE JAMAIS CASSER (P083, 2026-11-10) : un lien PAR NOM
// (événement Planning `categorieLiee`, forecast) ne vise que la catégorie
// qui DÉTIENT ce nom aujourd'hui (nomReserveParInterne) — jamais une
// homonyme supprimée ou ponctuelle expirée, dont la `depense` ne doit plus
// bouger. Le contrôle de doublon garantit qu'il y en a au plus une.
function estTitulaireDuNom(env: Enveloppe, nom: string): boolean {
  const maintenant = new Date();
  return (
    env.nom === nom &&
    nomReserveParInterne(env, maintenant.getFullYear(), maintenant.getMonth())
  );
}

// RÈGLE À NE JAMAIS CASSER — `depense` D'UNE VARIABLE = TRANSACTIONS +
// ÉVÉNEMENTS PLANNING APPLIQUÉS DU MOIS (P091, option A validée par Maëlys
// le 2026-11-10) : verifierEvenementsFinanciersInterne crédite le montant
// d'un événement financier sur la catégorie liée SANS créer de transaction ;
// la vérification d'intégrité et la réconciliation d'archivage, qui ne
// relisaient que les transactions, l'effaçaient au calcul suivant alors que
// l'événement restait "appliqué" — montant perdu pour de bon. Relu ici à
// chaque calcul : supprimer/modifier l'événement se répercute donc tout
// seul. Mois de l'événement = mois du calcul ; seule la catégorie
// titulaire du nom CE mois-là est concernée (cf. estTitulaireDuNom).
// Événements de démo (P093, `estDemo`, seed des comptes invités) jamais
// comptés : leur montant est déjà dans les transactions d'exemple — y
// compris après conversion de l'invité en vrai compte (remplace
// l'exception "session anonyme" de P091).
function montantEvenementsAppliquesDuMois(
  env: Enveloppe,
  annee: number,
  mois: number,
): number {
  if (!nomReserveParInterne(env, annee, mois)) return 0;
  const prefixe = `${annee}-${String(mois + 1).padStart(2, "0")}`;
  return etat.evenements
    .filter(
      (ev) =>
        ev.estFinancier &&
        ev.montantApplique &&
        !ev.estDemo &&
        !!ev.montant &&
        ev.categorieLiee === env.nom &&
        ev.date.startsWith(prefixe),
    )
    .reduce((acc, ev) => acc + (ev.montant ?? 0), 0);
}

export function signalerErreurSync(message: string) {
  setEtat({ erreurSync: message });
  if (minuteurErreurSync) clearTimeout(minuteurErreurSync);
  minuteurErreurSync = setTimeout(() => {
    setEtat({ erreurSync: null });
  }, 5000);
}

type EnveloppeRow = {
  id: string;
  user_id: string;
  nom: string;
  depense: number;
  budget: number;
  couleur: string;
  recurrente: boolean;
  frequence_jours: number | null;
  type: "Fixe" | "Variable" | "Entrée";
  date_fixe: string | null;
  payee: boolean | null;
  repete_chaque_mois: boolean | null;
  afficher_dans_planning: boolean | null;
  mois_comptage: string | null;
  partage: boolean | null;
  supprimee_le: string | null;
  montant_habituel: number | null;
};

function enveloppeDepuisLigne(l: EnveloppeRow): Enveloppe {
  return {
    id: l.id,
    nom: l.nom,
    depense: l.depense,
    budget: l.budget,
    couleur: l.couleur || COULEUR_PAR_DEFAUT,
    recurrente: l.recurrente,
    frequenceJours: l.frequence_jours ?? undefined,
    type: l.type,
    dateFixe: l.date_fixe ?? undefined,
    payee: l.payee ?? undefined,
    repeteChaqueMois: l.repete_chaque_mois ?? undefined,
    afficherDansPlanning: l.afficher_dans_planning ?? undefined,
    moisComptage: l.mois_comptage ?? undefined,
    partage: l.partage ?? false,
    // RÈGLE : colonne absente d'un compte pas encore migré (avant
    // 20260918090000_enveloppes_soft_delete.sql) → `undefined`, traité
    // exactement comme "active" partout (cf. estCategorieActiveCeMois),
    // jamais de crash sur une valeur manquante.
    supprimeeLe: l.supprimee_le ?? undefined,
    montantHabituel: l.montant_habituel ?? undefined,
  };
}

// RÈGLE À NE JAMAIS CASSER — DERNIER REMPART AVANT SUPABASE, PAS UNE
// VALIDATION DE FORMULAIRE : chaque écran valide déjà ses champs à sa
// façon (parseMontant, clavier numérique...) avant d'appeler le store —
// ces deux helpers ne dupliquent pas cette UX, ils garantissent juste
// qu'aucune valeur aberrante (NaN, Infinity, texte à rallonge venu d'un bug
// ou d'un appel direct à l'API) n'atteint jamais Supabase, quel que soit le
// chemin emprunté. Un montant invalide est ramené à 0 (jamais rejeté avec
// une erreur bloquante : cf. RÈGLE générale du store, throwing casserait
// des flux existants) ; un texte trop long est tronqué, jamais rejeté.
// Même esprit que heureVersColonneSupabase (Math.min/Math.max) déjà présent
// juste au-dessus dans ce fichier.
const LONGUEUR_TEXTE_MAX = 50;

function montantSecurise(valeur: number): number {
  return Number.isFinite(valeur) && valeur >= 0 ? valeur : 0;
}

// RÈGLE : distinct de montantSecurise ci-dessus — `undefined`/invalide doit
// rester `null` (= "montant variable", cf. RÈGLE sur Enveloppe.montantHabituel),
// jamais ramené à 0 (0€ serait une vraie valeur de montant habituel, pas la
// même chose que "pas de montant habituel").
function montantHabituelSecurise(valeur: number | undefined): number | null {
  if (valeur === undefined) return null;
  return Number.isFinite(valeur) && valeur >= 0 ? valeur : null;
}

function texteSecurise(valeur: string, max: number = LONGUEUR_TEXTE_MAX): string {
  return valeur.trim().slice(0, max);
}

function enveloppeVersColonnes(e: Omit<Enveloppe, "id">) {
  return {
    nom: texteSecurise(e.nom),
    depense: montantSecurise(e.depense),
    budget: montantSecurise(e.budget),
    couleur: e.couleur,
    recurrente: e.recurrente,
    frequence_jours: e.frequenceJours ?? null,
    type: e.type,
    date_fixe: e.dateFixe ?? null,
    payee: e.payee ?? null,
    repete_chaque_mois: e.repeteChaqueMois ?? null,
    afficher_dans_planning: e.afficherDansPlanning ?? null,
    mois_comptage: e.moisComptage ?? null,
    partage: e.partage ?? false,
    montant_habituel: montantHabituelSecurise(e.montantHabituel),
  };
}

function enveloppesEgales(a: Enveloppe, b: Enveloppe): boolean {
  return (
    a.nom === b.nom &&
    a.depense === b.depense &&
    !!a.partage === !!b.partage &&
    a.budget === b.budget &&
    a.couleur === b.couleur &&
    a.recurrente === b.recurrente &&
    a.frequenceJours === b.frequenceJours &&
    a.type === b.type &&
    a.dateFixe === b.dateFixe &&
    a.payee === b.payee &&
    a.repeteChaqueMois === b.repeteChaqueMois &&
    a.afficherDansPlanning === b.afficherDansPlanning &&
    a.moisComptage === b.moisComptage &&
    // RÈGLE À NE JAMAIS CASSER — AJOUTÉ LE 2026-10-02 (montant habituel) :
    // sans cette ligne, modifier UNIQUEMENT montantHabituel depuis la
    // modale d'édition serait détecté comme "aucun changement" par
    // appliquerEnveloppes (cf. ses 2 sites d'appel) — l'UPDATE Supabase ne
    // partirait jamais, la valeur resterait silencieusement figée en base.
    a.montantHabituel === b.montantHabituel
  );
}

// RÈGLE : slot unique (écrasé à chaque suppression, pas un historique
// cumulatif) — cette sauvegarde est un filet de secours pour un
// débogage/support manuel après coup, pas une fonctionnalité de
// "corbeille" pour l'utilisateur ; best-effort, une erreur d'écriture ne
// doit jamais bloquer la suppression Supabase elle-même.
const CLE_BACKUP_ENVELOPPES_SUPPRIMEES = "vista_backup_enveloppes_supprimees";

function sauvegarderEnveloppesSupprimees(enveloppes: Enveloppe[]): void {
  AsyncStorage.setItem(
    CLE_BACKUP_ENVELOPPES_SUPPRIMEES,
    JSON.stringify({ horodatage: new Date().toISOString(), enveloppes }),
  ).catch((e) => {
    console.warn(
      "[store] Sauvegarde de secours des enveloppes supprimées a échoué :",
      e,
    );
  });
}

// RÈGLE À NE JAMAIS CASSER — PROTECTION DES DONNÉES D'ÉPARGNE : un objectif
// représente de l'argent mis de côté par l'utilisateur (actuel/cible) —
// même filet de secours que les enveloppes (cf. sauvegarderEnveloppesSupprimees
// juste au-dessus), même slot unique écrasé à chaque suppression (pas une
// corbeille utilisateur, un filet de débogage/support best-effort).
const CLE_BACKUP_OBJECTIFS_SUPPRIMES = "vista_backup_objectifs_supprimes";

function sauvegarderObjectifsSupprimes(objectifs: Objectif[]): void {
  AsyncStorage.setItem(
    CLE_BACKUP_OBJECTIFS_SUPPRIMES,
    JSON.stringify({ horodatage: new Date().toISOString(), objectifs }),
  ).catch((e) => {
    console.warn(
      "[store] Sauvegarde de secours des objectifs supprimés a échoué :",
      e,
    );
  });
}

// RÈGLE À NE JAMAIS CASSER — FILET DE SECOURS CONTRE UNE PERTE DE depense EN
// MÉMOIRE : cf. RÈGLE en tête de fichier (hot-reload/Fast Refresh réinitialise
// `etat` au niveau module). Miroir local, par compte ET par enveloppe, de la
// dernière valeur de depense réellement appliquée via appliquerEnveloppes()
// — écrit ICI uniquement, le seul endroit qui pousse un changement de
// depense vers Supabase (jamais dans chargerEnveloppes(), qui ne fait que
// LIRE), y compris quand depense légitimement revient à 0 (archivage
// mensuel) : le cache reste ainsi TOUJOURS synchronisé avec ce qui vient
// d'être écrit, jamais une valeur figée d'un mois précédent qui pourrait
// être restaurée à tort. Lu uniquement par chargerEnveloppes() en cas
// d'incohérence base=0/cache>0 détectée au rechargement (cf. RÈGLE
// là-bas). Best-effort partout, jamais bloquant, jamais de throw.
function cleDepenseCache(userId: string, enveloppeId: string): string {
  return `vista_depenses_${userId}_${enveloppeId}`;
}

function sauvegarderDepenseCache(
  userId: string,
  enveloppeId: string,
  depense: number,
): void {
  AsyncStorage.setItem(
    cleDepenseCache(userId, enveloppeId),
    JSON.stringify({ depense, sauvegardeLe: new Date().toISOString() }),
  ).catch(() => {
    // Best-effort : ce cache n'est qu'un filet de secours, une erreur
    // d'écriture locale ne doit jamais perturber l'app.
  });
}

async function lireDepenseCache(
  userId: string,
  enveloppeId: string,
): Promise<{ depense: number; sauvegardeLe: string } | null> {
  try {
    const brut = await AsyncStorage.getItem(cleDepenseCache(userId, enveloppeId));
    if (!brut) return null;
    const valeur = JSON.parse(brut);
    if (
      typeof valeur?.depense !== "number" ||
      typeof valeur?.sauvegardeLe !== "string"
    ) {
      return null;
    }
    return valeur;
  } catch {
    return null;
  }
}

// RÈGLE À NE JAMAIS CASSER — FENÊTRE DE FRAÎCHEUR DU CACHE, JAMAIS ÉTENDUE :
// au-delà, une valeur en cache n'est JAMAIS restaurée automatiquement, même
// positive alors que la base indique 0. Sans cette limite, un appareil
// resynchronisé après une longue absence — pendant laquelle un AUTRE
// appareil aurait légitimement modifié ou remis à zéro (archivage mensuel)
// cette même enveloppe — écraserait une donnée à jour avec une valeur
// locale obsolète : le cache local n'est une source fiable que pour un
// incident survenu PENDANT la session en cours (hot-reload), jamais pour
// une synchronisation multi-appareils sur la durée.
const FRAICHEUR_CACHE_DEPENSE_MS = 24 * 60 * 60 * 1000;

// RÈGLE À NE JAMAIS CASSER — PROTECTION DONNÉES : cette fonction est la
// plus dangereuse du fichier — elle supprime en base TOUTE enveloppe
// absente du tableau reçu, cf. RÈGLE DE SÉCURITÉ en tête de fichier.
function appliquerEnveloppes(
  nouvellesEnveloppes: Enveloppe[],
  options?: { remiseAZeroAutorisee?: boolean },
) {
  const anciennes = etat.enveloppes;

  // RÈGLE À NE JAMAIS CASSER : un tableau VIDE reçu alors que l'état
  // précédent NE L'ÉTAIT PAS est traité comme une anomalie (bug, race
  // condition, appel avant hydratation complète des données) plutôt
  // qu'une action utilisateur légitime — supprimer TOUTES les catégories
  // d'un coup n'a aucun parcours UI dédié dans l'app (contrairement à
  // supprimer UNE catégorie via modifierEnveloppes, qui reste un tableau
  // non vide de longueur n-1 et n'est jamais bloqué par ce garde-fou).
  // Opération annulée AVANT tout setEtat : jamais un flash local d'une
  // liste vide, jamais un appel Supabase déclenché.
  if (nouvellesEnveloppes.length === 0 && anciennes.length > 0) {
    console.warn(
      `[store] appliquerEnveloppes ANNULÉ : tableau vide reçu alors que ${anciennes.length} enveloppe(s) existaient — opération bloquée par sécurité, rien n'a été modifié.`,
    );
    signalerErreurSync(
      "Une anomalie a empêché la mise à jour de vos catégories — rien n'a été modifié.",
    );
    return;
  }

  // RÈGLE À NE JAMAIS CASSER — AUCUNE REMISE À ZÉRO EN MASSE NON EXPLICITE :
  // détecte, PAR LOT plutôt que par enveloppe individuelle, le signal d'une
  // perte de donnée accidentelle (cf. RÈGLE en tête de fichier) plutôt
  // qu'une action utilisateur légitime. Volontairement PAS un test par
  // enveloppe unique ("cette catégorie était >0, la voilà à 0 → suspect") :
  // supprimer la dernière transaction d'UNE catégorie fait légitimement
  // retomber SA depense à 0 (cf. point 1 de la RÈGLE en tête de fichier,
  // "action explicite de l'utilisateur") — un garde-fou par enveloppe
  // bloquerait ce cas normal en permanence. Une remise à zéro simultanée
  // d'une PART IMPORTANTE des catégories Variable jusque-là positives, en
  // revanche, n'a aucun parcours utilisateur légitime en un seul appel —
  // seul archiverMoisActuelInterne le fait, et passe explicitement
  // `{ remiseAZeroAutorisee: true }` pour court-circuiter ce garde-fou.
  if (!options?.remiseAZeroAutorisee) {
    const positivesAvant = anciennes.filter(
      (a) => a.type === "Variable" && a.depense > 0,
    );
    const remisesAZeroSuspectes = positivesAvant.filter((a) => {
      const nouvelle = nouvellesEnveloppes.find((n) => n.id === a.id);
      return nouvelle && nouvelle.depense === 0;
    });
    const seuilSuspect = Math.max(2, Math.ceil(positivesAvant.length * 0.5));
    if (positivesAvant.length > 0 && remisesAZeroSuspectes.length >= seuilSuspect) {
      console.warn(
        `[store] appliquerEnveloppes : remise à zéro en masse suspectée sur ${remisesAZeroSuspectes.length}/${positivesAvant.length} enveloppe(s) Variable (ids : ${remisesAZeroSuspectes.map((e) => e.id).join(", ")}) — valeurs précédentes conservées.`,
      );
      signalerErreurSync(
        "Une anomalie a empêché la remise à zéro de plusieurs catégories — anciennes valeurs conservées.",
      );
      journaliserOperationAudit("remise_a_zero_bloquee", {
        nbSuspectes: remisesAZeroSuspectes.length,
        noms: remisesAZeroSuspectes.map((e) => e.nom),
      });
      const idsSuspects = new Set(remisesAZeroSuspectes.map((e) => e.id));
      nouvellesEnveloppes = nouvellesEnveloppes.map((n) => {
        if (!idsSuspects.has(n.id)) return n;
        const ancienne = anciennes.find((a) => a.id === n.id)!;
        return { ...n, depense: ancienne.depense };
      });
    }
  }

  setEtat({ enveloppes: nouvellesEnveloppes });

  if (etat.userId) {
    const userIdCache = etat.userId;
    nouvellesEnveloppes.forEach((e) => {
      const ancienne = anciennes.find((a) => a.id === e.id);
      if (ancienne && ancienne.depense === e.depense) return;
      sauvegarderDepenseCache(userIdCache, e.id, e.depense);
    });
  }

  const idsNouvelles = new Set(nouvellesEnveloppes.map((e) => e.id));
  const enveloppesASupprimer = anciennes.filter((e) => !idsNouvelles.has(e.id));

  if (enveloppesASupprimer.length > 0) {
    console.warn(
      `[store] appliquerEnveloppes : suppression de ${enveloppesASupprimer.length} enveloppe(s) — ids : ${enveloppesASupprimer.map((e) => e.id).join(", ")}.`,
    );
    sauvegarderEnveloppesSupprimees(enveloppesASupprimer);
    journaliserOperationAudit("suppression_enveloppes", {
      nb: enveloppesASupprimer.length,
      ids: enveloppesASupprimer.map((e) => e.id),
      noms: enveloppesASupprimer.map((e) => e.nom),
    });
  }

  enveloppesASupprimer.forEach((e) => {
    // RÈGLE : double vérification defense-in-depth AU-DELÀ des policies
    // RLS Supabase (censées déjà scoper par user_id côté serveur, cf.
    // RÈGLE DE SÉCURITÉ en tête de fichier) — on revérifie ici qu'un
    // utilisateur est bien connecté et on ajoute explicitement le filtre
    // user_id à la requête, jamais un simple .eq("id", ...) seul.
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) {
        console.warn(
          `[store] Suppression de l'enveloppe ${e.id} annulée : aucun utilisateur connecté.`,
        );
        return;
      }
      supabase
        .from("enveloppes")
        .delete()
        .eq("id", e.id)
        .eq("user_id", user.id)
        .then(({ error }) => {
          if (error) {
            console.error("Supabase delete enveloppe a échoué :", error);
            signalerErreurSync(
              `Impossible de supprimer la catégorie : ${error.message}`,
            );
          }
        });
    });
  });

  nouvellesEnveloppes.forEach((e) => {
    const ancienne = anciennes.find((a) => a.id === e.id);
    if (!ancienne || enveloppesEgales(ancienne, e)) return;
    // RÈGLE À NE JAMAIS CASSER — DEFENSE-IN-DEPTH (corrigé le 2026-10-02,
    // trouvé par security-auditor en marge de la revue de
    // Enveloppe.montantHabituel) : même garde que la suppression
    // juste au-dessus (`.eq("user_id", user.id)` explicite, jamais RLS
    // seule) — ce chemin UPDATE, commun à TOUS les champs d'`enveloppes`
    // (budget, couleur, montant_habituel...), en était dépourvu depuis
    // l'origine, en écart avec la RÈGLE DE SÉCURITÉ en tête de ce fichier.
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) {
        console.warn(
          `[store] Mise à jour de l'enveloppe ${e.id} annulée : aucun utilisateur connecté.`,
        );
        return;
      }
      supabase
        .from("enveloppes")
        .update(enveloppeVersColonnes(e))
        .eq("id", e.id)
        .eq("user_id", user.id)
        .then(({ error }) => {
          if (error) {
            console.error("Supabase update enveloppe a échoué :", error);
            signalerErreurSync(
              `Impossible de sauvegarder la catégorie : ${error.message}`,
            );
          }
        });
    });
  });
}

type ObjectifRow = {
  id: string;
  user_id: string;
  nom: string;
  cible: number;
  actuel: number;
  couleur: string;
  recurrent: boolean | null;
  montant_mensuel: number | null;
  jour_du_mois: number | null;
  dernier_versement_mois: number | null;
  dernier_versement_annee: number | null;
  contribution_mois: number | null;
  ferme: boolean | null;
  // Suppression douce (P071, migration 20261011090000) : non nul = objectif
  // supprimé par l'utilisateur, jamais chargé dans etat.objectifs.
  supprime_le?: string | null;
};

function objectifDepuisLigne(l: ObjectifRow): Objectif {
  return {
    id: l.id,
    nom: l.nom,
    cible: l.cible,
    actuel: l.actuel,
    couleur: l.couleur || COULEUR_PAR_DEFAUT,
    recurrent: l.recurrent ?? undefined,
    montantMensuel: l.montant_mensuel ?? undefined,
    jourDuMois: l.jour_du_mois ?? undefined,
    dernierVersement:
      l.dernier_versement_mois !== null && l.dernier_versement_annee !== null
        ? { mois: l.dernier_versement_mois, annee: l.dernier_versement_annee }
        : null,
    contributionMois: l.contribution_mois ?? 0,
    ferme: l.ferme ?? undefined,
  };
}

function objectifVersColonnes(o: Omit<Objectif, "id">) {
  return {
    nom: texteSecurise(o.nom),
    cible: montantSecurise(o.cible),
    actuel: montantSecurise(o.actuel),
    couleur: o.couleur,
    recurrent: o.recurrent ?? null,
    montant_mensuel: o.montantMensuel != null ? montantSecurise(o.montantMensuel) : null,
    jour_du_mois: o.jourDuMois ?? null,
    dernier_versement_mois: o.dernierVersement?.mois ?? null,
    dernier_versement_annee: o.dernierVersement?.annee ?? null,
    contribution_mois: montantSecurise(o.contributionMois ?? 0),
    ferme: o.ferme ?? false,
  };
}

function majObjectifSupabase(id: string, colonnes: Record<string, unknown>) {
  supabase
    .from("objectifs")
    .update(colonnes)
    .eq("id", id)
    .then(({ error }) => {
      if (error) {
        console.error("Supabase update objectif a échoué :", error);
        signalerErreurSync(
          `Impossible de sauvegarder l'objectif : ${error.message}`,
        );
      }
    });
}

type EvenementRow = {
  id: string;
  user_id: string;
  nom: string;
  date: string;
  date_fin: string | null;
  heure: string;
  duree: number;
  couleur: string;
  est_financier: boolean;
  montant: number | null;
  categorie_liee: string | null;
  recurrent: boolean | null;
  frequence: "jour" | "semaine" | "mois" | "an" | null;
  toute_la_journee: boolean | null;
  notifier_actif: boolean | null;
  montant_applique: boolean | null;
  visibilite: string | null;
  // Absente tant que la migration 20261110130000 n'est pas exécutée.
  est_demo?: boolean | null;
};

function heureDepuisColonneSupabase(heure: string): string {
  const [hStr, mStr] = heure.split(":");
  const h = parseInt(hStr, 10) || 0;
  const m = parseInt(mStr, 10) || 0;
  return `${h}h${String(m).padStart(2, "0")}`;
}

function heureVersColonneSupabase(heure: string): string {
  const [hStr, mStr] = heure.split(/[h:]/);
  const h = Math.min(23, Math.max(0, parseInt(hStr, 10) || 0));
  const m = Math.min(59, Math.max(0, parseInt(mStr, 10) || 0));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function evenementDepuisLigne(l: EvenementRow): Evenement {
  return {
    id: l.id,
    nom: l.nom,
    date: l.date,
    dateFin: l.date_fin ?? undefined,
    heure: heureDepuisColonneSupabase(l.heure),
    duree: l.duree,
    couleur: l.couleur || COULEUR_PAR_DEFAUT,
    estFinancier: l.est_financier,
    montant: l.montant ?? undefined,
    categorieLiee: l.categorie_liee ?? undefined,
    recurrent: l.recurrent ?? undefined,
    frequence: l.frequence ?? undefined,
    touteLaJournee: l.toute_la_journee ?? undefined,
    notifierActif: l.notifier_actif ?? undefined,
    montantApplique: l.montant_applique ?? undefined,
    visibilite: l.visibilite === "personnel" ? "personnel" : "commun",
    estDemo: l.est_demo === true,
  };
}

function evenementVersColonnes(e: Omit<Evenement, "id">) {
  return {
    nom: texteSecurise(e.nom),
    date: e.date,
    date_fin: e.dateFin ?? null,
    heure: heureVersColonneSupabase(e.heure),
    duree: e.duree,
    couleur: e.couleur,
    est_financier: e.estFinancier,
    montant: e.montant != null ? montantSecurise(e.montant) : null,
    categorie_liee: e.categorieLiee ?? null,
    recurrent: e.recurrent ?? null,
    frequence: e.frequence ?? null,
    toute_la_journee: e.touteLaJournee ?? null,
    notifier_actif: e.notifierActif ?? null,
    montant_applique: e.montantApplique ?? null,
    visibilite: e.visibilite ?? "commun",
  };
}

function majEvenementSupabase(id: string, colonnes: Record<string, unknown>) {
  supabase
    .from("evenements")
    .update(colonnes)
    .eq("id", id)
    .then(({ error }) => {
      if (error) {
        console.error("Supabase update evenement a échoué :", error);
        signalerErreurSync(
          `Impossible de sauvegarder l'événement : ${error.message}`,
        );
      }
    });
}

type TransactionRow = {
  id: string;
  user_id: string;
  enveloppe_id: string;
  nom: string;
  montant: number;
  date: string;
  attribue_a: "personnel" | "commun" | null;
};

function transactionDepuisLigne(l: TransactionRow): Transaction {
  return {
    id: l.id,
    nom: l.nom,
    montant: l.montant,
    enveloppeId: l.enveloppe_id,
    date: l.date,
    attribueA: l.attribue_a ?? "personnel",
  };
}

type ModeleDepenseRow = {
  id: string;
  user_id: string;
  enveloppe_id: string;
  nom: string;
  montant: number | null;
};

function modeleDepenseDepuisLigne(l: ModeleDepenseRow): ModeleDepense {
  return {
    id: l.id,
    nom: l.nom,
    montant: l.montant,
    enveloppeId: l.enveloppe_id,
  };
}

function modeleDepenseVersColonnes(m: Omit<ModeleDepense, "id">) {
  return {
    enveloppe_id: m.enveloppeId,
    nom: texteSecurise(m.nom),
    montant: m.montant != null ? montantSecurise(m.montant) : null,
  };
}

type PaiementHistoriqueRow = {
  id: string;
  user_id: string;
  enveloppe_id: string;
  nom: string;
  montant: number;
  date: string;
  couleur: string;
};

function paiementHistoriqueDepuisLigne(
  l: PaiementHistoriqueRow,
): PaiementHistorique {
  return {
    id: l.id,
    enveloppeId: l.enveloppe_id,
    nom: l.nom,
    montant: l.montant,
    date: l.date,
    couleur: l.couleur || COULEUR_PAR_DEFAUT,
  };
}

function paiementHistoriqueVersColonnes(p: Omit<PaiementHistorique, "id">) {
  return {
    enveloppe_id: p.enveloppeId,
    nom: texteSecurise(p.nom),
    montant: montantSecurise(p.montant),
    date: p.date,
    couleur: p.couleur,
  };
}

async function ajouterPaiementHistoriqueInterne(
  champs: Omit<PaiementHistorique, "id">,
) {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      console.error(
        "Historisation du paiement refusée : aucun utilisateur connecté.",
      );
      signalerErreurSync("Tu dois être connecté pour historiser un paiement.");
      return;
    }

    const { data, error } = await supabase
      .from("historique_paiements")
      .insert({ ...paiementHistoriqueVersColonnes(champs), user_id: user.id })
      .select()
      .single();

    if (error || !data) {
      console.error("Supabase insert historique_paiements a échoué :", error);
      signalerErreurSync(
        error
          ? `Impossible d'enregistrer le paiement : ${error.message}`
          : "Impossible d'enregistrer le paiement : réponse vide de Supabase.",
      );
      return;
    }

    const nouveau = paiementHistoriqueDepuisLigne(data);
    setEtat({ historiquePaiements: [...etat.historiquePaiements, nouveau] });
  } catch (e) {
    console.error("Historisation du paiement a échoué :", e);
    signalerErreurSync(
      "Impossible d'enregistrer le paiement : problème de connexion.",
    );
  }
}

function transactionVersColonnes(t: Omit<Transaction, "id">) {
  return {
    enveloppe_id: t.enveloppeId,
    nom: texteSecurise(t.nom),
    montant: montantSecurise(t.montant),
    date: t.date,
    attribue_a: t.attribueA ?? "personnel",
  };
}

// RÈGLE : retourne la promesse (au lieu d'un fire-and-forget pur) pour que
// archiverMoisActuelInterneCoeur puisse l'`await` (cf. RÈGLE P008 plus bas)
// — comportement inchangé pour ses autres appelants, qui continuent de ne
// pas l'attendre.
function majDernierMoisArchiveSupabase(mois: number, annee: number) {
  return supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    return supabase
      .from("profils")
      .update({
        dernier_mois_archive_mois: mois,
        dernier_mois_archive_annee: annee,
      })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error(
            "Supabase update dernier_mois_archive a échoué :",
            error,
          );
          signalerErreurSync(
            `Impossible de sauvegarder l'état d'archivage : ${error.message}`,
          );
        }
      });
  });
}

async function enregistrerSnapshotMoisSupabase(params: {
  mois: number;
  annee: number;
  epargne: number;
  disponible: number;
  totalDepense: number;
  enveloppes: SnapshotEnveloppe[];
  objectifs: SnapshotObjectif[];
}): Promise<string | null> {
  // RÈGLE À NE JAMAIS CASSER — GARDE CONTRE LA RACE AU DÉMARRAGE : dernier
  // rempart avant tout appel réseau, même si les deux appelants
  // (archiverMoisActuelInterne, verifierArchivageMoisInterne) gardent déjà
  // sur etat.userId — cf. RÈGLE détaillée sur etat.userId plus haut dans ce
  // fichier. Redondant par construction, jamais superflu : cette fonction
  // ne doit JAMAIS dépendre de la discipline de ses appelants pour rester
  // sûre.
  if (!etat.userId) {
    console.error(
      "Archivage du mois refusé : aucun utilisateur connecté (userId non résolu).",
    );
    return null;
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      console.error("Archivage du mois refusé : aucun utilisateur connecté.");
      signalerErreurSync("Tu dois être connecté pour archiver le mois.");
      return null;
    }

    // RÈGLE À NE JAMAIS CASSER — UPSERT, JAMAIS UN INSERT NU : deux appels
    // concurrents à archiverMoisActuelInterne pour le MÊME mois (course au
    // démarrage — verifierArchivageMoisInterne tourne au montage + à
    // l'intervalle + à chaque retour au premier plan, cf. RÈGLE sur
    // etat.userId plus haut) provoquaient une erreur "duplicate key" sur la
    // contrainte unique (user_id, mois, annee) — bug confirmé. Idempotent
    // par construction : si le snapshot existe déjà pour ce mois, il est
    // mis à jour avec les valeurs actuelles plutôt que de planter.
    const { data, error } = await supabase
      .from("snapshots_mois")
      .upsert(
        {
          user_id: user.id,
          mois: params.mois,
          annee: params.annee,
          epargne: params.epargne,
          disponible: params.disponible,
          total_depense: params.totalDepense,
        },
        { onConflict: "user_id,mois,annee" },
      )
      .select()
      .single();

    if (error || !data) {
      console.error("Supabase upsert snapshots_mois a échoué :", error);
      signalerErreurSync(
        error
          ? `Impossible d'archiver le mois : ${error.message}`
          : "Impossible d'archiver le mois : réponse vide de Supabase.",
      );
      return null;
    }

    const snapshotId: string = data.id;

    // RÈGLE À NE JAMAIS CASSER — INSÉRER PUIS SEULEMENT ENSUITE SUPPRIMER
    // L'ANCIEN, JAMAIS L'INVERSE (point 2/4 de la RÈGLE "Sécurité maximale"
    // du 2026-09-01) : l'ancienne version faisait DELETE puis INSERT — un
    // échec réseau/Supabase entre les deux (delete réussi, insert échoué)
    // laissait le snapshot sans AUCUN détail, silencieusement, sans
    // possibilité de rollback puisque l'ancien contenu était déjà perdu.
    // Corrigé : les anciennes lignes de détail sont conservées jusqu'à ce
    // que les nouvelles soient insérées ET vérifiées (comptage exact) — à
    // aucun instant un snapshot ayant déjà du détail ne se retrouve vide.
    const { data: ancienesLignesEnv, error: erreurLectureEnv } = await supabase
      .from("snapshot_enveloppes")
      .select("id")
      .eq("snapshot_mois_id", snapshotId);
    if (erreurLectureEnv) {
      console.error(
        "[store] Lecture des lignes snapshot_enveloppes existantes a échoué :",
        erreurLectureEnv,
      );
    }
    const idsAnciennesLignesEnv = (ancienesLignesEnv ?? []).map((l) => l.id);

    // RÈGLE À NE JAMAIS CASSER — PROTECTION CONTRE L'ÉCRASEMENT PAR DES
    // DONNÉES MOINS COMPLÈTES : si un détail existe déjà pour ce snapshot
    // avec PLUS de lignes que ce qu'on s'apprête à écrire, refuse
    // l'opération ENTIÈRE plutôt que de risquer de remplacer un archivage
    // complet par un partiel (ex: appel concurrent avec un etat.enveloppes
    // pas encore complètement hydraté). Un nombre égal ou supérieur reste
    // autorisé (retry légitime, cf. RÈGLE UPSERT plus haut).
    if (
      idsAnciennesLignesEnv.length > 0 &&
      idsAnciennesLignesEnv.length > params.enveloppes.length
    ) {
      console.error(
        `[store] Snapshot ${snapshotId} : ${idsAnciennesLignesEnv.length} ligne(s) de catégories déjà archivées, seulement ${params.enveloppes.length} nouvelle(s) fournie(s) — snapshot potentiellement incomplet, archivage annulé, rien n'a été modifié.`,
      );
      signalerErreurSync(
        "Impossible d'archiver le mois : les données semblent incomplètes par rapport à un archivage déjà existant.",
      );
      return null;
    }

    if (params.enveloppes.length > 0) {
      const { data: lignesInserees, error: erreurEnv } = await supabase
        .from("snapshot_enveloppes")
        .insert(
          params.enveloppes.map((e) => ({
            snapshot_mois_id: snapshotId,
            enveloppe_id: e.id,
            nom: e.nom,
            depense: e.depense,
            budget: e.budget,
            couleur: e.couleur,
            type: e.type,
          })),
        )
        .select();
      if (
        erreurEnv ||
        !lignesInserees ||
        lignesInserees.length !== params.enveloppes.length
      ) {
        console.error(
          "Supabase insert snapshot_enveloppes a échoué ou incomplet :",
          erreurEnv,
          `attendu=${params.enveloppes.length} inséré=${lignesInserees?.length ?? 0}`,
        );
        signalerErreurSync(
          erreurEnv
            ? `Impossible d'archiver le détail des catégories : ${erreurEnv.message}`
            : "Impossible d'archiver le détail des catégories : insertion incomplète.",
        );
        return null;
      }
      if (idsAnciennesLignesEnv.length > 0) {
        await supabase
          .from("snapshot_enveloppes")
          .delete()
          .in("id", idsAnciennesLignesEnv);
      }
    } else if (idsAnciennesLignesEnv.length > 0) {
      // Un détail existant avait des lignes, la nouvelle liste est vide :
      // ne jamais vider un détail déjà archivé, cf. RÈGLE ci-dessus.
      console.error(
        `[store] Snapshot ${snapshotId} : ${idsAnciennesLignesEnv.length} ligne(s) déjà archivées, 0 nouvelle fournie — archivage annulé, rien n'a été modifié.`,
      );
      signalerErreurSync(
        "Impossible d'archiver le mois : aucune catégorie à archiver alors qu'un archivage existant en contient.",
      );
      return null;
    }

    const { data: anciennesLignesObj, error: erreurLectureObj } =
      await supabase
        .from("snapshot_objectifs")
        .select("id")
        .eq("snapshot_mois_id", snapshotId);
    if (erreurLectureObj) {
      console.error(
        "[store] Lecture des lignes snapshot_objectifs existantes a échoué :",
        erreurLectureObj,
      );
    }
    const idsAnciennesLignesObj = (anciennesLignesObj ?? []).map((l) => l.id);

    if (
      idsAnciennesLignesObj.length > 0 &&
      idsAnciennesLignesObj.length > params.objectifs.length
    ) {
      console.error(
        `[store] Snapshot ${snapshotId} : ${idsAnciennesLignesObj.length} objectif(s) déjà archivé(s), seulement ${params.objectifs.length} nouveau(x) fourni(s) — archivage annulé, rien n'a été modifié.`,
      );
      signalerErreurSync(
        "Impossible d'archiver le mois : les objectifs semblent incomplets par rapport à un archivage déjà existant.",
      );
      return null;
    }

    if (params.objectifs.length > 0) {
      const { data: lignesInserees, error: erreurObj } = await supabase
        .from("snapshot_objectifs")
        .insert(
          params.objectifs.map((o) => ({
            snapshot_mois_id: snapshotId,
            objectif_id: o.id,
            nom: o.nom,
            actuel: o.actuel,
            cible: o.cible,
          })),
        )
        .select();
      if (
        erreurObj ||
        !lignesInserees ||
        lignesInserees.length !== params.objectifs.length
      ) {
        console.error(
          "Supabase insert snapshot_objectifs a échoué ou incomplet :",
          erreurObj,
          `attendu=${params.objectifs.length} inséré=${lignesInserees?.length ?? 0}`,
        );
        signalerErreurSync(
          erreurObj
            ? `Impossible d'archiver le détail des objectifs : ${erreurObj.message}`
            : "Impossible d'archiver le détail des objectifs : insertion incomplète.",
        );
        return null;
      }
      if (idsAnciennesLignesObj.length > 0) {
        await supabase
          .from("snapshot_objectifs")
          .delete()
          .in("id", idsAnciennesLignesObj);
      }
    } else if (idsAnciennesLignesObj.length > 0) {
      // Liste d'objectifs vide légitime (compte sans objectif) : purge
      // simplement l'ancien détail, contrairement aux enveloppes ci-dessus
      // qui ne devraient jamais être vides pour un archivage réel.
      await supabase
        .from("snapshot_objectifs")
        .delete()
        .in("id", idsAnciennesLignesObj);
    }

    return snapshotId;
  } catch (e) {
    console.error("Archivage du mois a échoué :", e);
    signalerErreurSync(
      "Impossible d'archiver le mois : problème de connexion.",
    );
    return null;
  }
}

// RÈGLE À NE JAMAIS CASSER — LOG D'AUDIT, JAMAIS UNE CONDITION DE SUCCÈS :
// point 5 de la RÈGLE "Sécurité maximale" du 2026-09-01 — journalise les
// opérations destructives (archivage, remise à zéro bloquée, suppression
// d'enveloppes) dans public.audit_operations pour pouvoir reconstituer après
// coup ce qui s'est passé en cas d'incident. Appelée APRÈS que l'opération a
// réussi ou échoué, jamais avant, et jamais awaited par un appelant qui en
// dépendrait pour continuer — un échec de journalisation ne doit JAMAIS
// bloquer ni annuler l'opération qu'elle décrit. Aucune ligne de cette table
// n'est jamais supprimée par l'app (cf. RLS de la migration
// supabase/migrations/20260901090000_audit_operations.sql : select/insert
// uniquement, aucune policy update/delete exposée).
function journaliserOperationAudit(
  operation: string,
  details: Record<string, unknown>,
): void {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("audit_operations")
      .insert({ user_id: user.id, operation, details })
      .then(({ error }) => {
        if (error) {
          console.error(
            `[store] Journalisation d'audit "${operation}" a échoué :`,
            error,
          );
        }
      });
  });
}

// RÈGLE À NE JAMAIS CASSER — RENOMMAGE GLOBAL PAR NOM, CORPS PARTAGÉ
// (extrait le 2026-12-06 de renommerCategoriePartout, comportement
// inchangé) : enveloppes + snapshot_enveloppes + evenements.categorie_liee,
// cf. RÈGLES ci-dessous. SANS contrôle de doublon : chaque appelant le fait
// AVANT (renommerCategoriePartout : collision → refus ;
// fusionnerCategorieSupprimee : le doublon est précisément la cible de la
// fusion, confirmée par l'utilisateur).
async function renommerParNomInterne(ancienNom: string, nom: string): Promise<boolean> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      console.error(
        "Renommage de catégorie refusé : aucun utilisateur connecté.",
      );
      signalerErreurSync("Tu dois être connecté pour renommer une catégorie.");
      return false;
    }

    const { error: erreurEnveloppes } = await supabase
      .from("enveloppes")
      .update({ nom })
      .eq("user_id", user.id)
      .eq("nom", ancienNom);
    if (erreurEnveloppes) {
      console.error(
        "Supabase update enveloppes (renommage global) a échoué :",
        erreurEnveloppes,
      );
      signalerErreurSync(
        `Impossible de renommer la catégorie : ${erreurEnveloppes.message}`,
      );
      return false;
    }

    // RÈGLE : snapshot_enveloppes n'a pas de colonne user_id directe
    // (scopée via snapshot_mois_id → snapshots_mois.user_id) — on
    // restreint donc explicitement aux snapshotIds déjà chargés pour
    // CET utilisateur (etat.historiquesMois, lui-même chargé scopé par
    // user_id dans chargerHistoriquesMois), jamais un update sans borne.
    const snapshotIds = etat.historiquesMois.map((s) => s.id);
    if (snapshotIds.length > 0) {
      const { error: erreurSnapshots } = await supabase
        .from("snapshot_enveloppes")
        .update({ nom })
        .in("snapshot_mois_id", snapshotIds)
        .eq("nom", ancienNom);
      if (erreurSnapshots) {
        console.error(
          "Supabase update snapshot_enveloppes (renommage global) a échoué :",
          erreurSnapshots,
        );
        signalerErreurSync(
          `Impossible de renommer la catégorie dans l'historique : ${erreurSnapshots.message}`,
        );
        return false;
      }
    }

    // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-16 (bug P024) :
    // `categorieLiee` (Planning) lie un événement à une catégorie PAR
    // NOM, pas par id — sans cette mise à jour, un événement financier
    // lié à `ancienNom` continuait de référencer un nom qui n'existe
    // plus après renommage, `verifierEvenementsFinanciersInterne`
    // (plus haut dans ce fichier) ne trouvait alors plus jamais
    // d'enveloppe à créditer pour lui, et le forecast disparaissait
    // silencieusement et définitivement (marqué "appliqué" sans avoir
    // réellement crédité quoi que ce soit). Même geste que pour
    // `enveloppes`/`snapshot_enveloppes` ci-dessus : la donnée
    // "ancienNom" doit être remplacée PARTOUT, pas seulement côté
    // catégorie. Pas de filtre `.eq("user_id", ...)` ici — RÈGLE de
    // CLAUDE.md : `evenements` est la seule table à écriture cross-
    // compte RLS volontaire (événements "commun"), un tel filtre
    // exclurait silencieusement ces lignes sans erreur.
    const { error: erreurEvenements } = await supabase
      .from("evenements")
      .update({ categorie_liee: nom })
      .eq("categorie_liee", ancienNom);
    if (erreurEvenements) {
      console.error(
        "Supabase update evenements.categorie_liee (renommage global) a échoué :",
        erreurEvenements,
      );
      signalerErreurSync(
        `Impossible de mettre à jour les événements liés à cette catégorie : ${erreurEvenements.message}`,
      );
      return false;
    }

    setEtat({
      enveloppes: etat.enveloppes.map((e) =>
        e.nom === ancienNom ? { ...e, nom } : e,
      ),
      historiquesMois: etat.historiquesMois.map((s) => ({
        ...s,
        enveloppes: s.enveloppes.map((e) =>
          e.nom === ancienNom ? { ...e, nom } : e,
        ),
      })),
      evenements: etat.evenements.map((e) =>
        e.categorieLiee === ancienNom ? { ...e, categorieLiee: nom } : e,
      ),
    });
    return true;
  } catch (e) {
    console.error("Renommage global de catégorie a échoué :", e);
    signalerErreurSync(
      "Impossible de renommer la catégorie : problème de connexion.",
    );
    return false;
  }
}

// Analyse d'une fusion de catégorie supprimée — cf. RÈGLE sur
// fusionnerCategorieSupprimee (objet du store). Lecture seule.
type AnalyseFusionCategorie = {
  cibleId: string;
  cibleNom: string;
  sourceIds: string[];
  nbTransactions: number;
};
function analyserFusionCategorieInterne(
  ancienNom: string,
  nouveauNom: string,
): AnalyseFusionCategorie | null {
  const nom = texteSecurise(nouveauNom);
  if (!nom || nom === ancienNom) return null;
  const sources = etat.enveloppes.filter((e) => e.nom === ancienNom);
  if (sources.some((e) => !e.supprimeeLe)) return null;
  const nomNormalise = nom.trim().toLowerCase();
  const maintenant = new Date();
  const cibles = etat.enveloppes.filter(
    (e) =>
      e.nom !== ancienNom &&
      e.nom.trim().toLowerCase() === nomNormalise &&
      nomReserveParInterne(e, maintenant.getFullYear(), maintenant.getMonth()),
  );
  if (cibles.length !== 1) return null;
  const cible = cibles[0];
  if (sources.some((e) => e.type !== cible.type)) return null;
  // Catégorie connue seulement des archives (sources vides) : même contrôle
  // de type sur ses lignes archivées (jamais une Entrée sous le nom d'une
  // Variable, ni l'inverse).
  const lignesArchivees = etat.historiquesMois.flatMap((h) =>
    h.enveloppes.filter((e) => e.nom === ancienNom),
  );
  if (lignesArchivees.some((e) => e.type !== cible.type)) return null;
  const sourceIds = sources.map((e) => e.id);
  // Seules les transactions des mois NON archivés sont déplacées (cf. RÈGLE
  // sur fusionnerCategorieSupprimee).
  const nbTransactions = etat.transactions.filter(
    (t) => sourceIds.includes(t.enveloppeId) && !snapshotArchiveDeDate(t.date),
  ).length;
  return { cibleId: cible.id, cibleNom: cible.nom, sourceIds, nbTransactions };
}

// RÈGLE À NE JAMAIS CASSER — DÉPENSE D'UN MOIS ARCHIVÉ (P087, demande du
// 2026-11-10) : ajouter/modifier/supprimer une transaction datée d'un mois
// déjà archivé ne touche JAMAIS `depense` vivant (qui ne représente que le
// mois en cours) — son effet est reporté sur le snapshot de ce mois
// (ligne snapshot_enveloppes de la catégorie + snapshots_mois.total_depense),
// PAR DELTA, jamais par recalcul complet (cf. CLAUDE.md : ne jamais écraser
// un snapshot avec des données moins complètes — la ligne peut contenir
// autre chose que des transactions, ex. seed invité, données pré-P034).
// `disponible`/`epargne` du snapshot ne bougent pas (une dépense n'y entre
// pas). La catégorie doit exister dans ce snapshot en tant que Variable —
// vérifié AVANT toute écriture (verifierDepenseArchivable). Le "Report du
// mois précédent" éventuellement créé à l'archivage n'est PAS recalculé.
function snapshotArchiveDeDate(date: string): SnapshotMois | undefined {
  const annee = Number(date.slice(0, 4));
  const mois = Number(date.slice(5, 7)) - 1;
  return etat.historiquesMois.find((s) => s.mois === mois && s.annee === annee);
}

function verifierDepenseArchivable(date: string, enveloppeId: string): string | null {
  const snap = snapshotArchiveDeDate(date);
  if (!snap) return null;
  const ligne = snap.enveloppes.find((e) => e.id === enveloppeId);
  if (!ligne || ligne.type !== "Variable") {
    return "Cette catégorie ne fait pas partie de ce mois archivé : choisis une catégorie de dépense de ce mois-là.";
  }
  return null;
}

async function ajusterSnapshotArchiveInterne(
  date: string,
  enveloppeId: string,
  delta: number,
): Promise<boolean> {
  const snap = snapshotArchiveDeDate(date);
  if (!snap || delta === 0) return true;
  const ligne = snap.enveloppes.find((e) => e.id === enveloppeId);
  if (!ligne) {
    signalerErreurSync("Impossible de mettre à jour l'historique : catégorie absente de ce mois.");
    return false;
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    signalerErreurSync("Tu dois être connecté pour modifier un mois passé.");
    return false;
  }
  const arrondi = (x: number) => Math.round(x * 100) / 100;
  const nouvelleDepense = arrondi(Math.max(0, ligne.depense + delta));
  const nouveauTotal = arrondi(snap.totalDepense + (nouvelleDepense - ligne.depense));

  const { error: erreurLigne } = await supabase
    .from("snapshot_enveloppes")
    .update({ depense: nouvelleDepense })
    .eq("snapshot_mois_id", snap.id)
    .eq("enveloppe_id", enveloppeId);
  if (erreurLigne) {
    console.error("Supabase update snapshot_enveloppes (mois passé) a échoué :", erreurLigne);
    signalerErreurSync(`Impossible de mettre à jour l'historique : ${erreurLigne.message}`);
    return false;
  }
  const { error: erreurTotal } = await supabase
    .from("snapshots_mois")
    .update({ total_depense: nouveauTotal })
    .eq("id", snap.id)
    .eq("user_id", user.id);
  if (erreurTotal) {
    console.error("Supabase update snapshots_mois (mois passé) a échoué :", erreurTotal);
    signalerErreurSync(`Impossible de mettre à jour le total du mois : ${erreurTotal.message}`);
    return false;
  }

  setEtat({
    historiquesMois: etat.historiquesMois.map((s) =>
      s.id === snap.id
        ? {
            ...s,
            totalDepense: nouveauTotal,
            enveloppes: s.enveloppes.map((e) =>
              e.id === enveloppeId ? { ...e, depense: nouvelleDepense } : e,
            ),
          }
        : s,
    ),
  });
  const snapMaj = etat.historiquesMois.find((s) => s.id === snap.id);
  if (snapMaj) proposerMajReportApresCorrection(snapMaj);
  journaliserOperationAudit("modification_snapshot_mois", {
    snapshotId: snap.id,
    mois: snap.mois,
    annee: snap.annee,
    enveloppeId,
    depenseAvant: ligne.depense,
    depenseApres: nouvelleDepense,
    totalAvant: snap.totalDepense,
    totalApres: nouveauTotal,
  });
  return true;
}

// RÈGLE À NE JAMAIS CASSER — REPORT APRÈS CORRECTION DU MOIS PRÉCÉDENT
// (P089, décision de Maëlys du 2026-11-10) : le "Report du mois précédent"
// créé à l'archivage vaut le reste réel du mois archivé
// (disponible − totalDepense, cf. resteReel dans archiverMoisActuelInterneCoeur).
// Après une correction de ce mois, on PROPOSE (etat.propositionReport) de
// l'aligner — jamais en silence : l'écran Budget demande « Ton report en
// [mois] passe de X € à Y €. Mettre à jour ? », et rien ne change sans
// accord (accepterPropositionReport). UNIQUEMENT si le mois corrigé est le
// mois précédent du mois en cours (mois suivant NON archivé) et qu'un
// report existe déjà dans le mois en cours : une correction plus ancienne
// ne recalcule jamais de report en chaîne, et aucun report n'est créé.
function proposerMajReportApresCorrection(snap: SnapshotMois) {
  const moisSuivant = snap.mois === 11 ? 0 : snap.mois + 1;
  const anneeSuivante = snap.mois === 11 ? snap.annee + 1 : snap.annee;
  const moisSuivantArchive = etat.historiquesMois.some(
    (s) => s.mois === moisSuivant && s.annee === anneeSuivante,
  );
  if (moisSuivantArchive) return;
  const moisComptageSuivant = `${anneeSuivante}-${String(moisSuivant + 1).padStart(2, "0")}-01`;
  const report = etat.enveloppes.find(
    (e) =>
      e.type === "Entrée" &&
      e.nom === "Report du mois précédent" &&
      !e.supprimeeLe &&
      e.moisComptage === moisComptageSuivant,
  );
  if (!report) return;
  const nouveau = Math.round((snap.disponible - snap.totalDepense) * 100) / 100;
  if (Math.abs(nouveau - report.depense) < 0.005) {
    setEtat({ propositionReport: null });
    return;
  }
  setEtat({
    propositionReport: {
      enveloppeId: report.id,
      mois: moisSuivant,
      annee: anneeSuivante,
      ancien: report.depense,
      nouveau,
    },
  });
}

// Delta "vivant" (mois non archivé) d'une transaction : 0 si son mois est
// archivé — l'effet va alors au snapshot (ajusterSnapshotArchiveInterne).
function deltaVivant(date: string, montant: number): number {
  return snapshotArchiveDeDate(date) ? 0 : montant;
}

// RÈGLE À NE JAMAIS CASSER — SAUVEGARDE AVANT ARCHIVAGE, FILET DE SECOURS
// MANUEL (PAS UNE RESTAURATION AUTOMATIQUE) : point 1 de la RÈGLE "Sécurité
// maximale" du 2026-09-01, volontairement scopé à l'archivage mensuel
// plutôt qu'à CHAQUE opération touchant depense (ajout/suppression de
// transaction compris) — ce périmètre plus large toucherait quasiment tous
// les points d'écriture de ce fichier pour un bénéfice marginal, puisque
// archiverMoisActuelInterne ci-dessous n'applique désormais SA remise à
// zéro qu'APRÈS validation complète du snapshot par
// enregistrerSnapshotMoisSupabase (cf. RÈGLE là-bas) : il n'existe donc plus
// de fenêtre où un échec en cours de route laisserait un état partiel à
// restaurer automatiquement — l'opération soit s'exécute en entier, soit
// n'a aucun effet local. Cette sauvegarde reste un filet de secours pour un
// support/débogage manuel après coup, même logique que
// sauvegarderEnveloppesSupprimees/sauvegarderObjectifsSupprimes plus haut
// dans ce fichier : best-effort, ne bloque et ne conditionne jamais
// l'archivage réel. Rotation : les 3 sauvegardes les plus récentes par
// compte sont conservées, les plus anciennes purgées à chaque nouvel appel.
const NB_BACKUPS_ARCHIVAGE_CONSERVES = 3;

function cleBackupArchivage(userId: string, timestamp: number): string {
  return `vista_backup_complet_${userId}_${timestamp}`;
}

async function purgerAnciensBackupsArchivage(userId: string): Promise<void> {
  try {
    const prefixe = `vista_backup_complet_${userId}_`;
    const toutesLesCles = await AsyncStorage.getAllKeys();
    const clesBackup = toutesLesCles
      .filter((c) => c.startsWith(prefixe))
      .sort((a, b) => Number(b.slice(prefixe.length)) - Number(a.slice(prefixe.length)));
    const aSupprimer = clesBackup.slice(NB_BACKUPS_ARCHIVAGE_CONSERVES);
    if (aSupprimer.length > 0) {
      await AsyncStorage.multiRemove(aSupprimer);
    }
  } catch (e) {
    console.warn(
      "[store] Purge des anciennes sauvegardes d'archivage a échoué :",
      e,
    );
  }
}

async function sauvegarderBackupArchivage(
  userId: string,
  donnees: {
    mois: number;
    annee: number;
    enveloppes: Enveloppe[];
    objectifs: Objectif[];
    epargneMois: number;
    dernierMoisArchive: { mois: number; annee: number } | null;
  },
): Promise<void> {
  try {
    const timestamp = Date.now();
    await AsyncStorage.setItem(
      cleBackupArchivage(userId, timestamp),
      JSON.stringify({
        horodatage: new Date(timestamp).toISOString(),
        ...donnees,
      }),
    );
    await purgerAnciensBackupsArchivage(userId);
  } catch (e) {
    console.warn(
      "[store] Sauvegarde de secours avant archivage a échoué :",
      e,
    );
  }
}

// RÈGLE À NE JAMAIS CASSER — VERROU ANTI-CONCURRENCE (bug P006 corrigé le
// 2026-09-17) : verifierEtat() est appelée depuis 3 sources indépendantes
// (montage, setInterval 60s, retour au premier plan AppState), sans
// exclusion mutuelle. Le garde-fou interne à archiverMoisActuelInterneCoeur
// (dejaArchive) teste etat.historiquesMois/dernierMoisArchive, qui ne sont
// mis à jour qu'à la TOUTE FIN de la fonction, après plusieurs `await`
// réseau — deux exécutions concurrentes pour le même mois passaient donc
// toutes les deux ce garde-fou, chacune insérant sa propre copie des
// revenus récurrents reconduits (double comptage silencieux et permanent).
// Ce Set, vérifié et rempli de façon SYNCHRONE avant le premier `await`,
// ferme cette fenêtre de course entièrement : JS étant mono-thread, aucune
// autre invocation ne peut s'intercaler entre le test et la pose du verrou.
// Module-level (pas etat.*) volontairement : ce n'est pas une donnée
// métier, juste un verrou d'exécution en mémoire, jamais persisté.
const moisEnCoursDArchivage = new Set<string>();

async function archiverMoisActuelInterne(mois: number, annee: number) {
  if (!etat.userId) return;
  const cleVerrou = `${annee}-${mois}`;
  if (moisEnCoursDArchivage.has(cleVerrou)) return;
  moisEnCoursDArchivage.add(cleVerrou);
  try {
    await archiverMoisActuelInterneCoeur(mois, annee);
  } finally {
    moisEnCoursDArchivage.delete(cleVerrou);
  }
}

// RÈGLE À NE JAMAIS CASSER — CETTE FONCTION EST LA SEULE AUTORISÉE À
// REMETTRE depense À 0 SUR LES ENVELOPPES. ELLE DOIT TOUJOURS CRÉER ET
// VALIDER LE SNAPSHOT AVANT TOUTE REMISE À ZÉRO. TOUTE MODIFICATION DE CET
// ORDRE EST UNE RÉGRESSION CRITIQUE.
async function archiverMoisActuelInterneCoeur(mois: number, annee: number) {
  // RÈGLE À NE JAMAIS CASSER — GARDE CONTRE LA RACE AU DÉMARRAGE : voir la
  // même RÈGLE dans verifierArchivageMoisInterne — répétée ici car cette
  // fonction est AUSSI atteignable directement via l'action publique
  // archiverMoisActuel(mois, annee), pas seulement via
  // verifierArchivageMoisInterne. Ne jamais construire/envoyer le snapshot
  // (enregistrerSnapshotMoisSupabase) sans un userId déjà résolu.
  if (!etat.userId) return;

  // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-17 (bug P008, le plus
  // grave trouvé dans l'audit du 2026-09-16) : ce garde-fou testait
  // auparavant la seule présence d'un snapshot (`etat.historiquesMois`)
  // pour décider si ce mois était "déjà archivé" — mais le snapshot est
  // confirmé AVANT la remise à zéro/l'avancement du curseur, qui restent en
  // fire-and-forget plus bas. Une interruption (crash, fermeture forcée)
  // entre les deux laissait un snapshot existant SANS que la suite n'ait
  // jamais eu lieu : ce garde-fou bloquait alors tout nouvel essai pour de
  // bon, le curseur `dernierMoisArchive` restant figé indéfiniment — plus
  // aucun mois suivant n'était plus jamais archivé pour ce compte, sans
  // erreur visible. Le curseur est la vraie source de vérité de "jusqu'où
  // l'archivage est allé" (c'est lui que lit verifierArchivageMoisInterne
  // pour décider quel mois traiter) — un mois est donc considéré déjà
  // archivé seulement si le curseur le couvre déjà, jamais sur la seule
  // présence du snapshot. Ceci permet une vraie reprise après interruption
  // (le snapshot étant upsert, le recréer avec les mêmes valeurs est sans
  // risque) — voir RÈGLE sur l'idempotence de la reconduction plus bas,
  // nécessaire pour qu'une reprise ne duplique pas les revenus récurrents
  // (P006).
  const dejaArchive =
    !!etat.dernierMoisArchive &&
    (etat.dernierMoisArchive.annee > annee ||
      (etat.dernierMoisArchive.annee === annee &&
        etat.dernierMoisArchive.mois >= mois));
  if (dejaArchive) return;

  // RÈGLE À NE JAMAIS CASSER — REPRISE SANS JAMAIS RETOUCHER UN SNAPSHOT
  // DÉJÀ VALIDÉ (correctif du 2026-09-17, trouvé en revue du 1er jet du
  // correctif P008) : dejaArchive ci-dessus autorise maintenant une reprise
  // après interruption — mais un snapshot déjà créé avec succès lors d'une
  // tentative précédente ne doit JAMAIS être recalculé/réécrit à partir de
  // l'état live, qui peut déjà avoir été PARTIELLEMENT remis à zéro par
  // cette même tentative interrompue (enveloppesMaj/appliquerEnveloppes
  // sont fire-and-forget, une catégorie Fixe/Entrée peut donc déjà afficher
  // depense=0 en base sans que le curseur n'ait jamais avancé). Recalculer
  // le snapshot dans ce cas écraserait un snapshot CORRECT par un snapshot
  // DÉGRADÉ (des 0 au lieu des vraies valeurs déjà archivées) — violation
  // directe de la RÈGLE CLAUDE.md "jamais écraser un snapshot existant avec
  // des données moins complètes". Le garde-fou anti-régression
  // d'enregistrerSnapshotMoisSupabase (plus bas dans ce fichier) ne compare
  // que le NOMBRE de lignes, jamais leur valeur — il ne protège pas contre
  // ce cas précis. La seule protection sûre est donc de ne JAMAIS repasser
  // par enregistrerSnapshotMoisSupabase quand un snapshot existe déjà pour
  // ce mois : on réutilise tel quel le snapshot existant (déjà validé lors
  // de sa création, cf. garde-fou !snapshotId plus bas) et on reprend
  // uniquement la suite (remise à zéro/reconduction/curseur), qui elle est
  // sans risque à rejouer (remettre depense à 0 une seconde fois est un
  // no-op, et la reconduction est rendue idempotente plus bas).
  const snapshotExistant = etat.historiquesMois.find(
    (s) => s.mois === mois && s.annee === annee,
  );

  const moisArchiveISO = premierJourMoisISO(annee, mois);
  // Une entrée "Entrée" ne fait partie de ce mois que si son mois de
  // comptage correspond — celles pointant vers un mois futur (compté
  // d'avance) restent intactes, ne sont ni archivées ni remises à zéro ici.
  const estDuMoisArchive = (e: Enveloppe) =>
    e.type === "Entrée" && moisComptageEffectif(e) === moisArchiveISO;
  // RÈGLE À NE JAMAIS CASSER — CATÉGORIE PONCTUELLE = SON SEUL MOIS (bug
  // P086, 2026-11-10) : une Fixe non répétée / Variable non récurrente
  // n'est jamais remise à zéro (RÈGLE "vestigiale" plus bas) — sans ce
  // filtre, elle entrait dans le snapshot ET le total de CHAQUE mois
  // archivé suivant : une facture ponctuelle de 120 € en septembre était
  // recomptée en octobre, novembre… (et une Variable ponctuelle apparaissait
  // en ligne fantôme à 0 €, sa valeur vivante écrasée par la
  // réconciliation). Même règle que utils/budget.ts::estCategorieActiveCeMois
  // (dupliquée, cf. convention utils/ ↔ store.ts).
  const estCompteeDansMoisArchive = (e: Enveloppe) => {
    if (e.type === "Entrée") return estDuMoisArchive(e);
    const estPermanente =
      e.type === "Fixe" ? !!e.repeteChaqueMois : !!e.recurrente;
    if (estPermanente) return true;
    // Mois inconnu (donnée antérieure au backfill mois_comptage) : comptée
    // par prudence, comportement d'avant P086 — jamais de perte.
    const moisCategorie = moisComptageEffectif(e);
    return moisCategorie === undefined || moisCategorie === moisArchiveISO;
  };

  let snapshotId: string;
  let snapshot: SnapshotMois;
  let enveloppesMaj: Enveloppe[];
  let entreesDuMois: Enveloppe[];
  let resteReel: number;
  let nbEnveloppesRemisesAZero = 0;

  if (snapshotExistant) {
    console.log(
      `[archivage] Reprise ${mois + 1}/${annee} après interruption précédente : snapshot déjà validé (${snapshotExistant.id}), snapshot réutilisé tel quel, reprise de la remise à zéro/reconduction uniquement.`,
    );
    snapshotId = snapshotExistant.id;
    snapshot = snapshotExistant;
    // Dérivable directement des totaux déjà stockés dans le snapshot
    // existant (disponible = budgetDuMois, totalDepense = depenseReelle +
    // epargne à l'époque de la 1ère tentative) — jamais recalculé depuis
    // l'état live potentiellement déjà partiellement remis à zéro :
    // resteReel = budgetDuMois - depenseReelle - epargne
    //           = disponible - (totalDepense - epargne) - epargne
    //           = disponible - totalDepense.
    resteReel = snapshotExistant.disponible - snapshotExistant.totalDepense;
    entreesDuMois = etat.enveloppes.filter(estDuMoisArchive);
    enveloppesMaj = etat.enveloppes.map((e) => {
      if (e.type === "Entrée") {
        if (!estDuMoisArchive(e)) return e;
        nbEnveloppesRemisesAZero += 1;
        return { ...e, depense: 0 };
      }
      // RÈGLE À NE JAMAIS CASSER — GARDE `!e.supprimeeLe` RETIRÉ EN REVUE
      // (P052, suppression douce, 2026-09-18 — bug trouvé par simulation
      // par le code-reviewer avant tout commit) : une première version
      // excluait ici les catégories supprimées de la remise à zéro — cela
      // laissait `depense` FIGÉE à sa dernière valeur réelle (non nulle)
      // pour toujours sur une catégorie Fixe/Variable récurrente supprimée,
      // corrompant silencieusement TOUT calcul qui somme `enveloppe.depense`
      // sans filtre de mois (score.ts, series.ts, GraphiqueFlux — ces
      // fichiers lisent `objStore.enveloppes` tel quel, cf. RÈGLE dans
      // AUDIT_V1.md §2.2) pour TOUS les mois suivants, indéfiniment. La
      // remise à zéro reste donc INCONDITIONNELLE comme avant P052 — c'est
      // elle qui garde `depense` propre pour les mois futurs. Le risque
      // symétrique ("une catégorie supprimée réapparaît comme une ligne
      // fantôme à 0€ dans CHAQUE snapshot archivé futur") est traité
      // séparément, à la source (enveloppesSnapshot ci-dessous), pas ici.
      const estPermanente =
        e.type === "Fixe" ? !!e.repeteChaqueMois : !!e.recurrente;
      if (!estPermanente) return e;
      nbEnveloppesRemisesAZero += 1;
      return {
        ...e,
        depense: 0,
        payee: e.type === "Fixe" ? false : e.payee,
      };
    });
  } else {
    // Point 1 de la RÈGLE "Sécurité maximale" — cf. RÈGLE détaillée sur
    // sauvegarderBackupArchivage plus haut : filet de secours manuel, awaité
    // pour garantir qu'il est écrit avant toute suite, mais son échec
    // éventuel (déjà catché à l'intérieur) ne doit jamais empêcher
    // l'archivage réel de continuer.
    await sauvegarderBackupArchivage(etat.userId, {
      mois,
      annee,
      enveloppes: etat.enveloppes,
      objectifs: etat.objectifs,
      epargneMois: etat.epargneMois,
      dernierMoisArchive: etat.dernierMoisArchive,
    });

    // RÈGLE À NE JAMAIS CASSER — RÉCONCILIATION AVANT SNAPSHOT (bug P034,
    // corrigé le 2026-09-17) : `depense` d'une catégorie Variable est un
    // compteur incrémental écrit séparément de `transactions` (cf. RÈGLE sur
    // ajouterTransaction/modifierTransaction/supprimerTransaction) — une
    // interruption entre les deux peut le désynchroniser silencieusement de
    // la somme réelle des transactions du mois. verifierIntegriteDepensesInterne()
    // (plus haut dans ce fichier) corrige déjà cette dérive pour LE MOIS EN
    // COURS à chaque lancement/retour au premier plan — mais elle ne porte
    // que sur "le mois actuel" au moment où elle tourne : si l'app n'est
    // jamais rouverte entre l'écriture interrompue et le changement de mois
    // suivant, l'archivage capturerait la valeur encore dérivée dans le
    // snapshot, DE FAÇON PERMANENTE (et la LAISSERAIT vivante indéfiniment
    // sur une catégorie Variable non récurrente, jamais remise à zéro
    // ci-dessous, cf. RÈGLE "vestigiale" plus bas). Cette reconciliation
    // locale, même formule que verifierIntegriteDepensesInterne, ferme ce
    // cas résiduel — utilisée à la place de etat.enveloppes pour TOUT le
    // reste de cette branche (snapshot, totaux, remise à zéro). N'a lieu
    // QUE lors de la première tentative (jamais en reprise, cf. branche
    // snapshotExistant ci-dessus). ATTENTION, point vérifié en revue : pour
    // une catégorie Variable PONCTUELLE (non récurrente), enveloppesMaj
    // plus bas la laisse "vestigiale" (return e SANS remise à zéro) — mais
    // ce "e" est déjà la version reconciliée ici, donc la correction
    // ATTEINT bien appliquerEnveloppes()/Supabase via le diff normal de
    // cette fonction (enveloppesEgales), pas seulement le snapshot. C'est
    // voulu et sans risque (la valeur corrigée est la bonne), mais ce n'est
    // PAS une exception à la RÈGLE "SEULE archiverMoisActuelInterneCoeur
    // remet depense à 0" : on ne fait ici que corriger une valeur déjà
    // fausse vers sa vraie valeur, jamais une remise à 0 supplémentaire.
    const enveloppesReconciliees = etat.enveloppes.map((e) => {
      // P086 : une Variable ponctuelle d'un autre mois n'est jamais
      // réconciliée ici (sa somme de transactions CE mois-ci vaut 0 — la
      // "corriger" écrasait sa vraie valeur vestigiale).
      if (e.type !== "Variable" || !estCompteeDansMoisArchive(e)) return e;
      // P091 : transactions + événements Planning appliqués du mois.
      const sommeTransactions =
        etat.transactions
          .filter(
            (t) =>
              t.enveloppeId === e.id &&
              t.date.startsWith(moisArchiveISO.slice(0, 7)),
          )
          .reduce((acc, t) => acc + t.montant, 0) +
        montantEvenementsAppliquesDuMois(e, annee, mois);
      const sommeArrondie = Math.round(sommeTransactions * 100) / 100;
      if (Math.abs(sommeArrondie - e.depense) <= 0.01) return e;
      console.warn(
        `[archivage] Incohérence corrigée avant snapshot sur l'enveloppe ${e.id} : depense alignée sur la somme réelle des transactions du mois.`,
      );
      return { ...e, depense: sommeArrondie };
    });

    // Exclut du snapshot les "Entrée" comptées d'avance pour un mois futur :
    // comme elles restent intactes dans etat.enveloppes (cf. estDuMoisArchive
    // ci-dessus) jusqu'à ce que leur propre mois soit archivé, les inclure ici
    // les ferait apparaître — avec leur depense/budget — dans CE snapshot ET
    // dans tous les snapshots suivants tant qu'elles patientent, gonflant à
    // tort les "Entrées totales" de chaque mois traversé entre-temps (catégories
    // Fixe/Variable non concernées : leur `depense` est de toute façon remise à
    // 0 chaque mois, cf. enveloppesMaj plus bas).
    //
    // RÈGLE À NE JAMAIS CASSER — CATÉGORIE SUPPRIMÉE : CAPTURÉE UNE SEULE
    // FOIS, JAMAIS APRÈS (bug trouvé en revue, P052, 2026-09-18, corrigé en
    // 2 temps) : sans ce filtre, une catégorie supprimée (enveloppes.supprimee_le
    // posé, ligne jamais retirée de etat.enveloppes, cf. RÈGLE dans
    // supprimerEnveloppe) réapparaîtrait comme une ligne fantôme dans
    // CHAQUE snapshot archivé futur, indéfiniment. Pour une catégorie
    // Fixe/Variable récurrente, la remise à zéro inconditionnelle (RÈGLE
    // juste au-dessus) rend ce filtre-ci "seulement" cosmétique (sans lui,
    // ligne fantôme à depense=0 mais budget non nul). Pour une catégorie
    // Fixe PONCTUELLE (jamais remise à zéro), ce filtre est en revanche
    // NÉCESSAIRE aux totaux eux-mêmes : même exclusion appliquée à
    // `enveloppesSansEntree` plus bas (2e round de revue) — sans les DEUX,
    // `depenseReelle`/`SnapshotMois.totalDepense` restait gonflé
    // indéfiniment par une Fixe ponctuelle supprimée, même une fois sa
    // ligne masquée d'ici. `supprimeeLe` est un timestamp complet,
    // comparaison locale par année/mois — dupliqué ici plutôt qu'importé de
    // utils/budget.ts (estSupprimeeCeMois) : utils/ ne doit jamais dépendre
    // de store.ts, et l'inverse non plus (même convention que estPermanente
    // plus haut).
    const estSupprimeeCeMoisArchive = (e: Enveloppe) => {
      if (!e.supprimeeLe) return false;
      const d = new Date(e.supprimeeLe);
      return d.getFullYear() === annee && d.getMonth() === mois;
    };
    const enveloppesSnapshot: SnapshotEnveloppe[] = enveloppesReconciliees
      .filter(estCompteeDansMoisArchive)
      // Entrée supprimée : jamais dans le snapshot (P075, cf. RÈGLE dans
      // utils/budget.ts::entreesBudgetDuMois) ; dépense supprimée ce mois-ci :
      // conservée (P052).
      .filter(
        (e) =>
          !e.supprimeeLe ||
          (e.type !== "Entrée" && estSupprimeeCeMoisArchive(e)),
      )
      .map((e) => ({
        id: e.id,
        nom: e.nom,
        depense: e.depense,
        budget: e.budget,
        couleur: e.couleur,
        type: e.type,
      }));
    const objectifsSnapshot: SnapshotObjectif[] = etat.objectifs.map((o) => ({
      id: o.id,
      nom: o.nom,
      actuel: o.actuel,
      cible: o.cible,
    }));
    const epargne = etat.epargneMois;

    // Point 3 de la demande du 2026-09-01 (diagnostic sans intervention SQL) :
    // journalise le point de départ de l'archivage AVANT tout appel réseau,
    // pour pouvoir situer un échec éventuel (les console.error existants plus
    // bas complètent ce log, jamais ne le remplacent).
    console.log(
      `[archivage] Début ${mois + 1}/${annee} : ${enveloppesSnapshot.length} enveloppe(s) à snapshoter, ${objectifsSnapshot.length} objectif(s).`,
    );

    // RÈGLE : même exclusion que enveloppesSnapshot ci-dessus (P052, revue
    // du 2026-09-18) — sans elle, `depenseReelle`/`totalDepense`
    // (SnapshotMois.totalDepense, LA valeur agrégée qui fait foi, cf.
    // budgetDuMoisArchive) restait gonflé pour toujours par une catégorie
    // Fixe PONCTUELLE supprimée (jamais remise à zéro, contrairement aux
    // catégories permanentes) même après que enveloppesSnapshot ait cessé
    // de l'afficher — un total faux sans plus aucune ligne pour l'expliquer
    // dans l'UI, trouvé en revue (2e round).
    const enveloppesSansEntree = enveloppesReconciliees.filter(
      (e) =>
        e.type !== "Entrée" &&
        estCompteeDansMoisArchive(e) &&
        (!e.supprimeeLe || estSupprimeeCeMoisArchive(e)),
    );
    entreesDuMois = enveloppesReconciliees.filter(estDuMoisArchive);

    const depenseReelle = enveloppesSansEntree.reduce(
      (acc, e) => acc + e.depense,
      0,
    );
    // Budget du mois = entrées déjà reçues (depense) + entrées encore
    // attendues (budget), mêmes semantics que le total affiché pour le mois
    // en cours ailleurs dans l'app.
    // RÈGLE (P075, 2026-10-11) : `!e.supprimeeLe` — une Entrée supprimée ne
    // compte jamais dans le budget figé du mois, ni reçue ni attendue (même
    // règle que utils/budget.ts::entreesBudgetDuMois). Avant, elle y entrait
    // même jamais reçue, à son montant prévu. Filtre posé sur ce calcul
    // seulement : entreesDuMois sert aussi à la remise à zéro et à la
    // reconduction, qui ont leurs propres règles.
    const budgetDuMois = entreesDuMois
      .filter((e) => !e.supprimeeLe)
      .reduce((acc, e) => acc + (e.payee ? e.depense : e.budget), 0);
    const totalDepense = depenseReelle + etat.epargneMois;

    // RÈGLE À NE JAMAIS CASSER — REMISE À ZÉRO UNIQUEMENT POUR LES CATÉGORIES
    // PERMANENTES (Fixe repeteChaqueMois OU Variable recurrente), JAMAIS LES
    // PONCTUELLES : demande du 2026-09-01, même notion de "permanente" que
    // utils/budget.ts:estCategorieActiveCeMois (dupliquée ici, pas importée —
    // même convention que moisComptageEffectif, cf. RÈGLE là-bas : utils/ ne
    // doit pas dépendre de store.ts et l'inverse non plus). Une catégorie
    // ponctuelle est déjà entièrement capturée dans enveloppesSnapshot
    // ci-dessus AVANT ce point — sa ligne live devient vestigiale après
    // archivage (invisible ensuite via estCategorieActiveCeMois, son
    // moisComptage/dateFixe n'étant jamais avancés) : la laisser intacte
    // plutôt que de la remettre à zéro évite qu'un éventuel bug de filtrage
    // ailleurs ne l'affiche avec un depense=0 trompeur (elle afficherait alors
    // sa vraie dernière valeur, plus honnête qu'un faux 0). Ancien bug
    // corrigé au passage, contenu dans ce même changement : réinitialiser
    // payee=false pour TOUTE catégorie Fixe (y compris une facture ponctuelle
    // déjà payée) produisait un flip-flop — verifierEcheancesFixesInterne
    // (qui n'avance dateFixe QUE dans son branchement repeteChaqueMois, cf.
    // RÈGLE là-bas) revoyait alors un dateFixe resté dans le passé sur une
    // catégorie "non payée" et la re-marquait payée avec cette ancienne date.
    // Une Fixe récurrente repart "non payée" ICI, AU VRAI CHANGEMENT DE MOIS
    // (son dateFixe a déjà avancé plus tôt, cf. RÈGLE mise à jour le
    // 2026-09-06 dans verifierEcheancesFixesInterne : payee passe à true dès
    // que l'échéance est franchie, PUIS repasse à false seulement ici) ; une
    // catégorie ponctuelle (Fixe ou Variable) n'est plus du tout touchée par
    // cette map désormais, payee compris.
    enveloppesMaj = enveloppesReconciliees.map((e) => {
      if (e.type === "Entrée") {
        if (!estDuMoisArchive(e)) return e;
        nbEnveloppesRemisesAZero += 1;
        return { ...e, depense: 0 };
      }
      // RÈGLE À NE JAMAIS CASSER — GARDE `!e.supprimeeLe` RETIRÉ EN REVUE
      // (P052, suppression douce, 2026-09-18 — bug trouvé par simulation
      // par le code-reviewer avant tout commit) : une première version
      // excluait ici les catégories supprimées de la remise à zéro — cela
      // laissait `depense` FIGÉE à sa dernière valeur réelle (non nulle)
      // pour toujours sur une catégorie Fixe/Variable récurrente supprimée,
      // corrompant silencieusement TOUT calcul qui somme `enveloppe.depense`
      // sans filtre de mois (score.ts, series.ts, GraphiqueFlux — ces
      // fichiers lisent `objStore.enveloppes` tel quel, cf. RÈGLE dans
      // AUDIT_V1.md §2.2) pour TOUS les mois suivants, indéfiniment. La
      // remise à zéro reste donc INCONDITIONNELLE comme avant P052 — c'est
      // elle qui garde `depense` propre pour les mois futurs. Le risque
      // symétrique ("une catégorie supprimée réapparaît comme une ligne
      // fantôme à 0€ dans CHAQUE snapshot archivé futur") est traité
      // séparément, à la source (enveloppesSnapshot ci-dessous), pas ici.
      const estPermanente =
        e.type === "Fixe" ? !!e.repeteChaqueMois : !!e.recurrente;
      if (!estPermanente) return e;
      nbEnveloppesRemisesAZero += 1;
      return {
        ...e,
        depense: 0,
        payee: e.type === "Fixe" ? false : e.payee,
      };
    });

    const idSnapshotCree = await enregistrerSnapshotMoisSupabase({
      mois,
      annee,
      epargne,
      disponible: budgetDuMois,
      totalDepense,
      enveloppes: enveloppesSnapshot,
      objectifs: objectifsSnapshot,
    });

    // RÈGLE À NE JAMAIS CASSER — ABANDON SANS AUCUNE MUTATION LOCALE SI LE
    // SNAPSHOT N'EST PAS VALIDÉ : point 2 de la RÈGLE "Sécurité maximale" du
    // 2026-09-01. Avant cette garde, un échec Supabase (snapshotId null)
    // retombait sur un id `local-${Date.now()}` et l'archivage continuait
    // quand même — remise à zéro de depense sur etat.enveloppes ET avancement
    // de dernierMoisArchive alors qu'AUCUN snapshot n'existait côté serveur.
    // Conséquence, confirmée en relisant verifierArchivageMoisInterne : le
    // mois suivant, dernierMoisArchive étant déjà avancé, la boucle de
    // rattrapage ne retentait plus JAMAIS d'archiver ce mois — perte de
    // données silencieuse et définitive. Ici, tant qu'on n'a pas retourné
    // avant ce point, aucun setEtat/appliquerEnveloppes n'a encore eu lieu :
    // un abandon laisse etat strictement intact, prêt pour un nouvel essai au
    // prochain verifierArchivageMois() (intervalle, retour au premier plan,
    // prochain lancement).
    if (!idSnapshotCree) {
      console.error(
        `[store] Archivage de ${mois + 1}/${annee} ANNULÉ : le snapshot n'a pas pu être créé/validé côté Supabase — aucune remise à zéro effectuée.`,
      );
      signalerErreurSync(
        "Impossible d'archiver le mois : rien n'a été modifié, un nouvel essai sera fait automatiquement.",
      );
      journaliserOperationAudit("archivage_mois_echec", {
        mois,
        annee,
        raison: "snapshot_non_valide",
      });
      return;
    }

    snapshotId = idSnapshotCree;
    snapshot = {
      id: snapshotId,
      mois,
      annee,
      enveloppes: enveloppesSnapshot,
      objectifs: objectifsSnapshot,
      epargne,
      disponible: budgetDuMois,
      totalDepense,
    };
    resteReel = budgetDuMois - depenseReelle - epargne;
  }

  const objectifsMaj = etat.objectifs.map((o) => ({
    ...o,
    contributionMois: 0,
  }));

  const moisSuivantDate = new Date(annee, mois + 1, 1);
  const moisComptageSuivant = dateVersISOInterne(moisSuivantDate);

  const nouvellesEntrees: Omit<Enveloppe, "id">[] = [];

  // Reconduit pour le mois suivant chaque entrée "Entrée"/Budget de ce mois
  // marquée récurrente — remplace l'ancien argentDisponibleRecurrent par
  // une récurrence par entrée, désormais réellement effective (elle ne
  // l'était pas jusqu'ici : recurrente/frequenceJours n'étaient stockés que
  // pour l'affichage d'un badge, sans regénération automatique).
  // RÈGLE À NE JAMAIS CASSER (bug corrigé le 2026-10-09) : `!e.supprimeeLe`
  // — une Entrée récurrente supprimée n'est JAMAIS reconduite, sinon elle
  // réapparaissait le 1er du mois suivant comme une ligne neuve non
  // supprimée (catégorie fantôme, et projetée de nouveau dans Planning).
  // Filtre posé ICI seulement, jamais sur entreesDuMois (qui sert aussi au
  // snapshot et à budgetDuMois du mois archivé, où elle doit rester).
  entreesDuMois
    .filter((e) => e.recurrente && !e.supprimeeLe)
    .forEach((e) => {
      // RÈGLE À NE JAMAIS CASSER — DATE RECALÉE SUR LE MOIS DE COMPTAGE
      // (décision de Maëlys du 2026-10-10, P068) : la date de réception
      // reconduite garde son JOUR mais est placée dans le NOUVEAU mois de
      // comptage (borné aux mois courts) — jamais simplement "+1 mois" :
      // une entrée datée d'un mois passé et comptée pour le mois suivant
      // (ex. le 15 septembre, comptée pour octobre) restait sinon décalée
      // d'un mois pour toujours, et donc masquée chaque mois. Pour une
      // entrée normale (date dans son mois de comptage), résultat identique
      // à "+1 mois".
      const dateFixeSuivante = e.dateFixe
        ? memeJourDansMoisISO(e.dateFixe, moisComptageSuivant)
        : moisComptageSuivant;
      // RÈGLE À NE JAMAIS CASSER — MONTANT HABITUEL (2026-10-02, demande
      // explicite) : `montantHabituel` non défini → comportement historique
      // inchangé (depense=0, payee=false, l'utilisateur confirme et saisit
      // le montant reçu chaque mois). Défini → la reconduction pré-remplit
      // depense directement à cette valeur, ET marque payee=true — ajout
      // délibéré au-delà de la demande initiale (qui ne mentionnait que
      // depense), nécessaire pour la cohérence interne : entreesBudgetDuMois
      // (utils/budget.ts) classe "reçu" vs "attendu" sur `payee`, jamais sur
      // `depense` seul — laisser payee=false avec depense déjà renseignée
      // aurait fait apparaître cette entrée comme "reçue" dans Budget (qui
      // lit depense>0) tout en la comptant comme "attendue" dans Reste
      // estimé (qui lit payee), un désaccord entre deux parties de l'app
      // pour la même ligne. `montantHabituel` lui-même est reconduit tel
      // quel (comme `budget`/`couleur`) : une fois fixé, reste actif tant
      // que l'utilisateur ne le modifie pas explicitement.
      nouvellesEntrees.push({
        nom: e.nom,
        depense: e.montantHabituel ?? 0,
        budget: e.budget,
        couleur: e.couleur,
        recurrente: true,
        type: "Entrée",
        dateFixe: dateFixeSuivante,
        // Ajout du 2026-10-09 : réglages Planning reconduits tels quels — le
        // choix "Afficher dans Planning" de l'utilisateur n'est plus perdu
        // au changement de mois.
        repeteChaqueMois: e.repeteChaqueMois,
        afficherDansPlanning: e.afficherDansPlanning,
        payee: e.montantHabituel !== undefined,
        moisComptage: moisComptageSuivant,
        montantHabituel: e.montantHabituel,
      });
    });

  // "Reporter le reste non dépensé" unifié dans le même mécanisme d'entrées
  // plutôt que dans un champ à part : une entrée "Report" est créée pour le
  // mois suivant avec le reste (positif ou négatif) de ce mois-ci.
  if (etat.argentDisponibleReportAuto && resteReel !== 0) {
    nouvellesEntrees.push({
      nom: "Report du mois précédent",
      depense: resteReel,
      budget: resteReel,
      couleur: COULEUR_REPORT,
      recurrente: false,
      type: "Entrée",
      dateFixe: moisComptageSuivant,
      payee: true,
      moisComptage: moisComptageSuivant,
    });
  }

  // RÈGLE À NE JAMAIS CASSER — REPRISE IDEMPOTENTE (bug P008, corrigé le
  // 2026-09-17) : nécessaire maintenant que dejaArchive (plus haut) peut
  // laisser cette fonction REPRENDRE après une interruption précédente —
  // sans ce filtre, une reprise réinsérerait une seconde fois chaque revenu
  // déjà reconduit avec succès lors de la tentative interrompue (P006, mais
  // garanti à chaque reprise plutôt que dépendant d'une vraie concurrence).
  // etat.enveloppes est rechargé depuis Supabase à chaque démarrage de
  // l'app (chargerEnveloppes) — au moment où une reprise a lieu (toujours
  // après un relancement, cf. verifierArchivageMoisInterne), il reflète
  // fidèlement ce qui a déjà été inséré lors de la tentative précédente.
  // Identification par nom — même convention que categorieLiee/
  // renommerCategoriePartout ailleurs dans ce fichier, ces lignes n'ont pas
  // d'autre identifiant stable avant leur propre insertion.
  const nomsDejaReconduitsPourMoisSuivant = new Set(
    etat.enveloppes
      .filter(
        (e) => e.type === "Entrée" && e.moisComptage === moisComptageSuivant,
      )
      .map((e) => e.nom),
  );
  const nouvellesEntreesAInserer = nouvellesEntrees.filter(
    (e) => !nomsDejaReconduitsPourMoisSuivant.has(e.nom),
  );

  let entreesInserees: Enveloppe[] = [];
  if (nouvellesEntreesAInserer.length > 0) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data, error } = await supabase
        .from("enveloppes")
        .insert(
          nouvellesEntreesAInserer.map((c) => ({
            ...enveloppeVersColonnes(c),
            user_id: user.id,
          })),
        )
        .select();
      if (error) {
        console.error(
          "Supabase insert entrées reconduites a échoué :",
          error,
        );
        signalerErreurSync(
          `Impossible de reconduire certaines entrées : ${error.message}`,
        );
      } else if (data) {
        entreesInserees = data.map(enveloppeDepuisLigne);
      }
    }
  }

  // `transactions` n'est JAMAIS remis à zéro ici (contrairement à
  // epargneMois/enveloppes.depense) : chargerTransactions() charge déjà tout
  // l'historique de l'utilisateur sans filtre de date (aucune notion de
  // "mois en cours" côté Supabase), donc le vider ici ne fait que jeter des
  // données déjà chargées pour rien — et casse silencieusement toute
  // reconstruction "au même jour le mois dernier" une fois ce mois archivé
  // (depenseCumuleeAuJour, calculerPaceCategorie, le détail par catégorie de
  // VueMoisArchive) puisque ces calculs comptent sur l'historique complet.
  // RÈGLE : en reprise (snapshotExistant non null), snapshot EST déjà
  // l'élément trouvé dans etat.historiquesMois — l'y rajouter dupliquerait
  // cette entrée en mémoire (aucune écriture Supabase en double, mais un
  // doublon visible localement, ex. dans VueMoisArchive). Seule la première
  // tentative ajoute réellement un nouveau snapshot à la liste.
  setEtat({
    historiquesMois: snapshotExistant
      ? etat.historiquesMois
      : [...etat.historiquesMois, snapshot],
    dernierMoisArchive: { mois, annee },
    epargneMois: 0,
    objectifs: objectifsMaj,
  });
  // RÈGLE À NE JAMAIS CASSER : SEUL appel à appliquerEnveloppes() de tout le
  // fichier qui passe { remiseAZeroAutorisee: true } — c'est la SEULE remise
  // à zéro légitime de depense sur un lot de catégories Variable, cf. RÈGLE
  // en tête de fichier et RÈGLE locale à appliquerEnveloppes(). Ne jamais
  // ajouter ce flag à un autre site d'appel sans que ce soit, comme ici,
  // l'archivage mensuel lui-même.
  appliquerEnveloppes([...enveloppesMaj, ...entreesInserees], {
    remiseAZeroAutorisee: true,
  });
  majEpargneMoisSupabase(0);
  objectifsMaj.forEach((o) => {
    majObjectifSupabase(o.id, { contribution_mois: 0 });
  });
  // RÈGLE À NE JAMAIS CASSER — AWAIT DU CURSEUR (bug P008, corrigé le
  // 2026-09-17) : les autres écritures ci-dessus restent fire-and-forget
  // (cohérent avec le reste du fichier, cf. RÈGLE en tête de fichier), mais
  // celle-ci — le curseur `dernier_mois_archive`, la source de vérité lue
  // par dejaArchive ci-dessus et par verifierArchivageMoisInterne pour
  // décider quel mois archiver — est explicitement attendue en dernier :
  // ça ne rend pas l'ensemble atomique (un kill dur du process peut encore
  // interrompre cette promesse elle-même), mais ça réduit la fenêtre de
  // risque et laisse le temps aux écritures précédentes de partir avant que
  // la fonction ne "termine". Si cette écriture échoue malgré tout (kill,
  // erreur réseau), le garde-fou dejaArchive ci-dessus permet désormais une
  // vraie reprise au prochain lancement (voir RÈGLE plus haut), plutôt que
  // de rester figé indéfiniment comme avant ce correctif.
  await majDernierMoisArchiveSupabase(mois, annee);
  // RÈGLE : snapshot.enveloppes/epargne/totalDepense/disponible (plutôt que
  // les variables locales enveloppesSnapshot/epargne/totalDepense/
  // budgetDuMois, qui n'existent que dans la branche "première tentative")
  // pour rester correct dans les 2 branches — snapshot les porte déjà dans
  // les 2 cas (calculées ici ou reprises telles quelles de l'existant).
  journaliserOperationAudit("archivage_mois", {
    mois,
    annee,
    snapshotId,
    nbEnveloppesArchivees: snapshot.enveloppes.length,
    nbEnveloppesRemisesAZero,
    nbEntreesReconduites: entreesInserees.length,
    epargneArchivee: snapshot.epargne,
    totalDepenseArchivee: snapshot.totalDepense,
    budgetDuMoisArchive: snapshot.disponible,
  });
  // Point 3 de la demande du 2026-09-01 : mois archivé, nombre d'enveloppes
  // snapshotées et nombre effectivement remises à zéro, pour diagnostiquer
  // un archivage sans jamais avoir besoin d'ouvrir Supabase.
  console.log(
    `[archivage] Terminé ${mois + 1}/${annee} : snapshot=${snapshotId}, snapshotées=${snapshot.enveloppes.length}, remises à zéro=${nbEnveloppesRemisesAZero}, entrées reconduites=${entreesInserees.length}.`,
  );
}

// RÈGLE À NE JAMAIS CASSER — RATTRAPE TOUS LES MOIS EN RETARD EN UNE SEULE
// PASSE, JAMAIS UN SEUL PAS PAR APPEL : bug corrigé — l'ancienne version
// n'avançait le curseur (dernierMoisArchive) que d'un mois par appel. Si
// l'app restait fermée à cheval sur PLUSIEURS frontières de mois (ou que le
// setInterval/AppState de app/(tabs)/_layout.tsx ne retombait pas assez tôt
// pile sur chaque frontière), un ou plusieurs mois intermédiaires
// n'étaient jamais archivés : ni snapshot créé, ni depense des catégories
// Fixe/Variable remise à 0, ni entrées "Entrée" récurrentes reconduites
// pour le(s) mois suivant(s) (les trois se font DANS
// archiverMoisActuelInterne) — symptôme observé : catégories Variable
// affichant encore les montants d'un mois précédent, entrées récurrentes
// absentes de Budget pour le mois en cours. La boucle ci-dessous appelle
// archiverMoisActuelInterne mois par mois, en attendant CHAQUE appel avant
// de recalculer le suivant (jamais en parallèle : chaque appel dépend de
// etat.dernierMoisArchive/etat.enveloppes mis à jour par le précédent) —
// jusqu'à rattraper le mois en cours. `limiteIterations` est un filet de
// sécurité pur contre une boucle infinie si archiverMoisActuelInterne
// échouait silencieusement sans jamais faire avancer dernierMoisArchive
// (ex: etat.userId redevenu null en cours de route) — jamais atteint en
// usage normal, largement au-dessus de tout retard plausible.
// RÈGLE À NE JAMAIS CASSER — RÉESSAIS À DÉLAI CROISSANT (demande explicite du
// 2026-10-02, point 2) : un échec d'archivage (snapshot non validé côté
// Supabase, cf. RÈGLE sur enregistrerSnapshotMoisSupabase) est le plus
// souvent un problème réseau transitoire — retenter immédiatement avec un
// délai croissant maximise les chances de réussir avant même que
// l'utilisateur ne s'en aperçoive, plutôt que d'attendre la prochaine
// vérification périodique (60s, cf. INTERVALLE_VERIFICATION_MS dans
// app/(tabs)/_layout.tsx). 3 réessais, délais croissants en secondes —
// volontairement courts (quelques secondes au total) pour ne jamais faire
// paraître l'app figée au lancement.
const DELAIS_RETRY_ARCHIVAGE_MS = [2000, 5000, 10000];

function attendre(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// RÈGLE À NE JAMAIS CASSER — DÉTECTION DU RETARD AU LANCEMENT (demande
// explicite du 2026-10-02, point 1) : la valeur retournée ici est le
// nombre de mois ENTIERS déjà terminés qui restent à archiver, PAS un
// simple écart de calendrier. `dernier.mois/annee === mois précédent`
// (rien à rattraper, cf. estMoisEnCours dans verifierArchivageMoisInterne)
// retourne 0. Un retard de 1 (un seul mois entier jamais archivé) reste
// lui aussi un cas NORMAL/attendu, déjà couvert en tâche de fond avant ce
// changement — PAS une anomalie non plus. Seul un retard STRICTEMENT
// supérieur à 1 (au moins DEUX mois entiers jamais archivés d'affilée)
// signale que l'app est restée fermée à cheval sur plusieurs changements
// de mois sans jamais rattraper — c'est ce cas, et uniquement celui-ci,
// que verifierArchivageMoisAuLancement (plus bas) force à rattraper AVANT
// tout affichage plutôt qu'en tâche de fond, pour ne jamais montrer des
// totaux/catégories vieux de plusieurs mois ne serait-ce qu'un instant.
function moisDeRetardArchivage(): number {
  if (!etat.dernierMoisArchive) return 0;
  const maintenant = new Date();
  const diffMois =
    (maintenant.getFullYear() - etat.dernierMoisArchive.annee) * 12 +
    (maintenant.getMonth() - etat.dernierMoisArchive.mois);
  return Math.max(0, diffMois - 1);
}

// RÈGLE À NE JAMAIS CASSER — ÉTAT SUR LE MOIS EN COURS (bug du
// 2026-12-01) : vrai seulement si `enveloppes`/`depense` portent bien le
// mois CALENDAIRE actuel, c.-à-d. mois précédent déjà archivé
// (dernierMoisArchive connu, aucun mois de retard). Toute vérification
// périodique qui ÉCRIT depense/payee à partir de la date du jour
// (intégrité, échéances Fixe, événements financiers) doit s'abstenir tant
// que c'est faux : sinon elle applique des montants du mois en cours sur
// un état encore au mois précédent, juste avant que l'archivage ne le
// fige puis le remette à zéro (montants comptés dans le mauvais mois puis
// perdus). Elle sera rejouée à la passe suivante, après l'archivage.
function etatSurMoisEnCours(): boolean {
  return etat.dernierMoisArchive !== null && moisDeRetardArchivage() === 0;
}

async function verifierArchivageMoisInterne() {
  if (!etat.userId) return;

  let limiteIterations = 60;

  while (limiteIterations > 0) {
    limiteIterations -= 1;

    const maintenant = new Date();
    const moisActuel = maintenant.getMonth();
    const anneeActuelle = maintenant.getFullYear();
    const dernier = etat.dernierMoisArchive;

    // RÈGLE À NE JAMAIS CASSER — BUG CRITIQUE CORRIGÉ LE 2026-09-11 : cette
    // branche utilisait auparavant un mois/année CODÉS EN DUR (juin 2026 —
    // le mois où ce fichier a été écrit, cf. commit "Complete Supabase
    // persistence") comme "premier mois jamais archivé" pour TOUT compte
    // dont dernierMoisArchive valait null. Des mois plus tard, si
    // dernierMoisArchive redevenait null pour un compte DÉJÀ utilisé
    // (dernier_mois_archive_mois/annee NULL en base pour une raison
    // quelconque côté profil, chargement pas encore terminé au moment de
    // cet appel, etc.), cette branche archivait AUTOMATIQUEMENT ce juin
    // 2026 codé en dur — quel que soit le mois réel — ce qui remet
    // epargneMois à 0 ET remet à zéro depense/payee de TOUTES les
    // catégories permanentes (Fixe récurrente/Variable récurrente, cf.
    // archiverMoisActuelInterne) EN PLEIN MILIEU du mois réel. C'est
    // exactement ce qui a produit les deux bugs remontés le 2026-09-11 sur
    // le compte de Maëlys : épargne à 0, loyer/abonnements jamais
    // remarqués payés (leur dateFixe avait déjà été avancée au mois
    // suivant par verifierEcheancesFixesInterne AVANT ce reset, donc plus
    // aucune re-détection possible ensuite ce mois-ci, cf. RÈGLE sur cette
    // fonction).
    //
    // Correction : plus JAMAIS d'archivage rétroactif d'un mois arbitraire
    // ici. Sans historique connu, la seule action sûre est de considérer
    // qu'il n'y a rien à rattraper — poser dernierMoisArchive au mois
    // PRÉCÉDENT le mois réel actuel, SANS appeler archiverMoisActuelInterne
    // (aucun snapshot créé, aucune donnée live touchée), pour que le mois
    // réel en cours reste normalement vivant et que l'archivage reprenne
    // son cours normal au VRAI changement de mois suivant.
    if (dernier === null) {
      const moisPrecedent = new Date(anneeActuelle, moisActuel - 1, 1);
      const valeur = {
        mois: moisPrecedent.getMonth(),
        annee: moisPrecedent.getFullYear(),
      };
      setEtat({ dernierMoisArchive: valeur });
      majDernierMoisArchiveSupabase(valeur.mois, valeur.annee);
      return;
    }

    // `dernier` est le dernier mois déjà archivé : on regarde si le mois
    // suivant est lui aussi terminé, auquel cas on l'archive à son tour.
    const prochain = new Date(dernier.annee, dernier.mois + 1, 1);
    const moisAArchiver = prochain.getMonth();
    const anneeAArchiver = prochain.getFullYear();
    const estMoisEnCours =
      moisAArchiver === moisActuel && anneeAArchiver === anneeActuelle;

    if (estMoisEnCours) return;

    // RÈGLE À NE JAMAIS CASSER — RÉESSAIS À DÉLAI CROISSANT (demande
    // explicite du 2026-10-02, point 2) : avant, un seul essai puis abandon
    // immédiat si le curseur n'avançait pas (prochain essai seulement 60s
    // plus tard, cf. INTERVALLE_VERIFICATION_MS) — maintenant jusqu'à
    // DELAIS_RETRY_ARCHIVAGE_MS.length réessais supplémentaires, délai
    // croissant entre chacun, AVANT d'abandonner pour de bon. Chaque essai
    // reste individuellement journalisé (`archivage_mois_echec`, posé à
    // l'intérieur d'archiverMoisActuelInterneCoeur) — ce qui change ici,
    // c'est seulement QUAND on arrête de retenter dans la même passe.
    let curseurAvance = false;
    for (let tentative = 0; ; tentative += 1) {
      await archiverMoisActuelInterne(moisAArchiver, anneeAArchiver);
      curseurAvance = !(
        etat.dernierMoisArchive?.mois === dernier.mois &&
        etat.dernierMoisArchive?.annee === dernier.annee
      );
      if (curseurAvance) break;
      if (tentative >= DELAIS_RETRY_ARCHIVAGE_MS.length) break;
      console.warn(
        `[archivage] Tentative ${tentative + 1} échouée pour ${moisAArchiver + 1}/${anneeAArchiver} — nouvel essai dans ${DELAIS_RETRY_ARCHIVAGE_MS[tentative]}ms.`,
      );
      await attendre(DELAIS_RETRY_ARCHIVAGE_MS[tentative]);
    }

    // Filet de sécurité : le curseur n'a pas avancé malgré l'essai initial
    // ET tous les réessais — sort plutôt que de reboucler sur le même mois
    // indéfiniment. RÈGLE : point 2 de la demande du 2026-10-02 — c'est
    // seulement ICI, après épuisement de tous les réessais (jamais au tout
    // premier échec, qui est une situation réseau normale et transitoire la
    // plupart du temps), que la bannière discrète et persistante
    // "Synchronisation en cours..." s'affiche (cf. SynchronisationBanner.tsx)
    // — elle reste levée jusqu'à ce qu'un essai FUTUR (prochaine
    // vérification périodique à 60s, retour au premier plan, ou prochain
    // lancement) réussisse enfin, cf. branche de succès plus bas.
    if (!curseurAvance) {
      if (!etat.archivageEnDifficulte) {
        setEtat({ archivageEnDifficulte: true });
      }
      journaliserOperationAudit("archivage_mois_echec_definitif", {
        mois: moisAArchiver,
        annee: anneeAArchiver,
        tentatives: DELAIS_RETRY_ARCHIVAGE_MS.length + 1,
      });
      return;
    }

    // Succès (au premier essai ou après réessais) : si la bannière était
    // levée suite à une tentative précédente (dans cette passe ou une
    // vérification périodique antérieure), elle redevient inutile.
    if (etat.archivageEnDifficulte) {
      setEtat({ archivageEnDifficulte: false });
    }
  }
}

// RÈGLE À NE JAMAIS CASSER — VARIABLE UNIQUEMENT, JAMAIS FIXE : point 3 de
// la RÈGLE "Sécurité maximale" du 2026-09-01, scope confirmé explicitement
// avec l'utilisateur. `depense` des catégories Variable provient
// exclusivement des transactions (ajouterTransaction/modifierTransaction/
// supprimerTransaction, cf. RÈGLE en tête de fichier) — les recalculer
// depuis la somme des transactions du mois en cours est donc une vraie
// vérification d'intégrité, jamais destructrice pour ce type. `depense`
// d'une catégorie Fixe, en revanche, est posée par
// verifierEcheancesFixesInterne() via historique_paiements, SANS jamais
// créer de ligne dans `transactions` (RÈGLE déjà en place depuis le
// chantier espace partagé) : recalculer depuis `transactions` remettrait à
// 0 CHAQUE catégorie Fixe déjà payée ce mois-ci (loyer compris) à chaque
// lancement de l'app — l'inverse de la protection recherchée. Ne jamais
// étendre cette vérification aux catégories Fixe.
async function verifierIntegriteDepensesInterne() {
  if (!etat.userId) return;

  // RÈGLE À NE JAMAIS CASSER — JAMAIS AVANT L'ARCHIVAGE DU MOIS PRÉCÉDENT
  // (bug du 2026-12-01, bandeau "Une anomalie a empêché la remise à zéro de
  // plusieurs catégories") : cette vérification compare `depense` aux
  // transactions du mois CALENDAIRE en cours. Tant que le mois précédent
  // n'est pas archivé (archivage en attente, échoué, réseau absent au
  // réveil de l'app après minuit…), `depense` contient encore les montants
  // de CE mois précédent : la "correction" les remettait à 0 (décembre = 0
  // transaction) — bloquée par le garde-fou de masse d'appliquerEnveloppes
  // au-delà du seuil, mais APPLIQUÉE en dessous (ex. une seule catégorie
  // Variable dépensée), ce qui vidait la catégorie AVANT son snapshot
  // d'archivage (perte de donnée). On ne vérifie donc que si l'état porte
  // bien le mois en cours : dernierMoisArchive connu ET aucun mois de
  // retard. Sinon : on attend la prochaine passe (après l'archivage).
  if (!etatSurMoisEnCours()) {
    console.warn(
      "[store] Vérification d'intégrité reportée : archivage du mois précédent pas encore effectué.",
    );
    return;
  }

  const maintenant = new Date();
  const prefixeMoisActuel = premierJourMoisISO(
    maintenant.getFullYear(),
    maintenant.getMonth(),
  ).slice(0, 7);

  // RÈGLE À NE JAMAIS CASSER — CATÉGORIES ACTIVES CE MOIS UNIQUEMENT (bug
  // du 2026-12-01, cause racine du bandeau "Une anomalie a empêché la
  // remise à zéro de plusieurs catégories") : une Variable PONCTUELLE
  // (recurrente faux) d'un mois PASSÉ garde volontairement sa dépense après
  // archivage (P086 : elle n'appartient qu'à son propre mois, cf. RÈGLE
  // "REMISE À ZÉRO UNIQUEMENT POUR LES CATÉGORIES PERMANENTES" plus haut).
  // La comparer aux transactions du mois en cours (forcément 0) la
  // "corrigeait" à 0 — bloqué par le garde-fou de masse au-delà du seuil,
  // mais APPLIQUÉ en dessous (perte de la dépense du mois passé). Même règle
  // que utils/budget.ts::estCategorieActiveCeMois (dupliquée, pas importée,
  // cf. convention sur moisComptageEffectif) : non supprimée ET (récurrente
  // OU comptée pour le mois en cours). Ponctuelle sans mois connu : exclue
  // (jamais corrigée à l'aveugle).
  const moisISOActuel = premierJourMoisISO(
    maintenant.getFullYear(),
    maintenant.getMonth(),
  );
  const enveloppesVariables = etat.enveloppes.filter(
    (e) =>
      e.type === "Variable" &&
      !e.supprimeeLe &&
      (!!e.recurrente || moisComptageEffectif(e) === moisISOActuel),
  );
  if (enveloppesVariables.length === 0) return;

  const enveloppesCorrigees = new Map<string, Enveloppe>();

  enveloppesVariables.forEach((e) => {
    // P091 : transactions + événements Planning appliqués du mois.
    const sommeTransactions =
      etat.transactions
        .filter(
          (t) => t.enveloppeId === e.id && t.date.startsWith(prefixeMoisActuel),
        )
        .reduce((acc, t) => acc + t.montant, 0) +
      montantEvenementsAppliquesDuMois(
        e,
        maintenant.getFullYear(),
        maintenant.getMonth(),
      );
    const sommeArrondie = Math.round(sommeTransactions * 100) / 100;
    if (Math.abs(sommeArrondie - e.depense) > 0.01) {
      console.warn(
        `[store] Incohérence d'intégrité détectée sur l'enveloppe ${e.id} — correction automatique appliquée.`,
      );
      journaliserOperationAudit("correction_integrite_depense", {
        enveloppeId: e.id,
        nom: e.nom,
        depenseAvant: e.depense,
        depenseApres: sommeArrondie,
      });
      enveloppesCorrigees.set(e.id, { ...e, depense: sommeArrondie });
    }
  });

  if (enveloppesCorrigees.size === 0) return;

  const enveloppesMaj = etat.enveloppes.map(
    (e) => enveloppesCorrigees.get(e.id) ?? e,
  );
  // Pas de { remiseAZeroAutorisee: true } ici (RÈGLE réservée à
  // archiverMoisActuelInterne, cf. RÈGLE sur appliquerEnveloppes) : le
  // garde-fou de remise à zéro en masse d'appliquerEnveloppes doit
  // continuer à s'appliquer normalement à cette correction — s'il bloque,
  // c'est le signe d'une anomalie plus large qui mérite d'être investiguée,
  // pas contournée.
  appliquerEnveloppes(enveloppesMaj);
}

const TOLERANCE_MOTIF_RECURRENT = 0.2; // ±20%
const MOIS_REQUIS_MOTIF_RECURRENT = 3;

function detecterMotifRecurrent(
  enveloppes: Enveloppe[],
  historiquesMois: SnapshotMois[],
  suggestionsIgnorees: string[],
): SuggestionRecurrence | null {
  const ignorees = new Set(suggestionsIgnorees);
  const candidates = enveloppes.filter(
    (e) => e.type === "Variable" && !e.recurrente && !ignorees.has(e.id),
  );

  for (const env of candidates) {
    const historique = historiquesMois
      .map((s) => s.enveloppes.find((se) => se.id === env.id))
      .filter((se): se is SnapshotEnveloppe => !!se)
      .slice(-MOIS_REQUIS_MOTIF_RECURRENT);

    if (historique.length < MOIS_REQUIS_MOTIF_RECURRENT) continue;

    const montants = historique.map((se) => se.depense);
    if (montants.some((m) => m <= 0)) continue;

    const moyenne =
      montants.reduce((a, b) => a + b, 0) / MOIS_REQUIS_MOTIF_RECURRENT;
    const proches = montants.every(
      (m) => Math.abs(m - moyenne) <= moyenne * TOLERANCE_MOTIF_RECURRENT,
    );

    if (proches) {
      return {
        enveloppeId: env.id,
        nom: env.nom,
        couleur: env.couleur,
        montantMoyen: Math.round(moyenne),
      };
    }
  }

  return null;
}

function verifierMotifsRecurrentsInterne() {
  const suggestion = detecterMotifRecurrent(
    etat.enveloppes,
    etat.historiquesMois,
    etat.suggestionsIgnorees,
  );

  if (suggestion?.enveloppeId === etat.suggestionRecurrence?.enveloppeId) {
    return;
  }

  setEtat({ suggestionRecurrence: suggestion });
}

function majSuggestionIgnoreeSupabase(enveloppeId: string, ignoree: boolean) {
  supabase
    .from("enveloppes")
    .update({ suggestion_recurrence_ignoree: ignoree })
    .eq("id", enveloppeId)
    .then(({ error }) => {
      if (error) {
        console.error(
          "Supabase update suggestion_recurrence_ignoree a échoué :",
          error,
        );
        signalerErreurSync(
          `Impossible d'enregistrer ton choix : ${error.message}`,
        );
      }
    });
}

function verifierEvenementsFinanciersInterne() {
  // Jamais sur un état encore au mois précédent (cf. etatSurMoisEnCours).
  if (!etatSurMoisEnCours()) return;
  const aujourdhui = new Date();
  aujourdhui.setHours(0, 0, 0, 0);

  const aAppliquer = etat.evenements.filter((e) => {
    if (!e.estFinancier || !e.montant) return false;
    if (!e.categorieLiee || e.categorieLiee === "Aucune") return false;
    if (e.montantApplique) return false;
    const dateEvenement = parseDateFixeLocale(e.date);
    dateEvenement.setHours(0, 0, 0, 0);
    return dateEvenement <= aujourdhui;
  });

  if (aAppliquer.length === 0) return;

  // RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-16 (bug P024) :
  // `montantApplique: true` ne doit être posé QUE pour un événement qui a
  // RÉELLEMENT trouvé une enveloppe à créditer (`env.nom === e.categorieLiee`).
  // Avant ce correctif, TOUS les événements sélectionnés étaient marqués
  // appliqués, même ceux dont `categorieLiee` ne correspondait à aucune
  // enveloppe vivante (catégorie renommée entre-temps, cf. P024 —
  // `renommerCategoriePartout` corrigé pour garder `categorie_liee` à jour,
  // mais ce garde-fou reste nécessaire en défense en profondeur pour toute
  // autre cause future d'un `categorieLiee` orphelin) : le montant
  // disparaissait silencieusement et définitivement (aucune nouvelle
  // tentative possible, la garde `if (e.montantApplique) return false;`
  // plus haut l'excluait pour toujours). Désormais, un événement sans match
  // reste `montantApplique: false` et sera retenté au prochain passage.
  let enveloppesMaj = etat.enveloppes;
  const idsReellementAppliques = new Set<string>();
  aAppliquer.forEach((e) => {
    const matchExiste = enveloppesMaj.some((env) =>
      estTitulaireDuNom(env, e.categorieLiee!),
    );
    if (!matchExiste) return;
    idsReellementAppliques.add(e.id);
    enveloppesMaj = enveloppesMaj.map((env) =>
      estTitulaireDuNom(env, e.categorieLiee!)
        ? { ...env, depense: env.depense + (e.montant ?? 0) }
        : env,
    );
  });

  if (idsReellementAppliques.size === 0) return;

  setEtat({
    evenements: etat.evenements.map((e) =>
      idsReellementAppliques.has(e.id) ? { ...e, montantApplique: true } : e,
    ),
  });
  appliquerEnveloppes(enveloppesMaj);

  aAppliquer.forEach((e) => {
    if (idsReellementAppliques.has(e.id)) {
      majEvenementSupabase(e.id, { montant_applique: true });
    }
  });
}

// RÈGLE À NE JAMAIS CASSER — FORECAST DES DÉPENSES PRÉVUES (budget d'une
// catégorie Variable) : mécanisme SÉPARÉ du bump de `depense` ci-dessus
// (verifierEvenementsFinanciersInterne, qui applique un événement financier
// à la dépense RÉELLE une fois sa date passée). Ici, il s'agit d'ajuster le
// BUDGET PRÉVISIONNEL dès la création/modification/suppression d'un
// événement financier, pour que la catégorie ait "de la place" pour une
// dépense à venir connue à l'avance — indépendant de `montantApplique`.
//
// RÈGLE À NE JAMAIS CASSER — JAMAIS VERS LE BAS, JAMAIS EN NÉGATIF : le
// forecast ne fait QUE monter pour couvrir les événements financiers
// connus de cette catégorie ce mois-ci, jamais baisser — y compris à la
// suppression/modification d'un événement. "Recalculer le minimum
// nécessaire" signifie recalculer la somme des événements financiers
// restants et ré-appliquer la même règle (budget = max(budget actuel,
// somme nécessaire)) : si la somme nécessaire a baissé (ou disparu), le
// budget actuel la couvre déjà largement et n'est jamais réduit par ce
// mécanisme — seule une modification MANUELLE du budget peut le baisser.
//
// RÈGLE À NE JAMAIS CASSER — UNIQUEMENT CATÉGORIE VARIABLE : filtre
// explicite (type === "Variable"), jamais Fixe ni Entrée — un événement
// financier lié à une catégorie Fixe/Entrée n'ajuste jamais son forecast.
//
// RÈGLE : seuls les événements du MOIS EN COURS (celui que représente
// etat.enveloppes, qui est TOUJOURS le mois courant — les mois passés sont
// archivés dans etat.historiquesMois, cf. archiverMoisActuelInterne) sont
// comptés ici. Un événement dans un mois futur n'a aucun Enveloppe.budget à
// ajuster (l'app ne modélise pas de budget par mois futur) — il ne sera
// pris en compte que lorsque ce mois deviendra le mois courant, sans
// mécanisme de rattrapage rétroactif.
function ajusterForecastEvenementsFinanciers(nomCategorie: string) {
  const enveloppe = etat.enveloppes.find(
    (e) => estTitulaireDuNom(e, nomCategorie) && e.type === "Variable",
  );
  if (!enveloppe) return;

  const maintenant = new Date();
  const sommeEvenementsFinanciers = etat.evenements
    .filter((e) => {
      if (!e.estFinancier || !e.montant || e.montant <= 0) return false;
      if (e.categorieLiee !== nomCategorie) return false;
      const dateEvenement = parseDateFixeLocale(e.date);
      return (
        dateEvenement.getMonth() === maintenant.getMonth() &&
        dateEvenement.getFullYear() === maintenant.getFullYear()
      );
    })
    .reduce((acc, e) => acc + (e.montant ?? 0), 0);

  if (sommeEvenementsFinanciers <= enveloppe.budget) return;

  const enveloppesMaj = etat.enveloppes.map((e) =>
    e.id === enveloppe.id ? { ...e, budget: sommeEvenementsFinanciers } : e,
  );
  appliquerEnveloppes(enveloppesMaj);
}

// RÈGLE À NE JAMAIS CASSER — UN SEUL BANDEAU À LA FOIS : si un bandeau est
// déjà affiché (etat.alerteBudgetActuelle non null), on ne calcule même pas
// une nouvelle alerte — jamais interrompre/remplacer un bandeau que
// l'utilisateur est en train de voir. determinerAlerteBudget (app/
// alertesBudget.ts) est fire-and-forget (jamais await ici), déjà protégée
// par son propre try/catch interne.
function verifierAlerteBudget(enveloppes: Enveloppe[]) {
  if (etat.alerteBudgetActuelle) return;
  determinerAlerteBudget(enveloppes, etat.historiquesMois, etat.alertesBudget).then(
    (alerte) => {
      if (alerte) setEtat({ alerteBudgetActuelle: alerte });
    },
  );
}

// RÈGLE À NE JAMAIS CASSER — VERROU ANTI-CONCURRENCE (bug P007, corrigé le
// 2026-09-17, même famille que P006) : verifierEtat() est appelée depuis 3
// sources indépendantes (montage, setInterval 60s, retour au premier plan
// AppState) — verifierEcheancesFixesInterne() n'a aucun `await` avant son
// premier `appliquerEnveloppes(enveloppesMaj)`, mais EN A un juste après
// (`await ajouterPaiementHistoriqueInterne(champs)` dans la boucle finale).
// Une 2e invocation qui démarre pendant cette fenêtre relit encore
// `etat.historiquePaiements` sans le paiement en cours d'insertion par la
// 1ère — `dejaPayeeCeMois` ne le voit pas, la 2e invocation insère alors
// une ligne `historique_paiements` en double pour la même échéance. Ce
// verrou (booléen module-level, pas etat.* — un verrou d'exécution, pas une
// donnée métier) ferme cette fenêtre : la 2e invocation retourne
// immédiatement tant que la 1ère n'est pas terminée.
let verificationEcheancesEnCours = false;

async function verifierEcheancesFixesInterne() {
  if (verificationEcheancesEnCours) return;
  verificationEcheancesEnCours = true;
  try {
    await verifierEcheancesFixesInterneCoeur();
  } finally {
    verificationEcheancesEnCours = false;
  }
}

async function verifierEcheancesFixesInterneCoeur() {
  // Jamais sur un état encore au mois précédent (cf. etatSurMoisEnCours).
  if (!etatSurMoisEnCours()) return;
  const aujourdhui = new Date();
  aujourdhui.setHours(0, 0, 0, 0);

  const dejaPayeeCeMois = (enveloppeId: string, dateEcheance: Date) =>
    etat.historiquePaiements.some((p) => {
      if (p.enveloppeId !== enveloppeId) return false;
      const d = parseDateFixeLocale(p.date);
      return (
        d.getMonth() === dateEcheance.getMonth() &&
        d.getFullYear() === dateEcheance.getFullYear()
      );
    });

  const nouveauxPaiements: Omit<PaiementHistorique, "id">[] = [];

  const enveloppesMaj = etat.enveloppes.map((env) => {
    if (env.type === "Fixe" && env.dateFixe && !env.payee) {
      const dateEcheance = parseDateFixeLocale(env.dateFixe);
      dateEcheance.setHours(0, 0, 0, 0);
      if (dateEcheance <= aujourdhui) {
        const dejaEnregistree = dejaPayeeCeMois(env.id, dateEcheance);
        if (!dejaEnregistree) {
          nouveauxPaiements.push({
            enveloppeId: env.id,
            nom: env.nom,
            montant: env.budget,
            date: env.dateFixe,
            couleur: env.couleur,
          });
        }
        if (env.repeteChaqueMois) {
          // Cf. RÈGLE sur memeJourMoisSuivantISO (mois courts bornés).
          const prochaineStr = memeJourMoisSuivantISO(env.dateFixe);
          // RÈGLE À NE JAMAIS CASSER — payee: true ICI (bug corrigé le
          // 2026-09-06, ancien comportement : false) : une Fixe récurrente
          // dont l'échéance vient de passer doit afficher la coche "Payé"
          // pour LE RESTE DU CYCLE EN COURS, pas seulement à l'instant où
          // cette fonction tourne — sinon la coche n'apparaît jamais côté UI
          // (env.payee est le seul signal lu par le badge, cf.
          // app/(tabs)/index.tsx). dateFixe avance quand même dès
          // maintenant (repositionne la PROCHAINE échéance) : aucun
          // flip-flop possible malgré payee=true + dateFixe déjà dans le
          // futur, car c'est archiverMoisActuelInterne (jamais cette
          // fonction) qui remet payee=false pour les Fixe permanentes, et
          // uniquement au véritable changement de mois (cf. RÈGLE
          // détaillée là-bas) — cette fonction ne revalidera donc pas cette
          // ligne avant la prochaine échéance réelle (garde !env.payee
          // ci-dessus, à nouveau fausse jusqu'à cette remise à zéro).
          return {
            ...env,
            depense: dejaEnregistree ? env.depense : env.budget,
            payee: true,
            dateFixe: prochaineStr,
          };
        }
        return {
          ...env,
          depense: dejaEnregistree ? env.depense : env.budget,
          payee: true,
        };
      }
      return env;
    }

    if (env.type === "Entrée" && env.dateFixe && !env.payee) {
      const dateEcheance = parseDateFixeLocale(env.dateFixe);
      dateEcheance.setHours(0, 0, 0, 0);
      if (dateEcheance <= aujourdhui) {
        return { ...env, depense: env.budget, payee: true };
      }
    }

    return env;
  });

  const aChange = enveloppesMaj.some(
    (env, i) =>
      env.payee !== etat.enveloppes[i].payee ||
      env.dateFixe !== etat.enveloppes[i].dateFixe,
  );
  if (!aChange) return;

  appliquerEnveloppes(enveloppesMaj);

  for (const champs of nouveauxPaiements) {
    await ajouterPaiementHistoriqueInterne(champs);
  }
}

function majEpargneMoisSupabase(montant: number) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ epargne_mois: montantSecurise(montant) })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error("Supabase update epargne_mois a échoué :", error);
          signalerErreurSync(
            `Impossible de sauvegarder l'épargne du mois : ${error.message}`,
          );
        }
      });
  });
}

// argent_disponible / argent_disponible_recurrent ne sont plus lus ni
// écrits par l'app : "Budget" est désormais une liste d'enveloppes type
// Entrée (cf. archiverMoisActuelInterne). Les colonnes restent en base,
// inutilisées, comme filet de sécurité — cf.
// supabase/migrations/20260731100100_migrer_budget_vers_entrees.sql.
// Seul "Reporter le reste" reste un réglage global (pas par entrée).
function majReportAutoBudgetSupabase(reportAuto: boolean) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ argent_disponible_report_auto: reportAuto })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error(
            "Supabase update argent_disponible_report_auto a échoué :",
            error,
          );
          signalerErreurSync(
            `Impossible de sauvegarder ce réglage : ${error.message}`,
          );
        }
      });
  });
}

function majMasquerEvenementsPersonnelsSupabase(masquer: boolean) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ masquer_evenements_personnels: masquer })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error(
            "Supabase update masquer_evenements_personnels a échoué :",
            error,
          );
          signalerErreurSync(
            `Impossible de sauvegarder ce réglage : ${error.message}`,
          );
        }
      });
  });
}

function majCouleurEspacePartageSupabase(couleur: string) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ couleur_espace_partage: couleur })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error(
            "Supabase update couleur_espace_partage a échoué :",
            error,
          );
          signalerErreurSync(
            `Impossible de sauvegarder ce réglage : ${error.message}`,
          );
        }
      });
  });
}

function majSeuilEpargneConstanteSupabase(seuil: number | null) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ seuil_epargne_constante: seuil })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error(
            "Supabase update seuil_epargne_constante a échoué :",
            error,
          );
          signalerErreurSync(
            `Impossible de sauvegarder le seuil d'épargne : ${error.message}`,
          );
        }
      });
  });
}

function majPrenomSupabase(prenom: string) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ prenom: texteSecurise(prenom) })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error("Supabase update prenom a échoué :", error);
          signalerErreurSync(
            `Impossible de sauvegarder le prénom : ${error.message}`,
          );
        }
      });
  });
}

function majNomSupabase(nom: string) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ nom: texteSecurise(nom) })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error("Supabase update nom a échoué :", error);
          signalerErreurSync(
            `Impossible de sauvegarder le nom : ${error.message}`,
          );
        }
      });
  });
}

function majNotificationsActivesSupabase(actif: boolean) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ notifications_actives: actif })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error(
            "Supabase update notifications_actives a échoué :",
            error,
          );
          signalerErreurSync(
            `Impossible de sauvegarder les notifications : ${error.message}`,
          );
        }
      });
  });
}

function majAlertesBudgetSupabase(actif: boolean) {
  supabase.auth.getUser().then(({ data: { user } }) => {
    if (!user) return;
    supabase
      .from("profils")
      .update({ alertes_budget: actif })
      .eq("user_id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error("Supabase update alertes_budget a échoué :", error);
          signalerErreurSync(
            `Impossible de sauvegarder les alertes budget : ${error.message}`,
          );
        }
      });
  });
}

export function useObjectifs() {
  const [local, setLocal] = useState<EtatStore>(etat);

  useState(() => {
    const ecouteur: Ecouteur = (nouvelEtat) => setLocal({ ...nouvelEtat });
    ecouteurs.push(ecouteur);
  });

  return {
    userId: local.userId,
    dateCreationCompte: local.dateCreationCompte,
    objectifs: local.objectifs,
    epargneMois: local.epargneMois,
    enveloppes: local.enveloppes,
    argentDisponibleReportAuto: local.argentDisponibleReportAuto,
    propositionReport: local.propositionReport,
    seuilEpargneConstante: local.seuilEpargneConstante,
    prenom: local.prenom,
    nom: local.nom,
    avatarUrl: local.avatarUrl,
    isAdmin: local.isAdmin,
    // Réutilisable partout pour conditionner l'affichage des fonctionnalités
    // premium/admin — jamais positionné par le code, uniquement lu depuis
    // profils.is_admin (activé manuellement depuis le dashboard Supabase).
    estAdmin: () => local.isAdmin,
    notificationsActives: local.notificationsActives,
    alertesBudget: local.alertesBudget,
    masquerEvenementsPersonnels: local.masquerEvenementsPersonnels,
    couleurEspacePartage: local.couleurEspacePartage,
    alerteBudgetActuelle: local.alerteBudgetActuelle,
    transactions: local.transactions,
    modelesDepenses: local.modelesDepenses,
    evenements: local.evenements,
    historiquePaiements: local.historiquePaiements,
    historiquesMois: local.historiquesMois,
    dernierMoisArchive: local.dernierMoisArchive,
    erreurSync: local.erreurSync,
    archivageEnDifficulte: local.archivageEnDifficulte,
    suggestionRecurrence: local.suggestionRecurrence,
    chargementInitialTermine: local.chargementInitialTermine,

    effacerErreurSync: () => {
      if (minuteurErreurSync) clearTimeout(minuteurErreurSync);
      setEtat({ erreurSync: null });
    },

    // RÈGLE À NE JAMAIS CASSER — cf. EtatStore.chargementInitialTermine :
    // appelé UNE SEULE FOIS par app/(tabs)/_layout.tsx, juste après le
    // Promise.all du tout premier chargement (enveloppes, transactions,
    // objectifs...). Ne jamais appeler ailleurs.
    marquerChargementInitialTermine: () => {
      setEtat({ chargementInitialTermine: true });
    },

    chargerEnveloppes: async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from("enveloppes")
          .select("*")
          .eq("user_id", user.id);

        if (error) {
          console.error("Supabase select enveloppes a échoué :", error);
          signalerErreurSync(
            `Impossible de charger tes catégories : ${error.message}`,
          );
          return;
        }

        const lignes = data ?? [];
        const enveloppesChargees = lignes.map(enveloppeDepuisLigne);

        // RÈGLE À NE JAMAIS CASSER — FILET DE SECOURS AU RECHARGEMENT : cf.
        // RÈGLE en tête de fichier et RÈGLE sur sauvegarderDepenseCache/
        // FRAICHEUR_CACHE_DEPENSE_MS plus haut. Uniquement les catégories
        // Variable (le bug rapporté), et uniquement si la base indique
        // EXACTEMENT 0 alors qu'un cache RÉCENT indique une valeur
        // positive — une valeur non nulle en base reste TOUJOURS la source
        // de vérité (jamais écrasée par le cache), et un cache périmé est
        // ignoré (risque multi-appareils, cf. RÈGLE sur la fenêtre de
        // fraîcheur).
        const enveloppesAResynchroniser: Enveloppe[] = [];
        const enveloppesFinales = await Promise.all(
          enveloppesChargees.map(async (e) => {
            if (e.type !== "Variable" || e.depense !== 0) return e;
            const cache = await lireDepenseCache(user.id, e.id);
            if (!cache || cache.depense <= 0) return e;
            const age = Date.now() - new Date(cache.sauvegardeLe).getTime();
            if (age > FRAICHEUR_CACHE_DEPENSE_MS) return e;
            console.warn(
              `[store] chargerEnveloppes : depense=0 en base pour l'enveloppe ${e.id} mais cache local récent non nul — restauration + resynchronisation.`,
            );
            const corrigee = { ...e, depense: cache.depense };
            enveloppesAResynchroniser.push(corrigee);
            return corrigee;
          }),
        );

        setEtat({
          enveloppes: enveloppesFinales,
          suggestionsIgnorees: lignes
            .filter((l) => l.suggestion_recurrence_ignoree)
            .map((l) => l.id),
        });

        enveloppesAResynchroniser.forEach((e) => {
          supabase
            .from("enveloppes")
            .update({ depense: e.depense })
            .eq("id", e.id)
            .eq("user_id", user.id)
            .then(({ error: erreurResync }) => {
              if (erreurResync) {
                console.error(
                  "Supabase resync depense (filet de secours) a échoué :",
                  erreurResync,
                );
              }
            });
        });
      } catch (e) {
        console.error("Chargement des enveloppes a échoué :", e);
        signalerErreurSync(
          "Impossible de charger tes catégories : problème de connexion.",
        );
      }
    },

    ajouterEnveloppe: async (
      champs: Omit<Enveloppe, "id">,
    ): Promise<Enveloppe | null> => {
      try {
        // RÈGLE À NE JAMAIS CASSER — PAS DE DOUBLON DE NOM (décision produit
        // du 2026-09-18, corrige P021/P027/P033) : deux catégories avec le
        // même nom (trimmé, insensible à la casse — même convention que
        // fusionnerCategoriesParNom, utils/espacePartage.ts) fusionnaient à
        // tort dans GraphiqueFlux (P021), masquaient silencieusement l'une
        // des deux échéances dans Planning (P027), et empêchaient de les
        // distinguer sur une carte fusionnée en vue partagée (P033).
        // Vérification client uniquement (pas de contrainte SQL unique
        // côté Supabase pour l'instant — cf. AUDIT_V1.md pour le SQL
        // fourni en option, jamais exécuté depuis cet environnement) :
        // n'élimine pas une vraie course entre 2 appareils simultanés,
        // mais couvre le cas réel (un seul utilisateur, un seul appareil,
        // qui tape deux fois le même nom).
        // RÈGLE : ajout du 2026-09-18 (P052, suppression douce) —
        // `!e.supprimeeLe` exclut les catégories masquées de ce contrôle :
        // leur ancien nom redevient réutilisable, une catégorie "supprimée"
        // n'existe plus du point de vue de l'utilisateur.
        // RÈGLE : ajout du 2026-10-09 (demande explicite, "ce nom existe
        // déjà" bloquait injustement) — une catégorie supprimée, ou une
        // Entrée d'un mois passé (ex : ligne "Salaire" du mois dernier,
        // laissée par la reconduction mensuelle), ne bloque plus un nom ;
        // tout le reste bloque toujours, cf. RÈGLE sur
        // utils/budget.ts::nomReservePar.
        const nomNormalise = champs.nom.trim().toLowerCase();
        const maintenantControle = new Date();
        const collision = etat.enveloppes.some(
          (e) =>
            e.nom.trim().toLowerCase() === nomNormalise &&
            nomReserveParInterne(
              e,
              maintenantControle.getFullYear(),
              maintenantControle.getMonth(),
            ),
        );
        if (collision) {
          signalerErreurSync("Ce nom de catégorie existe déjà.");
          return null;
        }

        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          console.error(
            "Création d'enveloppe refusée : aucun utilisateur connecté (supabase.auth.getUser() a renvoyé null).",
          );
          signalerErreurSync("Tu dois être connecté pour créer une catégorie.");
          return null;
        }

        const { data, error } = await supabase
          .from("enveloppes")
          .insert({ ...enveloppeVersColonnes(champs), user_id: user.id })
          .select()
          .single();

        if (error || !data) {
          console.error("Supabase insert enveloppe a échoué :", error);
          signalerErreurSync(
            error
              ? `Impossible de créer la catégorie : ${error.message}`
              : "Impossible de créer la catégorie : réponse vide de Supabase.",
          );
          return null;
        }

        const nouvelle = enveloppeDepuisLigne(data);
        setEtat({ enveloppes: [...etat.enveloppes, nouvelle] });
        return nouvelle;
      } catch (e) {
        console.error("Création d'enveloppe a échoué :", e);
        signalerErreurSync(
          "Impossible de créer la catégorie : problème de connexion.",
        );
        return null;
      }
    },

    chargerObjectifs: async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const [{ data, error }, { data: profil, error: erreurProfil }] =
          await Promise.all([
            supabase.from("objectifs").select("*").eq("user_id", user.id),
            supabase
              .from("profils")
              .select(
                "epargne_mois, argent_disponible, argent_disponible_recurrent, argent_disponible_report_auto, seuil_epargne_constante, prenom, nom, avatar_url, is_admin, notifications_actives, alertes_budget, dernier_mois_archive_mois, dernier_mois_archive_annee, masquer_evenements_personnels, couleur_espace_partage",
              )
              .eq("user_id", user.id)
              .single(),
          ]);

        if (error) {
          console.error("Supabase select objectifs a échoué :", error);
          signalerErreurSync(
            `Impossible de charger tes objectifs : ${error.message}`,
          );
          return;
        }
        if (erreurProfil) {
          console.error("Supabase select profil a échoué :", erreurProfil);
          signalerErreurSync(
            `Impossible de charger ton épargne du mois : ${erreurProfil.message}`,
          );
        }

        const dernierMoisArchive =
          profil?.dernier_mois_archive_mois !== undefined &&
          profil?.dernier_mois_archive_mois !== null &&
          profil?.dernier_mois_archive_annee !== undefined &&
          profil?.dernier_mois_archive_annee !== null
            ? {
                mois: profil.dernier_mois_archive_mois,
                annee: profil.dernier_mois_archive_annee,
              }
            : etat.dernierMoisArchive;

        setEtat({
          // RÈGLE À NE JAMAIS CASSER (P071) : un objectif supprimé
          // (supprime_le non nul) n'entre jamais dans etat.objectifs. C'est
          // aujourd'hui l'unique SELECT sur `objectifs` — tout futur SELECT
          // sur cette table doit reproduire ce filtre.
          // Filtre côté client (et non `.is("supprime_le", null)`) : si la
          // colonne n'existe pas encore en base, le chargement ne casse pas.
          objectifs: ((data ?? []) as ObjectifRow[])
            .filter((l) => !l.supprime_le)
            .map(objectifDepuisLigne),
          epargneMois: profil?.epargne_mois ?? etat.epargneMois,
          argentDisponibleReportAuto:
            profil?.argent_disponible_report_auto ??
            etat.argentDisponibleReportAuto,
          seuilEpargneConstante:
            profil?.seuil_epargne_constante ?? etat.seuilEpargneConstante,
          masquerEvenementsPersonnels:
            profil?.masquer_evenements_personnels ??
            etat.masquerEvenementsPersonnels,
          couleurEspacePartage:
            profil?.couleur_espace_partage ?? etat.couleurEspacePartage,
          prenom: profil?.prenom ?? etat.prenom,
          nom: profil?.nom ?? etat.nom,
          avatarUrl: profil?.avatar_url ?? etat.avatarUrl,
          isAdmin: profil?.is_admin ?? etat.isAdmin,
          notificationsActives:
            profil?.notifications_actives ?? etat.notificationsActives,
          alertesBudget: profil?.alertes_budget ?? etat.alertesBudget,
          dernierMoisArchive,
        });
      } catch (e) {
        console.error("Chargement des objectifs a échoué :", e);
        signalerErreurSync(
          "Impossible de charger tes objectifs : problème de connexion.",
        );
      }
    },

    // RÈGLE : ajoute, ne supprime jamais — cf. RÈGLE DE SÉCURITÉ en tête de
    // fichier sur la protection des données d'épargne (etat.objectifs ne
    // doit jamais rétrécir en dehors de supprimerObjectif).
    ajouterObjectif: async (
      nom: string,
      cible: number,
      montantInitial: number,
      couleur: string,
      recurrent: boolean,
      montantMensuel?: number,
      jourDuMois?: number,
    ): Promise<Objectif | null> => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          console.error(
            "Création d'objectif refusée : aucun utilisateur connecté (supabase.auth.getUser() a renvoyé null).",
          );
          signalerErreurSync("Tu dois être connecté pour créer un objectif.");
          return null;
        }

        const champs: Omit<Objectif, "id"> = {
          nom,
          cible,
          actuel: montantInitial,
          couleur,
          recurrent,
          montantMensuel: recurrent ? montantMensuel : undefined,
          jourDuMois: recurrent ? jourDuMois : undefined,
          dernierVersement: null,
          contributionMois: montantInitial > 0 ? montantInitial : 0,
        };

        const { data, error } = await supabase
          .from("objectifs")
          .insert({ ...objectifVersColonnes(champs), user_id: user.id })
          .select()
          .single();

        if (error || !data) {
          console.error("Supabase insert objectif a échoué :", error);
          signalerErreurSync(
            error
              ? `Impossible de créer l'objectif : ${error.message}`
              : "Impossible de créer l'objectif : réponse vide de Supabase.",
          );
          return null;
        }

        const nouvel = objectifDepuisLigne(data);
        setEtat({ objectifs: [...etat.objectifs, nouvel] });

        if (montantInitial > 0) {
          const nouvelleEpargneMois = etat.epargneMois + montantInitial;
          setEtat({ epargneMois: nouvelleEpargneMois });
          majEpargneMoisSupabase(nouvelleEpargneMois);
        }

        return nouvel;
      } catch (e) {
        console.error("Création d'objectif a échoué :", e);
        signalerErreurSync(
          "Impossible de créer l'objectif : problème de connexion.",
        );
        return null;
      }
    },

    chargerEvenements: async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from("evenements")
          .select("*")
          .eq("user_id", user.id);

        if (error) {
          console.error("Supabase select evenements a échoué :", error);
          signalerErreurSync(
            `Impossible de charger tes événements : ${error.message}`,
          );
          return;
        }

        const evenementsCharges = (data ?? []).map(evenementDepuisLigne);
        setEtat({ evenements: evenementsCharges });
        // "L'app met à jour ces données à chaque ouverture" — chargerEvenements
        // est l'appel fait au montage de (tabs)/_layout.tsx, donc le point
        // naturel pour synchroniser les deux widgets à l'ouverture de l'app.
        synchroniserWidgetPlanning(evenementsCharges, etat.transactions);
        synchroniserWidgetAjoutRapide(etat.transactions);
      } catch (e) {
        console.error("Chargement des événements a échoué :", e);
        signalerErreurSync(
          "Impossible de charger tes événements : problème de connexion.",
        );
      }
    },

    chargerTransactions: async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from("transactions")
          .select("*")
          .eq("user_id", user.id);

        if (error) {
          console.error("Supabase select transactions a échoué :", error);
          signalerErreurSync(
            `Impossible de charger tes dépenses : ${error.message}`,
          );
          return;
        }

        setEtat({ transactions: (data ?? []).map(transactionDepuisLigne) });
      } catch (e) {
        console.error("Chargement des dépenses a échoué :", e);
        signalerErreurSync(
          "Impossible de charger tes dépenses : problème de connexion.",
        );
      }
    },

    chargerModelesDepenses: async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from("modeles_depenses")
          .select("*")
          .eq("user_id", user.id);

        if (error) {
          console.error("Supabase select modeles_depenses a échoué :", error);
          signalerErreurSync(
            `Impossible de charger tes raccourcis : ${error.message}`,
          );
          return;
        }

        setEtat({
          modelesDepenses: (data ?? []).map(modeleDepenseDepuisLigne),
        });
      } catch (e) {
        console.error("Chargement des raccourcis a échoué :", e);
        signalerErreurSync(
          "Impossible de charger tes raccourcis : problème de connexion.",
        );
      }
    },

    chargerHistoriquePaiements: async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data, error } = await supabase
          .from("historique_paiements")
          .select("*")
          .eq("user_id", user.id);

        if (error) {
          console.error(
            "Supabase select historique_paiements a échoué :",
            error,
          );
          signalerErreurSync(
            `Impossible de charger l'historique des paiements : ${error.message}`,
          );
          return;
        }

        setEtat({
          historiquePaiements: (data ?? []).map(paiementHistoriqueDepuisLigne),
        });
      } catch (e) {
        console.error("Chargement de l'historique des paiements a échoué :", e);
        signalerErreurSync(
          "Impossible de charger l'historique des paiements : problème de connexion.",
        );
      }
    },

    chargerHistoriquesMois: async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data: snapshots, error } = await supabase
          .from("snapshots_mois")
          .select("*")
          .eq("user_id", user.id);

        if (error) {
          console.error("Supabase select snapshots_mois a échoué :", error);
          signalerErreurSync(
            `Impossible de charger l'historique mensuel : ${error.message}`,
          );
          return;
        }

        if (!snapshots || snapshots.length === 0) {
          setEtat({ historiquesMois: [] });
          return;
        }

        const snapshotIds = snapshots.map((s) => s.id);

        const [
          { data: enveloppesRows, error: erreurEnv },
          { data: objectifsRows, error: erreurObj },
        ] = await Promise.all([
          supabase
            .from("snapshot_enveloppes")
            .select("*")
            .in("snapshot_mois_id", snapshotIds),
          supabase
            .from("snapshot_objectifs")
            .select("*")
            .in("snapshot_mois_id", snapshotIds),
        ]);

        if (erreurEnv) {
          console.error(
            "Supabase select snapshot_enveloppes a échoué :",
            erreurEnv,
          );
          signalerErreurSync(
            `Impossible de charger le détail des catégories archivées : ${erreurEnv.message}`,
          );
        }
        if (erreurObj) {
          console.error(
            "Supabase select snapshot_objectifs a échoué :",
            erreurObj,
          );
          signalerErreurSync(
            `Impossible de charger le détail des objectifs archivés : ${erreurObj.message}`,
          );
        }

        const historiquesMois: SnapshotMois[] = snapshots.map((s) => ({
          id: s.id,
          mois: s.mois,
          annee: s.annee,
          epargne: s.epargne,
          disponible: s.disponible,
          totalDepense: s.total_depense,
          enveloppes: (enveloppesRows ?? [])
            .filter((e) => e.snapshot_mois_id === s.id)
            .map((e) => ({
              // enveloppe_id référence la catégorie source et peut devenir
              // null si celle-ci a été supprimée depuis (supprimerEnveloppe
              // fait un delete définitif sur `enveloppes`, et la FK sur
              // snapshot_enveloppes.enveloppe_id passe alors à null) — on
              // retombe sur l'id propre de la ligne snapshot_enveloppes,
              // stable et toujours renseigné, pour ne jamais exposer un id
              // vide en aval (clés de liste, comparaisons mois à mois).
              id: e.enveloppe_id ?? e.id,
              nom: e.nom,
              depense: e.depense,
              budget: e.budget,
              couleur: e.couleur || COULEUR_PAR_DEFAUT,
              type: e.type,
            })),
          objectifs: (objectifsRows ?? [])
            .filter((o) => o.snapshot_mois_id === s.id)
            .map((o) => ({
              // Repli défensif, même principe qu'enveloppe_id ci-dessus. Un
              // objectif supprimé n'est plus jamais effacé (suppression douce,
              // P071) : objectif_id reste renseigné.
              id: o.objectif_id ?? o.id,
              nom: o.nom,
              actuel: o.actuel,
              cible: o.cible,
            })),
        }));

        setEtat({ historiquesMois });
      } catch (e) {
        console.error("Chargement de l'historique mensuel a échoué :", e);
        signalerErreurSync(
          "Impossible de charger l'historique mensuel : problème de connexion.",
        );
      }
    },

    modifierEpargneMois: (montant: number) => {
      setEtat({ epargneMois: montant });
      majEpargneMoisSupabase(montant);
    },

    // RÈGLE : ne fait que .map() sur etat.objectifs (même longueur) — cf.
    // RÈGLE DE SÉCURITÉ en tête de fichier, ne jamais transformer ceci en
    // filter()/reconstruction de tableau sans le même niveau de protection
    // que supprimerObjectif.
    modifierObjectif: (
      id: string,
      champs: Partial<
        Pick<
          Objectif,
          "nom" | "cible" | "couleur" | "recurrent" | "montantMensuel" | "jourDuMois"
        >
      >,
    ) => {
      setEtat({
        objectifs: etat.objectifs.map((o) =>
          o.id === id ? { ...o, ...champs } : o,
        ),
      });

      const colonnes: Record<string, unknown> = {};
      if ("nom" in champs) colonnes.nom = champs.nom;
      if ("cible" in champs) colonnes.cible = champs.cible;
      if ("couleur" in champs) colonnes.couleur = champs.couleur;
      if ("recurrent" in champs) colonnes.recurrent = champs.recurrent ?? null;
      if ("montantMensuel" in champs)
        colonnes.montant_mensuel = champs.montantMensuel ?? null;
      if ("jourDuMois" in champs)
        colonnes.jour_du_mois = champs.jourDuMois ?? null;

      majObjectifSupabase(id, colonnes);
    },

    // RÈGLE : ne fait que .map() sur etat.objectifs (même longueur) — cf.
    // RÈGLE DE SÉCURITÉ en tête de fichier.
    ajouterFondsObjectif: (id: string, montant: number) => {
      const objectif = etat.objectifs.find((o) => o.id === id);
      if (!objectif) return;
      const nouveauActuel = objectif.actuel + montant;
      const nouvelleContributionMois = objectif.contributionMois + montant;
      const nouvelleEpargneMois = etat.epargneMois + montant;

      setEtat({
        objectifs: etat.objectifs.map((o) =>
          o.id === id
            ? {
                ...o,
                actuel: nouveauActuel,
                contributionMois: nouvelleContributionMois,
              }
            : o,
        ),
        epargneMois: nouvelleEpargneMois,
      });

      majObjectifSupabase(id, {
        actuel: nouveauActuel,
        contribution_mois: nouvelleContributionMois,
      });
      majEpargneMoisSupabase(nouvelleEpargneMois);
    },

    // Versement ponctuel libre (bouton "Ajouter un versement" sur les cartes
    // objectif du tiroir Mis de côté) : contrairement à ajouterFondsObjectif
    // ci-dessus, ne touche NI contribution_mois NI epargneMois — ce n'est pas
    // une mensualité et ça ne doit pas fausser le rythme mensuel utilisé pour
    // les projections (calculerRythmeObjectif) ni le "Mis de côté ce mois".
    // Seul objectifs.actuel change, localement et sur Supabase.
    // RÈGLE : ne fait que .map() sur etat.objectifs (même longueur) — cf.
    // RÈGLE DE SÉCURITÉ en tête de fichier.
    ajouterVersementPonctuel: (id: string, montant: number) => {
      const objectif = etat.objectifs.find((o) => o.id === id);
      if (!objectif) return;
      const nouveauActuel = objectif.actuel + montant;

      setEtat({
        objectifs: etat.objectifs.map((o) =>
          o.id === id ? { ...o, actuel: nouveauActuel } : o,
        ),
      });

      majObjectifSupabase(id, { actuel: nouveauActuel });
    },

    // RÈGLE : ne fait que .map() sur etat.objectifs (même longueur) — cf.
    // RÈGLE DE SÉCURITÉ en tête de fichier.
    verifierVersementsObjectifs: () => {
      const aujourdhui = new Date();
      const jourActuel = aujourdhui.getDate();
      const moisActuel = aujourdhui.getMonth();
      const anneeActuelle = aujourdhui.getFullYear();

      let totalVerse = 0;
      const objectifsVerses: Objectif[] = [];
      const objectifsMaj = etat.objectifs.map((o) => {
        const dejaVerseCeMois =
          o.dernierVersement?.mois === moisActuel &&
          o.dernierVersement?.annee === anneeActuelle;
        if (
          !o.ferme &&
          o.recurrent &&
          o.montantMensuel &&
          o.jourDuMois &&
          jourActuel >= o.jourDuMois &&
          !dejaVerseCeMois
        ) {
          totalVerse += o.montantMensuel;
          const maj: Objectif = {
            ...o,
            actuel: o.actuel + o.montantMensuel,
            contributionMois: o.contributionMois + o.montantMensuel,
            dernierVersement: { mois: moisActuel, annee: anneeActuelle },
          };
          objectifsVerses.push(maj);
          return maj;
        }
        return o;
      });

      if (objectifsVerses.length > 0) {
        const nouvelleEpargneMois = etat.epargneMois + totalVerse;
        setEtat({
          objectifs: objectifsMaj,
          epargneMois: nouvelleEpargneMois,
        });

        objectifsVerses.forEach((o) => {
          majObjectifSupabase(o.id, {
            actuel: o.actuel,
            contribution_mois: o.contributionMois,
            dernier_versement_mois: o.dernierVersement!.mois,
            dernier_versement_annee: o.dernierVersement!.annee,
          });
        });
        majEpargneMoisSupabase(nouvelleEpargneMois);
      }
    },

    // RÈGLE À NE JAMAIS CASSER — PROTECTION DES DONNÉES D'ÉPARGNE : même
    // niveau de protection que supprimerEnveloppe (appliquerEnveloppes) —
    // filtre double id + user_id (défense en profondeur au-delà des
    // policies RLS Supabase, cf. RÈGLE DE SÉCURITÉ en tête de fichier) ET
    // sauvegarde AsyncStorage best-effort AVANT toute suppression réelle.
    // Un objectif est de l'argent mis de côté par l'utilisateur — jamais
    // moins protégé qu'une simple catégorie de dépense.
    supprimerObjectif: async (id: string) => {
      const objectif = etat.objectifs.find((o) => o.id === id);

      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        console.error(
          "Suppression d'objectif refusée : aucun utilisateur connecté.",
        );
        signalerErreurSync("Tu dois être connecté pour supprimer un objectif.");
        return;
      }

      if (objectif) {
        sauvegarderObjectifsSupprimes([objectif]);
      }

      // RÈGLE À NE JAMAIS CASSER — SUPPRESSION DOUCE (P071, 2026-10-11, même
      // principe que les enveloppes / P052) : plus jamais de DELETE. Un vrai
      // DELETE était rejeté (23503) dès que l'objectif figurait dans un
      // snapshot passé (snapshot_objectifs.objectif_id, ON DELETE NO
      // ACTION) — l'utilisateur ne pouvait plus le supprimer. La ligne reste
      // en base (les archives passées restent intactes), simplement masquée
      // au chargement (cf. filtre `supprime_le` dans chargerObjectifs).
      // L'état local n'est touché qu'une fois l'écriture confirmée.
      // `.select("id")` : un UPDATE qui ne touche aucune ligne (id périmé,
      // RLS) ne renvoie pas d'erreur — sans ce contrôle, l'objectif
      // disparaîtrait de l'écran puis réapparaîtrait au rechargement.
      const { data: lignesMasquees, error } = await supabase
        .from("objectifs")
        .update({ supprime_le: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", user.id)
        .select("id");
      if (error) {
        console.error("Supabase update supprime_le (objectif) a échoué :", error.message);
        signalerErreurSync(`Impossible de supprimer l'objectif : ${error.message}`);
        return;
      }
      if (!lignesMasquees || lignesMasquees.length === 0) {
        console.error("Suppression d'objectif : aucune ligne mise à jour.");
        signalerErreurSync("Impossible de supprimer l'objectif : il est introuvable en base.");
        return;
      }
      // RÈGLE : log audit_operations ajouté lors de l'audit sécurité
      // données du 2026-09-12 — cette fonction avait déjà le filtre
      // user_id et le backup AsyncStorage, il ne lui manquait que ça.
      journaliserOperationAudit("suppression_objectif", {
        objectifId: id,
        nom: objectif?.nom,
      });
      setEtat({ objectifs: etat.objectifs.filter((o) => o.id !== id) });
    },

    // RÈGLE : "clôturer" n'est PAS supprimer — ne fait que .map() sur
    // etat.objectifs (même longueur, juste ferme: true) — un objectif
    // clôturé reste visible dans l'historique ("Objectifs clôturés"), cf.
    // RÈGLE DE SÉCURITÉ en tête de fichier.
    cloturerObjectif: (id: string) => {
      setEtat({
        objectifs: etat.objectifs.map((o) =>
          o.id === id ? { ...o, ferme: true } : o,
        ),
      });
      majObjectifSupabase(id, { ferme: true });
    },

    modifierEnveloppes: (enveloppes: Enveloppe[]) => {
      appliquerEnveloppes(enveloppes);
    },

    // RÈGLE À NE JAMAIS CASSER : contrairement à modifierEnveloppes (qui
    // cible un id précis via appliquerEnveloppes), ce renommage est
    // VOLONTAIREMENT GLOBAL — l'utilisateur veut que "Loyer" s'appelle
    // "Logement" PARTOUT (mois en cours ET tous les mois archivés), pas
    // seulement pour la ligne actuellement affichée. Renomme donc par NOM
    // (pas par id) dans `enveloppes` ET `snapshot_enveloppes` — seule
    // action de ce fichier qui modifie rétroactivement des snapshots
    // archivés, exception délibérée à la règle générale d'immutabilité de
    // l'historique (paiements, montants) : un nom de catégorie est un
    // libellé, pas un fait financier passé, donc pas soumis à la même
    // contrainte. Fonctionne aussi pour les enveloppes de type "Entrée",
    // aucune restriction de type ici.
    renommerCategoriePartout: async (
      ancienNom: string,
      nouveauNom: string,
    ): Promise<boolean> => {
      const nom = texteSecurise(nouveauNom);
      if (!nom || nom === ancienNom) return false;
      // RÈGLE À NE JAMAIS CASSER — PAS DE DOUBLON DE NOM (décision produit
      // du 2026-09-18, cf. RÈGLE identique sur ajouterEnveloppe) : renommer
      // vers un nom déjà utilisé par une AUTRE catégorie recréerait le même
      // problème de fusion/masquage (P021/P027/P033) que la création — même
      // garde-fou, exclut les enveloppes déjà nommées `ancienNom` (celles
      // qu'on est justement en train de renommer, pas une collision).
      // RÈGLE : ajout du 2026-09-18 (P052, suppression douce) —
      // `!e.supprimeeLe` exclut les catégories masquées, cf. RÈGLE
      // identique sur ajouterEnveloppe juste au-dessus.
      const nomNormalise = nom.trim().toLowerCase();
      const maintenantControle = new Date();
      const collision = etat.enveloppes.some(
        (e) =>
          e.nom !== ancienNom &&
          e.nom.trim().toLowerCase() === nomNormalise &&
          nomReserveParInterne(
            e,
            maintenantControle.getFullYear(),
            maintenantControle.getMonth(),
          ),
      );
      if (collision) {
        signalerErreurSync("Ce nom de catégorie existe déjà.");
        return false;
      }
      return renommerParNomInterne(ancienNom, nom);
    },

    // RÈGLE À NE JAMAIS CASSER — FUSION D'UNE CATÉGORIE SUPPRIMÉE (demande
    // explicite de Maëlys du 2026-12-06, décisions : la source reste en
    // suppression douce, jamais de DELETE ; les lignes archivées prennent le
    // nom commun ; vue des mois archivés uniquement). Renommer une
    // catégorie SUPPRIMÉE vers un nom déjà détenu par une catégorie vivante
    // propose de fusionner les deux au lieu de bloquer.
    // analyserFusionCategorie : la fusion n'est possible que si
    //   - TOUTES les enveloppes nommées `ancienNom` sont supprimées
    //     (supprimeeLe ; aucune enveloppe = catégorie disparue de longue
    //     date, connue seulement des archives → possible aussi) ;
    //   - le nom visé est détenu par EXACTEMENT UNE autre catégorie
    //     (nomReserveParInterne), sinon cible ambiguë → refus ;
    //   - même type que les sources (jamais des dépenses rattachées à une
    //     Entrée, cf. P082).
    // Lecture seule : aucune écriture.
    analyserFusionCategorie: (ancienNom: string, nouveauNom: string) =>
      analyserFusionCategorieInterne(ancienNom, nouveauNom),

    // Fusion confirmée par l'utilisateur (confirmation AVANT l'appel, à la
    // charge de l'appelant — app/VueMoisArchive.tsx). Garde-fous CLAUDE.md :
    //   1. UPDATE transactions filtré `.in("enveloppe_id", sources)` ET
    //      `.eq("user_id")` — jamais RLS seule, jamais sans WHERE ;
    //   2. confirmation : appelant ;
    //   3. journal audit_operations (best-effort, après succès).
    // Ordre : 0) la cible est relue en base (à moi, non supprimée) — un id
    // étranger rattacherait mes transactions à la catégorie d'un autre
    // compte, dont la suppression en dur les effacerait (ON DELETE
    // CASCADE) ; 1) SEULES les transactions des mois NON archivés sont
    // déplacées vers la cible (revue du 2026-12-06) : une transaction d'un
    // mois archivé reste sur la source, car transactions et lignes archivées
    // sont appariées PAR ID (affichage, P087 ajusterSnapshotArchiveInterne,
    // verifierDepenseArchivable) — la déplacer viderait la ligne archivée de
    // la source et ferait ajuster la MAUVAISE ligne à une suppression
    // ultérieure ; la ligne archivée de la source prend de toute façon le
    // nom commun, l'affichage par nom est identique ; 2) `depense` vivant :
    // la cible reçoit EXACTEMENT ce que les sources perdent (jamais plus) —
    // leurs transactions du mois ET les événements Planning appliqués ce
    // mois sous l'ancien nom (P091 : après renommage, ils comptent pour la
    // titulaire du nom, la cible — sans ce transfert, double comptage
    // jusqu'au prochain recalcul) ; action explicite de l'utilisateur, règle
    // n°3 sur `depense` ; 3) journal audit dès que les transactions ont
    // bougé ; 4) renommage global vers le nom EXACT de la cible (cibleNom,
    // jamais la saisie : « courses » ≠ « Courses » pour estTitulaireDuNom,
    // cf. P024) — lignes archivées et événements Planning prennent le nom
    // commun, montants archivés JAMAIS modifiés. La source n'est
    // JAMAIS supprimée en dur (FK snapshot_enveloppes sans ON DELETE,
    // modèle de suppression douce P052) : elle reste supprimée. Rejouable :
    // un échec après l'étape 1 laisse des transactions déjà déplacées, une
    // nouvelle tentative ne déplace plus rien et refait le renommage.
    fusionnerCategorieSupprimee: async (
      ancienNom: string,
      nouveauNom: string,
    ): Promise<boolean> => {
      const analyse = analyserFusionCategorieInterne(ancienNom, nouveauNom);
      if (!analyse) {
        signalerErreurSync("Fusion impossible : ces catégories ne peuvent pas être fusionnées.");
        return false;
      }
      const { cibleId, cibleNom, sourceIds } = analyse;
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || (etat.userId && etat.userId !== user.id)) {
          signalerErreurSync("Tu dois être connecté pour fusionner des catégories.");
          return false;
        }
        // 0) La cible est bien à moi et vivante, relue en base.
        const { data: cibleEnBase, error: erreurCible } = await supabase
          .from("enveloppes")
          .select("id")
          .eq("id", cibleId)
          .eq("user_id", user.id)
          .is("supprimee_le", null)
          .maybeSingle();
        if (erreurCible || !cibleEnBase) {
          console.error("Fusion refusée : catégorie cible introuvable.", erreurCible);
          signalerErreurSync("Fusion impossible : la catégorie existante est introuvable.");
          return false;
        }
        // 1) Transactions des mois non archivés uniquement.
        const aDeplacer = etat.transactions.filter(
          (t) => sourceIds.includes(t.enveloppeId) && !snapshotArchiveDeDate(t.date),
        );
        const idsADeplacer = aDeplacer.map((t) => t.id);
        if (idsADeplacer.length > 0) {
          const { error } = await supabase
            .from("transactions")
            .update({ enveloppe_id: cibleId })
            .in("id", idsADeplacer)
            .in("enveloppe_id", sourceIds)
            .eq("user_id", user.id);
          if (error) {
            console.error("Supabase update transactions (fusion) a échoué :", error);
            signalerErreurSync(`Impossible de fusionner les catégories : ${error.message}`);
            return false;
          }
          const idsDeplaces = new Set(idsADeplacer);
          setEtat({
            transactions: etat.transactions.map((t) =>
              idsDeplaces.has(t.id) ? { ...t, enveloppeId: cibleId } : t,
            ),
          });
          synchroniserWidgetAjoutRapide(etat.transactions);
          synchroniserWidgetPlanning(etat.evenements, etat.transactions);
        }
        // 2) `depense` du mois en cours : transactions déplacées + événements
        // appliqués ce mois sous l'ancien nom ; la cible reçoit exactement
        // ce que les sources perdent.
        const maintenant = new Date();
        const prefixeMois = `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, "0")}`;
        let resteEvenements = etat.evenements
          .filter(
            (ev) =>
              ev.estFinancier &&
              ev.montantApplique &&
              !ev.estDemo &&
              !!ev.montant &&
              ev.categorieLiee === ancienNom &&
              ev.date.startsWith(prefixeMois),
          )
          .reduce((acc, ev) => acc + (ev.montant ?? 0), 0);
        let transfere = 0;
        const retraitParSource = new Map<string, number>();
        etat.enveloppes.forEach((e) => {
          if (!sourceIds.includes(e.id)) return;
          // Seules les transactions du mois en cours entrent dans
          // `depense` (les mois futurs/non archivés bougent mais n'y
          // comptent pas).
          const sesTransactions = aDeplacer
            .filter((t) => t.enveloppeId === e.id && t.date.startsWith(prefixeMois))
            .reduce((acc, t) => acc + t.montant, 0);
          const retraitVoulu = sesTransactions + resteEvenements;
          const retrait = Math.min(e.depense, retraitVoulu);
          if (retrait <= 0) return;
          // Part "événements" consommée sur cette source (après ses
          // transactions), le reste éventuel sur la source suivante.
          resteEvenements = Math.max(0, resteEvenements - Math.max(0, retrait - sesTransactions));
          transfere += retrait;
          retraitParSource.set(e.id, retrait);
        });
        // 3) Journal dès que les données ont bougé (best-effort).
        journaliserOperationAudit("fusion_categorie_supprimee", {
          ancienNom,
          cibleId,
          cibleNom,
          sourceIds,
          transactionIds: idsADeplacer,
          depenseTransferee: transfere,
        });
        // 4) Renommage vers le nom EXACT de la cible, ATTENDU avant
        // d'écrire `depense` : appliquerEnveloppes réécrit la ligne
        // entière (dont `nom`) sans attendre — lancé avant, il pouvait
        // arriver après le renommage et remettre `ancienNom` en base
        // (course trouvée par security-auditor le 2026-12-06).
        const renommageOk = await renommerParNomInterne(ancienNom, cibleNom);
        // 5) Transfert de `depense`, UNIQUEMENT si le renommage a réussi :
        // appliquerEnveloppes réécrit aussi `nom` — après un renommage
        // partiel (base renommée, état local non), il remettrait
        // `ancienNom` en base. En cas d'échec, la cible est relevée par
        // verifierIntegriteDepensesInterne (P091) et une nouvelle
        // tentative ne transfère rien deux fois.
        if (renommageOk && transfere > 0) {
          appliquerEnveloppes(
            etat.enveloppes.map((e) => {
              const retrait = retraitParSource.get(e.id);
              if (retrait) return { ...e, depense: Math.round((e.depense - retrait) * 100) / 100 };
              if (e.id === cibleId) return { ...e, depense: Math.round((e.depense + transfere) * 100) / 100 };
              return e;
            }),
          );
        }
        return renommageOk;
      } catch (e) {
        console.error("Fusion de catégories a échoué :", e);
        signalerErreurSync("Impossible de fusionner les catégories : problème de connexion.");
        return false;
      }
    },

    supprimerEnveloppe: async (id: string) => {
      const enveloppe = etat.enveloppes.find((e) => e.id === id);
      if (!enveloppe) return;

      // RÈGLE À NE JAMAIS CASSER — AUDIT SÉCURITÉ DONNÉES DU 2026-09-12 :
      // cette fonction manquait de 3 protections déjà présentes sur sa
      // fonction sœur supprimerObjectif (voir juste au-dessus) — filtre
      // user_id explicite côté client, backup AsyncStorage avant
      // suppression, log audit_operations après.
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        console.error(
          "Suppression de catégorie refusée : aucun utilisateur connecté.",
        );
        signalerErreurSync("Tu dois être connecté pour supprimer une catégorie.");
        return;
      }

      sauvegarderEnveloppesSupprimees([enveloppe]);

      // RÈGLE À NE JAMAIS CASSER — SUPPRESSION DOUCE (décision produit du
      // 2026-09-18, P052, AUDIT_V1.md §2.2, migration
      // 20260918090000_enveloppes_soft_delete.sql) : la catégorie n'est
      // PLUS jamais DELETE-ée côté Supabase, seulement marquée via
      // `supprimee_le`. Corrige à la racine l'ancien problème des
      // transactions "orphelines" (enveloppe_id ne pointant plus vers rien)
      // — la ligne enveloppe reste en base, donc ses transactions restent
      // valablement liées pour toujours, leur dépense réelle continue de
      // compter dans tous les totaux qui somment enveloppe.depense (Aperçu,
      // Budget, Stats, score, export...), et l'archivage mensuel continue de
      // la capturer normalement dans le snapshot du mois (elle devient
      // ensuite "vestigiale" comme toute catégorie ponctuelle passée, cf.
      // RÈGLE dans archiverMoisActuelInterneCoeur). Seul
      // utils/budget.ts::estCategorieActiveCeMois la masque désormais de
      // "Tes catégories"/des pickers de création — c'est la SEULE porte de
      // sortie de ce type de catégorie, ne jamais en ajouter une deuxième
      // ailleurs (ex: un filtre `!e.supprimeeLe` réinventé localement)
      // sous peine de divergence.
      //
      // Conséquence directe : plus de conflit possible avec
      // `snapshot_enveloppes.enveloppe_id` (ON DELETE NO ACTION) — une
      // catégorie déjà archivée dans un mois passé peut désormais, elle
      // aussi, être "supprimée" sans erreur (rien n'est plus jamais DELETE-é
      // qui pourrait violer cette contrainte). L'ancien message d'erreur
      // "cette catégorie a été archivée dans un mois passé et ne peut plus
      // être supprimée" (et son code 23503) n'a donc plus lieu d'être.
      const { error } = await supabase
        .from("enveloppes")
        .update({ supprimee_le: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", user.id);
      if (error) {
        console.error("Supabase update supprimee_le (enveloppe) a échoué :", error);
        signalerErreurSync(`Impossible de supprimer la catégorie : ${error.message}`);
        return;
      }
      journaliserOperationAudit("suppression_enveloppe", {
        enveloppeId: id,
        nom: enveloppe.nom,
        type: enveloppe.type,
      });

      const evenementsLies = etat.evenements.filter(
        (e) => e.categorieLiee === enveloppe.nom,
      );

      setEtat({
        // RÈGLE : la catégorie reste dans etat.enveloppes (jamais
        // filtrée/retirée, cf. RÈGLE ci-dessus) — seul son champ
        // `supprimeeLe` change. `etat.transactions` n'est plus touché du
        // tout ici : ses transactions restent normalement liées, aucun état
        // "orphelin" à gérer.
        enveloppes: etat.enveloppes.map((e) =>
          e.id === id ? { ...e, supprimeeLe: new Date().toISOString() } : e,
        ),
        // RÈGLE À NE JAMAIS CASSER — AUDIT V1 (2026-09-07) : sans ce filtre,
        // un modèle de dépense ("Ajout rapide", budget.tsx) rattaché à cette
        // catégorie restait en base indéfiniment après sa suppression —
        // jamais visible (budget.tsx ne montre que les modèles dont
        // enveloppeId correspond à une enveloppe encore existante, donc
        // aucun symptôme utilisateur), mais orphelin en base pour toujours.
        // Contrairement à la catégorie elle-même (suppression douce
        // ci-dessus), un modèle de dépense n'est qu'un raccourci UI, jamais
        // une donnée financière réelle (cf. P001) — pas de raison de le
        // garder pointer vers une catégorie masquée, supprimé pour de bon
        // côté Supabase juste en dessous.
        modelesDepenses: etat.modelesDepenses.filter(
          (m) => m.enveloppeId !== id,
        ),
        evenements: etat.evenements.map((e) =>
          e.categorieLiee === enveloppe.nom
            ? { ...e, categorieLiee: undefined }
            : e,
        ),
      });


      const { error: erreurModeles } = await supabase
        .from("modeles_depenses")
        .delete()
        .eq("enveloppe_id", id)
        .eq("user_id", user.id);
      if (erreurModeles) {
        console.error(
          "Supabase delete modeles_depenses liés a échoué :",
          erreurModeles,
        );
        signalerErreurSync(
          `Impossible de supprimer les raccourcis liés : ${erreurModeles.message}`,
        );
      }

      for (const e of evenementsLies) {
        // RÈGLE À NE JAMAIS CASSER — PAS DE FILTRE user_id ICI : évenements
        // est la SEULE table du projet avec une écriture cross-compte RLS
        // volontaire (evenements_update_espace_partage,
        // 20260905091000_planning_partage_rls.sql) — un événement "commun"
        // dissociable par le partenaire a un user_id qui N'EST PAS le mien.
        // Ajouter .eq("user_id", user.id) exclurait silencieusement ces
        // lignes (0 ligne affectée, aucune erreur renvoyée) alors que
        // l'état local a déjà été mis à jour, recréant exactement le bug
        // "catégorie fantôme" que ce correctif est censé éviter (trouvé en
        // revue le 2026-09-12, jamais corrigé initialement par erreur).
        // RLS seule reste la protection ici, comme avant cet audit.
        const { error: erreurEvenement } = await supabase
          .from("evenements")
          .update({ categorie_liee: null })
          .eq("id", e.id);
        if (erreurEvenement) {
          console.error(
            "Supabase update categorie_liee a échoué :",
            erreurEvenement,
          );
          signalerErreurSync(
            `Impossible de mettre à jour un événement lié : ${erreurEvenement.message}`,
          );
        }
      }
    },

    modifierReportAutoBudget: (reportAuto: boolean) => {
      setEtat({ argentDisponibleReportAuto: reportAuto });
      majReportAutoBudgetSupabase(reportAuto);
    },

    modifierMasquerEvenementsPersonnels: (masquer: boolean) => {
      setEtat({ masquerEvenementsPersonnels: masquer });
      majMasquerEvenementsPersonnelsSupabase(masquer);
    },

    modifierCouleurEspacePartage: (couleur: string) => {
      setEtat({ couleurEspacePartage: couleur });
      majCouleurEspacePartageSupabase(couleur);
    },

    modifierSeuilEpargneConstante: (seuil: number | null) => {
      setEtat({ seuilEpargneConstante: seuil });
      majSeuilEpargneConstanteSupabase(seuil);
    },

    modifierPrenom: (prenom: string) => {
      setEtat({ prenom });
      majPrenomSupabase(prenom);
    },

    modifierNom: (nom: string) => {
      setEtat({ nom });
      majNomSupabase(nom);
    },

    televerserAvatar: async (
      uri: string,
      mimeType: string | undefined,
    ): Promise<boolean> => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return false;

        const extension = mimeType?.split("/")[1] ?? "jpg";
        const chemin = `${user.id}/avatar.${extension}`;
        const arrayBuffer = await fetch(uri).then((res) => res.arrayBuffer());

        const { error: erreurUpload } = await supabase.storage
          .from("avatars")
          .upload(chemin, arrayBuffer, {
            contentType: mimeType ?? "image/jpeg",
            upsert: true,
          });

        if (erreurUpload) {
          console.error("Supabase upload avatar a échoué :", erreurUpload);
          signalerErreurSync(
            `Impossible d'envoyer la photo : ${erreurUpload.message}`,
          );
          return false;
        }

        const {
          data: { publicUrl },
        } = supabase.storage.from("avatars").getPublicUrl(chemin);
        const avatarUrl = `${publicUrl}?t=${Date.now()}`;

        const { error: erreurProfil } = await supabase
          .from("profils")
          .update({ avatar_url: avatarUrl })
          .eq("user_id", user.id);

        if (erreurProfil) {
          console.error(
            "Supabase update avatar_url a échoué :",
            erreurProfil,
          );
          signalerErreurSync(
            `Impossible de sauvegarder la photo : ${erreurProfil.message}`,
          );
          return false;
        }

        setEtat({ avatarUrl });
        return true;
      } catch (e) {
        console.error("Téléversement de l'avatar a échoué :", e);
        signalerErreurSync(
          "Impossible d'envoyer la photo : problème de connexion.",
        );
        return false;
      }
    },

    modifierNotificationsActives: (actif: boolean) => {
      setEtat({ notificationsActives: actif });
      majNotificationsActivesSupabase(actif);
      if (!actif) {
        annulerToutesNotifications();
      }
    },

    modifierAlertesBudget: (actif: boolean) => {
      setEtat({ alertesBudget: actif });
      majAlertesBudgetSupabase(actif);
    },

    // RÈGLE : ferme le bandeau — n'a PAS besoin de re-marquer l'alerte
    // comme "vue" dans AsyncStorage, c'est déjà fait par
    // determinerAlerteBudget au moment où elle a été sélectionnée pour
    // affichage (cf. app/alertesBudget.ts), pas au moment de la fermeture.
    fermerAlerteBudget: () => {
      setEtat({ alerteBudgetActuelle: null });
    },

    archiverMoisActuel: (mois: number, annee: number) => {
      archiverMoisActuelInterne(mois, annee);
    },

    // RÈGLE À NE JAMAIS CASSER : retourne la Promise (contrairement aux
    // autres verifier* ci-dessous, fire-and-forget) — app/(tabs)/_layout.tsx
    // l'attend explicitement AVANT de lancer les autres vérifications
    // périodiques, pour qu'elles s'exécutent sur l'état déjà rattrapé
    // (enveloppes remises à zéro/snapshot créé), jamais sur un état d'un
    // mois précédent encore présent le temps que l'archivage se termine.
    verifierArchivageMois: (): Promise<void> => {
      return verifierArchivageMoisInterne();
    },

    // RÈGLE À NE JAMAIS CASSER — RATTRAPAGE FORCÉ AVANT AFFICHAGE (demande
    // explicite du 2026-10-02, point 1) : appelée par app/(tabs)/_layout.tsx
    // AVANT marquerChargementInitialTermine(), contrairement à
    // verifierArchivageMois() ci-dessus (volontairement fire-and-forget
    // derrière ce flag, cf. RÈGLE sur EtatStore.chargementInitialTermine —
    // pour ne jamais faire paraître l'app figée au lancement dans le cas
    // normal). Ne force l'attente ET ne journalise dans audit_operations
    // QUE si moisDeRetardArchivage() > 1 (au moins un mois entier jamais
    // archivé) — en dessous, no-op immédiat, le rattrapage normal (1 mois,
    // l'état courant) continue de se faire en tâche de fond comme avant,
    // sans changement de comportement perceptible.
    verifierArchivageMoisAuLancement: async (): Promise<void> => {
      const retard = moisDeRetardArchivage();
      if (retard <= 1) return;
      console.warn(
        `[archivage] Retard de ${retard} mois détecté au lancement — archivage forcé avant affichage.`,
      );
      journaliserOperationAudit("archivage_rattrapage_force_lancement", {
        moisEnRetard: retard,
        dernierMoisArchive: etat.dernierMoisArchive,
      });
      await verifierArchivageMoisInterne();
    },

    // RÈGLE : point 3 de la RÈGLE "Sécurité maximale" — retourne aussi sa
    // Promise pour permettre à app/(tabs)/_layout.tsx de l'attendre APRÈS
    // verifierArchivageMois() (jamais avant : la vérification doit porter
    // sur le mois déjà rattrapé, pas sur un mois précédent encore présent).
    verifierIntegriteDonnees: (): Promise<void> => {
      return verifierIntegriteDepensesInterne();
    },

    verifierEvenementsFinanciers: () => {
      verifierEvenementsFinanciersInterne();
    },

    verifierEcheancesFixes: () => {
      verifierEcheancesFixesInterne();
    },

    verifierMotifsRecurrents: () => {
      verifierMotifsRecurrentsInterne();
    },

    accepterSuggestionRecurrence: () => {
      const suggestion = etat.suggestionRecurrence;
      if (!suggestion) return;
      const nouvellesEnveloppes = etat.enveloppes.map((env) =>
        env.id === suggestion.enveloppeId
          ? { ...env, recurrente: true, budget: suggestion.montantMoyen }
          : env,
      );
      appliquerEnveloppes(nouvellesEnveloppes);
      setEtat({ suggestionRecurrence: null });
    },

    ignorerSuggestionRecurrence: () => {
      const suggestion = etat.suggestionRecurrence;
      if (!suggestion) return;
      majSuggestionIgnoreeSupabase(suggestion.enveloppeId, true);
      setEtat({
        suggestionsIgnorees: [
          ...etat.suggestionsIgnorees,
          suggestion.enveloppeId,
        ],
        suggestionRecurrence: null,
      });
    },

    ajouterEvenement: async (
      champs: Omit<Evenement, "id">,
    ): Promise<Evenement | null> => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          console.error(
            "Création d'événement refusée : aucun utilisateur connecté (supabase.auth.getUser() a renvoyé null).",
          );
          signalerErreurSync("Tu dois être connecté pour créer un événement.");
          return null;
        }

        const { data, error } = await supabase
          .from("evenements")
          .insert({ ...evenementVersColonnes(champs), user_id: user.id })
          .select()
          .single();

        if (error || !data) {
          console.error("Supabase insert evenement a échoué :", error);
          signalerErreurSync(
            error
              ? `Impossible de créer l'événement : ${error.message}`
              : "Impossible de créer l'événement : réponse vide de Supabase.",
          );
          return null;
        }

        const nouvel = evenementDepuisLigne(data);
        setEtat({ evenements: [...etat.evenements, nouvel] });
        synchroniserWidgetPlanning(etat.evenements, etat.transactions);

        // RÈGLE À NE JAMAIS CASSER — NOTIFICATION PUSH SUR ÉVÉNEMENT COMMUN
        // (demande du 2026-09-13) : jamais attendue (pas de `await`) — un
        // échec réseau/permission/token manquant ne doit jamais ralentir ni
        // faire échouer la création de l'événement elle-même, entièrement
        // best-effort et silencieux (cf. RÈGLE détaillée dans
        // app/notifications.ts::envoyerNotificationEvenementCommun).
        // "commun" par défaut si visibilite absente — même convention que
        // le défaut serveur documenté sur Evenement.visibilite ci-dessus.
        if ((nouvel.visibilite ?? "commun") === "commun") {
          envoyerNotificationEvenementCommun(nouvel, etat.prenom, user.id).catch(
            () => {},
          );
        }

        if (
          nouvel.estFinancier &&
          nouvel.montant &&
          nouvel.categorieLiee &&
          nouvel.categorieLiee !== "Aucune"
        ) {
          verifierEvenementsFinanciersInterne();
        }
        if (nouvel.estFinancier && nouvel.montant && nouvel.montant > 0 && nouvel.categorieLiee) {
          ajusterForecastEvenementsFinanciers(nouvel.categorieLiee);
        }

        return nouvel;
      } catch (e) {
        console.error("Création d'événement a échoué :", e);
        signalerErreurSync(
          "Impossible de créer l'événement : problème de connexion.",
        );
        return null;
      }
    },

    supprimerEvenement: (id: string) => {
      const ev = etat.evenements.find((e) => e.id === id);
      setEtat({ evenements: etat.evenements.filter((e) => e.id !== id) });
      synchroniserWidgetPlanning(etat.evenements, etat.transactions);

      if (
        ev?.estFinancier &&
        ev.montantApplique &&
        ev.montant &&
        ev.categorieLiee &&
        ev.categorieLiee !== "Aucune"
      ) {
        const enveloppesMaj = etat.enveloppes.map((e) =>
          estTitulaireDuNom(e, ev.categorieLiee!)
            ? { ...e, depense: Math.max(0, e.depense - ev.montant!) }
            : e,
        );
        appliquerEnveloppes(enveloppesMaj);
      }

      // RÈGLE : recalcule le forecast de la catégorie après suppression —
      // cf. RÈGLE détaillée sur ajusterForecastEvenementsFinanciers. Comme
      // le forecast ne baisse jamais via ce mécanisme, cet appel ne fait
      // concrètement rien tant que le budget actuel couvre déjà les
      // événements financiers restants de cette catégorie ce mois-ci.
      if (ev?.estFinancier && ev.montant && ev.montant > 0 && ev.categorieLiee) {
        ajusterForecastEvenementsFinanciers(ev.categorieLiee);
      }

      // RÈGLE À NE JAMAIS CASSER — PAS DE FILTRE user_id SUR CE DELETE :
      // evenements est la SEULE table du projet avec une écriture
      // cross-compte RLS volontaire (evenements_delete_espace_partage,
      // 20260905091000_planning_partage_rls.sql) — un événement "commun"
      // supprimable par le partenaire a un user_id qui n'est pas le mien.
      // Un .eq("user_id", ...) exclurait silencieusement ces lignes (0
      // ligne affectée, aucune erreur renvoyée) alors que l'état local a
      // déjà retiré l'événement, recréant le bug "événement fantôme qui
      // réapparaît après suppression" (trouvé en revue le 2026-09-12,
      // jamais corrigé initialement par erreur — cf. RÈGLE identique sur
      // supprimerEnveloppe/dissociation categorie_liee). RLS seule reste
      // la protection ici, comme avant cet audit — log audit_operations
      // ajouté (aucun rapport avec cette RÈGLE).
      supabase
        .from("evenements")
        .delete()
        .eq("id", id)
        .then(({ error }) => {
          if (error) {
            console.error("Supabase delete evenement a échoué :", error);
            signalerErreurSync(
              `Impossible de supprimer l'événement : ${error.message}`,
            );
            return;
          }
          journaliserOperationAudit("suppression_evenement", {
            evenementId: id,
            nom: ev?.nom,
          });
        });
    },

    modifierEvenement: (id: string, champs: Partial<Omit<Evenement, "id">>) => {
      const ancien = etat.evenements.find((e) => e.id === id);

      setEtat({
        evenements: etat.evenements.map((e) =>
          e.id === id ? { ...e, ...champs } : e,
        ),
      });
      synchroniserWidgetPlanning(etat.evenements, etat.transactions);

      // RÈGLE À NE JAMAIS CASSER — NOTIFICATION PUSH SUR BASCULE VERS
      // "COMMUN" (bug P030, corrigé le 2026-09-17) : ajouterEvenement
      // notifie déjà le partenaire à la création d'un événement commun
      // (cf. RÈGLE plus haut) — ici, le même geste pour la bascule
      // personnel -> commun via édition, jusqu'ici totalement silencieuse
      // (le partenaire ne le découvrait qu'en rouvrant Planning, où la
      // bannière in-app fonctionne déjà correctement — seule la
      // notification push manquait). Jamais attendue (pas de `await`),
      // best-effort et silencieuse en cas d'échec, comme à la création.
      if (
        "visibilite" in champs &&
        champs.visibilite === "commun" &&
        ancien?.visibilite !== "commun" &&
        etat.userId
      ) {
        const nouveau = etat.evenements.find((e) => e.id === id);
        if (nouveau) {
          envoyerNotificationEvenementCommun(
            nouveau,
            etat.prenom,
            etat.userId,
          ).catch(() => {});
        }
      }

      const colonnes: Record<string, unknown> = {};
      if ("nom" in champs) colonnes.nom = champs.nom;
      if ("date" in champs) colonnes.date = champs.date;
      if ("dateFin" in champs) colonnes.date_fin = champs.dateFin ?? null;
      if ("heure" in champs)
        colonnes.heure = champs.heure
          ? heureVersColonneSupabase(champs.heure)
          : champs.heure;
      if ("duree" in champs) colonnes.duree = champs.duree;
      if ("couleur" in champs) colonnes.couleur = champs.couleur;
      if ("estFinancier" in champs) colonnes.est_financier = champs.estFinancier;
      if ("montant" in champs) colonnes.montant = champs.montant ?? null;
      if ("categorieLiee" in champs)
        colonnes.categorie_liee = champs.categorieLiee ?? null;
      if ("recurrent" in champs) colonnes.recurrent = champs.recurrent ?? null;
      if ("frequence" in champs) colonnes.frequence = champs.frequence ?? null;
      if ("touteLaJournee" in champs)
        colonnes.toute_la_journee = champs.touteLaJournee ?? null;
      if ("notifierActif" in champs)
        colonnes.notifier_actif = champs.notifierActif ?? null;
      if ("visibilite" in champs)
        colonnes.visibilite = champs.visibilite ?? "commun";

      const champsFinanciers =
        "estFinancier" in champs ||
        "montant" in champs ||
        "categorieLiee" in champs ||
        "date" in champs;

      // P093 : un événement de démo dont l'utilisateur change le montant ou
      // la catégorie devient le sien — compté normalement ensuite.
      if (ancien?.estDemo && ("montant" in champs || "categorieLiee" in champs)) {
        colonnes.est_demo = false;
        setEtat({
          evenements: etat.evenements.map((e) =>
            e.id === id ? { ...e, estDemo: false } : e,
          ),
        });
      }

      if (ancien?.montantApplique && champsFinanciers) {
        if (
          ancien.estFinancier &&
          ancien.montant &&
          ancien.categorieLiee &&
          ancien.categorieLiee !== "Aucune"
        ) {
          const enveloppesMaj = etat.enveloppes.map((env) =>
            estTitulaireDuNom(env, ancien.categorieLiee!)
              ? { ...env, depense: Math.max(0, env.depense - ancien.montant!) }
              : env,
          );
          appliquerEnveloppes(enveloppesMaj);
        }
        colonnes.montant_applique = null;
        setEtat({
          evenements: etat.evenements.map((e) =>
            e.id === id ? { ...e, montantApplique: undefined } : e,
          ),
        });
      }

      majEvenementSupabase(id, colonnes);

      if (champsFinanciers) {
        verifierEvenementsFinanciersInterne();

        // RÈGLE : recalcule le forecast pour l'ANCIENNE catégorie (si elle a
        // changé ou si l'événement n'est plus financier) ET la NOUVELLE —
        // etat.evenements reflète déjà les nouveaux champs à ce stade (cf.
        // setEtat plus haut), donc le calcul pour l'ancienne catégorie exclut
        // déjà la contribution de cet événement. Ne baisse jamais le
        // forecast (cf. RÈGLE sur ajusterForecastEvenementsFinanciers) :
        // recalculer pour l'ancienne catégorie ne fait rien de concret si
        // son budget couvrait déjà largement ses événements restants.
        const nouveau = etat.evenements.find((e) => e.id === id);
        const categoriesAVerifier = new Set<string>();
        if (
          ancien?.estFinancier &&
          ancien.montant &&
          ancien.montant > 0 &&
          ancien.categorieLiee &&
          ancien.categorieLiee !== "Aucune"
        ) {
          categoriesAVerifier.add(ancien.categorieLiee);
        }
        if (
          nouveau?.estFinancier &&
          nouveau.montant &&
          nouveau.montant > 0 &&
          nouveau.categorieLiee &&
          nouveau.categorieLiee !== "Aucune"
        ) {
          categoriesAVerifier.add(nouveau.categorieLiee);
        }
        categoriesAVerifier.forEach((nom) => ajusterForecastEvenementsFinanciers(nom));
      }
    },

    ajouterTransaction: async (
      nom: string,
      montant: number,
      enveloppeId: string,
      date: string,
      attribueA?: "personnel" | "commun",
    ): Promise<Transaction | null> => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          console.error(
            "Création de dépense refusée : aucun utilisateur connecté (supabase.auth.getUser() a renvoyé null).",
          );
          signalerErreurSync("Tu dois être connecté pour ajouter une dépense.");
          return null;
        }

        // RÈGLE À NE JAMAIS CASSER (P082) : une dépense n'est jamais
        // rattachée à une Entrée d'argent — son montant s'ajouterait au
        // revenu "reçu" (`depense` d'une Entrée). Les sélecteurs ne
        // proposent déjà que des Variable ; garde ultime pour tout autre
        // chemin (modèle d'ajout rapide dont la catégorie a changé de type…).
        if (etat.enveloppes.find((e) => e.id === enveloppeId)?.type === "Entrée") {
          signalerErreurSync(
            "Une dépense ne peut pas être ajoutée à une entrée d'argent : choisis une catégorie de dépense.",
          );
          return null;
        }

        const refusArchive = verifierDepenseArchivable(date, enveloppeId);
        if (refusArchive) {
          signalerErreurSync(refusArchive);
          return null;
        }

        const champs: Omit<Transaction, "id"> = {
          nom,
          montant,
          enveloppeId,
          date,
          attribueA,
        };

        const { data, error } = await supabase
          .from("transactions")
          .insert({ ...transactionVersColonnes(champs), user_id: user.id })
          .select()
          .single();

        if (error || !data) {
          console.error("Supabase insert transaction a échoué :", error);
          signalerErreurSync(
            error
              ? `Impossible d'ajouter la dépense : ${error.message}`
              : "Impossible d'ajouter la dépense : réponse vide de Supabase.",
          );
          return null;
        }

        const nouvelle = transactionDepuisLigne(data);
        // P087 : effet sur `depense` vivant seulement hors mois archivé.
        const delta = deltaVivant(date, montant);
        const enveloppesMaj = etat.enveloppes.map((e) =>
          e.id === enveloppeId ? { ...e, depense: e.depense + delta } : e,
        );
        const transactionsMaj = [...etat.transactions, nouvelle];
        setEtat({ transactions: transactionsMaj });
        if (delta !== 0) appliquerEnveloppes(enveloppesMaj);
        await ajusterSnapshotArchiveInterne(date, enveloppeId, montant);
        synchroniserWidgetAjoutRapide(transactionsMaj);
        synchroniserWidgetPlanning(etat.evenements, transactionsMaj);
        verifierAlerteBudget(enveloppesMaj);
        return nouvelle;
      } catch (e) {
        console.error("Ajout de dépense a échoué :", e);
        signalerErreurSync(
          "Impossible d'ajouter la dépense : problème de connexion.",
        );
        return null;
      }
    },

    modifierTransaction: async (
      id: string,
      nom: string,
      montant: number,
      enveloppeId: string,
      date: string,
      attribueA?: "personnel" | "commun",
    ): Promise<boolean> => {
      const tx = etat.transactions.find((t) => t.id === id);
      if (!tx) return false;
      // Cf. RÈGLE P082 dans ajouterTransaction.
      if (etat.enveloppes.find((e) => e.id === enveloppeId)?.type === "Entrée") {
        signalerErreurSync(
          "Une dépense ne peut pas être rattachée à une entrée d'argent : choisis une catégorie de dépense.",
        );
        return false;
      }

      const refusArchive = verifierDepenseArchivable(date, enveloppeId);
      if (refusArchive) {
        signalerErreurSync(refusArchive);
        return false;
      }
      // RÈGLE CLAUDE.md n°1 (ajoutée P087) : UPDATE toujours doublé d'un
      // filtre user_id explicite, jamais RLS seule.
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        signalerErreurSync("Tu dois être connecté pour modifier une dépense.");
        return false;
      }

      const transactionsMaj = etat.transactions.map((t) =>
        t.id === id
          ? { ...t, nom, montant, enveloppeId, date, attribueA: attribueA ?? t.attribueA }
          : t,
      );
      // Répercute le montant sur `depense` des enveloppes concernées : retire
      // l'ancien montant de l'ancienne (catégorie, mois), ajoute le nouveau à
      // la nouvelle. P087 : chaque côté ne touche `depense` vivant que si son
      // mois n'est pas archivé (sinon : snapshot, après succès Supabase).
      const retrait = deltaVivant(tx.date, tx.montant);
      const ajout = deltaVivant(date, montant);
      const enveloppesMaj = etat.enveloppes.map((e) => {
        let depense = e.depense;
        if (e.id === tx.enveloppeId) depense -= retrait;
        if (e.id === enveloppeId) depense += ajout;
        return depense === e.depense ? e : { ...e, depense: Math.max(0, depense) };
      });

      setEtat({ transactions: transactionsMaj });
      appliquerEnveloppes(enveloppesMaj);
      synchroniserWidgetAjoutRapide(transactionsMaj);
      synchroniserWidgetPlanning(etat.evenements, transactionsMaj);
      verifierAlerteBudget(enveloppesMaj);

      const { error } = await supabase
        .from("transactions")
        .update(
          transactionVersColonnes({
            nom,
            montant,
            enveloppeId,
            date,
            attribueA: attribueA ?? tx.attribueA,
          }),
        )
        .eq("id", id)
        .eq("user_id", user.id);

      if (error) {
        console.error("Supabase update transaction a échoué :", error);
        signalerErreurSync(`Impossible de modifier la dépense : ${error.message}`);
        return false;
      }
      if (tx.enveloppeId === enveloppeId && tx.date.slice(0, 7) === date.slice(0, 7)) {
        return ajusterSnapshotArchiveInterne(date, enveloppeId, montant - tx.montant);
      }
      const okRetrait = await ajusterSnapshotArchiveInterne(tx.date, tx.enveloppeId, -tx.montant);
      const okAjout = await ajusterSnapshotArchiveInterne(date, enveloppeId, montant);
      return okRetrait && okAjout;
    },

    // P089 : cf. RÈGLE sur proposerMajReportApresCorrection. Action
    // explicite de l'utilisateur (règle n°3 sur `depense`, CLAUDE.md).
    accepterPropositionReport: () => {
      const p = etat.propositionReport;
      setEtat({ propositionReport: null });
      if (!p) return;
      const report = etat.enveloppes.find((e) => e.id === p.enveloppeId);
      if (!report) return;
      appliquerEnveloppes(
        etat.enveloppes.map((e) =>
          e.id === p.enveloppeId
            ? { ...e, depense: p.nouveau, budget: p.nouveau, payee: true }
            : e,
        ),
      );
      journaliserOperationAudit("maj_report_mois_precedent", {
        enveloppeId: p.enveloppeId,
        avant: p.ancien,
        apres: p.nouveau,
      });
    },
    refuserPropositionReport: () => {
      setEtat({ propositionReport: null });
    },

    supprimerTransaction: (id: string) => {
      const tx = etat.transactions.find((t) => t.id === id);
      if (!tx) return;
      // P087 : `depense` vivant seulement hors mois archivé.
      const retrait = deltaVivant(tx.date, tx.montant);
      const enveloppesMaj = etat.enveloppes.map((e) =>
        e.id === tx.enveloppeId
          ? { ...e, depense: Math.max(0, e.depense - retrait) }
          : e,
      );
      const transactionsMaj = etat.transactions.filter((t) => t.id !== id);
      setEtat({ transactions: transactionsMaj });
      if (retrait !== 0) appliquerEnveloppes(enveloppesMaj);
      synchroniserWidgetAjoutRapide(transactionsMaj);
      synchroniserWidgetPlanning(etat.evenements, transactionsMaj);
      // RÈGLE : cf. RÈGLE identique sur supprimerEvenement (audit sécurité
      // données du 2026-09-12) — filtre user_id + log audit_operations.
      supabase.auth.getUser().then(({ data: { user } }) => {
        if (!user) {
          console.error(
            "Suppression de dépense refusée : aucun utilisateur connecté.",
          );
          return;
        }
        supabase
          .from("transactions")
          .delete()
          .eq("id", id)
          .eq("user_id", user.id)
          .then(({ error }) => {
            if (error) {
              console.error("Supabase delete transaction a échoué :", error);
              signalerErreurSync(
                `Impossible de supprimer la dépense : ${error.message}`,
              );
              return;
            }
            journaliserOperationAudit("suppression_transaction", {
              transactionId: id,
              montant: tx.montant,
              enveloppeId: tx.enveloppeId,
            });
            ajusterSnapshotArchiveInterne(tx.date, tx.enveloppeId, -tx.montant);
          });
      });
    },

    ajouterModeleDepense: async (
      nom: string,
      montant: number | null,
      enveloppeId: string,
    ): Promise<ModeleDepense | null> => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          signalerErreurSync("Tu dois être connecté pour créer un raccourci.");
          return null;
        }

        const champs: Omit<ModeleDepense, "id"> = { nom, montant, enveloppeId };

        const { data, error } = await supabase
          .from("modeles_depenses")
          .insert({ ...modeleDepenseVersColonnes(champs), user_id: user.id })
          .select()
          .single();

        if (error || !data) {
          console.error("Supabase insert modele_depense a échoué :", error);
          signalerErreurSync(
            error
              ? `Impossible de créer le raccourci : ${error.message}`
              : "Impossible de créer le raccourci : réponse vide de Supabase.",
          );
          return null;
        }

        const nouveau = modeleDepenseDepuisLigne(data);
        setEtat({ modelesDepenses: [...etat.modelesDepenses, nouveau] });
        return nouveau;
      } catch (e) {
        console.error("Création de raccourci a échoué :", e);
        signalerErreurSync(
          "Impossible de créer le raccourci : problème de connexion.",
        );
        return null;
      }
    },

    // RÈGLE : filtre user_id ajouté lors de l'audit sécurité données du
    // 2026-09-12 (défense en profondeur, cohérent avec les autres
    // suppressions de ce fichier) — pas de log audit_operations ici,
    // délibérément : un modèle de dépense est un simple raccourci "Ajout
    // rapide" (budget.tsx), jamais une donnée financière réelle, cf. P001
    // (AUDIT_V1.md) sur son orphelinage sans impact utilisateur.
    supprimerModeleDepense: (id: string) => {
      setEtat({
        modelesDepenses: etat.modelesDepenses.filter((m) => m.id !== id),
      });
      supabase.auth.getUser().then(({ data: { user } }) => {
        if (!user) return;
        supabase
          .from("modeles_depenses")
          .delete()
          .eq("id", id)
          .eq("user_id", user.id)
          .then(({ error }) => {
            if (error) {
              console.error("Supabase delete modele_depense a échoué :", error);
              signalerErreurSync(
                `Impossible de supprimer le raccourci : ${error.message}`,
              );
            }
          });
      });
    },
  };
}

// RÈGLE À NE JAMAIS CASSER — EXPORT RÉSERVÉ AUX TESTS UNITAIRES (demande
// explicite du 2026-10-02, point 3 ; consommé uniquement par
// __tests__/archivageMensuel.test.ts) : JAMAIS importé par du code
// applicatif. `etat` reste privé à ce module partout ailleurs (cf. RÈGLE en
// tête de fichier sur reinitialiserEtatUtilisateur et la fuite de données
// entre comptes) — ce bloc expose le strict minimum pour piloter
// l'archivage mensuel directement dans un test (useObjectifs() est un hook
// React, inappelable hors d'un composant monté) et en vérifier le résultat,
// sans affaiblir cette encapsulation pour le reste de l'app.
export const __testArchivage = {
  definirEtatPourTest: (partiel: Partial<EtatStore>): void => {
    etat = { ...etat, ...partiel };
  },
  obtenirEtatPourTest: (): EtatStore => etat,
  archiverMoisActuelInterneCoeur,
  memeJourMoisSuivantISO,
  verifierIntegriteDepensesInterne,
};
