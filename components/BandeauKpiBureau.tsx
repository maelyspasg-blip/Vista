import { ReactNode, useState } from "react";
import { Pressable, StyleSheet, View, ViewProps, ViewStyle } from "react-native";
// Icônes importées une par une (Metro n'élague pas la racine du paquet).
import ArrowDownCircle from "lucide-react-native/icons/arrow-down-circle";
import Banknote from "lucide-react-native/icons/banknote";
import PiggyBank from "lucide-react-native/icons/piggy-bank";
import Receipt from "lucide-react-native/icons/receipt";
import Scale from "lucide-react-native/icons/scale";
import ActivitySquare from "lucide-react-native/icons/square-activity";
import TrendingUp from "lucide-react-native/icons/trending-up";
import Wallet from "lucide-react-native/icons/wallet";
import { TaillesExactes } from "../app/EchelleBureauContext";
import { Text } from "../app/Texte";
import { useTheme } from "../app/ThemeContext";
import {
  bornerGauche,
  InfobulleSombre,
  styleTexteInfobulle,
} from "./InfobulleSombre";
import { useCouleursTexteVista } from "../app/couleursTexteVista";

// RÈGLE À NE JAMAIS CASSER — BANDEAU KPI, BUREAU WEB UNIQUEMENT
// (2026-11-28, refonte "Option B" du 2026-11-29) : rangée de tuiles
// (icône Lucide dans un carré teinté | libellé / valeur / ligne de contexte)
// en tête d'Aperçu, Budget et Statistiques (vues solo ET partagée), TOUJOURS
// gardée au site d'appel par `estBureauWeb`. Ce bandeau RÉSUME, il ne
// remplace pas les blocs détaillés. Les valeurs viennent des variables DÉJÀ
// calculées par l'écran appelant. Chaque tuile porte une couleur d'accent de
// la palette Vista (cf. ACCENTS_KPI) : fond = 10 % d'accent sur #FAFAF8
// (sur la couleur de carte en thème sombre), bordure = accent à 20 %, carré
// d'icône = accent à 18 %, icône foncée (#1F3D36, claire en thème sombre —
// app/couleursTexteVista.ts), valeur en couleur d'accent. Mélanges calculés
// ici (color-mix() n'est pas reconnu de façon fiable par react-native-web).
// Présentation pure : aucune écriture (ni store, ni Supabase).
export const ACCENTS_KPI = {
  teal: "#1D9E75",
  rouge: "#E05C4B",
  violet: "#6B5FCC",
  ambre: "#D47C3A",
} as const;

const ICONES_KPI = {
  TrendingUp,
  Wallet,
  ArrowDownCircle,
  PiggyBank,
  ActivitySquare,
  Banknote,
  Scale,
  Receipt,
};
export type IconeKpi = keyof typeof ICONES_KPI;

export type TuileKpi = {
  cle: string;
  libelle: string;
  valeur: string;
  detail?: string | null;
  accent: string;
  icone: IconeKpi;
  // Tuile élargie (2026-11-29, ex. "Mon score" + résumé sur Aperçu) :
  // nombre de colonnes de grille occupées (1 par défaut) et contenu affiché
  // à droite, après un séparateur vertical teinté de l'accent.
  colonnes?: number;
  contenuDroit?: ReactNode;
  // Tuile cliquable (2026-11-29) : navigation / défilement décidés par
  // l'écran appelant. Survol : curseur main + ombre, transition 0.15s.
  onPress?: () => void;
  libelleAccessible?: string;
  // Infobulle au survol (2026-11-29) : lignes de données RÉELLES calculées
  // par l'écran appelant (jamais un texte figé). Portail document.body,
  // position fixe qui suit le curseur, z-index 9999 — jamais rognée.
  infobulle?: string[];
  // Variante "calcul détaillé" (2026-11-29, tuile Disponible de Budget) :
  // opérations alignées en chiffres tabulaires, séparateur avant chaque
  // ligne `total`, infobulle posée SOUS la tuile (pas au curseur).
  // Prioritaire sur `infobulle` quand fournie.
  infobulleCalcul?: LigneCalculKpi[];
};

export type LigneCalculKpi = {
  signe: "" | "−" | "+" | "=";
  montant: string;
  libelle: string;
  total?: boolean;
};

const BASE_CLAIRE = "#FAFAF8";

function hexVersRvb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Équivalent de color-mix(in srgb, <couleur> p%, <base>).
function melanger(couleur: string, base: string, part: number): string {
  const a = hexVersRvb(couleur);
  const b = hexVersRvb(base);
  if (!a || !b) return base;
  const c = a.map((v, i) => Math.round(v * part + b[i] * (1 - part)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// Équivalent de color-mix(in srgb, <couleur> p%, transparent).
function transparence(couleur: string, part: number): string {
  const a = hexVersRvb(couleur);
  return a ? `rgba(${a[0]}, ${a[1]}, ${a[2]}, ${part})` : couleur;
}

// Tuile cliquable : curseur main + transitions (CSS, cast).
const STYLE_CLIQUABLE_WEB = {
  cursor: "pointer",
  transitionProperty: "box-shadow",
  transitionDuration: "150ms",
} as unknown as ViewStyle;

// Tuile sur plusieurs colonnes de la grille CSS (cast : propriété CSS).
function styleEtendue(nb: number): ViewStyle {
  return { gridColumn: `span ${nb}` } as unknown as ViewStyle;
}

// `display: grid` n'existe qu'en CSS (react-native-web le transmet tel
// quel) : absent des types RN, d'où le cast.
function styleGrille(nbColonnes: number): ViewStyle {
  return {
    display: "grid",
    gridTemplateColumns: `repeat(${nbColonnes}, minmax(0, 1fr))`,
    gap: 12,
  } as unknown as ViewStyle;
}

export function BandeauKpiBureau({
  tuiles,
  colonnes,
  complement,
}: {
  tuiles: TuileKpi[];
  // Par défaut : une colonne par tuile (+ 1 si `complement`), une ligne.
  colonnes?: number;
  // Élément libre ajouté en dernière cellule de la grille (ex. résumé du
  // score sur Aperçu) — sans carte ni bordure, rendu tel quel.
  complement?: ReactNode;
}) {
  const { couleurs: C, theme } = useTheme();
  // Thème sombre : libellés/icônes clairs (app/couleursTexteVista.ts).
  const { texte: couleurIcone, attenue: couleurLibelle } = useCouleursTexteVista();
  if (tuiles.length === 0) return null;
  const base = theme === "sombre" && hexVersRvb(C.carte) ? C.carte : BASE_CLAIRE;

  return (
    <TaillesExactes>
      <View
        style={[
          styles.bandeau,
          styleGrille(
            colonnes ??
              tuiles.reduce((n, t) => n + (t.colonnes ?? 1), 0) +
                (complement ? 1 : 0),
          ),
        ]}
      >
        {tuiles.map((t) => (
          <TuileKpiVue
            key={t.cle}
            tuile={t}
            base={base}
            couleurIcone={couleurIcone}
            couleurLibelle={couleurLibelle}
          />
        ))}
        {complement}
      </View>
    </TaillesExactes>
  );
}

// Une tuile : cellule de grille (View externe, porte le survol et
// l'infobulle) + contenu (Pressable si cliquable). Survol : ombre seule,
// JAMAIS de transform (un scale débordait de la colonne et faisait
// apparaître une barre de défilement horizontale — bande blanche à droite).
function TuileKpiVue({
  tuile: t,
  base,
  couleurIcone,
  couleurLibelle,
}: {
  tuile: TuileKpi;
  base: string;
  couleurIcone: string;
  couleurLibelle: string;
}) {
  const [survolee, setSurvolee] = useState(false);
  const [curseur, setCurseur] = useState<{ x: number; y: number } | null>(null);
  const [rectCellule, setRectCellule] = useState<DOMRect | null>(null);
  const Icone = ICONES_KPI[t.icone];
  const etendue = (t.colonnes ?? 1) > 1;
  const contenu = (
    <>
      <View
        style={[styles.carreIcone, { backgroundColor: transparence(t.accent, 0.18) }]}
      >
        <Icone size={20} color={couleurIcone} strokeWidth={2} />
      </View>
      <View style={styles.textes}>
        <Text style={[styles.libelle, { color: couleurLibelle }]} numberOfLines={1}>
          {t.libelle}
        </Text>
        <Text style={[styles.valeur, { color: t.accent }]} numberOfLines={1}>
          {t.valeur}
        </Text>
        {t.detail ? (
          <Text style={[styles.detail, { color: couleurLibelle }]} numberOfLines={1}>
            {t.detail}
          </Text>
        ) : null}
      </View>
      {t.contenuDroit ? (
        <>
          <View
            style={[styles.separateur, { backgroundColor: transparence(t.accent, 0.3) }]}
          />
          <View style={styles.contenuDroit}>{t.contenuDroit}</View>
        </>
      ) : null}
    </>
  );
  const styleTuile = [
    styles.tuile,
    {
      backgroundColor: melanger(t.accent, base, 0.1),
      borderColor: transparence(t.accent, 0.2),
    },
    t.onPress && STYLE_CLIQUABLE_WEB,
    t.onPress && survolee && styles.tuileSurvolee,
  ];
  return (
    <View
      style={[styles.cellule, etendue && styleEtendue(t.colonnes ?? 1)]}
      {...({
        onMouseEnter: (e: { nativeEvent: MouseEvent; currentTarget: unknown }) => {
          setSurvolee(true);
          setCurseur({ x: e.nativeEvent.clientX, y: e.nativeEvent.clientY });
          const el = e.currentTarget as { getBoundingClientRect?: () => DOMRect } | null;
          setRectCellule(el?.getBoundingClientRect?.() ?? null);
        },
        onMouseMove: (e: { nativeEvent: MouseEvent }) =>
          setCurseur({ x: e.nativeEvent.clientX, y: e.nativeEvent.clientY }),
        onMouseLeave: () => {
          setSurvolee(false);
          setCurseur(null);
        },
      } as unknown as ViewProps)}
    >
      {t.onPress ? (
        <Pressable
          onPress={t.onPress}
          accessibilityRole="button"
          accessibilityLabel={t.libelleAccessible ?? t.libelle}
          style={styleTuile}
        >
          {contenu}
        </Pressable>
      ) : (
        <View style={styleTuile}>{contenu}</View>
      )}
      {t.infobulleCalcul && t.infobulleCalcul.length > 0 ? (
        <InfobulleSombre
          visible={survolee}
          largeur={LARGEUR_CALCUL}
          position={
            survolee && rectCellule
              ? {
                  left: bornerGauche(rectCellule.left, LARGEUR_CALCUL),
                  top: rectCellule.bottom + 8,
                }
              : null
          }
        >
          {t.infobulleCalcul.map((l, i) => (
            <View key={i}>
              {l.total && <View style={styles.calculSeparateur} />}
              <View style={styles.calculLigne}>
                <Text style={[styleTexteInfobulle, styles.calculSigne]}>{l.signe}</Text>
                <Text
                  style={[
                    styleTexteInfobulle,
                    styles.calculMontant,
                    l.total && styles.calculTotal,
                  ]}
                >
                  {l.montant}
                </Text>
                <Text style={[styleTexteInfobulle, l.total && styles.calculTotal]}>
                  {l.libelle}
                </Text>
              </View>
            </View>
          ))}
        </InfobulleSombre>
      ) : t.infobulle && t.infobulle.length > 0 ? (
        <InfobulleSombre
          visible={survolee}
          lignes={t.infobulle}
          position={
            curseur ? { left: bornerGauche(curseur.x + 14, 280), top: curseur.y + 16 } : null
          }
        />
      ) : null}
    </View>
  );
}

const LARGEUR_CALCUL = 230;

const styles = StyleSheet.create({
  bandeau: { marginBottom: 12 },
  cellule: { minWidth: 0 },
  calculLigne: { flexDirection: "row", alignItems: "baseline" },
  calculSigne: { width: 14 },
  calculMontant: {
    width: 78,
    textAlign: "right",
    marginRight: 8,
    fontVariant: ["tabular-nums"],
  },
  calculTotal: { fontWeight: "700" },
  calculSeparateur: {
    height: 1,
    backgroundColor: "rgba(232,228,216,0.35)",
    marginVertical: 4,
  },
  tuile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 16,
    paddingHorizontal: 18,
    minWidth: 0,
  },
  carreIcone: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  textes: { flex: 1, minWidth: 0, gap: 2 },
  // Ombre seule (jamais de transform : décalage de mise en page).
  tuileSurvolee: {
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
  },
  separateur: { width: 1, alignSelf: "stretch", marginHorizontal: 4 },
  contenuDroit: { flex: 2, minWidth: 0, justifyContent: "center" },
  libelle: {
    fontSize: 10,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  valeur: { fontSize: 22, fontWeight: "800" },
  detail: { fontSize: 11 },
});
