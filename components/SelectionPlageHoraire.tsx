import { ReactNode, useEffect, useState } from "react";
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import * as Haptics from "expo-haptics";
import { Text } from "../app/Texte";

// RÈGLE À NE JAMAIS CASSER — SÉLECTION D'UNE PLAGE HORAIRE (Planning,
// 2026-12-13, demande explicite) : glisser sur une colonne de jour pour
// créer un événement avec début et durée préremplis.
// - Mobile natif : appui long (400 ms) puis glisser. Si le doigt
//   bouge avant, le geste échoue et le ScrollView défile normalement — ne
//   JAMAIS retirer activateAfterLongPress sur tactile. Bureau web (souris) :
//   glisser direct. Web mobile : sélection désactivée (touch-action, cf.
//   plus bas), le tap reste.
// - Début aligné sur 15 min (colonne `heure` = time). Durée en HEURES
//   ENTIÈRES, 1 h minimum : la colonne `evenements.duree` est un INTEGER en
//   production (vérifié le 2026-12-13) — une durée décimale serait refusée
//   à la sauvegarde. Ne passer à un pas plus fin qu'après une migration
//   integer → numeric.
// - Fin bornée à 24h00 (jamais de débordement sur le jour suivant) ;
//   remonter au-dessus du début annule la sélection (rien ne s'ouvre).
// - Défilement automatique près des bords haut/bas du ScrollView.
// Présentation + geste uniquement : aucune écriture (la création passe par
// le pop-up existant).
const PAS_DEBUT_MIN = 15;
const MINUTES_JOUR = 24 * 60;
const ZONE_DEFILEMENT = 70;
const VITESSE_MAX_DEFILEMENT = 14;

type Selection = { debut: number; duree: number; annulee: boolean };

export function formaterMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}h${String(m).padStart(2, "0")}`;
}

type Config = {
  hauteurHeure: number;
  lireDecalageScroll: () => number;
  defilerVers: (y: number) => void;
  mesurerVue: (rappel: (haut: number, hauteur: number) => void) => void;
  afficher: (s: Selection | null) => void;
  finSelection: () => void;
};

// État mutable du geste, hors du rendu React (instance stable, créée une
// fois via useState) : les callbacks RNGH n'y accèdent que par méthodes.
class ControleurSelection {
  actif = false;
  debut = 0;
  duree = 1;
  annulee = false;
  hautColonneFenetre = 0;
  decalageInitial = 0;
  decalageCible = 0;
  dernierYAbsolu = 0;
  hautVue: number | null = null;
  hauteurVue = 0;
  minuterie: ReturnType<typeof setInterval> | null = null;
  cfg: Config | null = null;

  demarrer(y: number, yAbsolu: number, cfg: Config) {
    this.cfg = cfg;
    const debutBrut =
      Math.floor(((y / cfg.hauteurHeure) * 60) / PAS_DEBUT_MIN) * PAS_DEBUT_MIN;
    this.actif = true;
    this.annulee = false;
    this.debut = Math.min(MINUTES_JOUR - 60, Math.max(0, debutBrut));
    this.duree = 1;
    this.hautColonneFenetre = yAbsolu - y;
    this.decalageInitial = cfg.lireDecalageScroll();
    this.decalageCible = this.decalageInitial;
    this.dernierYAbsolu = yAbsolu;
    this.hautVue = null;
    cfg.mesurerVue((haut, hauteur) => {
      this.hautVue = haut;
      this.hauteurVue = hauteur;
    });
    this.arreterDefilement();
    this.minuterie = setInterval(() => this.tick(), 16);
    cfg.afficher({ debut: this.debut, duree: 1, annulee: false });
  }

  deplacer(yAbsolu: number) {
    this.dernierYAbsolu = yAbsolu;
    this.mettreAJour();
  }

  // Renvoie la plage retenue, ou null (annulée / pas démarrée).
  terminer(): { debut: number; duree: number } | null {
    return this.actif && !this.annulee ? { debut: this.debut, duree: this.duree } : null;
  }

  // true si une sélection était en cours.
  finaliser(): boolean {
    this.arreterDefilement();
    const etaitActif = this.actif;
    this.actif = false;
    if (etaitActif) this.cfg?.afficher(null);
    return etaitActif;
  }

  // Démontage en pleine sélection (changement de vue/semaine) : onFinalize
  // peut ne jamais partir — on relâche quand même scroll et swipe d'onglet.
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

  private mettreAJour() {
    const cfg = this.cfg;
    if (!cfg || !this.actif || this.annulee) return;
    const yColonne =
      this.dernierYAbsolu - this.hautColonneFenetre + (this.decalageCible - this.decalageInitial);
    const minutes = (yColonne / cfg.hauteurHeure) * 60;
    if (minutes < this.debut - 5) {
      this.annulee = true;
      this.arreterDefilement();
      cfg.afficher({ debut: this.debut, duree: this.duree, annulee: true });
      return;
    }
    const maxDuree = Math.max(1, Math.floor((MINUTES_JOUR - this.debut) / 60));
    // ceil : le bloc englobe toujours le doigt.
    const duree = Math.min(maxDuree, Math.max(1, Math.ceil((minutes - this.debut) / 60)));
    if (duree !== this.duree) {
      this.duree = duree;
      cfg.afficher({ debut: this.debut, duree, annulee: false });
    }
  }

  private tick() {
    const cfg = this.cfg;
    if (!cfg || !this.actif || this.annulee || this.hautVue === null) return;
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
  onDebutSelection,
  onFinSelection,
  onSelection,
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
  onDebutSelection: () => void;
  onFinSelection: () => void;
  // debutMinutes depuis minuit, dureeHeures entière ≥ 1.
  onSelection: (debutMinutes: number, dureeHeures: number) => void;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [ctrl] = useState(() => new ControleurSelection());
  useEffect(() => () => ctrl.demonter(), [ctrl]);

  const cfg: Config = {
    hauteurHeure,
    lireDecalageScroll,
    defilerVers,
    mesurerVue,
    afficher: setSelection,
    finSelection: onFinSelection,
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
      ctrl.demarrer(e.y, e.absoluteY, cfg);
      onDebutSelection();
      if (appuiLong && Platform.OS !== "web") {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    })
    .onUpdate((e) => ctrl.deplacer(e.absoluteY))
    .onEnd(() => {
      const plage = ctrl.terminer();
      if (plage) onSelection(plage.debut, plage.duree);
    })
    .onFinalize(() => {
      if (ctrl.finaliser()) onFinSelection();
    });

  return (
    <GestureDetector gesture={geste}>
      <View style={[style, Platform.OS === "web" && styles.sansSelectionTexte]}>
        {children}
        {selection && !selection.annulee && (
          <View
            pointerEvents="none"
            style={[
              styles.bloc,
              {
                top: (selection.debut / 60) * hauteurHeure,
                height: selection.duree * hauteurHeure,
                backgroundColor: couleur + "33",
                borderColor: couleur,
              },
            ]}
          >
            <Text style={[styles.libelle, { color: couleur }]} numberOfLines={1}>
              {formaterMinutes(selection.debut)} – {formaterMinutes(selection.debut + selection.duree * 60)}
            </Text>
          </View>
        )}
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
  sansSelectionTexte: { userSelect: "none" } as ViewStyle,
});
