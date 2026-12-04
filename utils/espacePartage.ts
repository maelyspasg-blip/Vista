import { supabase } from "../supabaseClient";
import type { Enveloppe, Evenement } from "../app/store";
import {
  dateRepresentativeEntree,
  estCategorieActiveCeMois,
  estSupprimeeCeMois,
  type PartEntree,
} from "./budget";

// RÈGLE À NE JAMAIS CASSER — RESTE DERRIÈRE ESPACE_PARTAGE_ACTIF : ce
// fichier est maintenant appelé depuis app/profil.tsx (modale "Espace
// partagé"), mais UNIQUEMENT depuis du JSX déjà gardé par
// `{ESPACE_PARTAGE_ACTIF && (...)}` (cf. utils/premium.ts) — tant que ce
// flag reste `false`, ce code ne s'exécute jamais dans la bêta TestFlight.
// Ne jamais appeler une fonction de ce fichier depuis un site qui n'est pas
// lui-même derrière cette même garde.
//
// RÈGLE : contrairement à la convention "aucune écriture Supabase" de
// utils/evenements.ts ou utils/premium.ts, ce fichier PEUT écrire dans
// Supabase — l'espace partagé porte sur des tables entièrement nouvelles
// (espaces_partages, membres_espace) qui n'appartiennent à aucun domaine
// déjà géré par app/store.ts, donc pas de risque de dupliquer une logique
// d'écriture existante. Mêmes garde-fous que le reste de l'app cependant :
// jamais de throw qui remonte à l'UI, toujours un retour sûr (null/tableau
// vide) en cas d'erreur, cf. RÈGLE générale du projet (CLAUDE.md).

export type EspacePartage = {
  id: string;
  code: string;
  createdAt: string;
  expireAt: string;
  // Prénom du créateur de l'espace, dénormalisé sur la ligne
  // espaces_partages à la création — cf. RÈGLE sur creerEspacePartage plus
  // bas pour pourquoi (RLS empêche de lire le profil d'un autre
  // utilisateur avant d'être soi-même membre de son espace).
  creeParPrenom: string | null;
};

// RÈGLE : raisons d'échec structurées, jamais un message texte brut ni une
// erreur Supabase — c'est à l'appelant (UI) de choisir le message humain
// affiché pour chaque raison (cf. app/profil.tsx), jamais ce module qui ne
// doit rien savoir de la présentation.
export type RaisonEchecRejoindre =
  | "code_invalide"
  | "code_expire"
  | "deja_membre"
  // P074 (2026-10-11) : un espace compte 2 membres au maximum.
  | "espace_complet"
  // P074 (suite) : déjà dans un AUTRE espace actif — un seul à la fois.
  | "deja_dans_un_espace"
  | "erreur_reseau";

export type ResultatRejoindreEspace =
  | { succes: true; espace: EspacePartage }
  | { succes: false; raison: RaisonEchecRejoindre };

export type MembreEspace = {
  id: string;
  espaceId: string;
  userId: string;
  role: string;
  createdAt: string;
  // Dénormalisé sur la ligne au moment où CE membre a rejoint/créé
  // l'espace (cf. RÈGLE dans creerEspacePartage/rejoindreEspacePartage) —
  // jamais lu depuis `profils` directement, RLS l'interdirait pour
  // n'importe qui d'autre que soi-même.
  prenom: string | null;
};

// RÈGLE À NE JAMAIS CASSER — prenomPartenaire, JAMAIS espace.creeParPrenom
// POUR AFFICHER "AVEC QUI" : creeParPrenom est le prénom du CRÉATEUR de
// l'espace, qui est SOI-MÊME quand on l'a créé (bug corrigé : "Tu es dans
// l'espace partagé de Louis" alors que Louis est l'utilisateur connecté).
// prenomPartenaire est calculé ici en identifiant, parmi `membres`, celui
// dont le userId N'EST PAS auth.uid() — c'est la SEULE source correcte du
// prénom "de l'autre" côté client, quel que soit qui a créé l'espace.
// `espace.creeParPrenom` reste utile UNIQUEMENT dans le flux de création
// (creerEspacePartage) et le flux de jointure (rejoindreEspacePartage), où
// il désigne bien "l'autre" par construction (on ne peut pas rejoindre son
// propre espace).
//
// RÈGLE À NE JAMAIS CASSER — "ACTIF" EXIGE 2 MEMBRES, JAMAIS 1 : un espace
// tout juste créé n'a que son créateur comme membre — le considérer
// "actif" à ce stade affichait la carte verte "Tu es dans l'espace partagé
// de [Prénom]" alors que personne n'avait encore rejoint (bug corrigé).
// `getMembreEspace()` distingue donc explicitement 3 états, jamais un
// simple booléen/objet-ou-null : `null` (aucun espace du tout),
// `{statut: "en_attente"}` (créé, un seul membre — le créateur, en attente
// que quelqu'un rejoigne avec le code), `{statut: "actif"}` (2 membres —
// prenomPartenaire est alors garanti non-null en pratique, mais typé
// nullable par cohérence défensive avec le reste du fichier).
// RÈGLE À NE JAMAIS CASSER — modeBalance/ratioPersonnalise SONT DES
// RÉGLAGES DU COUPLE (posés sur espaces_partages), JAMAIS PAR COMPTE : les
// deux membres lisent toujours la même valeur, cf. RÈGLE détaillée dans la
// migration 20260905100000_stats_couple_schema.sql. Modifiables uniquement
// via modifierModeBalanceEspace (RPC security definer) plus bas — jamais
// un update direct, la policy UPDATE de espaces_partages reste restreinte
// au propriétaire de l'espace.
export type ModeBalance = "50_50" | "revenus" | "personnalise";

export type EtatEspacePartage =
  | { statut: "en_attente"; code: string; expireAt: string }
  | {
      statut: "actif";
      espaceId: string;
      membres: MembreEspace[];
      prenomPartenaire: string | null;
      modeBalance: ModeBalance;
      ratioPersonnalise: number;
      // P088 : part du membre invité (absolue), remplie par le trigger
      // trg_maj_ratio_part_invite — null tant que personne n'a réglé le
      // ratio depuis la migration 20261110120000 (ou si elle n'est pas
      // encore exécutée).
      ratioPartInvite: number | null;
    }
  // RÈGLE À NE JAMAIS CASSER — "ERREUR" DISTINCT DE `null` (revue
  // code-reviewer du 2026-09-18, ferme un bug trouvé lors de l'implémentation
  // de la détection de dissolution d'espace) : avant ce statut, TOUTE erreur
  // Supabase (réseau transitoire compris) dans getMembreEspace() retournait
  // `null`, indiscernable d'un compte qui n'a réellement jamais eu d'espace.
  // rafraichirEspace() (EspacePartageContext.tsx) s'appuyait sur ce `null`
  // pour détecter une dissolution — un simple hoquet réseau pendant qu'un
  // espace est bien actif aurait donc pu déclencher à tort "L'espace
  // partagé a été dissous" + bascule forcée en vue personnelle. `"erreur"`
  // permet aux appelants de distinguer "confirmé : pas d'espace" (`null`)
  // de "statut inconnu, réessayer plus tard" (`{statut:"erreur"}`) — ce
  // dernier ne doit JAMAIS être traité comme une dissolution confirmée.
  | { statut: "erreur" };

// RÈGLE : types volontairement DISTINCTS des Enveloppe/Transaction de
// app/store.ts — ce sont des données EN LECTURE SEULE d'un AUTRE
// utilisateur (jamais de champs d'édition, jamais fusionnées dans
// etat.enveloppes/etat.transactions), et les fonctions de mapping de
// store.ts (enveloppeDepuisLigne etc.) ne sont pas exportées. Champs
// strictement limités à ce que l'UI "vue partagée" affiche (cf. étape 3 du
// mode espace partagé, app/(tabs)/index.tsx).
//
// RÈGLE À NE JAMAIS CASSER — CHAMPS AU-DELÀ DE L'AFFICHAGE, NÉCESSAIRES AU
// CALCUL : recurrente/type/payee/repeteChaqueMois/moisComptage sont repris
// ici (en plus de id/nom/depense/budget/couleur) uniquement parce que
// utils/budget.ts::calculerResteEstimeCourant / entreesBudgetDuMois (SEULE
// source du "reste estimé", cf. RÈGLE dans app/(tabs)/index.tsx) en ont
// besoin pour filtrer correctement les catégories actives du mois et
// distinguer entrées reçues/attendues. Ce type reste structurellement
// compatible avec `Enveloppe` (app/store.ts) exprès, pour pouvoir passer un
// EnveloppePartenaire[] directement à ces fonctions sans dupliquer la
// formule côté partenaire — jamais recalculer resteEstime localement pour
// le partenaire, cf. étape 4 du mode espace partagé.
export type EnveloppePartenaire = {
  id: string;
  nom: string;
  depense: number;
  budget: number;
  couleur: string;
  type: "Fixe" | "Variable" | "Entrée";
  recurrente: boolean;
  dateFixe?: string;
  payee?: boolean;
  repeteChaqueMois?: boolean;
  moisComptage?: string;
  // Le partenaire a-t-il lui-même marqué CETTE catégorie "Commun" ? Affiché
  // en lecture seule (jamais modifiable depuis mon compte, RLS UPDATE reste
  // strictement "own") — sert uniquement à choisir le bon badge pour une
  // catégorie du partenaire non fusionnée avec une des miennes.
  partage?: boolean;
  // RÈGLE À NE JAMAIS CASSER — CATÉGORIE FANTÔME CROSS-COMPTE (bug trouvé
  // par security-auditor, P052, 2026-09-18) : sans ce champ,
  // estCategorieActiveCeMois(e, ...) (qui vérifie e.supprimeeLe) ne
  // filtrait JAMAIS une catégorie du partenaire supprimée chez lui — elle
  // restait visible indéfiniment dans la vue partagée (fusionnerCategoriesParNom,
  // Stats couple), exactement le bug "catégorie fantôme" interdit par
  // CLAUDE.md. Mappé depuis enveloppes.supprimee_le dans
  // chargerDonneesPartenaire ci-dessous — jamais déduit autrement.
  supprimeeLe?: string | null;
};

export type TransactionPartenaire = {
  id: string;
  nom: string;
  montant: number;
  enveloppeId: string;
  date: string;
};

export type DonneesPartenaire = {
  enveloppes: EnveloppePartenaire[];
  transactions: TransactionPartenaire[];
  // `null` hors espace/erreur RPC — cf. RÈGLE sur couleurEspacePartagePartenaire
  // plus bas. Les consommateurs (EspacePartageContext.couleurPartenaire)
  // retombent alors sur le défaut de palette (#1D9E75).
  couleurEspacePartage: string | null;
};

// RÈGLE À NE JAMAIS CASSER — LOG D'AUDIT SUR LES 3 OPÉRATIONS DE CYCLE DE
// VIE DE L'ESPACE PARTAGÉ (créer/rejoindre/quitter), ajouté le 2026-09-18
// avant de repasser ESPACE_PARTAGE_ACTIF à `true` pour de vrai — clôt le
// point (2) de la RÈGLE "2 POINTS RESTÉS NON VÉRIFIÉS" dans
// utils/premium.ts, cf. AUDIT_V1.md §5.1. Même sémantique que
// journaliserOperationAudit (app/store.ts) — délibérément DUPLIQUÉE ici,
// jamais importée : `journaliserOperationAudit` n'est pas exportée par
// store.ts, et utils/ ne doit jamais dépendre de store.ts (RÈGLE
// d'architecture existante, cf. P015/AUDIT_V1.md — même convention déjà
// suivie pour moisComptageEffectif). Best-effort, fire-and-forget, jamais
// awaited par l'appelant, jamais bloquant sur l'opération qu'elle décrit.
function journaliserOperationAuditEspace(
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
            `[espacePartage] Journalisation d'audit "${operation}" a échoué :`,
            error,
          );
        }
      });
  });
}

// RÈGLE À NE JAMAIS CASSER — CRÉATION ENTIÈREMENT SERVEUR, VIA RPC : la
// génération du code ET son insertion se font maintenant DANS la fonction
// Postgres `creer_espace_partage()` (security definer, cf. migration
// 20260831110000), jamais côté client. Nécessaire depuis que la policy
// SELECT sur espaces_partages est restreinte aux membres
// (espaces_partages_select_membres) : un .insert().select() direct depuis
// le client ne pourrait plus jamais relire la ligne qu'il vient de créer,
// puisque son auteur n'est pas encore membre au moment de cet insert (cet
// ajout est une étape séparée). La fonction RPC fait les deux inserts
// (espace + membre propriétaire) et la lecture finale dans la MÊME
// transaction security definer, qui bypass RLS en interne — l'ordre des
// opérations n'a donc plus d'importance vis-à-vis de la lecture.
// "deja_dans_un_espace" : refus serveur (P074, un seul espace actif par
// utilisateur, exception levée par creer_espace_partage) — distingué d'un
// échec réseau pour afficher le bon message.
export async function creerEspacePartage(): Promise<
  EspacePartage | "deja_dans_un_espace" | null
> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const { data, error } = await supabase.rpc("creer_espace_partage");

    if (error?.message?.includes("deja_dans_un_espace")) {
      return "deja_dans_un_espace";
    }
    if (error || !data || data.length === 0) {
      console.error(
        "Supabase rpc creer_espace_partage a échoué :",
        error,
      );
      return null;
    }

    const espace = data[0];
    journaliserOperationAuditEspace("creation_espace_partage", {
      espaceId: espace.id,
    });
    return {
      id: espace.id,
      code: espace.code,
      createdAt: espace.created_at,
      expireAt: espace.expire_at,
      creeParPrenom: espace.cree_par_prenom ?? null,
    };
  } catch (e) {
    console.error("creerEspacePartage a échoué :", e);
    return null;
  }
}

// RÈGLE À NE JAMAIS CASSER — 5 CAS DISTINGUÉS, JAMAIS UN null GÉNÉRIQUE, VIA
// RPC : résolution du code + vérif expiration + vérif déjà-membre + insert
// de la ligne membres_espace se font DANS `rejoindre_espace_par_code()`
// (security definer, cf. migration 20260831110000), en une seule opération
// atomique côté serveur — plus aucune requête directe du client sur
// espaces_partages/membres_espace pour rejoindre (les policies INSERT/
// SELECT correspondantes ont été fermées, cf. RÈGLE dans la migration). La
// fonction retourne un `statut` texte distinct par cas — jamais une
// exception PostgREST pour un cas métier normal, qui perdrait la
// distinction déjà construite ici pour les 4 messages utilisateur
// différents (cf. RaisonEchecRejoindre).
export async function rejoindreEspacePartage(
  code: string,
): Promise<ResultatRejoindreEspace> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { succes: false, raison: "erreur_reseau" };

    const codeNormalise = code.trim().toUpperCase();
    const { data, error } = await supabase.rpc("rejoindre_espace_par_code", {
      p_code: codeNormalise,
    });

    if (error) {
      console.error(
        "Supabase rpc rejoindre_espace_par_code a échoué :",
        error,
      );
      return { succes: false, raison: "erreur_reseau" };
    }

    const ligne = data?.[0];
    if (!ligne) return { succes: false, raison: "erreur_reseau" };

    if (
      ligne.statut === "code_invalide" ||
      ligne.statut === "code_expire" ||
      ligne.statut === "deja_membre" ||
      ligne.statut === "espace_complet" ||
      ligne.statut === "deja_dans_un_espace"
    ) {
      return { succes: false, raison: ligne.statut };
    }
    if (ligne.statut !== "succes") {
      return { succes: false, raison: "erreur_reseau" };
    }

    journaliserOperationAuditEspace("jonction_espace_partage", {
      espaceId: ligne.espace_id,
    });
    return {
      succes: true,
      espace: {
        id: ligne.espace_id,
        code: ligne.code,
        createdAt: ligne.created_at,
        expireAt: ligne.expire_at,
        creeParPrenom: ligne.cree_par_prenom ?? null,
      },
    };
  } catch (e) {
    console.error("rejoindreEspacePartage a échoué :", e);
    return { succes: false, raison: "erreur_reseau" };
  }
}

export type ApercuEspace =
  | { possible: true; prenomCreateur: string | null }
  | { possible: false; raison: RaisonEchecRejoindre };

// RÈGLE À NE JAMAIS CASSER — APERÇU EN LECTURE SEULE AVANT D'ADHÉRER (P074,
// 2026-10-11) : sert UNIQUEMENT à afficher "Rejoindre l'espace de
// [Prénom] ?" — l'adhésion réelle reste rejoindreEspacePartage(), qui
// revérifie tout côté serveur. RPC apercu_espace_par_code (security
// definer, aucune écriture, migration 20261011100000). Si la RPC échoue
// (réseau, migration pas encore exécutée), on laisse quand même confirmer,
// sans prénom : jamais bloquer l'adhésion sur un simple affichage.
export async function apercuEspacePartage(code: string): Promise<ApercuEspace> {
  try {
    const { data, error } = await supabase.rpc("apercu_espace_par_code", {
      p_code: code.trim().toUpperCase(),
    });
    const ligne = data?.[0];
    if (error || !ligne) {
      if (error) {
        console.error("Supabase rpc apercu_espace_par_code a échoué :", error.message);
      }
      return { possible: true, prenomCreateur: null };
    }
    if (ligne.statut === "ok") {
      return { possible: true, prenomCreateur: ligne.cree_par_prenom ?? null };
    }
    if (
      ligne.statut === "code_invalide" ||
      ligne.statut === "code_expire" ||
      ligne.statut === "deja_membre" ||
      ligne.statut === "espace_complet" ||
      ligne.statut === "deja_dans_un_espace"
    ) {
      return { possible: false, raison: ligne.statut };
    }
    return { possible: false, raison: "erreur_reseau" };
  } catch (e) {
    console.error("apercuEspacePartage a échoué :", e);
    return { possible: true, prenomCreateur: null };
  }
}

// Récupère l'état de l'espace partagé de l'utilisateur courant. Retourne
// `null` si l'utilisateur n'est membre d'aucun espace, ou en cas d'erreur —
// jamais de throw (cf. RÈGLE en tête de fichier). Sinon, distingue
// "en_attente" (créateur seul, personne n'a encore rejoint avec le code)
// de "actif" (2 membres) — cf. RÈGLE À NE JAMAIS CASSER sur
// EtatEspacePartage ci-dessus.
export async function getMembreEspace(): Promise<EtatEspacePartage | null> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const { data: mesMembres, error: erreurMesMembres } = await supabase
      .from("membres_espace")
      .select("*")
      .eq("user_id", user.id);

    if (erreurMesMembres) {
      console.error(
        "Supabase select membres_espace (own) a échoué :",
        erreurMesMembres,
      );
      return { statut: "erreur" };
    }
    if (!mesMembres || mesMembres.length === 0) return null;

    // RÈGLE À NE JAMAIS CASSER — PRÉFÉRER LA LIAISON PERMANENTE, JAMAIS "LE
    // PREMIER TROUVÉ" : si l'utilisateur a plusieurs lignes membres_espace
    // (cas normalement rare — espace orphelin pas nettoyé, ancien essai
    // resté en base...), prendre le premier au hasard pouvait renvoyer un
    // vieil espace expiré/abandonné plutôt que la vraie liaison active.
    // Un espace "permanent" a son expire_at posé à 2099-12-31 par
    // desactiver_expiration_espace() dès qu'un 2e membre rejoint (migration
    // 20260831140000) — on le préfère explicitement s'il existe.
    let espaceId = mesMembres[0].espace_id;
    if (mesMembres.length > 1) {
      const espaceIds = mesMembres.map((m) => m.espace_id);
      const { data: espacesRows, error: erreurEspaces } = await supabase
        .from("espaces_partages")
        .select("id, expire_at")
        .in("id", espaceIds);

      if (erreurEspaces) {
        console.error(
          "Supabase select espaces_partages (getMembreEspace, désambiguïsation) a échoué :",
          erreurEspaces,
        );
      } else {
        const espacePermanent = (espacesRows ?? []).find(
          (e) => new Date(e.expire_at).getFullYear() >= 2099,
        );
        if (espacePermanent) espaceId = espacePermanent.id;
      }
    }

    const { data: tousLesMembres, error: erreurTousLesMembres } =
      await supabase
        .from("membres_espace")
        .select("*")
        .eq("espace_id", espaceId);

    if (erreurTousLesMembres) {
      console.error(
        "Supabase select membres_espace (espace) a échoué :",
        erreurTousLesMembres,
      );
      return { statut: "erreur" };
    }

    const membres = tousLesMembres ?? [];

    if (membres.length < 2) {
      const { data: espaceRow, error: erreurEspace } = await supabase
        .from("espaces_partages")
        .select("*")
        .eq("id", espaceId)
        .maybeSingle();

      if (erreurEspace) {
        console.error(
          "Supabase select espaces_partages (getMembreEspace, en_attente) a échoué :",
          erreurEspace,
        );
        return { statut: "erreur" };
      }
      // Pas d'erreur mais aucune ligne trouvée : l'espace a bien été
      // supprimé (dissous), pas un problème réseau — `null` est correct ici.
      if (!espaceRow) return null;

      return {
        statut: "en_attente",
        code: espaceRow.code,
        expireAt: espaceRow.expire_at,
      };
    }

    const autreMembre = membres.find((m) => m.user_id !== user.id);

    // RÈGLE : lu ici plutôt que dans une requête séparée ailleurs — espaceId
    // vient d'être résolu juste au-dessus, c'est le point naturel pour
    // récupérer le reste de la ligne espaces_partages en une seule fois.
    // Défaut "50_50"/0.5 si la colonne est absente/invalide (compte créé
    // avant cette migration, ou valeur inattendue) — jamais de crash sur une
    // valeur de mode non reconnue.
    // P088 : select("*") plutôt qu'une liste de colonnes — ratio_part_invite
    // n'existe qu'après la migration 20261110120000 ; nommer une colonne
    // absente ferait échouer TOUTE la lecture (mode retombant à 50/50).
    const { data: espaceRow, error: erreurEspaceModeBalance } = await supabase
      .from("espaces_partages")
      .select("*")
      .eq("id", espaceId)
      .maybeSingle();

    if (erreurEspaceModeBalance) {
      console.error(
        "Supabase select espaces_partages (mode_balance) a échoué :",
        erreurEspaceModeBalance,
      );
    }

    const modeBalance: ModeBalance =
      espaceRow?.mode_balance === "revenus" ||
      espaceRow?.mode_balance === "personnalise"
        ? espaceRow.mode_balance
        : "50_50";
    const ratioPersonnalise =
      typeof espaceRow?.ratio_personnalise === "number"
        ? espaceRow.ratio_personnalise
        : 0.5;
    const ratioPartInvite =
      typeof espaceRow?.ratio_part_invite === "number"
        ? espaceRow.ratio_part_invite
        : null;

    return {
      statut: "actif",
      espaceId,
      membres: membres.map((m) => ({
        id: m.id,
        espaceId: m.espace_id,
        userId: m.user_id,
        role: m.role,
        createdAt: m.created_at,
        prenom: m.prenom ?? null,
      })),
      prenomPartenaire: autreMembre?.prenom ?? null,
      modeBalance,
      ratioPersonnalise,
      ratioPartInvite,
    };
  } catch (e) {
    console.error("getMembreEspace a échoué :", e);
    return { statut: "erreur" };
  }
}

// RÈGLE À NE JAMAIS CASSER — LOGIQUE DE DÉPART ATOMIQUE, VIA RPC, JAMAIS UN
// DELETE CLIENT DIRECT : décision explicite de l'utilisateur — à 2 membres,
// quitter DISSOUT l'espace entier (les deux comptes sont déliés) ; à 3
// membres ou plus, seul l'appelant est retiré, l'espace continue pour les
// autres. Le comptage ET la décision (dissoudre vs retirer un seul membre)
// se font DANS quitter_espace_partage() (security definer, migration
// 20260831140000) — jamais reconstruits côté client à partir d'un nombre
// de membres qui pourrait être périmé au moment du clic (race entre deux
// membres qui quittent en même temps, notamment). L'appelant (app/profil.tsx)
// peut choisir le message de confirmation à afficher AVANT l'appel à partir
// de membres.length (juste pour l'UX), mais ne doit jamais faire confiance
// à ce nombre pour la logique elle-même.
export async function quitterEspacePartage(): Promise<boolean> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;

    const { error } = await supabase.rpc("quitter_espace_partage");

    if (error) {
      console.error(
        "Supabase rpc quitter_espace_partage a échoué :",
        error,
      );
      return false;
    }
    journaliserOperationAuditEspace("depart_espace_partage", {});
    return true;
  } catch (e) {
    console.error("quitterEspacePartage a échoué :", e);
    return false;
  }
}

// RÈGLE À NE JAMAIS CASSER — PASSE PAR LA RPC modifier_mode_balance_espace,
// JAMAIS UN UPDATE CLIENT DIRECT SUR espaces_partages : cf. RÈGLE détaillée
// dans la migration supabase/migrations/20260905102000_stats_couple_mode_balance_rpc.sql
// — la policy UPDATE de cette table restreint l'écriture au propriétaire de
// l'espace (protège code/expire_at), la RPC security definer est le seul
// chemin qui permet à N'IMPORTE QUEL membre de changer mode_balance/
// ratio_personnalise sans élargir cette policy.
export async function modifierModeBalanceEspace(
  mode: ModeBalance,
  ratioPersonnalise: number,
): Promise<boolean> {
  try {
    const { error } = await supabase.rpc("modifier_mode_balance_espace", {
      p_mode: mode,
      p_ratio_personnalise: ratioPersonnalise,
    });

    if (error) {
      console.error(
        "Supabase rpc modifier_mode_balance_espace a échoué :",
        error,
      );
      return false;
    }
    return true;
  } catch (e) {
    console.error("modifierModeBalanceEspace a échoué :", e);
    return false;
  }
}

// RÈGLE À NE JAMAIS CASSER — PASSE PAR LA RPC
// couleur_espace_partage_partenaire, JAMAIS UN SELECT DIRECT SUR profils :
// même raison que epargneMoisPartenaire ci-dessus — profils n'a jamais de
// lecture cross-compte ouverte en RLS dans ce projet, seule une RPC étroite
// (qui ne renvoie que ce champ) peut exposer la couleur du partenaire. Appelée
// DEPUIS chargerDonneesPartenaire (juste en dessous), jamais indépendamment
// par un écran. `null` si hors espace/erreur, jamais de throw (cf. RÈGLE en
// tête de fichier).
async function couleurEspacePartagePartenaire(): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc(
      "couleur_espace_partage_partenaire",
    );
    if (error) {
      console.error(
        "Supabase rpc couleur_espace_partage_partenaire a échoué :",
        error,
      );
      return null;
    }
    return typeof data === "string" ? data : null;
  } catch (e) {
    console.error("couleurEspacePartagePartenaire a échoué :", e);
    return null;
  }
}

// RÈGLE À NE JAMAIS CASSER — ACCÈS COMPLET ENTRE MEMBRES D'UN MÊME ESPACE,
// DÉCISION EXPLICITE DE L'UTILISATEUR (confirmée via question posée avant
// cette version) : une fois deux comptes liés, chacun voit TOUTES les
// catégories ET TOUTES les transactions de l'autre — `enveloppes.partage`
// n'est plus une barrière d'ACCÈS, seulement une préférence d'AFFICHAGE
// (quel badge — Commun/Moi/[Prénom] — montrer sur une carte, cf.
// app/(tabs)/index.tsx et budget.tsx). Ceci REMPLACE le modèle
// "attribue_a='commun' uniquement" choisi à l'étape 3 de ce chantier :
// cette restriction précédente a été explicitement levée, voir la policy
// RLS correspondante (migration 20260831160000) qui n'exige plus
// `partage = true`, seulement `partage_un_espace_avec(user_id)`.
//
// Charge TOUTES les enveloppes et transactions d'un AUTRE membre du même
// espace partagé — tableaux vides si l'espace n'a pas encore de données ou
// en cas d'erreur (jamais de throw, cf. RÈGLE en tête de fichier). Lecture
// seule : ce module n'expose aucune fonction pour modifier les données
// d'un autre utilisateur, les policies RLS correspondantes (INSERT/UPDATE/
// DELETE) restent strictement "own" côté base de toute façon.
export async function chargerDonneesPartenaire(
  partenaireId: string,
): Promise<DonneesPartenaire> {
  try {
    const [
      { data: enveloppesData, error: erreurEnveloppes },
      couleurEspacePartage,
    ] = await Promise.all([
      supabase.from("enveloppes").select("*").eq("user_id", partenaireId),
      couleurEspacePartagePartenaire(),
    ]);

    if (erreurEnveloppes) {
      console.error(
        "Supabase select enveloppes (chargerDonneesPartenaire) a échoué :",
        erreurEnveloppes,
      );
    }

    const enveloppes = (enveloppesData ?? []).map((e) => ({
      id: e.id,
      nom: e.nom,
      depense: e.depense,
      budget: e.budget,
      couleur: e.couleur,
      type: e.type,
      recurrente: !!e.recurrente,
      dateFixe: e.date_fixe ?? undefined,
      payee: e.payee ?? undefined,
      repeteChaqueMois: e.repete_chaque_mois ?? undefined,
      moisComptage: e.mois_comptage ?? undefined,
      partage: e.partage ?? false,
      // RÈGLE : cf. RÈGLE détaillée sur EnveloppePartenaire.supprimeeLe
      // plus haut — sans ce champ, une catégorie supprimée par le
      // partenaire restait visible indéfiniment dans la vue partagée.
      supprimeeLe: e.supprimee_le ?? undefined,
    }));

    if (enveloppes.length === 0) {
      return { enveloppes: [], transactions: [], couleurEspacePartage };
    }

    const { data: transactionsData, error: erreurTransactions } =
      await supabase
        .from("transactions")
        .select("*")
        .eq("user_id", partenaireId);

    if (erreurTransactions) {
      console.error(
        "Supabase select transactions (chargerDonneesPartenaire) a échoué :",
        erreurTransactions,
      );
    }

    return {
      enveloppes,
      transactions: (transactionsData ?? []).map((t) => ({
        id: t.id,
        nom: t.nom,
        montant: t.montant,
        enveloppeId: t.enveloppe_id,
        date: t.date,
      })),
      couleurEspacePartage,
    };
  } catch (e) {
    console.error("chargerDonneesPartenaire a échoué :", e);
    return { enveloppes: [], transactions: [], couleurEspacePartage: null };
  }
}

// RÈGLE À NE JAMAIS CASSER — SOURCE UNIQUE DE LA FUSION PAR NOM, JAMAIS
// DUPLIQUÉE PAR ÉCRAN : décision du 2026-09-04 — cette fonction remplace les
// implémentations auparavant dupliquées indépendamment dans
// app/(tabs)/index.tsx (groupesFusionnesParNom) et référencées par
// app/(tabs)/budget.tsx (qui interdisait déjà explicitement d'en écrire une
// variante locale). Exposée via EspacePartageContext (categoriesFusionnees,
// mémoïsée), jamais recalculée indépendamment par chaque écran consommateur.
// Deux catégories du même nom (insensible casse/espaces), une dans chaque
// compte, deviennent TOUJOURS une seule ligne fusionnée avec badge "Commun"
// (teal) — que l'une ou l'autre soit par ailleurs marquée Commun ou pas.
// Sans fusion : badge "Moi" (bleu) si `enveloppe.partage` est false, badge
// "Commun" (teal, sans répartition puisque solo) si `enveloppe.partage` est
// true côté mien ou côté partenaire ; badge "[Prénom]" (violet) pour une
// catégorie du partenaire seule, jamais marquée Commun.
export type CategorieFusionnee = Enveloppe & {
  fusionnee: boolean;
  // Ids réels de MES enveloppes contribuant à cette ligne (normalement une
  // seule ; plusieurs seulement si j'ai par erreur deux catégories du même
  // nom) — jamais l'id de la ligne elle-même, cf. basculerPartageCategorie.
  moiIds: string[];
  moiPartage: boolean;
  moiDepense: number;
  partenaireDepense: number;
  badge: { texte: string; couleur: string };
  // Ajout du 2026-10-09 (validé par Maëlys) : pour une ligne d'Entrée
  // fusionnée ou partenaire seule, le détail de CHAQUE entrée réunie (sa
  // date de réception, son montant reçu/attendu) — sans ça, la ligne
  // synthétique n'avait ni date ni statut : une entrée attendue du
  // partenaire disparaissait de "à recevoir ce mois-ci" et de la liste
  // verte (utils/budget.ts::revenusDuMoisHero / statutAffichageEntree).
  // Absent pour une ligne "moi seul" (objet réel, déjà daté).
  partsEntree?: PartEntree[];
};

export function fusionnerCategoriesParNom(
  mesEnveloppes: Enveloppe[],
  enveloppesPartenaire: EnveloppePartenaire[],
  prenomPartenaire: string | null,
  couleurMoi: string,
  couleurPartenaire: string,
  annee: number,
  mois: number,
): CategorieFusionnee[] {
  const moisISO = `${annee}-${String(mois + 1).padStart(2, "0")}-01`;
  const cleNom = (nom: string) => nom.trim().toLowerCase();

  type Accumulateur = {
    nom: string;
    couleur: string;
    type: "Fixe" | "Variable" | "Entrée";
    depense: number;
    budget: number;
    moiDepense: number;
    partenaireDepense: number;
    moiEnveloppe: Enveloppe | null;
    depuisPartenaire: boolean;
    moiIds: string[];
    moiPartage: boolean;
    partenairePartage: boolean;
    partsEntree: PartEntree[];
  };
  const parNom = new Map<string, Accumulateur>();
  const nouvelAccumulateur = (e: {
    nom: string;
    couleur: string;
    type: "Fixe" | "Variable" | "Entrée";
  }): Accumulateur => ({
    nom: e.nom,
    couleur: e.couleur,
    type: e.type,
    depense: 0,
    budget: 0,
    moiDepense: 0,
    partenaireDepense: 0,
    moiEnveloppe: null,
    depuisPartenaire: false,
    moiIds: [],
    moiPartage: false,
    partenairePartage: false,
    partsEntree: [],
  });

  mesEnveloppes
    .filter((e) => estCategorieActiveCeMois(e, annee, mois))
    .forEach((e) => {
      const cle = cleNom(e.nom);
      const acc = parNom.get(cle) ?? nouvelAccumulateur(e);
      acc.depense += e.depense;
      acc.budget += e.budget;
      acc.moiDepense += e.depense;
      acc.moiEnveloppe = e;
      acc.moiIds.push(e.id);
      if (e.type === "Entrée") {
        acc.partsEntree.push({
          depense: e.depense,
          budget: e.budget,
          dateFixe: e.dateFixe,
        });
      }
      if (e.partage) acc.moiPartage = true;
      parNom.set(cle, acc);
    });

  enveloppesPartenaire
    .filter((e) => estCategorieActiveCeMois(e, annee, mois))
    .forEach((e) => {
      const cle = cleNom(e.nom);
      const acc = parNom.get(cle) ?? nouvelAccumulateur(e);
      acc.depense += e.depense;
      acc.budget += e.budget;
      acc.partenaireDepense += e.depense;
      acc.depuisPartenaire = true;
      if (e.type === "Entrée") {
        acc.partsEntree.push({
          depense: e.depense,
          budget: e.budget,
          dateFixe: e.dateFixe,
        });
      }
      if (e.partage) acc.partenairePartage = true;
      parNom.set(cle, acc);
    });

  return Array.from(parNom.entries()).map(([cle, acc]) => {
    const fusionnee = !!acc.moiEnveloppe && acc.depuisPartenaire;
    const badge = estCleCommune({
      chezMoi: !!acc.moiEnveloppe,
      chezPartenaire: acc.depuisPartenaire,
      moiPartage: acc.moiPartage,
      partenairePartage: acc.partenairePartage,
    })
      ? { texte: "Commun", couleur: "#1D9E75" }
      : acc.moiEnveloppe
        ? { texte: "Moi", couleur: couleurMoi }
        : {
            texte: prenomPartenaire || "Partenaire",
            couleur: couleurPartenaire,
          };

    // "Moi seul" : objet réel préservé tel quel (id authentique) — l'édition
    // reste désactivée en vue Partagée de toute façon (cf. RÈGLE
    // app/(tabs)/index.tsx), mais garder le vrai id évite de perdre cette
    // possibilité si elle est un jour rouverte. Fusionnée ou partenaire
    // seul : ligne synthétique, recurrente forcée à true + moisComptage
    // forcé au mois courant pour garantir que estCategorieActiveCeMois/
    // moisComptageEffectif (appelés en interne par calculerResteEstimeCourant/
    // entreesBudgetDuMois) la considèrent toujours active — sûr car
    // construite uniquement à partir de lignes déjà actives ce mois-ci.
    if (acc.moiEnveloppe && !acc.depuisPartenaire) {
      return {
        ...acc.moiEnveloppe,
        fusionnee: false,
        moiIds: acc.moiIds,
        moiPartage: acc.moiPartage,
        moiDepense: acc.moiDepense,
        partenaireDepense: 0,
        badge,
      };
    }
    return {
      id: `fusion-${cle}`,
      nom: acc.nom,
      couleur: acc.couleur,
      type: acc.type,
      depense: acc.depense,
      budget: acc.budget,
      recurrente: true,
      moisComptage: moisISO,
      // Entrée uniquement (cf. RÈGLE sur partsEntree) : date représentative
      // + détail par part. moisComptage reste forcé au mois courant, donc
      // les totaux (entreesBudgetDuMois) ne changent pas.
      ...(acc.type === "Entrée"
        ? {
            dateFixe: dateRepresentativeEntree(acc.partsEntree, new Date()),
            partsEntree: acc.partsEntree,
          }
        : {}),
      fusionnee,
      moiIds: acc.moiIds,
      moiPartage: acc.moiPartage,
      moiDepense: acc.moiDepense,
      partenaireDepense: acc.partenaireDepense,
      badge,
    };
  });
}

// RÈGLE À NE JAMAIS CASSER — DÉFINITION UNIQUE DU "COMMUN" (P080,
// 2026-11-10) : une catégorie (clé de nom trim+lowercase) est commune si
// elle existe sous le même nom des deux côtés (fusion) OU si l'un des deux
// l'a marquée `partage` — jamais selon son type Fixe/Variable. Utilisée par
// le badge d'Aperçu/Budget (fusionnerCategoriesParNom) ET par tous les
// calculs de Stats couple (calculerCommun) : avant, Stats ne retenait que la
// fusion par nom et ignorait le flag — une catégorie "Courses" marquée
// Commun d'un seul côté était badgée Commun dans Aperçu mais absente du
// total commun/de la balance de Stats (seul le loyer, présent des deux
// côtés, y apparaissait). Ne jamais réécrire une variante locale.
export function estCleCommune(p: {
  chezMoi: boolean;
  chezPartenaire: boolean;
  moiPartage: boolean;
  partenairePartage: boolean;
}): boolean {
  if (p.chezMoi && p.chezPartenaire) return true;
  if (p.chezMoi) return p.moiPartage;
  return p.chezPartenaire && p.partenairePartage;
}

export type ResultatCommun = {
  moiCommun: number;
  partenaireCommun: number;
  totalCommun: number;
  moiBudgetCommun: number;
  partenaireBudgetCommun: number;
  // Clés de nom (trim+lowercase) des catégories communes ce mois-ci.
  nomsCommuns: Set<string>;
};

// Dépenses (jamais les Entrées) des catégories actives ce mois-ci, cf.
// estCleCommune ci-dessus. RÈGLE À NE JAMAIS CASSER (P084, décision de
// Maëlys du 2026-11-10) : une catégorie SUPPRIMÉE CE MOIS-CI reste lue ici,
// avec son nom et son flag `partage` conservés par la suppression douce —
// l'argent a été dépensé pour le couple, supprimer la catégorie ne doit
// jamais modifier le total commun ni la dette de la balance.
export function calculerCommun(
  mesEnveloppes: Enveloppe[],
  enveloppesPartenaire: EnveloppePartenaire[],
  annee: number,
  mois: number,
): ResultatCommun {
  const cleNom = (nom: string) => nom.trim().toLowerCase();
  const comptee = (e: Enveloppe | EnveloppePartenaire) =>
    e.type !== "Entrée" &&
    (estCategorieActiveCeMois(e, annee, mois) ||
      estSupprimeeCeMois(e, annee, mois));
  const miennes = mesEnveloppes.filter(comptee);
  const siennes = enveloppesPartenaire.filter(comptee);
  const cles = new Set([
    ...miennes.map((e) => cleNom(e.nom)),
    ...siennes.map((e) => cleNom(e.nom)),
  ]);
  const nomsCommuns = new Set(
    [...cles].filter((cle) => {
      const moi = miennes.filter((e) => cleNom(e.nom) === cle);
      const lui = siennes.filter((e) => cleNom(e.nom) === cle);
      return estCleCommune({
        chezMoi: moi.length > 0,
        chezPartenaire: lui.length > 0,
        moiPartage: moi.some((e) => !!e.partage),
        partenairePartage: lui.some((e) => !!e.partage),
      });
    }),
  );
  const somme = (
    liste: { nom: string; depense: number; budget: number }[],
    champ: "depense" | "budget",
  ) =>
    liste
      .filter((e) => nomsCommuns.has(cleNom(e.nom)))
      .reduce((acc, e) => acc + e[champ], 0);
  const moiCommun = somme(miennes, "depense");
  const partenaireCommun = somme(siennes, "depense");
  return {
    moiCommun,
    partenaireCommun,
    totalCommun: moiCommun + partenaireCommun,
    moiBudgetCommun: somme(miennes, "budget"),
    partenaireBudgetCommun: somme(siennes, "budget"),
    nomsCommuns,
  };
}

// RÈGLE : type volontairement DISTINCT d'Evenement (app/store.ts) — mêmes
// raisons que EnveloppePartenaire plus haut : données EN LECTURE SEULE d'un
// AUTRE utilisateur (jamais fusionnées dans etat.evenements), limitées aux
// champs que app/(tabs)/planning.tsx affiche/fusionne. La RLS
// evenements_select_espace_partage (migration 20260905091000) filtre déjà
// ce qui est renvoyé (commun, ou personnel non masqué) — cette fonction ne
// fait qu'un SELECT brut, aucun filtrage client-side supplémentaire.
export type EvenementPartenaire = {
  id: string;
  nom: string;
  date: string;
  dateFin?: string;
  heure: string;
  duree: number;
  couleur: string;
  estFinancier: boolean;
  montant?: number;
  // RÈGLE : catégorieLiee/notifierActif/montantApplique sont repris ici
  // (contrairement à EnveloppePartenaire, qui n'en a pas besoin) uniquement
  // pour que modifierEvenementPartenaire (plus bas) puisse les RÉÉCRIRE
  // inchangés lors d'une sauvegarde partielle du formulaire d'édition
  // (app/(tabs)/planning.tsx) — jamais éditables depuis mon compte pour un
  // événement du partenaire (categorieLiee référence une enveloppe qui
  // n'existe pas forcément chez moi), mais round-trip nécessaire pour ne
  // jamais les écraser silencieusement à l'enregistrement.
  categorieLiee?: string;
  notifierActif?: boolean;
  montantApplique?: boolean;
  recurrent?: boolean;
  frequence?: "jour" | "semaine" | "mois" | "an";
  touteLaJournee?: boolean;
  visibilite: "commun" | "personnel";
};

function heureDepuisColonneSupabasePartenaire(heure: string): string {
  const [hStr, mStr] = heure.split(":");
  const h = parseInt(hStr, 10) || 0;
  const m = parseInt(mStr, 10) || 0;
  return `${h}h${String(m).padStart(2, "0")}`;
}

export async function chargerEvenementsPartenaire(
  partenaireId: string,
): Promise<EvenementPartenaire[]> {
  try {
    const { data, error } = await supabase
      .from("evenements")
      .select("*")
      .eq("user_id", partenaireId);

    if (error) {
      console.error(
        "Supabase select evenements (chargerEvenementsPartenaire) a échoué :",
        error,
      );
      return [];
    }

    return (data ?? []).map((e) => ({
      id: e.id,
      nom: e.nom,
      date: e.date,
      dateFin: e.date_fin ?? undefined,
      heure: heureDepuisColonneSupabasePartenaire(e.heure),
      duree: e.duree,
      couleur: e.couleur,
      estFinancier: e.est_financier,
      montant: e.montant ?? undefined,
      categorieLiee: e.categorie_liee ?? undefined,
      notifierActif: e.notifier_actif ?? undefined,
      montantApplique: e.montant_applique ?? undefined,
      recurrent: e.recurrent ?? undefined,
      frequence: e.frequence ?? undefined,
      touteLaJournee: e.toute_la_journee ?? undefined,
      visibilite: e.visibilite === "personnel" ? "personnel" : "commun",
    }));
  } catch (e) {
    console.error("chargerEvenementsPartenaire a échoué :", e);
    return [];
  }
}

export type StatutFusionEvenements =
  | "succes"
  | "deja_fusionne"
  | "introuvable"
  | "non_autorise"
  | "erreur_reseau";

// RÈGLE À NE JAMAIS CASSER — PASSE PAR LA RPC fusionner_evenements, JAMAIS
// UN INSERT+DELETE CÔTÉ CLIENT : cf. RÈGLE détaillée dans la migration
// supabase/migrations/20260905092000_planning_partage_fusion_rpc.sql —
// atomicité nécessaire car les deux comptes peuvent détecter et tenter de
// fusionner la même paire en même temps.
export async function fusionnerEvenements(
  monEvenementId: string,
  evenementPartenaireId: string,
): Promise<StatutFusionEvenements> {
  try {
    const { data, error } = await supabase.rpc("fusionner_evenements", {
      p_mon_evenement_id: monEvenementId,
      p_evenement_partenaire_id: evenementPartenaireId,
    });

    if (error) {
      console.error("Supabase rpc fusionner_evenements a échoué :", error);
      return "erreur_reseau";
    }

    const ligne = data?.[0];
    if (!ligne) return "erreur_reseau";
    return ligne.statut as StatutFusionEvenements;
  } catch (e) {
    console.error("fusionnerEvenements a échoué :", e);
    return "erreur_reseau";
  }
}

function texteSecurisePartenaire(valeur: string, max = 100): string {
  return valeur.trim().slice(0, max);
}

function montantSecurisePartenaire(valeur: number): number {
  return Number.isFinite(valeur) && valeur >= 0 ? valeur : 0;
}

function heureVersColonneSupabasePartenaire(heure: string): string {
  const [hStr, mStr] = heure.split(/[h:]/);
  const h = Math.min(23, Math.max(0, parseInt(hStr, 10) || 0));
  const m = Math.min(59, Math.max(0, parseInt(mStr, 10) || 0));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// RÈGLE À NE JAMAIS CASSER — ÉCRITURE DIRECTE, JAMAIS objStore.modifierEvenement :
// cette fonction cible un événement qui n'existe PAS dans etat.evenements
// (il appartient au partenaire) — passer par le store local le laisserait
// introuvable dans etat.evenements et n'écrirait rien. S'appuie uniquement
// sur la policy RLS evenements_update_espace_partage (visibilite='commun'
// requis côté serveur, revérifié par Postgres — jamais fait confiance à ce
// que l'appelant a filtré côté client). L'appelant (app/(tabs)/planning.tsx)
// est responsable de rafraîchir evenementsPartenaire après coup — cette
// fonction ne touche aucun state.
export async function modifierEvenementPartenaire(
  id: string,
  champs: Omit<Evenement, "id">,
): Promise<boolean> {
  try {
    const { error } = await supabase
      .from("evenements")
      .update({
        nom: texteSecurisePartenaire(champs.nom),
        date: champs.date,
        date_fin: champs.dateFin ?? null,
        heure: heureVersColonneSupabasePartenaire(champs.heure),
        duree: champs.duree,
        couleur: champs.couleur,
        est_financier: champs.estFinancier,
        montant:
          champs.montant != null ? montantSecurisePartenaire(champs.montant) : null,
        categorie_liee: champs.categorieLiee ?? null,
        recurrent: champs.recurrent ?? null,
        frequence: champs.frequence ?? null,
        toute_la_journee: champs.touteLaJournee ?? null,
      })
      .eq("id", id);

    if (error) {
      console.error("Supabase update evenement (partenaire) a échoué :", error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("modifierEvenementPartenaire a échoué :", e);
    return false;
  }
}

// RÈGLE : même raisonnement que modifierEvenementPartenaire — s'appuie
// uniquement sur evenements_delete_espace_partage (commun uniquement),
// jamais objStore.supprimerEvenement.
export async function supprimerEvenementPartenaire(id: string): Promise<boolean> {
  try {
    const { error } = await supabase.from("evenements").delete().eq("id", id);
    if (error) {
      console.error("Supabase delete evenement (partenaire) a échoué :", error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("supprimerEvenementPartenaire a échoué :", e);
    return false;
  }
}

// RÈGLE À NE JAMAIS CASSER — MÊME MÉCANISME D'ARCHIVE QUE POUR MOI-MÊME,
// JAMAIS transactions/historique_paiements : app/(tabs)/analytics.tsx
// (getDepenseMois et la fonctionnalité "Séries") reconstruit l'historique
// PAR CATÉGORIE d'un mois passé à partir de snapshots_mois + son enfant
// snapshot_enveloppes (posés par archiverMoisActuelInterne, cf. app/
// store.ts) — jamais à partir de transactions/historique_paiements, qui ne
// couvrent pas les catégories Fixe (cf. RÈGLE "4 CAS DE FLUX" dans
// GraphiqueFlux.tsx : Fixe ne passe jamais par transactions). Ce type/cette
// fonction répliquent la même source pour le PARTENAIRE, nécessaires pour
// que Graphique 2 (évolution 6 mois des dépenses communes) traite les deux
// comptes de façon symétrique. RLS : snapshots_mois_select_espace_partage /
// snapshot_enveloppes_select_espace_partage (migration 20260905101000).
export type SnapshotMoisPartenaire = {
  mois: number;
  annee: number;
  // RÈGLE : ajouté pour "Évolution dans le temps" consolidée
  // (app/(tabs)/analytics.tsx) — snapshots_mois.epargne, déjà lisible pour
  // le partenaire via snapshots_mois_select_espace_partage (migration
  // 20260905101000), aucune nouvelle policy nécessaire pour ce champ.
  epargne: number;
  // RÈGLE À NE JAMAIS CASSER — CORRECTIF P012 (2026-09-19) : champ
  // PRÉ-CALCULÉ à l'archivage (reçu + attendu, cf. `disponible` dans
  // `SnapshotMois`/app/store.ts, posé par archiverMoisActuelInterne) —
  // SEULE source fiable du "disponible" d'un mois archivé du partenaire,
  // exactement comme `budgetDuMoisArchive(snap)` pour "moi"
  // (utils/budget.ts). Ne JAMAIS re-dériver ce total en resommant
  // `enveloppes[].depense` des lignes "Entrée" ci-dessous : `depense` d'une
  // Entrée NON reçue au moment de l'archivage vaut 0 (store.ts :
  // `depense: env.budget` seulement quand `payee` devient `true`), donc un
  // salaire attendu mais pas encore marqué reçu à l'archivage disparaissait
  // entièrement du total — c'était exactement le bug P012. Même colonne
  // Supabase, déjà lisible sans nouvelle policy (RLS row-level, cf. RÈGLE
  // ci-dessus sur `epargne`).
  disponible: number;
  enveloppes: {
    nom: string;
    couleur: string;
    depense: number;
    budget: number;
    type: "Fixe" | "Variable" | "Entrée";
  }[];
};

export async function chargerHistoriqueMoisPartenaire(
  partenaireId: string,
): Promise<SnapshotMoisPartenaire[]> {
  try {
    const { data: snapshotsData, error: erreurSnapshots } = await supabase
      .from("snapshots_mois")
      .select("id, mois, annee, epargne, disponible")
      .eq("user_id", partenaireId);

    if (erreurSnapshots) {
      console.error(
        "Supabase select snapshots_mois (chargerHistoriqueMoisPartenaire) a échoué :",
        erreurSnapshots,
      );
      return [];
    }

    const snapshots = snapshotsData ?? [];
    if (snapshots.length === 0) return [];

    const { data: enveloppesData, error: erreurEnveloppes } = await supabase
      .from("snapshot_enveloppes")
      .select("snapshot_mois_id, nom, couleur, depense, budget, type")
      .in(
        "snapshot_mois_id",
        snapshots.map((s) => s.id),
      );

    if (erreurEnveloppes) {
      console.error(
        "Supabase select snapshot_enveloppes (chargerHistoriqueMoisPartenaire) a échoué :",
        erreurEnveloppes,
      );
      return [];
    }

    return snapshots.map((s) => ({
      mois: s.mois,
      annee: s.annee,
      epargne: s.epargne ?? 0,
      disponible: s.disponible ?? 0,
      enveloppes: (enveloppesData ?? [])
        .filter((e) => e.snapshot_mois_id === s.id)
        .map((e) => ({
          nom: e.nom,
          couleur: e.couleur,
          depense: e.depense,
          budget: e.budget,
          type: e.type,
        })),
    }));
  } catch (e) {
    console.error("chargerHistoriqueMoisPartenaire a échoué :", e);
    return [];
  }
}

// RÈGLE À NE JAMAIS CASSER — PASSE PAR LA RPC epargne_mois_partenaire,
// JAMAIS UN SELECT DIRECT SUR profils : cf. RÈGLE détaillée dans la
// migration supabase/migrations/20260905110000_epargne_mois_partenaire_rpc.sql
// — profils n'a jamais de lecture cross-compte ouverte en RLS dans ce
// projet, seule une RPC étroite (qui ne renvoie que ce champ) peut exposer
// l'épargne du mois en cours du partenaire. `null` si hors espace/erreur,
// jamais de throw (cf. RÈGLE en tête de fichier).
export async function epargneMoisPartenaire(): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("epargne_mois_partenaire");
    if (error) {
      console.error("Supabase rpc epargne_mois_partenaire a échoué :", error);
      return null;
    }
    return typeof data === "number" ? data : null;
  } catch (e) {
    console.error("epargneMoisPartenaire a échoué :", e);
    return null;
  }
}

// RÈGLE : "au moins une ligne pour (espace_id, mois, annee)" suffit à
// considérer le mois réglé côté client (cf. RÈGLE table append-only dans la
// migration de schéma) — le tri par created_at n'a donc pas d'importance
// fonctionnelle ici, juste une présentation chronologique si un jour
// affichée en historique.
export type RemboursementEspace = {
  id: string;
  mois: number;
  annee: number;
  montant: number;
  remboursePar: string | null;
  createdAt: string;
};

export async function chargerRemboursementsMois(
  espaceId: string,
  mois: number,
  annee: number,
): Promise<RemboursementEspace[]> {
  try {
    const { data, error } = await supabase
      .from("remboursements_espace")
      .select("*")
      .eq("espace_id", espaceId)
      .eq("mois", mois)
      .eq("annee", annee);

    if (error) {
      console.error(
        "Supabase select remboursements_espace a échoué :",
        error,
      );
      return [];
    }

    return (data ?? []).map((r) => ({
      id: r.id,
      mois: r.mois,
      annee: r.annee,
      montant: r.montant,
      remboursePar: r.rembourse_par ?? null,
      createdAt: r.created_at,
    }));
  } catch (e) {
    console.error("chargerRemboursementsMois a échoué :", e);
    return [];
  }
}

export async function marquerRembourse(
  espaceId: string,
  mois: number,
  annee: number,
  montant: number,
): Promise<boolean> {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;

    const { error } = await supabase.from("remboursements_espace").insert({
      espace_id: espaceId,
      mois,
      annee,
      montant,
      rembourse_par: user.id,
    });

    if (error) {
      console.error("Supabase insert remboursements_espace a échoué :", error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("marquerRembourse a échoué :", e);
    return false;
  }
}

// RÈGLE À NE JAMAIS CASSER — CORRESPONDANCE DES CATÉGORIES (2026-11-30,
// migration 20261130230000_category_mappings.sql) : une ligne = (catégorie
// de l'auteur, catégorie du partenaire, nom de foyer optionnel) dans un
// espace. INSERT ... ON CONFLICT DO NOTHING (upsert ignoreDuplicates) —
// jamais d'écrasement ; l'insertion ne supprime jamais rien. Suppression
// UNIQUEMENT via supprimerMappingCategorie (auteur seul, policy DELETE
// category_mappings_delete_auteur, 2026-11-30) ou, au départ d'un membre,
// par le trigger serveur 20261204120000_category_mappings_depart_membre.sql.
// Aucune policy UPDATE. user_id posé explicitement (filtre d'appartenance côté client,
// en plus de la RLS). Conformément à la RÈGLE en tête de fichier : jamais
// de throw — `false` / `null` en cas d'erreur (ex. table absente tant que
// la migration n'est pas appliquée).
export type PaireCorrespondanceCategories = {
  userCategoryId: string;
  partnerCategoryId: string;
  nomFoyer?: string;
};

export async function enregistrerCorrespondancesCategories(
  espaceId: string,
  userId: string,
  paires: PaireCorrespondanceCategories[],
): Promise<boolean> {
  if (paires.length === 0) return true;
  try {
    const { error } = await supabase.from("category_mappings").upsert(
      paires.map((p) => ({
        espace_id: espaceId,
        user_id: userId,
        user_category_id: p.userCategoryId,
        partner_category_id: p.partnerCategoryId,
        nom_foyer: p.nomFoyer?.trim() ? p.nomFoyer.trim() : null,
      })),
      {
        onConflict: "espace_id,user_category_id,partner_category_id",
        ignoreDuplicates: true,
      },
    );
    if (error) {
      console.error("Supabase upsert category_mappings a échoué :", error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("enregistrerCorrespondancesCategories a échoué :", e);
    return false;
  }
}

export type CorrespondanceCategories = {
  id: string;
  // Auteur de la liaison : seul lui peut la supprimer (policy DELETE
  // category_mappings_delete_auteur : user_id = auth.uid()).
  auteurId: string;
  userCategoryId: string;
  partnerCategoryId: string;
  nomFoyer: string | null;
};

// Lecture des liaisons d'un espace (RLS : membres de l'espace seulement).
// `null` en cas d'erreur (distinct de "aucune liaison" = tableau vide).
export async function lireMappingsEspace(
  espaceId: string,
): Promise<CorrespondanceCategories[] | null> {
  try {
    const { data, error } = await supabase
      .from("category_mappings")
      .select("id, user_id, user_category_id, partner_category_id, nom_foyer")
      .eq("espace_id", espaceId);
    if (error) {
      console.error("Supabase select category_mappings a échoué :", error);
      return null;
    }
    return (data ?? []).map((r) => ({
      id: r.id as string,
      auteurId: r.user_id as string,
      userCategoryId: r.user_category_id as string,
      partnerCategoryId: r.partner_category_id as string,
      nomFoyer: (r.nom_foyer as string | null) ?? null,
    }));
  } catch (e) {
    console.error("lireMappingsEspace a échoué :", e);
    return null;
  }
}

// RÈGLE À NE JAMAIS CASSER — SUPPRESSION D'UNE LIAISON DE CATÉGORIES
// (2026-11-30, policy DELETE category_mappings_delete_auteur : user_id =
// auth.uid() ET membre de l'espace) : opération destructive, donc les 3
// garde-fous de CLAUDE.md —
//   1. filtre d'appartenance explicite côté client (.eq("user_id")) en plus
//      de la RLS, et .eq("id") — jamais de DELETE sans WHERE ;
//   2. confirmation explicite : à la charge de l'appelant
//      (app/ModaleCartographieCategories.tsx) AVANT l'appel ;
//   3. journal audit_operations (best-effort, ne bloque jamais).
// `.select()` après le delete : la RLS supprime 0 ligne SANS erreur si
// l'appelant n'est pas l'auteur — renvoie alors `false` (jamais un faux
// succès). Jamais de throw (RÈGLE en tête de fichier).
export async function supprimerMappingCategorie(
  mappingId: string,
  userId: string,
): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("category_mappings")
      .delete()
      .eq("id", mappingId)
      .eq("user_id", userId)
      .select("id, espace_id, user_category_id, partner_category_id, nom_foyer");
    if (error) {
      console.error("Supabase delete category_mappings a échoué :", error);
      return false;
    }
    if (!data || data.length === 0) return false;
    journaliserOperationAuditEspace("suppression_correspondance_categories", {
      mapping: data[0],
    });
    return true;
  } catch (e) {
    console.error("supprimerMappingCategorie a échoué :", e);
    return false;
  }
}
