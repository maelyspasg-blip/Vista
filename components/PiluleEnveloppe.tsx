import { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import Pencil from "lucide-react-native/icons/pencil";
import { Text } from "../app/Texte";
import { useTheme } from "../app/ThemeContext";
import { estFixePayee } from "./MontantFixe";
import { formaterMontant } from "../utils/montant";
import { parseDateFixeLocale } from "../utils/dateOnly";
import {
  ICONE_ENVELOPPE_PAR_DEFAUT,
  ICONES_ENVELOPPE,
  NomIconeEnveloppe,
} from "../utils/iconeEnveloppe";
import { COULEUR_ICONE_ENVELOPPE, IconeLucide } from "./IconeEnveloppe";

// RÈGLE À NE JAMAIS CASSER — CARTE "PILULE", BUREAU WEB UNIQUEMENT
// (2026-11-29, demande explicite) : bloc coloré de 36px à gauche (couleur
// ENREGISTRÉE de l'enveloppe, icône Lucide noire centrée), puis corps : nom
// (13px 600), ligne montant (15px 700) + pourcentage à droite, barre de 2px.
// Couleur du montant : vert ≤ 80 %, orange 81–99 %, rouge ≥ 100 %.
// Dépense fixe : "✓ montant" en vert une fois réglée (sinon montant prévu,
// sans ✓), jamais de barre ni de pourcentage. Entrée : montant en vert, pas
// de barre. Toujours gardé par estBureauWeb au site d'appel — mobile
// inchangé. Présentation pure : aucune écriture Supabase.
export const VERT_PILULE = "#1D9E75";
export const ORANGE_PILULE = "#D47C3A";
export const ROUGE_PILULE = "#E05C4B";

export function couleurSelonPourcentage(pct: number): string {
  if (pct >= 100) return ROUGE_PILULE;
  if (pct > 80) return ORANGE_PILULE;
  return VERT_PILULE;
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
export function PiluleEnveloppe({
  couleur,
  icone,
  children,
}: {
  couleur: string;
  icone: NomIconeEnveloppe;
  children: ReactNode;
}) {
  return (
    <View style={styles.pilule}>
      <View style={[styles.bloc, { backgroundColor: couleur }]}>
        <IconeLucide nom={icone} />
      </View>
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
      montant = `✓ ${formaterMontant(valeur)} €`;
      couleurMontant = VERT_PILULE;
    } else {
      const d = donnees.dateFixe ? parseDateFixeLocale(donnees.dateFixe) : null;
      const date =
        d && !Number.isNaN(d.getTime())
          ? d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })
          : null;
      montant = `${formaterMontant(valeur)} €${date ? ` · le ${date}` : " prévus"}`;
      couleurMontant = C.texteMuted;
    }
  } else if (type === "Entrée") {
    montant = depense !== 0 ? `+${formaterMontant(depense)} €` : `${formaterMontant(budget)} € prévus`;
    couleurMontant = depense !== 0 ? VERT_PILULE : C.texteMuted;
  } else {
    const pct = budget > 0 ? Math.round((depense / budget) * 100) : null;
    montant =
      budget > 0
        ? `${formaterMontant(depense)} € / ${formaterMontant(budget)} €`
        : `${formaterMontant(depense)} €`;
    couleurMontant = pct !== null ? couleurSelonPourcentage(pct) : C.texte;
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
                backgroundColor: couleurMontant,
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
                <IconeLucide nom={icone} couleur={COULEUR_ICONE_ENVELOPPE} />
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
