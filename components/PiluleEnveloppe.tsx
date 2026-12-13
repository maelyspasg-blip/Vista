import { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import Pencil from "lucide-react-native/icons/pencil";
import { Text } from "../app/Texte";
import { useTheme } from "../app/ThemeContext";
import { estFixePayee } from "./MontantFixe";
import { formaterEuros } from "../utils/montant";
import { parseDateFixeLocale } from "../utils/dateOnly";
import {
  ICONE_ENVELOPPE_PAR_DEFAUT,
  ICONES_ENVELOPPE,
  NomIconeEnveloppe,
} from "../utils/iconeEnveloppe";
import { COULEUR_ICONE_ENVELOPPE, IconeLucide } from "./IconeEnveloppe";

// RÈGLE À NE JAMAIS CASSER — CARTE "PILULE" (2026-11-29 bureau web ;
// étendue au mobile et au web mobile le 2026-12-13, demande explicite —
// Aperçu, Budget, vue partagée) : bloc coloré de 36px à gauche (couleur
// ENREGISTRÉE de l'enveloppe, icône Lucide centrée, sombre ou claire
// selon le ruban — cf. couleurIconeSurRuban), puis corps. EnTetePilule
// (nom 13px 600, ligne montant 15px 700 + pourcentage, barre 2px) reste
// réservé au bureau web : sur mobile, le corps garde le contenu mobile
// existant (montants, dépli, historique). Couleur du montant : neutre
// ≤ 80 %, orange 81–99 %, rouge ≥ 100 % (barre : vert/orange/rouge). Dépense fixe : "✓ montant" en
// vert une fois réglée (sinon montant prévu, sans ✓), jamais de barre ni
// de pourcentage. Entrée : montant en vert, pas de barre. Présentation
// pure : aucune écriture Supabase.
export const VERT_PILULE = "#1D9E75";
export const ORANGE_PILULE = "#D47C3A";
export const ROUGE_PILULE = "#E05C4B";

// RÈGLE À NE JAMAIS CASSER — COULEUR D'UN MONTANT (2026-12-13) : un montant
// est NEUTRE par défaut ; rouge, orange et vert sont réservés aux statuts —
// dépassement (≥ 100 %), proche du plafond (> 80 %), payé/reçu. La couleur
// de catégorie ne va que sur l'icône, le ruban ou le point, jamais sur un
// montant. Mêmes seuils que couleurSelonPourcentage (barre de progression).
export function couleurMontantStatut(
  depense: number,
  budget: number,
  neutre: string,
): string {
  if (budget <= 0) return neutre;
  // Arrondi comme le "%" affiché : jamais "100 %" en orange.
  const pct = Math.round((depense / budget) * 100);
  if (pct >= 100) return ROUGE_PILULE;
  if (pct > 80) return ORANGE_PILULE;
  return neutre;
}

export function couleurSelonPourcentage(pct: number): string {
  if (pct >= 100) return ROUGE_PILULE;
  if (pct > 80) return ORANGE_PILULE;
  return VERT_PILULE;
}

// Icône sombre (#1F3D36) ou claire (blanc) : celle qui contraste le plus
// avec le ruban (ratio WCAG). Vérifié le 2026-12-13 sur la palette
// (app/ColorPicker.tsx) : ≥ 3,48:1 partout (seuil WCAG 1.4.11 : 3:1). Le
// ruban garde la couleur enregistrée quel que soit le thème, donc le
// choix vaut pour le clair comme pour le sombre.
const ICONE_CLAIRE_RUBAN = "#FFFFFF";
function luminance(hex: string): number | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const canaux = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const [r, g, b] = canaux.map((v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contraste(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
export function couleurIconeSurRuban(couleurRuban: string): string {
  const fond = luminance(couleurRuban);
  const sombre = luminance(COULEUR_ICONE_ENVELOPPE);
  if (fond === null || sombre === null) return COULEUR_ICONE_ENVELOPPE;
  return contraste(fond, sombre) >= contraste(fond, 1)
    ? COULEUR_ICONE_ENVELOPPE
    : ICONE_CLAIRE_RUBAN;
}

type DonneesPilule = {
  nom: string;
  type: "Fixe" | "Variable" | "Entrée";
  depense: number;
  budget: number;
  payee?: boolean;
  dateFixe?: string;
};

// Conteneur : bloc coloré à gauche (pleine hauteur) + corps (children).
// `onAppuiLongIcone` (mobile, Budget) : appui long sur le ruban = choisir
// l'icône ; `onAppuiIcone` reproduit alors l'action de la carte (le
// Touchable du ruban capte le tap). Sans eux : affichage seul.
export function PiluleEnveloppe({
  couleur,
  icone,
  children,
  onAppuiIcone,
  onAppuiLongIcone,
  libelleIcone,
}: {
  couleur: string;
  icone: NomIconeEnveloppe;
  children: ReactNode;
  onAppuiIcone?: () => void;
  onAppuiLongIcone?: () => void;
  libelleIcone?: string;
}) {
  const styleBloc = [styles.bloc, { backgroundColor: couleur }];
  const iconeRuban = <IconeLucide nom={icone} couleur={couleurIconeSurRuban(couleur)} />;
  return (
    <View style={styles.pilule}>
      {onAppuiLongIcone ? (
        <TouchableOpacity
          style={styleBloc}
          onPress={onAppuiIcone}
          onLongPress={onAppuiLongIcone}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={libelleIcone}
          accessibilityHint="Appui long pour changer l'icône"
        >
          {iconeRuban}
        </TouchableOpacity>
      ) : (
        <View style={styleBloc}>{iconeRuban}</View>
      )}
      <View style={styles.corps}>{children}</View>
    </View>
  );
}

// En-tête du corps : nom, montant + %, barre.
export function EnTetePilule({
  donnees,
  icone,
  onModifierIcone,
  droite,
}: {
  donnees: DonneesPilule;
  icone: NomIconeEnveloppe;
  // Crayon affiché uniquement si l'icône auto-détectée est le repli.
  onModifierIcone?: () => void;
  // Élément optionnel à droite du nom (chevron, bascule partage…).
  droite?: ReactNode;
}) {
  const { couleurs: C } = useTheme();
  const { nom, type, depense, budget } = donnees;

  let montant: string;
  let couleurMontant: string;
  let pctTexte: string | null = null;
  let progression: number | null = null;

  if (type === "Fixe") {
    const payee = estFixePayee({ payee: donnees.payee, depense, budget });
    const valeur = payee && depense > 0 ? depense : budget;
    if (payee) {
      montant = `✓ ${formaterEuros(valeur)}`;
      couleurMontant = VERT_PILULE;
    } else {
      const d = donnees.dateFixe ? parseDateFixeLocale(donnees.dateFixe) : null;
      const date =
        d && !Number.isNaN(d.getTime())
          ? d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })
          : null;
      montant = `${formaterEuros(valeur)}${date ? ` · le ${date}` : " prévus"}`;
      couleurMontant = C.texteMuted;
    }
  } else if (type === "Entrée") {
    montant = depense !== 0 ? `+${formaterEuros(depense)}` : `${formaterEuros(budget)} prévus`;
    couleurMontant = depense !== 0 ? VERT_PILULE : C.texteMuted;
  } else {
    const pct = budget > 0 ? Math.round((depense / budget) * 100) : null;
    montant =
      budget > 0
        ? `${formaterEuros(depense)} / ${formaterEuros(budget)}`
        : `${formaterEuros(depense)}`;
    couleurMontant = couleurMontantStatut(depense, budget, C.texte);
    pctTexte = pct !== null ? `${pct} %` : null;
    progression = pct;
  }

  return (
    <View>
      <View style={styles.ligneNom}>
        <Text style={[styles.nom, { color: C.texte }]} numberOfLines={1}>
          {nom}
        </Text>
        {onModifierIcone && icone === ICONE_ENVELOPPE_PAR_DEFAUT && (
          <TouchableOpacity
            onPress={onModifierIcone}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Choisir une icône pour ${nom}`}
          >
            <Pencil size={13} color={C.texteMuted} />
          </TouchableOpacity>
        )}
        {droite}
      </View>
      <View style={styles.ligneMontant}>
        <Text style={[styles.montant, { color: couleurMontant }]} numberOfLines={1}>
          {montant}
        </Text>
        {pctTexte && (
          <Text style={[styles.pct, { color: couleurMontant }]}>{pctTexte}</Text>
        )}
      </View>
      {progression !== null && (
        <View style={[styles.piste, { backgroundColor: C.separateur }]}>
          <View
            style={[
              styles.remplissage,
              {
                width: `${Math.min(100, Math.max(0, progression))}%`,
                // Barre : seuils de statut inchangés (vert/orange/rouge) —
                // seul le TEXTE du montant passe en neutre (2026-12-13).
                backgroundColor: couleurSelonPourcentage(progression),
              },
            ]}
          />
        </View>
      )}
    </View>
  );
}

// Choix manuel d'icône (bureau web, et mobile depuis le 2026-12-04 via
// l'appui long sur la carte de Budget) : grille de tuiles colorées. Modal
// React Native, maxWidth 90 % — fonctionne sur les deux plateformes.
export function ModaleChoixIcone({
  visible,
  couleur,
  nom,
  onChoisir,
  onFermer,
}: {
  visible: boolean;
  couleur: string;
  nom: string;
  onChoisir: (icone: NomIconeEnveloppe) => void;
  onFermer: () => void;
}) {
  const { couleurs: C } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onFermer}>
      <Pressable style={styles.voile} onPress={onFermer}>
        <Pressable
          style={[styles.modale, { backgroundColor: C.carte, borderColor: C.carteBorder }]}
          onPress={() => {}}
        >
          <Text style={[styles.titreModale, { color: C.texte }]}>
            Icône pour « {nom} »
          </Text>
          <View style={styles.grille}>
            {ICONES_ENVELOPPE.map((icone) => (
              <TouchableOpacity
                key={icone}
                style={[styles.tuile, { backgroundColor: couleur }]}
                onPress={() => onChoisir(icone)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Icône ${icone}`}
              >
                <IconeLucide nom={icone} couleur={couleurIconeSurRuban(couleur)} />
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity onPress={onFermer} style={styles.fermer} accessibilityRole="button">
            <Text style={[styles.fermerTexte, { color: C.texteMuted }]}>Annuler</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pilule: { flexDirection: "row", alignItems: "stretch" },
  bloc: {
    width: 36,
    alignItems: "center",
    justifyContent: "center",
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
  },
  corps: { flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 10 },
  ligneNom: { flexDirection: "row", alignItems: "center", gap: 6 },
  nom: { flex: 1, fontSize: 13, fontWeight: "600" },
  ligneMontant: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 4,
  },
  montant: { fontSize: 15, fontWeight: "700", flexShrink: 1 },
  pct: { fontSize: 12, fontWeight: "700" },
  piste: { height: 2, borderRadius: 1, marginTop: 8, overflow: "hidden" },
  remplissage: { height: "100%", borderRadius: 1 },
  voile: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modale: { width: 420, maxWidth: "90%", borderRadius: 16, borderWidth: 1, padding: 16 },
  titreModale: { fontSize: 15, fontWeight: "700", marginBottom: 12 },
  grille: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tuile: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  fermer: { alignSelf: "flex-end", marginTop: 12, paddingVertical: 6, paddingHorizontal: 10 },
  fermerTexte: { fontSize: 13, fontWeight: "600" },
});
