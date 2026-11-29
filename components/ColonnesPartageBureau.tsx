import { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../app/Texte";
import { useTheme } from "../app/ThemeContext";
import { formaterMontant } from "../utils/montant";
import { LigneSurvolInline } from "./LigneSurvolInline";

// RÈGLE À NE JAMAIS CASSER — VUE PARTAGÉE EN 3 COLONNES, BUREAU WEB
// UNIQUEMENT (2026-11-28, demande explicite) : Aperçu et Budget, en vue
// partagée, répartissent leurs catégories en Moi | Partenaire | Commun,
// chaque colonne étant une carte avec son en-tête, sous-groupée dans
// l'ordre entrées d'argent → dépenses → objectifs. Toujours gardé au site
// d'appel par `estBureauWeb && affichagePartage` — mobile inchangé.
// Classement d'après le BADGE déjà calculé par fusionnerCategoriesParNom
// (utils/espacePartage.ts, définition unique du "Commun" via estCleCommune)
// — jamais une seconde règle d'appartenance. Les cartes elles-mêmes sont
// rendues par l'écran appelant (rendreCarte), ce composant ne fait que la
// disposition. Objectifs : uniquement les MIENS (les objectifs du
// partenaire ne sont jamais chargés, frontière de confidentialité).
// Présentation pure : aucune écriture.
type Proprietaire = "commun" | "moi" | "partenaire";

type ElementCategorie = {
  id: string;
  type: string;
  badge?: { texte: string; couleur: string };
};

export type ObjectifColonne = {
  id: string;
  nom: string;
  actuel: number;
  cible: number;
  couleur: string;
};

function proprietaireDe(e: ElementCategorie): Proprietaire {
  if (e.badge?.texte === "Commun") return "commun";
  if (e.badge?.texte === "Moi") return "moi";
  return "partenaire";
}

export function ColonnesPartageBureau<T extends ElementCategorie>({
  elements,
  rendreCarte,
  objectifsMoi,
  prenomPartenaire,
  couleurMoi,
  couleurPartenaire,
  sansEntete = false,
  survolObjectif,
}: {
  // Bureau web (2026-11-29) : phrase de projection révélée sous un
  // objectif survolé (utils/projectionObjectif.ts), fournie par l'écran.
  survolObjectif?: (id: string) => { texte: string; couleur: string } | null;
  // Budget (2026-11-28) : pas d'en-tête de colonne, le regroupement se lit
  // de lui-même. Aperçu garde ses en-têtes.
  sansEntete?: boolean;
  elements: T[];
  rendreCarte: (element: T) => ReactNode;
  objectifsMoi: ObjectifColonne[];
  prenomPartenaire: string;
  couleurMoi: string;
  couleurPartenaire: string;
}) {
  const { couleurs: C } = useTheme();
  // Ordre Moi | Partenaire | Commun (révision du 2026-11-28, demande
  // explicite) — appliqué partout où ce composant est utilisé (Aperçu,
  // Budget mois en cours et mois passés).
  const colonnes: { cle: Proprietaire; titre: string; couleur: string }[] = [
    { cle: "moi", titre: "Moi", couleur: couleurMoi },
    { cle: "partenaire", titre: prenomPartenaire, couleur: couleurPartenaire },
    { cle: "commun", titre: "Commun", couleur: "#1D9E75" },
  ];

  const sousTitre = (texte: string) => (
    <Text style={[styles.sousTitre, { color: C.texteMuted }]}>{texte}</Text>
  );

  return (
    <View style={styles.ligne}>
      {colonnes.map((col) => {
        const siens = elements.filter((e) => proprietaireDe(e) === col.cle);
        const entrees = siens.filter((e) => e.type === "Entrée");
        const depenses = siens.filter((e) => e.type !== "Entrée");
        const objectifs = col.cle === "moi" ? objectifsMoi : [];
        const vide =
          entrees.length === 0 && depenses.length === 0 && objectifs.length === 0;
        return (
          <View
            key={col.cle}
            style={[
              styles.colonne,
              { backgroundColor: C.carte, borderColor: C.carteBorder },
            ]}
          >
            {!sansEntete && (
            <View style={[styles.entete, { borderBottomColor: C.carteBorder }]}>
              <View style={[styles.pastille, { backgroundColor: col.couleur }]} />
              <Text style={[styles.titre, { color: C.texte }]} numberOfLines={1}>
                {col.titre}
              </Text>
              <Text style={[styles.compte, { color: C.texteMuted }]}>
                {siens.length}
              </Text>
            </View>
            )}
            {vide && (
              <Text style={[styles.vide, { color: C.texteMuted }]}>
                Aucune catégorie
              </Text>
            )}
            {entrees.length > 0 && (
              <>
                {sousTitre("Entrées d'argent")}
                {entrees.map((e) => rendreCarte(e))}
              </>
            )}
            {depenses.length > 0 && (
              <>
                {sousTitre("Dépenses")}
                {depenses.map((e) => rendreCarte(e))}
              </>
            )}
            {objectifs.length > 0 && (
              <>
                {sousTitre("Objectifs")}
                {objectifs.map((o) => {
                  const projection = survolObjectif?.(o.id) ?? null;
                  return (
                  <LigneSurvolInline
                    key={o.id}
                    actif={!!survolObjectif}
                    texte={projection?.texte ?? null}
                    couleur={projection?.couleur ?? C.texteMuted}
                  >
                  <View
                    style={[styles.objectif, { borderColor: C.carteBorder }]}
                  >
                    <View style={[styles.pastille, { backgroundColor: o.couleur }]} />
                    <Text
                      style={[styles.objectifNom, { color: C.texte }]}
                      numberOfLines={1}
                    >
                      {o.nom}
                    </Text>
                    <Text style={[styles.objectifMontant, { color: C.texteMuted }]}>
                      {formaterMontant(o.actuel)} € / {formaterMontant(o.cible)} €
                    </Text>
                  </View>
                  </LigneSurvolInline>
                  );
                })}
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  ligne: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  colonne: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  entete: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  pastille: { width: 10, height: 10, borderRadius: 5 },
  titre: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  compte: { fontSize: 12, fontWeight: "600" },
  sousTitre: {
    fontSize: 11,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: 4,
  },
  vide: { fontSize: 13, fontStyle: "italic" },
  objectif: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
  },
  objectifNom: { flex: 1, fontSize: 13, fontWeight: "600" },
  objectifMontant: { fontSize: 12, fontWeight: "600" },
});
