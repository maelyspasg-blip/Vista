// RÈGLE À NE JAMAIS CASSER — ICÔNE D'ENVELOPPE AUTO-DÉTECTÉE (2026-11-29,
// demande explicite de Maëlys) : icône Lucide déduite du NOM de
// l'enveloppe par mots-clés (contient, casse et accents ignorés). Un
// mot-clé au pluriel couvre aussi son singulier ("loisirs" → "Loisir").
// Premier groupe qui correspond l'emporte (ordre ci-dessous). Repli :
// "Wallet". Fonction pure, aucune écriture Supabase autorisée dans ce
// fichier — le choix manuel (bureau web) vit dans AsyncStorage, cf.
// components/IconeEnveloppe.tsx.
export const ICONES_ENVELOPPE = [
  "Home",
  "ShoppingCart",
  "Car",
  "Heart",
  "UtensilsCrossed",
  "Gamepad2",
  "Wifi",
  "ShoppingBag",
  "Banknote",
  "PiggyBank",
  "Building2",
  "Plane",
  "ArrowRightLeft",
  "HandCoins",
  "Coffee",
  "Music",
  "BookOpen",
  "Dumbbell",
  "Baby",
  "Dog",
  "Wallet",
  "Tag",
] as const;

export type NomIconeEnveloppe = (typeof ICONES_ENVELOPPE)[number];

export const ICONE_ENVELOPPE_PAR_DEFAUT: NomIconeEnveloppe = "Wallet";

const MOTS_CLES: [NomIconeEnveloppe, string[]][] = [
  ["Home", ["loyer", "appartement", "maison", "logement", "locat", "charges"]],
  ["ShoppingCart", ["courses", "alimentation", "supermarché", "épicerie", "nourriture"]],
  ["Car", ["transport", "métro", "bus", "voiture", "essence", "vélo", "train"]],
  ["Heart", ["santé", "médecin", "pharmacie", "mutuelle", "docteur"]],
  ["UtensilsCrossed", ["restaurant", "café", "cantine", "repas", "déjeuner", "dîner"]],
  ["Gamepad2", ["loisirs", "sport", "cinéma", "jeux", "sortie", "divertissement"]],
  ["Wifi", ["abonnements", "netflix", "spotify", "streaming", "abonnement"]],
  ["ShoppingBag", ["shopping", "vêtements", "habits", "mode", "fringues"]],
  ["Banknote", ["salaire", "revenus", "paie", "virement", "revenu"]],
  ["PiggyBank", ["épargne", "objectif", "investissement", "économies"]],
  ["Building2", ["banque", "frais bancaires", "commission"]],
  ["Plane", ["voyage", "vacances", "hôtel", "avion", "trip"]],
  ["ArrowRightLeft", ["report", "transfert"]],
  ["HandCoins", ["caf", "aide", "allocation"]],
];

const normaliser = (texte: string) =>
  texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// Mot-clé et sa forme sans "s" final (au-delà de 4 lettres) : "loisirs"
// trouve aussi "Loisir", "économies" trouve "Économie".
const variantes = (motCle: string) => {
  const n = normaliser(motCle);
  return n.length > 4 && n.endsWith("s") ? [n, n.slice(0, -1)] : [n];
};

export function getIconForEnveloppe(name: string): NomIconeEnveloppe {
  const nom = normaliser(name);
  for (const [icone, mots] of MOTS_CLES) {
    if (mots.some((m) => variantes(m).some((v) => nom.includes(v)))) return icone;
  }
  return ICONE_ENVELOPPE_PAR_DEFAUT;
}
