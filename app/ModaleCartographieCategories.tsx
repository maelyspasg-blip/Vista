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
import { useEspacePartage } from "./EspacePartageContext";
import { Text } from "./Texte";
import { useEstBureauWeb } from "./useTablette";

// RÈGLE À NE JAMAIS CASSER — CARTOGRAPHIE DES CATÉGORIES PARTAGÉES, BUREAU
// WEB (2026-11-30, demande explicite) : modale ouverte par la roue crantée
// de l'en-tête (app/BoutonReglagesBureau.tsx), en vue partagée. Lecture
// seule : répartit `categoriesFusionnees` (EspacePartageContext, fusion
// par NOM — utils/espacePartage.ts::fusionnerCategoriesParNom, seule
// définition) en communes / moi seul / partenaire seul·e. Export NOMMÉ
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

  const fusionnees = categoriesFusionnees.filter(
    (c) => c.fusionnee && c.moiIds.length > 0,
  );
  const moiSeul = categoriesFusionnees.filter(
    (c) => !c.fusionnee && c.moiIds.length > 0,
  );
  const partenaireSeul = categoriesFusionnees.filter(
    (c) => !c.fusionnee && c.moiIds.length === 0,
  );

  const prenomPartenaire = membrePartenaire?.prenom || "Partenaire";

  const handleBackdrop = useCallback(() => {
    onClose();
  }, [onClose]);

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
            {/* Section fusionnées */}
            {fusionnees.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sousTitre}>Catégories communes</Text>
                {fusionnees.map((cat) => (
                  <View key={cat.id} style={styles.ligneFusion}>
                    <View
                      style={[
                        styles.pilule,
                        { backgroundColor: couleurMoi + "20" },
                      ]}
                    >
                      <View
                        style={[
                          styles.pointCouleur,
                          { backgroundColor: couleurMoi },
                        ]}
                      />
                      <Text style={styles.textePilule} numberOfLines={1}>
                        {cat.nom}
                      </Text>
                    </View>

                    <View style={styles.fleche}>
                      <ArrowRight size={16} color="#1F3D36" />
                    </View>

                    <View
                      style={[
                        styles.pilule,
                        { backgroundColor: couleurPartenaire + "20" },
                      ]}
                    >
                      <View
                        style={[
                          styles.pointCouleur,
                          { backgroundColor: couleurPartenaire },
                        ]}
                      />
                      <Text style={styles.textePilule} numberOfLines={1}>
                        {cat.nom}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Section moi seul */}
            {moiSeul.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sousTitre}>Mes catégories seules</Text>
                {moiSeul.map((cat) => (
                  <View key={cat.id} style={styles.ligneSeul}>
                    <View style={styles.iconeSeul}>
                      <User size={14} color={couleurMoi} />
                    </View>
                    <View
                      style={[
                        styles.pilule,
                        { backgroundColor: couleurMoi + "20" },
                      ]}
                    >
                      <View
                        style={[
                          styles.pointCouleur,
                          { backgroundColor: couleurMoi },
                        ]}
                      />
                      <Text style={styles.textePilule} numberOfLines={1}>
                        {cat.nom}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Section partenaire seul */}
            {partenaireSeul.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sousTitre}>
                  Catégories de {prenomPartenaire} seul·e
                </Text>
                {partenaireSeul.map((cat) => (
                  <View key={cat.id} style={styles.ligneSeul}>
                    <View style={styles.iconeSeul}>
                      <User size={14} color={couleurPartenaire} />
                    </View>
                    <View
                      style={[
                        styles.pilule,
                        { backgroundColor: couleurPartenaire + "20" },
                      ]}
                    >
                      <View
                        style={[
                          styles.pointCouleur,
                          { backgroundColor: couleurPartenaire },
                        ]}
                      />
                      <Text style={styles.textePilule} numberOfLines={1}>
                        {cat.nom}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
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
