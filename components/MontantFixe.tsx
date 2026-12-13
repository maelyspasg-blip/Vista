import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { formaterMontant, formaterEuros } from "../utils/montant";
import { parseDateFixeLocale } from "../utils/dateOnly";

// RÈGLE À NE JAMAIS CASSER — CATÉGORIE FIXE = STATUT BINAIRE, JAMAIS DE JAUGE
// (demande explicite du 2026-11-19) : un montant Fixe est connu à l'avance,
// une jauge "20 € / 100 €" n'a pas de sens. Affichage :
//   - payée      → ✓ vert + montant payé
//   - pas payée  → horloge + montant prévu, puis "Prévu le [date]"
// Composant d'affichage pur : aucune écriture (ni store, ni Supabase).
//
// `payee` fait foi quand il est défini (catégorie réelle, cf. Enveloppe dans
// app/store.ts). Ligne synthétique de la vue partagée (fusionnée ou
// partenaire seul, utils/espacePartage.ts::fusionnerCategoriesParNom) : pas
// de `payee` ni de `dateFixe` — considérée payée seulement si tout le
// montant prévu a été dépensé.
export function estFixePayee(env: {
  payee?: boolean;
  depense: number;
  budget: number;
}): boolean {
  if (env.payee !== undefined && env.payee !== null) return env.payee;
  return env.budget > 0 && env.depense >= env.budget;
}

function formaterDatePrevue(dateISO: string): string | null {
  const d = parseDateFixeLocale(dateISO);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

export function MontantFixe({
  env,
  couleurMontant,
  couleurPayee,
  couleurAttente,
}: {
  env: { payee?: boolean; depense: number; budget: number; dateFixe?: string };
  couleurMontant: string;
  couleurPayee: string;
  couleurAttente: string;
}) {
  const payee = estFixePayee(env);
  const montant = payee && env.depense > 0 ? env.depense : env.budget;
  const datePrevue =
    !payee && env.dateFixe ? formaterDatePrevue(env.dateFixe) : null;

  return (
    <View
      style={styles.colonne}
      accessible
      accessibilityLabel={
        payee
          ? `Payée, ${formaterMontant(montant)} euros`
          : datePrevue
            ? `${formaterMontant(montant)} euros, prévu le ${datePrevue}`
            : `${formaterMontant(montant)} euros prévus`
      }
    >
      <View style={styles.ligne}>
        <Ionicons
          name={payee ? "checkmark-circle" : "time-outline"}
          size={15}
          color={payee ? couleurPayee : couleurAttente}
        />
        {/* Couleurs de statut (2026-12-13) : vert = payée ; sinon couleur
            atténuée passée par l'appelant (montant prévu, comme la pilule) —
            jamais la couleur de catégorie. */}
        <Text style={[styles.montant, { color: payee ? couleurPayee : couleurMontant }]}>
          {formaterEuros(montant)}{!payee && !datePrevue ? " prévus" : ""}
        </Text>
      </View>
      {datePrevue && (
        <Text style={[styles.date, { color: couleurAttente }]}>
          Prévu le {datePrevue}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  colonne: { alignItems: "flex-end", flexShrink: 0 },
  ligne: { flexDirection: "row", alignItems: "center", gap: 4 },
  montant: { fontSize: 14, fontWeight: "700" },
  date: { fontSize: 11, marginTop: 1 },
});
