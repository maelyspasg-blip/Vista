import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ReactNode, useState } from "react";
import { Alert, Modal, Platform, StyleSheet, TouchableOpacity, View } from "react-native";
import { BarreProgression } from "./BarreProgression";
import { BoutonPrincipal } from "./BoutonPrincipal";
import { PALETTE_COULEURS } from "./ColorPicker";
import { parseDateFixeLocale, useObjectifs } from "./store";
import { estLigneFantomeArchive } from "../utils/budget";
import { formaterEuros } from "../utils/montant";
import { Text } from "./Texte";
import { TextInput } from "./TexteInput";
import { useTheme } from "./ThemeContext";
import { useGuest } from "./GuestContext";
import { bloquerSiInvite } from "./guestGate";
import { styleModaleTablette, useEstBureauWeb, useEstTablette } from "./useTablette";
import { CelluleBureau, LigneBureau } from "../components/DispositionBureau";
import { ColonnesPartageBureau } from "../components/ColonnesPartageBureau";
import { couleurMontantStatut } from "../components/PiluleEnveloppe";
import { useEspacePartage } from "./EspacePartageContext";
import {
  categoriesDuMois,
  depenseEnveloppeDansSnapshot,
  DonneesExport,
  disponibleDuMois,
  epargneDuMois,
  estDansMois,
  MOIS_LABELS,
  moisPrecedent,
  totalParType,
} from "../utils/exportExcel";

function formaterDateCourte(dateISO: string): string {
  const d = parseDateFixeLocale(dateISO);
  if (Number.isNaN(d.getTime())) return dateISO;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

// P087 (2026-11-10) : dépenses d'un mois archivé modifiables — callbacks
// fournis par l'écran parent (Budget, qui réutilise sa modale de dépense).
// L'écriture et la mise à jour du snapshot passent exclusivement par
// objStore.ajouterTransaction/modifierTransaction/supprimerTransaction
// (cf. RÈGLE "DÉPENSE D'UN MOIS ARCHIVÉ", app/store.ts). Uniquement les
// catégories Variable : les lignes d'une Fixe sont des paiements, pas des
// transactions.
export type LigneDepenseArchive = {
  id: string;
  nom: string;
  montant: number;
  date: string;
};

// Confirmation explicite (CLAUDE.md) : Alert.alert en natif ; sur le web,
// Alert.alert de react-native-web n'affiche rien → window.confirm.
function confirmerFusion(titre: string, message: string): Promise<boolean> {
  if (Platform.OS === "web") {
    return Promise.resolve(
      typeof window !== "undefined" && window.confirm(`${titre}\n\n${message}`),
    );
  }
  return new Promise((resoudre) => {
    Alert.alert(
      titre,
      message,
      [
        { text: "Annuler", style: "cancel", onPress: () => resoudre(false) },
        { text: "Fusionner", style: "destructive", onPress: () => resoudre(true) },
      ],
      { cancelable: true, onDismiss: () => resoudre(false) },
    );
  });
}
function afficherErreur(titre: string, message: string) {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined") window.alert(`${titre}\n\n${message}`);
    return;
  }
  Alert.alert(titre, message);
}

export function VueMoisArchive({
  mois,
  annee,
  onAjouterDepense,
  onModifierDepense,
  onSupprimerDepense,
}: {
  mois: number;
  annee: number;
  onAjouterDepense?: () => void;
  onModifierDepense?: (ligne: LigneDepenseArchive, enveloppeId: string) => void;
  onSupprimerDepense?: (ligne: LigneDepenseArchive) => void;
}) {
  const objStore = useObjectifs();
  const estTablette = useEstTablette();
  const { couleurs: C, theme } = useTheme();
  const estBureauWeb = useEstBureauWeb();
  const {
    estDansUnEspace,
    vueActive,
    membrePartenaire,
    historiqueMoisPartenaire,
    couleurMoi,
    couleurPartenaire,
  } = useEspacePartage();
  const [enveloppeOuverte, setEnveloppeOuverte] = useState<string | null>(null);
  const [deltaPourcentagePour, setDeltaPourcentagePour] = useState<
    Record<string, boolean>
  >({});
  // RÈGLE : renommage GLOBAL par nom (cf. objStore.renommerCategoriePartout)
  // — même depuis cette vue "lecture seule" des mois archivés, le nom
  // affiché ici est un libellé, pas un montant du mois : le modifier ne
  // touche à rien de financier, seulement à comment la catégorie s'appelle
  // partout dans l'app.
  const [renommageAncienNom, setRenommageAncienNom] = useState<string | null>(null);
  const [nouveauNomTemp, setNouveauNomTemp] = useState("");
  const [renommageEnCours, setRenommageEnCours] = useState(false);

  const router = useRouter();
  const { isGuest } = useGuest();
  const ouvrirRenommage = (nom: string) => {
    // Compte invité en lecture seule (revue sécurité du 2026-10-10).
    if (bloquerSiInvite(isGuest, router)) return;
    setRenommageAncienNom(nom);
    setNouveauNomTemp(nom);
  };

  const confirmerRenommage = async () => {
    if (!renommageAncienNom || renommageEnCours) return;
    const nouveauNom = nouveauNomTemp.trim();
    if (!nouveauNom || nouveauNom === renommageAncienNom) {
      setRenommageAncienNom(null);
      return;
    }
    // RÈGLE À NE JAMAIS CASSER — FUSION D'UNE CATÉGORIE SUPPRIMÉE
    // (2026-12-06, cf. app/store.ts::fusionnerCategorieSupprimee) : si la
    // catégorie renommée est supprimée et que le nom est déjà pris par UNE
    // catégorie vivante, proposer de fusionner au lieu de bloquer.
    // Confirmation explicite AVANT toute écriture (opération irréversible) ;
    // annuler = rien n'est écrit, la modale reste ouverte.
    const fusion = objStore.analyserFusionCategorie(renommageAncienNom, nouveauNom);
    if (fusion) {
      const details =
        fusion.nbTransactions > 0
          ? `${fusion.nbTransactions > 1 ? `Les ${fusion.nbTransactions} dépenses` : "La dépense"} non archivée${fusion.nbTransactions > 1 ? "s" : ""} de « ${renommageAncienNom} » ${fusion.nbTransactions > 1 ? "seront rattachées" : "sera rattachée"} à « ${fusion.cibleNom} », et « ${renommageAncienNom} » prendra ce nom dans tes mois archivés (montants inchangés).`
          : `« ${renommageAncienNom} » prendra le nom « ${fusion.cibleNom} » dans tes mois archivés (montants inchangés).`;
      const confirme = await confirmerFusion(
        "Cette catégorie existe déjà",
        `Veux-tu fusionner les deux ? ${details} Cette fusion est définitive.`,
      );
      if (!confirme) return;
      setRenommageEnCours(true);
      const fusionOk = await objStore.fusionnerCategorieSupprimee(
        renommageAncienNom,
        nouveauNom,
      );
      setRenommageEnCours(false);
      if (!fusionOk) {
        afficherErreur("Fusion impossible", "Une erreur est survenue, réessaie plus tard.");
        return;
      }
      setRenommageAncienNom(null);
      return;
    }
    setRenommageEnCours(true);
    const succes = await objStore.renommerCategoriePartout(
      renommageAncienNom,
      nouveauNom,
    );
    setRenommageEnCours(false);
    if (!succes) {
      Alert.alert(
        "Renommage impossible",
        "Une erreur est survenue, réessaie plus tard.",
      );
      return;
    }
    setRenommageAncienNom(null);
  };

  const donnees: DonneesExport = {
    enveloppes: objStore.enveloppes,
    transactions: objStore.transactions,
    historiquesMois: objStore.historiquesMois,
    epargneMois: objStore.epargneMois,
  };

  const envs = categoriesDuMois(donnees, mois, annee) ?? [];
  const totalDepense = totalParType(envs, false);
  const totalRecu = totalParType(envs, true);
  const epargne = epargneDuMois(donnees, mois, annee) ?? 0;
  const disponible = disponibleDuMois(donnees, mois, annee) ?? 0;

  // P092 : lignes fantômes (ponctuelle à 0 € hors de son mois) masquées.
  // 2026-12-13 : une catégorie SUPPRIMÉE à 0 € dépensé / 0 € de budget dans
  // ce mois est aussi masquée — affichage seulement : le snapshot (et donc
  // les totaux, calculés sur `envs`) reste intact.
  const categories = envs.filter((e) => {
    if (e.type === "Entrée") return false;
    const live = objStore.enveloppes.find((l) => l.id === e.id);
    if (estLigneFantomeArchive(e, live, annee, mois)) return false;
    if (live?.supprimeeLe && e.depense === 0 && e.budget === 0) return false;
    return true;
  });
  const entrees = envs.filter((e) => e.type === "Entrée" && e.depense > 0);
  const snapshot = objStore.historiquesMois.find(
    (s) => s.mois === mois && s.annee === annee,
  );
  const objectifs = snapshot?.objectifs ?? [];
  const { mois: moisPrec, annee: anneePrec } = moisPrecedent(mois, annee);

  // Cartes extraites telles quelles (2026-11-28) pour être réutilisées par
  // la vue partagée en 3 colonnes (bureau web) — JSX inchangé.
  const rendreCarteCategorieArchive = (
    env: (typeof categories)[number],
    index: number,
  ) => {
    const pct = env.budget > 0 ? Math.min((env.depense / env.budget) * 100, 100) : 0;
    const estOuverte = enveloppeOuverte === env.id;
    // Filet de sécurité : `env.id` doit toujours être renseigné (voir le
    // mapping dans store.ts, chargerHistoriquesMois), mais on évite ici
    // toute collision de clé React si une donnée malformée passait au travers.
    const cle = env.id || `${env.nom}-${index}`;
    // `CategorieExport` (utils/exportExcel.ts) ne déclare pas `couleur` — inutile
    // à un classeur Excel — mais les objets réels (enveloppes courantes comme
    // enveloppes archivées) le portent bien à l'exécution.
    const couleur = (env as unknown as { couleur?: string }).couleur ?? C.purple;

    const montantMoisPrecedent = depenseEnveloppeDansSnapshot(
      objStore.historiquesMois,
      env.id,
      moisPrec,
      anneePrec,
    );
    const deltaMoisPrecedent =
      montantMoisPrecedent !== null ? env.depense - montantMoisPrecedent : null;
    // Même mécanique de toggle €/% que sur les cartes hero (Aperçu,
    // Budget) : tap sur le delta pour basculer l'affichage.
    const pctDeltaMoisPrecedent =
      deltaMoisPrecedent !== null &&
      montantMoisPrecedent !== null &&
      montantMoisPrecedent !== 0
        ? (deltaMoisPrecedent / Math.abs(montantMoisPrecedent)) * 100
        : null;

    const lignes = env.type === "Fixe"
      ? objStore.historiquePaiements
          .filter((p) => p.enveloppeId === env.id && estDansMois(p.date, mois, annee))
          .map((p) => ({ id: p.id, nom: p.nom, montant: p.montant, date: p.date }))
      : objStore.transactions
          .filter((t) => t.enveloppeId === env.id && estDansMois(t.date, mois, annee))
          .map((t) => ({ id: t.id, nom: t.nom, montant: t.montant, date: t.date }));
    const lignesTriees = [...lignes].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    // RÈGLE : décision produit du 2026-09-18 (P052, suppression douce) —
    // `env` ici est un SnapshotEnveloppe figé, sans champ `supprimeeLe`
    // (ce concept n'existe que côté enveloppe live, cf. RÈGLE dans
    // app/store.ts::Enveloppe) : on croise avec objStore.enveloppes (qui
    // garde toujours la ligne, même supprimée) pour savoir si CETTE
    // catégorie a depuis été supprimée — vrai quel que soit le mois
    // affiché ici, pas seulement celui de la suppression (contrairement
    // à estSupprimeeCeMois, utilisé ailleurs pour les TOTAUX, pas
    // l'affichage).
    const estSupprimee = !!objStore.enveloppes.find(
      (e) => e.id === env.id,
    )?.supprimeeLe;

    return (
      <View key={cle} style={[styles.envCard, { backgroundColor: couleur + "22" }]}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setEnveloppeOuverte(estOuverte ? null : env.id)}
          accessibilityRole="button"
          accessibilityLabel={`${env.nom}, ${estOuverte ? "replier" : "déplier"} le détail`}
        >
          <View style={styles.envRow}>
            <View style={styles.envNomRow}>
              <View style={[styles.envDot, { backgroundColor: couleur }]} />
              <Text
                style={[styles.envNom, { color: C.texte }]}
                numberOfLines={1}
              >
                {env.nom}
              </Text>
              {estSupprimee && (
                <View
                  style={[
                    styles.badgeSupprimee,
                    { backgroundColor: C.separateur },
                  ]}
                >
                  <Text
                    style={[styles.badgeSupprimeeTexte, { color: C.texteMuted }]}
                  >
                    Catégorie supprimée
                  </Text>
                </View>
              )}
              <TouchableOpacity
                onPress={() => ouvrirRenommage(env.nom)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Renommer ${env.nom}`}
              >
                <Ionicons name="pencil" size={13} color={C.texteMuted} />
              </TouchableOpacity>
            </View>
            <View style={styles.envRowRight}>
              {/* Dépense fixe (2026-11-28) : montant seul (réglé, sinon
                  prévu), jamais "X € / X €" ni jauge. */}
              <Text
                style={[
                  styles.envMontant,
                  {
                    // Couleurs de statut (RÈGLE couleurMontantStatut) :
                    // fixe réglée = vert, sinon neutre / orange / rouge.
                    color:
                      env.type === "Fixe"
                        ? env.depense > 0
                          ? C.vertText
                          : C.texte
                        : couleurMontantStatut(env.depense, env.budget, C.texte),
                  },
                ]}
              >
                {env.type === "Fixe"
                  ? `${formaterEuros(env.depense > 0 ? env.depense : env.budget)}`
                  : `${formaterEuros(env.depense)} / ${formaterEuros(env.budget)}`}
              </Text>
              <Text style={[styles.chevron, { color: couleur }]}>
                {estOuverte ? "▾" : "▸"}
              </Text>
            </View>
          </View>
          {env.type !== "Fixe" && (
            <BarreProgression
              pourcentage={pct}
              couleur={couleur}
              couleurFond={C.separateur}
              hauteur={6}
            />
          )}
          {montantMoisPrecedent !== null && deltaMoisPrecedent !== null && (
            <Text style={[styles.envDeltaTexte, { color: C.texteMuted }]}>
              Mois précédent : {formaterEuros(montantMoisPrecedent)}{" "}
              <Text
                onPress={() =>
                  setDeltaPourcentagePour((prev) => ({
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
                {deltaPourcentagePour[env.id] && pctDeltaMoisPrecedent !== null
                  ? `${pctDeltaMoisPrecedent > 0 ? "+" : ""}${pctDeltaMoisPrecedent.toFixed(0)} %`
                  : `${formaterEuros(deltaMoisPrecedent, { signe: true })}`}
                )
              </Text>
            </Text>
          )}
        </TouchableOpacity>

        {estOuverte && (
          <View style={[styles.txListe, { borderTopColor: C.separateur }]}>
            {lignesTriees.length === 0 ? (
              <Text style={[styles.txVide, { color: C.texteMuted }]}>
                Aucun détail enregistré pour cette catégorie ce mois-là.
              </Text>
            ) : (
              lignesTriees.map((ligne) => (
                <TouchableOpacity
                  key={ligne.id}
                  style={styles.txLigne}
                  activeOpacity={0.6}
                  disabled={env.type !== "Variable" || !onModifierDepense}
                  onLongPress={() => onModifierDepense?.(ligne, env.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Modifier ${ligne.nom}`}
                >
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
                  {env.type === "Variable" && onSupprimerDepense && (
                    <TouchableOpacity
                      onPress={() => onSupprimerDepense(ligne)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={{ marginLeft: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Supprimer ${ligne.nom}`}
                    >
                      <Ionicons name="close" size={14} color={C.texteMuted} />
                    </TouchableOpacity>
                  )}
                </TouchableOpacity>
              ))
            )}
          </View>
        )}
      </View>
    );
  };
  const rendreCarteEntreeArchive = (
    env: (typeof entrees)[number],
    index: number,
  ) => {
    const cle = env.id || `entree-${env.nom}-${index}`;
    const couleur = (env as unknown as { couleur?: string }).couleur ?? C.vert;
    // RÈGLE : même croisement que la carte Dépenses plus haut — cf.
    // RÈGLE détaillée là-bas (P052, décision produit du 2026-09-18).
    const estSupprimee = !!objStore.enveloppes.find(
      (e) => e.id === env.id,
    )?.supprimeeLe;
    return (
      <View key={cle} style={[styles.envCard, { backgroundColor: couleur + "22" }]}>
        <View style={styles.envRow}>
          <View style={styles.envNomRow}>
            <View style={[styles.envDot, { backgroundColor: couleur }]} />
            <Text style={[styles.envNom, { color: C.texte }]} numberOfLines={1}>
              {env.nom}
            </Text>
            {estSupprimee && (
              <View
                style={[
                  styles.badgeSupprimee,
                  { backgroundColor: C.separateur },
                ]}
              >
                <Text
                  style={[styles.badgeSupprimeeTexte, { color: C.texteMuted }]}
                >
                  Catégorie supprimée
                </Text>
              </View>
            )}
            <TouchableOpacity
              onPress={() => ouvrirRenommage(env.nom)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={`Renommer ${env.nom}`}
            >
              <Ionicons name="pencil" size={13} color={C.texteMuted} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.envMontant, { color: C.vertText }]}>
            {formaterEuros(env.depense)}
          </Text>
        </View>
      </View>
    );
  };

  // RÈGLE À NE JAMAIS CASSER — MOIS PASSÉ EN VUE PARTAGÉE, BUREAU WEB
  // (2026-11-28, demande explicite) : mêmes 3 colonnes Commun | Moi |
  // Partenaire que le mois en cours (components/ColonnesPartageBureau, avec
  // en-têtes comme Aperçu), entrées → dépenses → objectifs. Données du partenaire :
  // historiqueMoisPartenaire (EspacePartageContext, déjà chargé, lecture
  // seule). Pour un mois ARCHIVÉ, "Commun" = catégorie présente des 2 côtés
  // ce mois-là (même clé de nom trim+lowercase que fusionnerCategoriesParNom)
  // — l'archive du partenaire ne porte pas son indicateur de partage. Mes
  // cartes restent les cartes interactives existantes ; une ligne commune
  // affiche en plus le montant du partenaire ; ses catégories seules sont en
  // lecture seule. Sans archive du partenaire pour ce mois : disposition
  // habituelle. Mobile : inchangé.
  const snapshotPartenaire = historiqueMoisPartenaire.find(
    (h) => h.mois === mois && h.annee === annee,
  );
  const vuePartageeArchive =
    estBureauWeb &&
    estDansUnEspace &&
    vueActive === "partage" &&
    snapshotPartenaire !== undefined;
  const cleNomArchive = (nom: string) => nom.trim().toLowerCase();
  const prenomPartenaireArchive = membrePartenaire?.prenom || "Partenaire";
  type EnvPartenaireArchive = NonNullable<typeof snapshotPartenaire>["enveloppes"][number];
  type ElementArchive = {
    id: string;
    type: string;
    badge: { texte: string; couleur: string };
    categorie?: { env: (typeof categories)[number]; index: number };
    entree?: { env: (typeof entrees)[number]; index: number };
    partenaire?: EnvPartenaireArchive;
  };
  const elementsArchivePartagee: ElementArchive[] = (() => {
    if (!vuePartageeArchive || !snapshotPartenaire) return [];
    const restants = snapshotPartenaire.enveloppes.filter(
      (e) => e.type !== "Entrée" || e.depense > 0,
    );
    const prendre = (nom: string, entree: boolean) => {
      const i = restants.findIndex(
        (e) =>
          cleNomArchive(e.nom) === cleNomArchive(nom) &&
          (e.type === "Entrée") === entree,
      );
      return i >= 0 ? restants.splice(i, 1)[0] : undefined;
    };
    const badgeCommun = { texte: "Commun", couleur: "#1D9E75" };
    const badgeMoi = { texte: "Moi", couleur: couleurMoi };
    const miens: ElementArchive[] = [
      ...entrees.map((env, index) => {
        const partenaire = prendre(env.nom, true);
        return {
          id: `moi-entree-${env.id || index}`,
          type: "Entrée",
          badge: partenaire ? badgeCommun : badgeMoi,
          entree: { env, index },
          partenaire,
        };
      }),
      ...categories.map((env, index) => {
        const partenaire = prendre(env.nom, false);
        return {
          id: `moi-categorie-${env.id || index}`,
          type: env.type,
          badge: partenaire ? badgeCommun : badgeMoi,
          categorie: { env, index },
          partenaire,
        };
      }),
    ];
    const siens: ElementArchive[] = restants.map((e, i) => ({
      id: `partenaire-${i}-${e.nom}`,
      type: e.type,
      badge: { texte: prenomPartenaireArchive, couleur: couleurPartenaire },
      partenaire: e,
    }));
    return [...miens, ...siens];
  })();
  const montantPartenaireArchive = (e: EnvPartenaireArchive) =>
    e.type === "Entrée"
      ? `+${formaterEuros(e.depense)}`
      : `${formaterEuros(e.depense)} / ${formaterEuros(e.budget)}`;
  const rendreElementArchivePartage = (el: ElementArchive) => (
    <View key={el.id}>
      {el.categorie
        ? rendreCarteCategorieArchive(el.categorie.env, el.categorie.index)
        : el.entree
          ? rendreCarteEntreeArchive(el.entree.env, el.entree.index)
          : el.partenaire && (
              <View
                style={[
                  styles.lignePartenaireArchive,
                  { borderColor: C.carteBorder },
                ]}
              >
                <View
                  style={[
                    styles.pastillePartenaireArchive,
                    { backgroundColor: el.partenaire.couleur },
                  ]}
                />
                <Text
                  style={[styles.nomPartenaireArchive, { color: C.texte }]}
                  numberOfLines={1}
                >
                  {el.partenaire.nom}
                </Text>
                <Text style={[styles.montantPartenaireArchive, { color: C.texteMuted }]}>
                  {montantPartenaireArchive(el.partenaire)}
                </Text>
              </View>
            )}
      {(el.categorie || el.entree) && el.partenaire && (
        <Text style={[styles.partPartenaireArchive, { color: C.texteMuted }]}>
          {prenomPartenaireArchive} : {montantPartenaireArchive(el.partenaire)}
        </Text>
      )}
    </View>
  );
  const colonnesPartageArchive = vuePartageeArchive ? (
    <>
      <Text style={[styles.sectionTitle, { color: C.texteMuted }]}>
        CATÉGORIES DE {MOIS_LABELS[mois].toUpperCase()} {annee}
      </Text>
      {onAjouterDepense && categories.some((e) => e.type === "Variable") && (
        <TouchableOpacity
          onPress={onAjouterDepense}
          activeOpacity={0.7}
          style={[styles.boutonAjoutMoisPasse, { borderColor: C.separateur }]}
          accessibilityRole="button"
          accessibilityLabel={`Ajouter une dépense en ${MOIS_LABELS[mois]} ${annee}`}
        >
          <Ionicons name="add" size={16} color={C.texte} />
          <Text style={{ color: C.texte, fontWeight: "600" }}>
            Ajouter une dépense oubliée
          </Text>
        </TouchableOpacity>
      )}
      <ColonnesPartageBureau
        elements={elementsArchivePartagee}
        rendreCarte={rendreElementArchivePartage}
        objectifsMoi={objectifs.map((o, i) => ({
          id: o.id || `objectif-${i}`,
          nom: o.nom,
          actuel: o.actuel,
          cible: o.cible,
          couleur: PALETTE_COULEURS[i % PALETTE_COULEURS.length],
        }))}
        prenomPartenaire={prenomPartenaireArchive}
        couleurMoi={couleurMoi}
        couleurPartenaire={couleurPartenaire}
      />
    </>
  ) : null;

  // Bloc objectifs extrait tel quel (2026-11-28), réutilisé par la
  // disposition bureau web solo ci-dessous.
  const rendreObjectifsArchive = (margeHaut: number) =>
    objectifs.length > 0 ? (
          <>
            <Text
              style={[
                styles.sectionTitle,
                { color: C.texteMuted, marginTop: margeHaut },
              ]}
            >
              OBJECTIFS
            </Text>
            {objectifs.map((o, i) => {
              const couleur = PALETTE_COULEURS[i % PALETTE_COULEURS.length];
              const pct = o.cible > 0 ? Math.min((o.actuel / o.cible) * 100, 100) : 0;
              return (
                <View key={o.id || `${o.nom}-${i}`} style={[styles.envCard, { backgroundColor: couleur + "22" }]}>
                  <View style={styles.envRow}>
                    <View style={styles.envNomRow}>
                      <View style={[styles.envDot, { backgroundColor: couleur }]} />
                      <Text
                        style={[styles.envNom, { color: C.texte }]}
                        numberOfLines={1}
                      >
                        {o.nom}
                      </Text>
                    </View>
                    <Text style={[styles.envMontant, { color: C.texte }]}>
                      {formaterEuros(o.actuel)} / {formaterEuros(o.cible)}
                    </Text>
                  </View>
                  <BarreProgression
                    pourcentage={pct}
                    couleur={couleur}
                    couleurFond={C.separateur}
                    hauteur={6}
                  />
                </View>
              );
            })}
          </>
    ) : null;

  // RÈGLE (2026-11-28, demande explicite) : mois passé, bureau web, vue
  // SOLO = même disposition qu'Aperçu — pleine largeur, Entrées d'argent
  // puis Dépenses (puis Objectifs), en grilles de 2 cartes par ligne (mêmes
  // cartes qu'avant). Mobile et vue partagée : inchangés.
  const grilleArchive = (cartes: ReactNode[]) => (
    <View style={styles.grilleBureauArchive}>
      {cartes.map((carte, i) => (
        <View key={i} style={styles.celluleGrilleArchive}>
          {carte}
        </View>
      ))}
    </View>
  );
  const dispositionSoloBureauArchive =
    estBureauWeb && !vuePartageeArchive ? (
      <>
        {entrees.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { color: C.texteMuted }]}>
              ENTRÉES D&apos;ARGENT DE {MOIS_LABELS[mois].toUpperCase()} {annee}
            </Text>
            {grilleArchive(
              entrees.map((env, index) => rendreCarteEntreeArchive(env, index)),
            )}
          </>
        )}
        <Text
          style={[
            styles.sectionTitle,
            { color: C.texteMuted, marginTop: entrees.length > 0 ? 20 : 0 },
          ]}
        >
          CATÉGORIES DE {MOIS_LABELS[mois].toUpperCase()} {annee}
        </Text>
        {categories.length === 0 && (
          <Text style={[styles.videTexte, { color: C.texteMuted }]}>
            Aucune catégorie enregistrée ce mois-là.
          </Text>
        )}
        {onAjouterDepense && categories.some((e) => e.type === "Variable") && (
          <TouchableOpacity
            onPress={onAjouterDepense}
            activeOpacity={0.7}
            style={[styles.boutonAjoutMoisPasse, { borderColor: C.separateur }]}
            accessibilityRole="button"
            accessibilityLabel={`Ajouter une dépense en ${MOIS_LABELS[mois]} ${annee}`}
          >
            <Ionicons name="add" size={16} color={C.texte} />
            <Text style={{ color: C.texte, fontWeight: "600" }}>
              Ajouter une dépense oubliée
            </Text>
          </TouchableOpacity>
        )}
        {grilleArchive(
          categories.map((env, index) => rendreCarteCategorieArchive(env, index)),
        )}
        {rendreObjectifsArchive(20)}
      </>
    ) : null;

  return (
    <View style={styles.container}>
      <View style={[styles.bandeau, { backgroundColor: C.fondSecondaire }]}>
        <Ionicons name="time-outline" size={14} color={C.texteMuted} />
        <Text style={[styles.bandeauTexte, { color: C.texteMuted }]}>
          {/* Plus de "lecture seule" (2026-12-13) : un mois archivé
              reste partiellement modifiable (renommer une catégorie, et
              ajouter/corriger une dépense quand l'écran parent le permet,
              P087) — le bandeau contredisait les crayons visibles. */}
          {onModifierDepense || onAjouterDepense
            ? "Mois clôturé — tu peux encore renommer une catégorie ou corriger une dépense"
            : "Mois clôturé — tu peux encore renommer une catégorie"}
        </Text>
      </View>

      <View style={styles.tuiles}>
        <View style={[styles.tuile, { backgroundColor: C.fondSecondaire }]}>
          <Text style={[styles.tuileLabel, { color: C.texteMuted }]}>Dépensé</Text>
          <Text style={[styles.tuileValeur, { color: C.texte }]}>
            {formaterEuros(Math.round(totalDepense))}
          </Text>
        </View>
        <View style={[styles.tuile, { backgroundColor: C.fondSecondaire }]}>
          <Text style={[styles.tuileLabel, { color: C.texteMuted }]}>Reçu</Text>
          <Text style={[styles.tuileValeur, { color: C.vertText }]}>
            {formaterEuros(Math.round(totalRecu))}
          </Text>
        </View>
        <View style={[styles.tuile, { backgroundColor: C.fondSecondaire }]}>
          <Text style={[styles.tuileLabel, { color: C.texteMuted }]}>Épargné</Text>
          <Text style={[styles.tuileValeur, { color: C.vertText }]}>
            {formaterEuros(Math.round(epargne))}
          </Text>
        </View>
      </View>
      <Text style={[styles.disponibleTexte, { color: C.texteMuted }]}>
        Disponible en fin de mois : {formaterEuros(Math.round(disponible))}
      </Text>

      {colonnesPartageArchive ?? dispositionSoloBureauArchive ?? (
      <>
      {/* Bureau web (2026-11-28) : mois passé en 2 colonnes — dépenses |
          entrées d'argent. Mobile : fragments, empilés comme avant. */}
      <LigneBureau actif={estBureauWeb} gap={16}>
      <CelluleBureau actif={estBureauWeb}>
      <Text style={[styles.sectionTitle, { color: C.texteMuted }]}>
        CATÉGORIES DE {MOIS_LABELS[mois].toUpperCase()} {annee}
      </Text>
      {categories.length === 0 && (
        <Text style={[styles.videTexte, { color: C.texteMuted }]}>
          Aucune catégorie enregistrée ce mois-là.
        </Text>
      )}
      {onAjouterDepense && categories.some((e) => e.type === "Variable") && (
        <TouchableOpacity
          onPress={onAjouterDepense}
          activeOpacity={0.7}
          style={[styles.boutonAjoutMoisPasse, { borderColor: C.separateur }]}
          accessibilityRole="button"
          accessibilityLabel={`Ajouter une dépense en ${MOIS_LABELS[mois]} ${annee}`}
        >
          <Ionicons name="add" size={16} color={C.texte} />
          <Text style={{ color: C.texte, fontWeight: "600" }}>
            Ajouter une dépense oubliée
          </Text>
        </TouchableOpacity>
      )}
      {categories.map((env, index) => rendreCarteCategorieArchive(env, index))}

      </CelluleBureau>
      {/* Colonne absente sans entrée ce mois-là (les autres s'élargissent). */}
      <CelluleBureau actif={estBureauWeb && entrees.length > 0}>
      {entrees.length > 0 && (
        <>
          <Text
            style={[
              styles.sectionTitle,
              { color: C.texteMuted, marginTop: estBureauWeb ? 0 : 20 },
            ]}
          >
            ENTRÉES D&apos;ARGENT DE {MOIS_LABELS[mois].toUpperCase()} {annee}
          </Text>
          {entrees.map((env, index) => rendreCarteEntreeArchive(env, index))}
        </>
      )}

      </CelluleBureau>

      {/* Bureau web (révision du 2026-11-28) : objectifs = 3e colonne
          (dépenses | entrées | objectifs), absente sans objectif. Mobile :
          fragment, pleine largeur comme avant. */}
      <CelluleBureau actif={estBureauWeb && objectifs.length > 0}>
      {rendreObjectifsArchive(estBureauWeb ? 0 : 20)}
      </CelluleBureau>
      </LigneBureau>
      </>
      )}
      <View style={{ height: theme === "sombre" ? 20 : 40 }} />

      <Modal
        visible={renommageAncienNom !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRenommageAncienNom(null)}
      >
        {/* RÈGLE À NE JAMAIS CASSER — CORRECTIF DU 2026-09-18 (décision
            produit) : tap en dehors = tente d'enregistrer (comme partout
            ailleurs dans l'app — cf. les fonctions "fermerModal*AvecSauvegarde"
            dans index.tsx/budget.tsx/planning.tsx/profil.tsx), jamais une
            annulation silencieuse — seul le bouton "Annuler" explicite
            annule. confirmerRenommage gère déjà proprement le cas "champ
            vide/inchangé" (ferme sans rien envoyer) et le cas d'échec
            (Alert, modale reste ouverte) — appelée ici telle quelle. */}
        <TouchableOpacity
          style={[styles.modalOverlay, estTablette && { alignItems: "center" }]}
          activeOpacity={1}
          onPress={confirmerRenommage}
        >
          <TouchableOpacity
            style={[
              styles.modalCard,
              { backgroundColor: C.carte },
              styleModaleTablette(estTablette, 480),
            ]}
            activeOpacity={1}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitre, { color: C.texte }]}>
              Renommer la catégorie
            </Text>
            <Text style={[styles.modalSousTitre, { color: C.texteMuted }]}>
              Ce changement s&apos;applique à tous les mois où cette
              catégorie apparaît.
            </Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: C.fondSecondaire, color: C.texte },
              ]}
              value={nouveauNomTemp}
              onChangeText={setNouveauNomTemp}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={confirmerRenommage}
            />
            <View style={styles.modalBoutons}>
              <TouchableOpacity
                style={styles.btnAnnuler}
                onPress={() => setRenommageAncienNom(null)}
                activeOpacity={0.7}
              >
                <Text style={[styles.btnAnnulerTexte, { color: C.texteMuted }]}>
                  Annuler
                </Text>
              </TouchableOpacity>
              <BoutonPrincipal
                style={[styles.btnValider, { backgroundColor: C.hero }]}
                onPress={confirmerRenommage}
                disabled={renommageEnCours}
              >
                <Text style={styles.btnValiderTexte}>
                  {renommageEnCours ? "..." : "Enregistrer"}
                </Text>
              </BoutonPrincipal>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  boutonAjoutMoisPasse: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  container: { paddingBottom: 20 },
  bandeau: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 16,
    alignSelf: "flex-start",
  },
  bandeauTexte: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  tuiles: { flexDirection: "row", gap: 10, marginBottom: 10 },
  tuile: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  tuileLabel: { fontSize: 11, fontWeight: "600", marginBottom: 6 },
  tuileValeur: { fontSize: 16, fontWeight: "700" },
  disponibleTexte: { fontSize: 12, fontWeight: "500", marginBottom: 20 },
  // Mois passé en vue partagée (bureau web) : catégorie du partenaire seul,
  // lecture seule.
  // Mois passé, bureau web solo : grille de 2 cartes par ligne (Aperçu).
  grilleBureauArchive: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  celluleGrilleArchive: { width: "49%" },
  lignePartenaireArchive: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  pastillePartenaireArchive: { width: 10, height: 10, borderRadius: 5 },
  nomPartenaireArchive: { flex: 1, fontSize: 14, fontWeight: "600" },
  montantPartenaireArchive: { fontSize: 13, fontWeight: "600" },
  partPartenaireArchive: { fontSize: 12, fontWeight: "600", marginTop: -4, marginBottom: 8 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    marginBottom: 12,
    marginTop: 4,
  },
  videTexte: { fontSize: 13, textAlign: "center", paddingVertical: 20 },
  envCard: { borderRadius: 16, padding: 18, marginBottom: 10 },
  // RÈGLE : badge gris discret (P052, décision produit du 2026-09-18) —
  // JAMAIS de couleur d'alerte ici, une catégorie supprimée n'est pas une
  // erreur. Même esprit que EspaceDissousBanner.tsx (teal neutre) mais en
  // gris, cohérent avec le reste des textes secondaires (C.texteMuted).
  badgeSupprimee: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexShrink: 0,
  },
  badgeSupprimeeTexte: { fontSize: 10, fontWeight: "600" },
  envRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 11,
  },
  envNom: { fontSize: 16, fontWeight: "700", flexShrink: 1 },
  envNomRow: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, marginRight: 8 },
  envDot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  envRowRight: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 },
  envMontant: { fontSize: 14, fontWeight: "700", flexShrink: 0 },
  chevron: { fontSize: 14, fontWeight: "700" },
  envBarBg: { height: 6, borderRadius: 3, overflow: "hidden" },
  envBarFill: { height: "100%", borderRadius: 3 },
  envDeltaTexte: { fontSize: 11, fontWeight: "500", marginTop: 8 },
  txListe: { marginTop: 14, paddingTop: 14, borderTopWidth: 0.5 },
  txVide: { fontSize: 13, textAlign: "center", paddingVertical: 10 },
  txLigne: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: 8,
  },
  txNom: { fontSize: 13, fontWeight: "600" },
  txDate: { fontSize: 11 },
  txMontant: { fontSize: 13, fontWeight: "700" },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.3)",
    justifyContent: "center",
    padding: 24,
  },
  modalCard: { borderRadius: 20, padding: 22 },
  modalTitre: { fontSize: 17, fontWeight: "700", marginBottom: 6 },
  modalSousTitre: { fontSize: 12, lineHeight: 17, marginBottom: 16 },
  input: { borderRadius: 13, padding: 14, fontSize: 16 },
  modalBoutons: { flexDirection: "row", gap: 10, marginTop: 16 },
  btnAnnuler: { flex: 1, padding: 15, alignItems: "center" },
  btnAnnulerTexte: { fontSize: 15, fontWeight: "600" },
  btnValider: { flex: 1, borderRadius: 13, padding: 15, alignItems: "center" },
  btnValiderTexte: { fontSize: 15, color: "#FFFFFF", fontWeight: "700" },
});
