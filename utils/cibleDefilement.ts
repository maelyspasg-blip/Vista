import AsyncStorage from "@react-native-async-storage/async-storage";

// RÈGLE À NE JAMAIS CASSER — CIBLE DE DÉFILEMENT INTER-ONGLETS (2026-11-29,
// bureau web) : un onglet dépose une cible avant de naviguer vers un autre
// (clé AsyncStorage `pendingScrollTarget`) ; l'onglet d'arrivée la CONSOMME
// (lecture + effacement) à sa prise de focus (useFocusEffect — les onglets
// restent montés, un "au montage" ne suffirait pas) puis défile vers elle.
// "ton-bilan-sante" = carte Ton bilan, onglet Santé. Best-effort : une
// erreur de stockage = aucune cible. Aucune écriture Supabase autorisée
// dans ce fichier.
export type CibleDefilement = "ton-bilan" | "ton-bilan-sante" | "criteres-score";

const CLE_CIBLE = "pendingScrollTarget";
const CIBLES: readonly string[] = ["ton-bilan", "ton-bilan-sante", "criteres-score"];

export async function deposerCibleDefilement(cible: CibleDefilement) {
  try {
    await AsyncStorage.setItem(CLE_CIBLE, cible);
  } catch {
    // best-effort
  }
}

export async function consommerCibleDefilement(): Promise<CibleDefilement | null> {
  try {
    const v = await AsyncStorage.getItem(CLE_CIBLE);
    if (v === null) return null;
    await AsyncStorage.removeItem(CLE_CIBLE);
    return CIBLES.includes(v) ? (v as CibleDefilement) : null;
  } catch {
    return null;
  }
}

// Défilement doux vers une View (react-native-web : la ref est l'élément
// DOM). Sans effet hors web ; ne lève jamais d'erreur.
export function defilerVers(ref: { current: unknown }) {
  try {
    const el = ref.current as { scrollIntoView?: (o: object) => void } | null;
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  } catch {
    // best-effort
  }
}
