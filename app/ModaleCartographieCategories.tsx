import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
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
import X from "lucide-react-native/icons/x";
import { IconeLucide, useIconesEnveloppes } from "../components/IconeEnveloppe";
import { estCategorieActiveCeMois } from "../utils/budget";
import {
  enregistrerCorrespondancesCategories,
  lireMappingsEspace,
  type CategorieFusionnee,
  type CorrespondanceCategories,
} from "../utils/espacePartage";
import { useEspacePartage } from "./EspacePartageContext";
import { useObjectifs } from "./store";
import { Text } from "./Texte";
import { TextInput } from "./TexteInput";
import { useEstBureauWeb } from "./useTablette";

// RÈGLE À NE JAMAIS CASSER — CARTOGRAPHIE DES CATÉGORIES PARTAGÉES, BUREAU
// WEB (2026-11-30, demande explicite) : modale ouverte par la roue crantée
// de l'en-tête (app/BoutonReglagesBureau.tsx), en vue partagée. Trois
// colonnes : mes catégories (categoriesFusionnees avec moiIds non vide) |
// "Foyer" (liaisons de category_mappings) | catégories du partenaire seul
// (moiIds vide). Sélectionner une catégorie de chaque côté fait apparaître
// "Lier →", qui écrit UNE liaison via
// utils/espacePartage.ts::enregistrerCorrespondancesCategories (INSERT
// sans écrasement, RLS : auteur membre + catégorie partenaire d'un AUTRE
// membre du même espace). Ids écrits = ids RÉELS d'enveloppes, jamais
// l'id synthétique `fusion-…` : moiIds[0] côté moi, et côté partenaire
// l'enveloppe de donneesPartenaire de même nom normalisé (trim + casse,
// même clé que fusionnerCategoriesParNom), active ce mois-ci de
// préférence. Pas de policy UPDATE/DELETE en V1 : nom de foyer d'une
// liaison existante et bouton X affichés grisés. Aucune autre écriture.
// Export NOMMÉ (dans app/, un export par défaut ferait une route).
type Props = {
  visible: boolean;
  onClose: () => void;
};

const cleNom = (nom: string) => nom.trim().toLowerCase();

export function ModaleCartographieCategories({ visible, onClose }: Props) {
  const estBureau = useEstBureauWeb();
  const objStore = useObjectifs();
  const {
    espaceId,
    categoriesFusionnees,
    donneesPartenaire,
    couleurMoi,
    couleurPartenaire,
  } = useEspacePartage();

  const mesCategories = categoriesFusionnees.filter((c) => c.moiIds.length > 0);
  const categoriesPartenaire = categoriesFusionnees.filter(
    (c) => c.moiIds.length === 0,
  );
  const { iconePour } = useIconesEnveloppes(categoriesFusionnees.map((c) => c.id));

  const [selectionMoi, setSelectionMoi] = useState<CategorieFusionnee | null>(null);
  const [selectionPartenaire, setSelectionPartenaire] =
    useState<CategorieFusionnee | null>(null);
  const [nomFoyer, setNomFoyer] = useState("");
  const [mappings, setMappings] = useState<CorrespondanceCategories[] | null>([]);
  const [versionMappings, setVersionMappings] = useState(0);
  const [liaisonEnCours, setLiaisonEnCours] = useState(false);
  const [erreurLiaison, setErreurLiaison] = useState<string | null>(null);

  // Chargement des liaisons à l'ouverture et après chaque liaison
  // (versionMappings). `null` = lecture impossible (ex. table absente).
  useEffect(() => {
    if (!visible || !espaceId) return;
    let annule = false;
    lireMappingsEspace(espaceId).then((r) => {
      if (!annule) setMappings(r);
    });
    return () => {
      annule = true;
    };
  }, [visible, espaceId, versionMappings]);

  const handleBackdrop = useCallback(() => {
    onClose();
  }, [onClose]);

  // Id RÉEL de l'enveloppe du partenaire derrière une ligne "partenaire
  // seul" (id synthétique fusion-…) — cf. RÈGLE en tête de fichier.
  const idReelPartenaire = (cat: CategorieFusionnee): string | null => {
    const maintenant = new Date();
    const candidates = (donneesPartenaire?.enveloppes ?? []).filter(
      (e) => !e.supprimeeLe && cleNom(e.nom) === cleNom(cat.nom),
    );
    const active = candidates.find((e) =>
      estCategorieActiveCeMois(
        e as Parameters<typeof estCategorieActiveCeMois>[0],
        maintenant.getFullYear(),
        maintenant.getMonth(),
      ),
    );
    return (active ?? candidates[0])?.id ?? null;
  };

  // Nom d'une enveloppe d'une liaison (auteur = moi OU partenaire).
  const nomEnveloppe = (id: string) =>
    objStore.enveloppes.find((e) => e.id === id)?.nom ??
    donneesPartenaire?.enveloppes.find((e) => e.id === id)?.nom ??
    "Catégorie supprimée";

  const lier = async () => {
    if (!selectionMoi || !selectionPartenaire || !espaceId || !objStore.userId) return;
    const userCategoryId = selectionMoi.moiIds[0];
    const partnerCategoryId = idReelPartenaire(selectionPartenaire);
    if (!partnerCategoryId) {
      setErreurLiaison("Catégorie du partenaire introuvable.");
      return;
    }
    setLiaisonEnCours(true);
    setErreurLiaison(null);
    const ok = await enregistrerCorrespondancesCategories(espaceId, objStore.userId, [
      { userCategoryId, partnerCategoryId, nomFoyer },
    ]);
    setLiaisonEnCours(false);
    if (!ok) {
      setErreurLiaison("Liaison impossible pour l'instant — réessaie plus tard.");
      return;
    }
    setSelectionMoi(null);
    setSelectionPartenaire(null);
    setNomFoyer("");
    setVersionMappings((v) => v + 1);
  };

  if (!visible) return null;

  const vignette = (
    cat: CategorieFusionnee,
    couleur: string,
    selectionnee: boolean,
    onPress: () => void,
  ) => (
    <Pressable
      key={cat.id}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: selectionnee }}
      style={[
        styles.vignette,
        { backgroundColor: couleur + "20", borderColor: selectionnee ? couleur : "transparent" },
      ]}
    >
      <IconeLucide nom={iconePour(cat.id, cat.nom)} taille={14} />
      <Text style={styles.texteVignette} numberOfLines={1}>
        {cat.nom}
      </Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={handleBackdrop}>
        <Pressable
          style={[styles.carte, estBureau && styles.carteBureau]}
          onPress={(e) => e.stopPropagation()}
        >
          {/* En-tête */}
          <View style={styles.entete}>
            <Text style={styles.titre}>Catégories partagées</Text>
            <Pressable onPress={onClose} style={styles.boutonFermer} accessibilityLabel="Fermer">
              <X size={18} color="#1F3D36" />
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
            <View style={styles.colonnes}>
              {/* Colonne gauche : mes catégories */}
              <View style={styles.colonne}>
                <Text style={styles.sousTitre}>Moi</Text>
                {mesCategories.map((cat) =>
                  vignette(cat, couleurMoi, selectionMoi?.id === cat.id, () =>
                    setSelectionMoi((s) => (s?.id === cat.id ? null : cat)),
                  ),
                )}
                {mesCategories.length === 0 && <Text style={styles.vide}>Aucune</Text>}
              </View>

              {/* Colonne centrale : Foyer (liaisons) */}
              <View style={[styles.colonne, styles.colonneFoyer]}>
                <Text style={styles.sousTitre}>Foyer</Text>
                {selectionMoi && selectionPartenaire && (
                  <View style={styles.blocLier}>
                    <TextInput
                      value={nomFoyer}
                      onChangeText={setNomFoyer}
                      placeholder="Nom du foyer (facultatif)"
                      placeholderTextColor="#1F3D3660"
                      style={styles.champFoyer}
                    />
                    <Pressable
                      onPress={lier}
                      disabled={liaisonEnCours}
                      accessibilityRole="button"
                      style={[styles.boutonLier, liaisonEnCours && styles.boutonGrise]}
                    >
                      {liaisonEnCours ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <Text style={styles.texteLier}>Lier</Text>
                          <ArrowRight size={14} color="#FFFFFF" />
                        </>
                      )}
                    </Pressable>
                  </View>
                )}
                {erreurLiaison && <Text style={styles.erreur}>{erreurLiaison}</Text>}
                {mappings === null ? (
                  <Text style={styles.vide}>Liaisons indisponibles pour l&apos;instant.</Text>
                ) : mappings.length === 0 ? (
                  <Text style={styles.vide}>Aucune liaison</Text>
                ) : (
                  mappings.map((m) => (
                    <View key={m.id} style={styles.liaison}>
                      <Text style={styles.texteLiaison} numberOfLines={2}>
                        {nomEnveloppe(m.userCategoryId)} ↔ {nomEnveloppe(m.partnerCategoryId)}
                      </Text>
                      <View style={styles.ligneLiaison}>
                        {/* Pas de policy UPDATE en V1 : nom de foyer non
                            modifiable pour l'instant (champ grisé). */}
                        <TextInput
                          value={m.nomFoyer ?? ""}
                          editable={false}
                          placeholder="Sans nom"
                          placeholderTextColor="#1F3D3660"
                          style={[styles.champFoyer, styles.champGrise]}
                        />
                        {/* Pas de policy DELETE en V1 : suppression
                            désactivée (bouton grisé). */}
                        <Pressable
                          disabled
                          accessibilityLabel="Supprimer la liaison (bientôt disponible)"
                          style={[styles.boutonSupprimer, styles.boutonGrise]}
                        >
                          <X size={14} color="#1F3D36" />
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}
              </View>

              {/* Colonne droite : catégories du partenaire seul */}
              <View style={styles.colonne}>
                <Text style={styles.sousTitre}>Partenaire</Text>
                {categoriesPartenaire.map((cat) =>
                  vignette(cat, couleurPartenaire, selectionPartenaire?.id === cat.id, () =>
                    setSelectionPartenaire((s) => (s?.id === cat.id ? null : cat)),
                  ),
                )}
                {categoriesPartenaire.length === 0 && <Text style={styles.vide}>Aucune</Text>}
              </View>
            </View>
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
    maxWidth: 760,
    maxHeight: "80%",
    padding: 20,
    shadowColor: "#1F3D36",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 8,
  },
  // Bureau : 720px (3 colonnes Moi | Foyer | Partenaire lisibles).
  carteBureau: {
    width: 720,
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
  colonnes: {
    flexDirection: "row",
    gap: 8,
  },
  colonne: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  colonneFoyer: {
    flex: 1.2,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: "#1F3D3615",
    paddingHorizontal: 8,
  },
  sousTitre: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1F3D3680",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  vignette: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  texteVignette: {
    fontSize: 12,
    fontWeight: "500",
    color: "#1F3D36",
    flexShrink: 1,
  },
  blocLier: {
    gap: 6,
    marginBottom: 6,
  },
  champFoyer: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    color: "#1F3D36",
    borderWidth: 1,
    borderColor: "#1F3D3625",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  champGrise: {
    opacity: 0.6,
  },
  boutonLier: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "#1D9E75",
    borderRadius: 8,
    paddingVertical: 6,
  },
  texteLier: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  boutonGrise: {
    opacity: 0.4,
  },
  erreur: {
    fontSize: 11,
    color: "#C4604A",
  },
  liaison: {
    gap: 4,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#1F3D3610",
  },
  texteLiaison: {
    fontSize: 12,
    fontWeight: "600",
    color: "#1F3D36",
  },
  ligneLiaison: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  boutonSupprimer: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#1F3D3610",
    justifyContent: "center",
    alignItems: "center",
  },
  vide: {
    color: "#1F3D3660",
    fontSize: 12,
    paddingVertical: 8,
  },
});
