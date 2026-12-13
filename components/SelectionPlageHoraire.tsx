import { ReactNode, useEffect, useState } from "react";
import { LayoutChangeEvent, Platform, StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import { Text } from "../app/Texte";

// RÈGLE À NE JAMAIS CASSER — GESTE DE COLONNE DU PLANNING (2026-12-13,
// demandes explicites) : UN SEUL geste par colonne de jour, qui décide au
// démarrage entre deux modes selon le point de départ :
//   - sur une carte d'événement → DÉPLACEMENT de l'événement ;
//   - ailleurs → SÉLECTION d'une plage horaire (création).
// Un seul geste = jamais deux reconnaisseurs qui se disputent le toucher.
// - Mobile natif : appui long (400 ms) puis glisser. Si le doigt bouge
//   avant, le geste échoue et le ScrollView défile normalement — ne JAMAIS
//   retirer activateAfterLongPress sur tactile. Bureau web (souris) :
//   glisser direct. Web mobile : geste désactivé (touch-action, cf. plus
//   bas), tap et défilement inchangés.
// - Sélection : début aligné sur 15 min, durée en HEURES ENTIÈRES, 1 h
//   minimum (`evenements.duree` est un INTEGER en production, vérifié le
//   2026-12-13 — ne passer à un pas plus fin qu'après une migration
//   integer → numeric) ; fin bornée à 24h00. Remonter de plus de 15 min au-dessus
//   du départ annule VISIBLEMENT (bloc gris « Relâche pour annuler »),
//   redescendre réactive. Relâcher sur une plage valide ouvre TOUJOURS le
//   pop-up (onEnd ; filet dans onFinalize sur web, jamais deux fois grâce
//   à `transmise` — correctif du 2026-12-13 « le bloc disparaît, rien ne
//   s'ouvre »). Sur natif, une annulation système n'ouvre/n'écrit rien.
// - Déplacement : fantôme de l'événement, heure d'arrivée alignée sur
//   15 min (sauf micro-mouvement : heure d'origine gardée), durée inchangée, jamais au-delà de 24h00. Changement de jour
//   seulement dans la plage `decalagesJoursPermis` (vue Semaine) ; relâcher
//   hors de la grille annule (fantôme gris). Un événement non déplaçable
//   (`blocage` renseigné par l'appelant : financier, récurrent, du
//   partenaire, automatique, invité) affiche un fantôme gris verrouillé et
//   n'est JAMAIS transmis — l'appelant revérifie de toute façon avant
//   d'écrire.
// - Défilement automatique près des bords haut/bas du ScrollView.
// Présentation + geste uniquement : aucune écriture ici.
const PAS_MIN = 15;
const MINUTES_JOUR = 24 * 60;
const ZONE_DEFILEMENT = 70;
const VITESSE_MAX_DEFILEMENT = 14;
const TOLERANCE_ANNULATION_MIN = 15;
const COULEUR_ANNULEE = "#8A94A6";

export type CibleDeplacement = {
  id: string;
  // Ligne `evenements` source (absente pour un événement automatique).
  evenementId?: string;
  top: number;
  height: number;
  // Pourcentages de la largeur de colonne (calculerPositions).
  left: string;
  width: string;
  debutMinutes: number;
  dureeHeures: number;
  nom: string;
  couleur: string;
  // null = déplaçable ; sinon raison courte affichée sur le fantôme.
  blocage: string | null;
};

type Affichage =
  | { mode: "selection"; debut: number; duree: number; annulee: boolean }
  | {
      mode: "deplacement";
      cible: CibleDeplacement;
      debut: number;
      decalageJours: number;
      horsGrille: boolean;
    };

export function formaterMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}h${String(m).padStart(2, "0")}`;
}

function pourcentage(valeur: string): number {
  const n = parseFloat(valeur);
  return Number.isFinite(n) ? n / 100 : 0;
}

type Config = {
  hauteurHeure: number;
  largeurColonne: number;
  cibles: CibleDeplacement[];
  decalagesJoursPermis: [number, number];
  lireDecalageScroll: () => number;
  defilerVers: (y: number) => void;
  mesurerVue: (rappel: (haut: number, hauteur: number) => void) => void;
  afficher: (a: Affichage | null) => void;
  finSelection: () => void;
};

type Resultat =
  | { mode: "selection"; debut: number; duree: number }
  | { mode: "deplacement"; cible: CibleDeplacement; debut: number; decalageJours: number };

// État mutable du geste, hors du rendu React (instance stable, créée une
// fois via useState) : les callbacks RNGH n'y accèdent que par méthodes.
class ControleurGeste {
  actif = false;
  mode: "selection" | "deplacement" = "selection";
  // Sélection
  debut = 0;
  duree = 1;
  annulee = false;
  minutesDepart = 0;
  // Déplacement
  cible: CibleDeplacement | null = null;
  ecartPrise = 0;
  minutesDoigtDepart = 0;
  debutDeplace = 0;
  decalageJours = 0;
  horsGrille = false;
  // Commun
  transmise = false;
  hautColonneFenetre = 0;
  gaucheColonneFenetre = 0;
  decalageInitial = 0;
  decalageCible = 0;
  dernierXAbsolu = 0;
  dernierYAbsolu = 0;
  hautVue: number | null = null;
  hauteurVue = 0;
  minuterie: ReturnType<typeof setInterval> | null = null;
  cfg: Config | null = null;

  demarrer(x: number, y: number, xAbsolu: number, yAbsolu: number, cfg: Config) {
    this.cfg = cfg;
    this.actif = true;
    this.transmise = false;
    this.hautColonneFenetre = yAbsolu - y;
    this.gaucheColonneFenetre = xAbsolu - x;
    this.decalageInitial = cfg.lireDecalageScroll();
    this.decalageCible = this.decalageInitial;
    this.dernierXAbsolu = xAbsolu;
    this.dernierYAbsolu = yAbsolu;
    this.hautVue = null;
    cfg.mesurerVue((haut, hauteur) => {
      this.hautVue = haut;
      this.hauteurVue = hauteur;
    });

    const minutesDoigt = (y / cfg.hauteurHeure) * 60;
    // Carte touchée : la dernière rendue (au-dessus) d'abord.
    const cible = [...cfg.cibles].reverse().find((c) => {
      const gauche = pourcentage(c.left) * cfg.largeurColonne;
      const largeur = pourcentage(c.width) * cfg.largeurColonne;
      return y >= c.top && y <= c.top + c.height && x >= gauche && x <= gauche + largeur;
    });

    if (cible) {
      this.mode = "deplacement";
      this.cible = cible;
      this.ecartPrise = minutesDoigt - cible.debutMinutes;
      this.minutesDoigtDepart = minutesDoigt;
      this.debutDeplace = cible.debutMinutes;
      this.decalageJours = 0;
      this.horsGrille = false;
    } else {
      this.mode = "selection";
      this.cible = null;
      this.annulee = false;
      this.minutesDepart = minutesDoigt;
      const debutBrut = Math.floor(minutesDoigt / PAS_MIN) * PAS_MIN;
      this.debut = Math.min(MINUTES_JOUR - 60, Math.max(0, debutBrut));
      this.duree = 1;
    }
    this.arreterDefilement();
    this.minuterie = setInterval(() => this.tick(), 16);
    this.publier();
  }

  deplacer(xAbsolu: number, yAbsolu: number) {
    this.dernierXAbsolu = xAbsolu;
    this.dernierYAbsolu = yAbsolu;
    this.mettreAJour();
  }

  // Résultat à transmettre, ou null (annulé, bloqué, inchangé, déjà
  // transmis).
  terminer(): Resultat | null {
    if (!this.actif || this.transmise) return null;
    if (this.mode === "selection") {
      if (this.annulee) return null;
      this.transmise = true;
      return { mode: "selection", debut: this.debut, duree: this.duree };
    }
    const cible = this.cible;
    if (!cible || cible.blocage || this.horsGrille) return null;
    if (this.debutDeplace === cible.debutMinutes && this.decalageJours === 0) return null;
    this.transmise = true;
    return {
      mode: "deplacement",
      cible,
      debut: this.debutDeplace,
      decalageJours: this.decalageJours,
    };
  }

  // Fin du geste ; renvoie aussi le résultat non encore transmis (filet de
  // sécurité si RNGH finalise sans passer par onEnd).
  finaliser(): { etaitActif: boolean; resultat: Resultat | null } {
    this.arreterDefilement();
    const resultat = this.terminer();
    const etaitActif = this.actif;
    this.actif = false;
    if (etaitActif) this.cfg?.afficher(null);
    return { etaitActif, resultat };
  }

  // Démontage en plein geste (changement de vue/semaine) : onFinalize peut
  // ne jamais partir — on relâche quand même scroll et swipe d'onglet.
  demonter() {
    this.arreterDefilement();
    if (this.actif) {
      this.actif = false;
      this.cfg?.finSelection();
    }
  }

  arreterDefilement() {
    if (this.minuterie) clearInterval(this.minuterie);
    this.minuterie = null;
  }

  private publier() {
    const cfg = this.cfg;
    if (!cfg) return;
    if (this.mode === "selection") {
      cfg.afficher({ mode: "selection", debut: this.debut, duree: this.duree, annulee: this.annulee });
    } else if (this.cible) {
      cfg.afficher({
        mode: "deplacement",
        cible: this.cible,
        debut: this.debutDeplace,
        decalageJours: this.decalageJours,
        horsGrille: this.horsGrille,
      });
    }
  }

  private mettreAJour() {
    const cfg = this.cfg;
    if (!cfg || !this.actif) return;
    const yColonne =
      this.dernierYAbsolu - this.hautColonneFenetre + (this.decalageCible - this.decalageInitial);
    const minutes = (yColonne / cfg.hauteurHeure) * 60;

    if (this.mode === "selection") {
      const annulee = minutes < this.minutesDepart - TOLERANCE_ANNULATION_MIN;
      const maxDuree = Math.max(1, Math.floor((MINUTES_JOUR - this.debut) / 60));
      // ceil : le bloc englobe toujours le doigt.
      const duree = annulee
        ? this.duree
        : Math.min(maxDuree, Math.max(1, Math.ceil((minutes - this.debut) / 60)));
      if (annulee !== this.annulee || duree !== this.duree) {
        this.annulee = annulee;
        this.duree = duree;
        this.publier();
      }
      return;
    }

    const cible = this.cible;
    if (!cible || cible.blocage) return;
    const dureeMin = cible.dureeHeures * 60;
    // Micro-mouvement (moins d'un demi-pas) : l'heure d'ORIGINE est gardée,
    // même non alignée (« 14h10 ») — jamais réécrite sans intention.
    const debut =
      Math.abs(minutes - this.minutesDoigtDepart) < PAS_MIN / 2
        ? cible.debutMinutes // ni arrondi ni borne : rien ne change
        : Math.min(
            Math.max(0, MINUTES_JOUR - dureeMin),
            Math.max(0, Math.round((minutes - this.ecartPrise) / PAS_MIN) * PAS_MIN),
          );
    const xColonne = this.dernierXAbsolu - this.gaucheColonneFenetre;
    const largeur = cfg.largeurColonne || 1;
    const decalageJours = Math.floor(xColonne / largeur);
    const [minJ, maxJ] = cfg.decalagesJoursPermis;
    const horsGrille =
      decalageJours < minJ ||
      decalageJours > maxJ ||
      yColonne < 0 ||
      yColonne > (MINUTES_JOUR / 60) * cfg.hauteurHeure;
    const jours = Math.min(maxJ, Math.max(minJ, decalageJours));
    if (debut !== this.debutDeplace || jours !== this.decalageJours || horsGrille !== this.horsGrille) {
      this.debutDeplace = debut;
      this.decalageJours = jours;
      this.horsGrille = horsGrille;
      this.publier();
    }
  }

  private tick() {
    const cfg = this.cfg;
    if (!cfg || !this.actif || this.hautVue === null) return;
    if (this.mode === "selection" && this.annulee) return;
    if (this.mode === "deplacement" && (!this.cible || this.cible.blocage)) return;
    const haut = this.hautVue;
    const bas = this.hautVue + this.hauteurVue;
    const y = this.dernierYAbsolu;
    let delta = 0;
    if (y < haut + ZONE_DEFILEMENT) {
      delta = -VITESSE_MAX_DEFILEMENT * Math.min(1, (haut + ZONE_DEFILEMENT - y) / ZONE_DEFILEMENT);
    } else if (y > bas - ZONE_DEFILEMENT) {
      delta = VITESSE_MAX_DEFILEMENT * Math.min(1, (y - (bas - ZONE_DEFILEMENT)) / ZONE_DEFILEMENT);
    }
    if (delta === 0) return;
    const max = Math.max(0, (MINUTES_JOUR / 60) * cfg.hauteurHeure - this.hauteurVue + 40);
    const cible = Math.min(max, Math.max(0, this.decalageCible + delta));
    if (cible === this.decalageCible) return;
    this.decalageCible = cible;
    cfg.defilerVers(cible);
    this.mettreAJour();
  }
}

export function SelectionPlageHoraire({
  hauteurHeure,
  appuiLong,
  lireDecalageScroll,
  defilerVers,
  mesurerVue,
  couleur,
  cibles = [],
  decalagesJoursPermis = [0, 0],
  libelleJour,
  onDebutSelection,
  onFinSelection,
  onSelection,
  onDeplacer,
  style,
  children,
}: {
  hauteurHeure: number;
  // false sur bureau web (souris) : glisser direct, sans appui long.
  appuiLong: boolean;
  // Décalage vertical courant du ScrollView parent, défilement
  // programmatique, et cadre du ScrollView dans la fenêtre (défilement auto).
  lireDecalageScroll: () => number;
  defilerVers: (y: number) => void;
  mesurerVue: (rappel: (haut: number, hauteur: number) => void) => void;
  couleur: string;
  // Cartes d'événement de la colonne (déplacement).
  cibles?: CibleDeplacement[];
  // Décalages de jour autorisés [min, max] (Jour : [0, 0]).
  decalagesJoursPermis?: [number, number];
  // Libellé du jour d'arrivée pour un décalage ≠ 0 (ex. « mar. 15 »).
  libelleJour?: (decalageJours: number) => string;
  onDebutSelection: () => void;
  onFinSelection: () => void;
  // debutMinutes depuis minuit, dureeHeures entière ≥ 1.
  onSelection: (debutMinutes: number, dureeHeures: number) => void;
  onDeplacer?: (cible: CibleDeplacement, debutMinutes: number, decalageJours: number) => void;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const [affichage, setAffichage] = useState<Affichage | null>(null);
  const [largeurColonne, setLargeurColonne] = useState(0);
  const [ctrl] = useState(() => new ControleurGeste());
  useEffect(() => () => ctrl.demonter(), [ctrl]);

  const cfg: Config = {
    hauteurHeure,
    largeurColonne,
    cibles,
    decalagesJoursPermis,
    lireDecalageScroll,
    defilerVers,
    mesurerVue,
    afficher: setAffichage,
    finSelection: onFinSelection,
  };

  const transmettre = (r: Resultat) => {
    if (r.mode === "selection") onSelection(r.debut, r.duree);
    else onDeplacer?.(r.cible, r.debut, r.decalageJours);
  };

  // Web mobile (tactile, appuiLong sur web) : DÉSACTIVÉ — RNGH web pose
  // `touch-action: none` sur la vue de tout handler activé
  // (GestureHandlerWebDelegate.setTouchAction), ce qui couperait le
  // défilement tactile de toute la grille dans le navigateur. Désactivé,
  // RNGH restaure le touch-action d'origine : tap et scroll inchangés.
  let geste = Gesture.Pan()
    .runOnJS(true)
    .enabled(!(Platform.OS === "web" && appuiLong));
  geste = appuiLong ? geste.activateAfterLongPress(400) : geste.minDistance(4);
  geste = geste
    .onStart((e) => {
      ctrl.demarrer(e.x, e.y, e.absoluteX, e.absoluteY, cfg);
      onDebutSelection();
      if (appuiLong && Platform.OS !== "web") {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    })
    .onUpdate((e) => ctrl.deplacer(e.absoluteX, e.absoluteY))
    // RNGH appelle aussi onEnd sur une annulation (succès = false, ex.
    // appel entrant en plein glisser) : rien n'est transmis dans ce cas.
    .onEnd((_e, succes) => {
      if (!succes) return;
      const r = ctrl.terminer();
      if (r) transmettre(r);
    })
    .onFinalize(() => {
      const { etaitActif, resultat } = ctrl.finaliser();
      // Filet limité au web : sur natif, une interruption système (appel,
      // geste système) doit rester un abandon.
      if (resultat && Platform.OS === "web") transmettre(resultat);
      if (etaitActif) onFinSelection();
    });

  const surLayout = (e: LayoutChangeEvent) => setLargeurColonne(e.nativeEvent.layout.width);

  let superposition: ReactNode = null;
  if (affichage?.mode === "selection") {
    superposition = (
      <View
        pointerEvents="none"
        style={[
          styles.bloc,
          {
            top: (affichage.debut / 60) * hauteurHeure,
            height: affichage.duree * hauteurHeure,
            backgroundColor: affichage.annulee ? COULEUR_ANNULEE + "22" : couleur + "33",
            borderColor: affichage.annulee ? COULEUR_ANNULEE : couleur,
            borderStyle: affichage.annulee ? "dashed" : "solid",
          },
        ]}
      >
        {/* Annulation visible, jamais silencieuse. */}
        <Text
          style={[styles.libelle, { color: affichage.annulee ? COULEUR_ANNULEE : couleur }]}
          numberOfLines={1}
        >
          {affichage.annulee
            ? "Relâche pour annuler"
            : `${formaterMinutes(affichage.debut)} – ${formaterMinutes(affichage.debut + affichage.duree * 60)}`}
        </Text>
      </View>
    );
  } else if (affichage?.mode === "deplacement") {
    const { cible, debut, decalageJours, horsGrille } = affichage;
    const gris = !!cible.blocage || horsGrille;
    const teinte = gris ? COULEUR_ANNULEE : cible.couleur;
    const jour = decalageJours !== 0 && libelleJour ? `${libelleJour(decalageJours)} · ` : "";
    const texte = cible.blocage
      ? `🔒 ${cible.blocage}`
      : horsGrille
        ? "Relâche pour annuler"
        : `${jour}${formaterMinutes(debut)} – ${formaterMinutes(debut + cible.dureeHeures * 60)}`;
    superposition = (
      <View
        pointerEvents="none"
        style={[
          styles.bloc,
          {
            top: cible.blocage ? cible.top : (debut / 60) * hauteurHeure,
            height: cible.blocage ? cible.height : Math.max(cible.dureeHeures * hauteurHeure - 4, 36),
            transform: [{ translateX: decalageJours * largeurColonne }],
            backgroundColor: teinte + "33",
            borderColor: teinte,
            borderStyle: gris ? "dashed" : "solid",
            opacity: 0.92,
          },
        ]}
      >
        <Text style={[styles.libelle, { color: teinte }]} numberOfLines={1}>
          {cible.nom}
        </Text>
        <Text style={[styles.sousLibelle, { color: teinte }]} numberOfLines={1}>
          {texte}
        </Text>
      </View>
    );
  }

  return (
    <GestureDetector gesture={geste}>
      <View
        onLayout={surLayout}
        style={[
          style,
          Platform.OS === "web" && styles.sansSelectionTexte,
          // Le fantôme peut passer sur les colonnes voisines (Semaine) :
          // la colonne active passe au-dessus de ses sœurs.
          affichage && styles.auPremierPlan,
        ]}
      >
        {children}
        {superposition}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  bloc: {
    position: "absolute",
    left: 2,
    right: 2,
    borderRadius: 8,
    borderWidth: 1.5,
    paddingHorizontal: 6,
    paddingVertical: 3,
    zIndex: 50,
  },
  libelle: { fontSize: 11, fontWeight: "700" },
  sousLibelle: { fontSize: 10, fontWeight: "600", marginTop: 1 },
  auPremierPlan: { zIndex: 20 },
  sansSelectionTexte: { userSelect: "none" } as ViewStyle,
});
