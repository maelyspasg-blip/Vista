import { useCallback } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
// Imports icône par icône (jamais la racine du paquet : Metro n'élague pas,
// toute la bibliothèque Lucide serait embarquée).
import ArrowRight from "lucide-react-native/icons/arrow-right";
import User from "lucide-react-native/icons/user";
import X from "lucide-react-native/icons/x";
import type { CategorieFusionnee } from "../utils/espacePartage";
import { useEspacePartage } from "./EspacePartageContext";
import { Text } from "./Texte";
import { useEstBureauWeb } from "./useTablette";

// RÈGLE À NE JAMAIS CASSER — CARTOGRAPHIE DES CATÉGORIES PARTAGÉES, BUREAU
// WEB (2026-11-30, demande explicite) : modale ouverte par la roue crantée
// de l'en-tête (app/BoutonReglagesBureau.tsx), en vue partagée. Lecture
// seule : répartit `categoriesFusionnees` (EspacePartageContext, fusion
// par NOM — utils/espacePartage.ts::fusionnerCategoriesParNom, seule
// définition) en communes / moi seul / partenaire seul·e, chacune
// séparée en dépenses et revenus (Entrées). Export NOMMÉ
// (dans app/, un export par défaut ferait de ce fichier une route Expo
// Router). Aucune écriture Supabase autorisée dans ce fichier.
type Props = {
  visible: boolean;
  onClose: () => void;
};

export function ModaleCartographieCategories({
  visible,
  onClose,
}: Props) {
  const estBureau = useEstBureauWeb();
  const {
    categoriesFusionnees,
    membrePartenaire,
    couleurMoi,
    couleurPartenaire,
  } = useEspacePartage();

  // "Communes" = même définition que le reste de l'app (P080) : fusionnée
  // par nom OU badge "Commun" (utils/espacePartage.ts::estCleCommune, déjà
  // calculé dans fusionnerCategoriesParNom — jamais une règle locale).
  const fusionnees = categoriesFusionnees.filter(
    (c) => c.fusionnee || c.badge?.texte === "Commun",
  );
  const moiSeul = categoriesFusionnees.filter(
    (c) => !c.fusionnee && c.badge?.texte !== "Commun" && c.moiIds.length > 0,
  );
  const partenaireSeul = categoriesFusionnees.filter(
    (c) => !c.fusionnee && c.badge?.texte !== "Commun" && c.moiIds.length === 0,
  );

  const prenomPartenaire = membrePartenaire?.prenom || "Partenaire";

  const handleBackdrop = useCallback(() => {
    onClose();
  }, [onClose]);

  // Entrées (revenus) toujours séparées des dépenses — le total commun de
  // l'app exclut les Entrées (utils/espacePartage.ts::calculerCommun).
  const depenses = (liste: CategorieFusionnee[]) =>
    liste.filter((c) => c.type !== "Entrée");
  const revenus = (liste: CategorieFusionnee[]) =>
    liste.filter((c) => c.type === "Entrée");

  const pilule = (nom: string, couleur: string) => (
    <View style={[styles.pilule, { backgroundColor: couleur + "20" }]}>
      <View style={[styles.pointCouleur, { backgroundColor: couleur }]} />
      <Text style={styles.textePilule} numberOfLines={1}>
        {nom}
      </Text>
    </View>
  );

  const rendreSectionCommunes = (titre: string, liste: CategorieFusionnee[]) =>
    liste.length > 0 ? (
      <View style={styles.section}>
        <Text style={styles.sousTitre}>{titre}</Text>
        {liste.map((cat) =>
          cat.fusionnee ? (
            // Même nom des deux côtés : deux pilules reliées par une flèche.
            <View key={cat.id} style={styles.ligneFusion}>
              {pilule(cat.nom, couleurMoi)}
              <View style={styles.fleche}>
                <ArrowRight size={16} color="#1F3D36" />
              </View>
              {/* TODO: nomPartenaire — CategorieFusionnee ne garde que MON
                  nom (fusion par nom normalisé : trim + casse ignorée, cf.
                  utils/espacePartage.ts::fusionnerCategoriesParNom) ; le nom
                  tel que saisi par le partenaire n'est pas encore exposé. */}
              {pilule(cat.nom, couleurPartenaire)}
            </View>
          ) : (
            // Marquée Commun mais présente d'UN SEUL côté : une seule pilule
            // (couleur du côté propriétaire) + badge "Commun" — jamais deux
            // pilules, qui laisseraient croire qu'elle existe chez les deux.
            <View key={cat.id} style={styles.ligneFusion}>
              {pilule(cat.nom, cat.moiIds.length > 0 ? couleurMoi : couleurPartenaire)}
              <View style={styles.badgeCommun}>
                <Text style={styles.texteBadgeCommun}>Commun</Text>
              </View>
            </View>
          ),
        )}
      </View>
    ) : null;

  const rendreSectionSeul = (
    titre: string,
    liste: CategorieFusionnee[],
    couleur: string,
  ) =>
    liste.length > 0 ? (
      <View style={styles.section}>
        <Text style={styles.sousTitre}>{titre}</Text>
        {liste.map((cat) => (
          <View key={cat.id} style={styles.ligneSeul}>
            <View style={styles.iconeSeul}>
              <User size={14} color={couleur} />
            </View>
            {pilule(cat.nom, couleur)}
          </View>
        ))}
      </View>
    ) : null;

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={handleBackdrop}>
        <Pressable
          style={[styles.carte, estBureau && styles.carteBureau]}
          onPress={(e) => e.stopPropagation()}
        >
          {/* En-tête */}
          <View style={styles.entete}>
            <Text style={styles.titre}>Catégories partagées</Text>
            <Pressable
              onPress={onClose}
              style={styles.boutonFermer}
              accessibilityLabel="Fermer"
            >
              <X size={18} color="#1F3D36" />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
          >
            {/* Communes : dépenses puis revenus (Entrées séparées). */}
            {rendreSectionCommunes("Dépenses communes", depenses(fusionnees))}
            {rendreSectionCommunes("Revenus communs", revenus(fusionnees))}
            {/* Mes catégories seules */}
            {rendreSectionSeul("Mes dépenses seules", depenses(moiSeul), couleurMoi)}
            {rendreSectionSeul("Mes revenus seuls", revenus(moiSeul), couleurMoi)}
            {/* Catégories du partenaire seul·e */}
            {rendreSectionSeul(
              `Dépenses de ${prenomPartenaire} seul·e`,
              depenses(partenaireSeul),
              couleurPartenaire,
            )}
            {rendreSectionSeul(
              `Revenus de ${prenomPartenaire} seul·e`,
              revenus(partenaireSeul),
              couleurPartenaire,
            )}

            {fusionnees.length === 0 &&
              moiSeul.length === 0 &&
              partenaireSeul.length === 0 && (
                <Text style={styles.vide}>
                  Aucune catégorie partagée pour l&apos;instant.
                </Text>
              )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(31, 61, 54, 0.3)",
    justifyContent: "center",
    alignItems: "center",
  },
  carte: {
    backgroundColor: "#FBF3E3",
    borderRadius: 20,
    width: "90%",
    maxWidth: 480,
    maxHeight: "80%",
    padding: 20,
    shadowColor: "#1F3D36",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 8,
  },
  carteBureau: {
    width: 440,
    maxHeight: 560,
  },
  entete: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  titre: {
    fontSize: 17,
    fontWeight: "700",
    color: "#1F3D36",
    fontFamily: Platform.OS === "web" ? "system-ui" : undefined,
  },
  boutonFermer: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#1F3D3610",
    justifyContent: "center",
    alignItems: "center",
  },
  scroll: {
    flexGrow: 0,
  },
  section: {
    marginBottom: 20,
  },
  sousTitre: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1F3D3680",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  ligneFusion: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
    flexWrap: "wrap",
    gap: 6,
  },
  ligneSeul: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  fleche: {
    marginHorizontal: 2,
  },
  badgeCommun: {
    backgroundColor: "#1D9E7520",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  texteBadgeCommun: {
    fontSize: 11,
    fontWeight: "600",
    color: "#1D9E75",
  },
  iconeSeul: {
    marginRight: 6,
  },
  pilule: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 6,
    maxWidth: 160,
  },
  pointCouleur: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  textePilule: {
    fontSize: 13,
    fontWeight: "500",
    color: "#1F3D36",
    flexShrink: 1,
  },
  vide: {
    color: "#1F3D3660",
    fontSize: 14,
    textAlign: "center",
    paddingVertical: 24,
  },
});
