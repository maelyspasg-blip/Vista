import React, { useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import Svg, { G, Path } from "react-native-svg";
// Imports icône par icône (jamais la racine du paquet Lucide).
import Check from "lucide-react-native/icons/check";
import Info from "lucide-react-native/icons/info";
import X from "lucide-react-native/icons/x";
import { IconeLucide, useIconesEnveloppes } from "../components/IconeEnveloppe";
import { PortailWeb } from "../components/PortailWeb";
import { estCategorieActiveCeMois } from "../utils/budget";
import { POLICE_GRAPHIQUE } from "../utils/policeGraphiques";
import { ICONES_ENVELOPPE, type NomIconeEnveloppe } from "../utils/iconeEnveloppe";
import {
  enregistrerCorrespondancesCategories,
  lireMappingsEspace,
  supprimerMappingCategorie,
  type CategorieFusionnee,
  type CorrespondanceCategories,
} from "../utils/espacePartage";
import { useEspacePartage } from "./EspacePartageContext";
import { useObjectifs } from "./store";
import { Text } from "./Texte";
import { useTheme } from "./ThemeContext";

// RÈGLE À NE JAMAIS CASSER — CARTOGRAPHIE DES CATÉGORIES, BUREAU WEB
// UNIQUEMENT (2026-11-30, demande explicite, style "model view") : PAGE
// PLEIN ÉCRAN (vue en position fixe, inset 0, portail document.body —
// jamais une Modal), ouverte par la roue crantée (app/BoutonReglagesBureau
// .tsx, null hors bureau web / vue partagée). Glisser-relier à la souris
// (mousedown/mousemove/mouseup) ET au toucher depuis le 2026-12-06 (écran
// tactile / tablette dans un navigateur bureau web, > 768px — la page
// demande ≈ 940px : entre 769 et 940px, ex. iPad en portrait, elle déborde
// horizontalement, défaut connu non traité), avec les events touch
// natifs : touchstart sur le bloc, touchmove non passif / touchend /
// touchcancel sur window, un seul doigt suivi (identifier). PAS de web
// mobile tant que la mise en page n'est pas adaptée : 3 colonnes fixes de
// 260px + marges ≈ 940px, inutilisable sur un téléphone (revue du
// 2026-12-06). JAMAIS dans l'application native : la page dépend du DOM
// (PortailWeb renvoie null en natif, window.addEventListener et document y
// sont absents — un appui planterait). Thème : celui de l'app
// (useTheme, ThemeContext), clair #F0F4F8 / sombre #0F1923.
//
// Modèle : la base ne stocke que des PAIRES (ma catégorie, catégorie du
// partenaire, nom_foyer). Un nœud "Foyer" = un REGROUPEMENT de paires :
//   - paires automatiques (cat.fusionnee, même nom des deux côtés) et
//     manuelles au nom de foyer non vide → regroupées par nom normalisé
//     (trim + casse ignorée) ;
//   - manuelle sans nom → son propre nœud ;
//   - nouvelle (en attente) → identifiant de groupe attribué au dépôt.
// Plusieurs catégories d'un même côté peuvent donc pointer vers un même
// Foyer (many-to-one). Lignes courbes SANS pointe : catégorie — Foyer —
// catégorie ; clic sur une ligne = surlignage + × (paires non enregistrées
// seulement) (SVG
// absolute inset 0, pointerEvents none, positions getBoundingClientRect).
//
// Glisser-relier, dans les DEUX sens : depuis un bloc de gauche ou de
// droite, relâcher sur un bloc de l'AUTRE côté (nouveau foyer, nom
// pré-rempli avec la catégorie source) ou sur un nœud Foyer (la catégorie
// rejoint ce foyer : une paire avec chaque catégorie de l'autre côté du
// foyer, même nom de foyer). Jamais deux blocs du même côté. Cible
// surlignée en teal pendant le glissement. Une paire déjà existante
// (dans un sens ou l'autre) n'est jamais recréée.
//
// Les liaisons nouvelles restent en ATTENTE (brouillon conservé à la
// fermeture, compteur renvoyé par onEnAttenteChange → badge de la roue)
// jusqu'au clic sur "Enregistrer" (enregistrerCorrespondancesCategories,
// ids RÉELS : moiIds[0] ; côté partenaire, enveloppe de même nom normalisé,
// active ce mois de préférence ; jamais fusion-…). Paires automatiques :
// lecture seule. Paires manuelles : nom non modifiable (aucune policy
// UPDATE) ; supprimables par leur AUTEUR seulement (policy DELETE
// category_mappings_delete_auteur), après confirmation, via
// supprimerMappingCategorie (filtre user_id + journal audit_operations).
// Écritures : enregistrerCorrespondancesCategories et
// supprimerMappingCategorie uniquement. Export NOMMÉ.
type Props = {
  visible: boolean;
  onClose: () => void;
  onEnAttenteChange?: (n: number) => void;
};

type TypePaire = "auto" | "manuelle" | "nouvelle";
type Paire = {
  cle: string;
  de: string; // bloc de gauche (moi:…)
  vers: string; // bloc de droite (part:…)
  type: TypePaire;
  groupe: string;
  nomFoyer: string;
  // Liaison enregistrée (type "manuelle") : ligne category_mappings et son
  // auteur — seul l'auteur peut la supprimer (policy DELETE).
  mappingId?: string;
  auteurId?: string;
};
type Foyer = { groupe: string; nom: string; paires: Paire[] };
type Ancre = { gauche: number; droite: number; milieuY: number };
// idContact : doigt qui a commencé un glissement tactile (absent à la souris).
type Glisse = { depuis: string; x: number; y: number; idContact?: number };
type ElementDom = { getBoundingClientRect: () => DOMRect };

const THEMES = {
  sombre: {
    fond: "#0F1923",
    carte: "#1A2733",
    bordure: "rgba(255,255,255,0.08)",
    texte: "#FFFFFF",
    attenue: "#8FA3B3",
    infobulle: "#24384A",
    bouton: "rgba(255,255,255,0.08)",
  },
  clair: {
    fond: "#F0F4F8",
    carte: "#FFFFFF",
    bordure: "rgba(31,61,54,0.12)",
    texte: "#1F3D36",
    attenue: "#6B7C86",
    infobulle: "#1F3D36",
    bouton: "rgba(31,61,54,0.08)",
  },
};
const TEAL = "#1D9E75";
// Exportée : aussi la couleur du badge de BoutonReglagesBureau (une seule
// constante d'erreur pour la cartographie).
export const ERREUR = "#E07A5F";

const cleNom = (nom: string) => nom.trim().toLowerCase();
const cleMoi = (cat: CategorieFusionnee) => `moi:${cat.id}`;
const clePart = (cat: CategorieFusionnee) => `part:${cat.id}`;
const cleNoeud = (groupe: string) => `foyer:${groupe}`;
const groupeParNom = (nom: string) => `nom:${cleNom(nom)}`;
// Nom de foyer pré-rempli : le nom de la catégorie source, réduit à son
// premier mot s'il est long ("Abonnements" reste "Abonnements").
const nomFoyerParDefaut = (nom: string) => {
  const propre = nom.trim();
  return propre.length > 14 ? propre.split(/\s+/)[0] : propre;
};

// Infobulle au survol, CSS pur (état local) — s'ouvre SOUS l'élément pour
// ne jamais être coupée par le haut de la zone de défilement.
function AvecInfobulle({
  texte,
  fond,
  style,
  children,
}: {
  texte: string;
  fond: string;
  style?: ViewStyle;
  children: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <View
      style={[styles.porteurInfobulle, style]}
      {...({
        onMouseEnter: () => setVisible(true),
        onMouseLeave: () => setVisible(false),
      } as object)}
    >
      {children}
      {visible && (
        <View style={[styles.bulle, { backgroundColor: fond }]} pointerEvents="none">
          <Text style={styles.texteInfobulle}>{texte}</Text>
        </View>
      )}
    </View>
  );
}

export function ModaleCartographieCategories({ visible, onClose, onEnAttenteChange }: Props) {
  // Thème ACTIF de l'app (ThemeContext : préférence du compte, bascule
  // lune/soleil de l'en-tête) — jamais prefers-color-scheme du navigateur.
  const { theme } = useTheme();
  const sombre = theme === "sombre";
  const T = sombre ? THEMES.sombre : THEMES.clair;
  const objStore = useObjectifs();
  const {
    espaceId,
    categoriesFusionnees,
    donneesPartenaire,
    membrePartenaire,
    couleurMoi,
    couleurPartenaire,
  } = useEspacePartage();
  const prenomPartenaire = membrePartenaire?.prenom || "Partenaire";

  const colonneMoi = categoriesFusionnees.filter((c) => c.moiIds.length > 0);
  const colonnePartenaire = categoriesFusionnees.filter(
    (c) => c.fusionnee || c.moiIds.length === 0,
  );
  const { iconePour } = useIconesEnveloppes(categoriesFusionnees.map((c) => c.id));

  const [mappings, setMappings] = useState<CorrespondanceCategories[] | null>([]);
  const [versionMappings, setVersionMappings] = useState(0);
  const [nouvelles, setNouvelles] = useState<Paire[]>([]);
  const [ancres, setAncres] = useState<Record<string, Ancre>>({});
  const [taille, setTaille] = useState({ largeur: 0, hauteur: 0 });
  const [glisse, setGlisse] = useState<Glisse | null>(null);
  const [cible, setCible] = useState<string | null>(null);
  const [survol, setSurvol] = useState<string | null>(null);
  const [ligneSelectionnee, setLigneSelectionnee] = useState<string | null>(null);
  // Nom saisi par foyer (affiché dans le nœud, appliqué aux paires
  // NOUVELLES à l'enregistrement) et icône choisie par foyer (état local,
  // non persistée en V1).
  const [nomsSaisis, setNomsSaisis] = useState<Record<string, string>>({});
  const [iconesFoyer, setIconesFoyer] = useState<Record<string, NomIconeEnveloppe>>({});
  const [pickerOuvert, setPickerOuvert] = useState<string | null>(null);
  const majNomFoyer = (groupe: string, nom: string) =>
    setNomsSaisis((m) => ({ ...m, [groupe]: nom }));
  const [message, setMessage] = useState<string | null>(null);
  const [enregistrement, setEnregistrement] = useState(false);
  const refConteneur = useRef<View>(null);
  const refsBlocs = useRef(new Map<string, View | null>());
  const compteurGroupe = useRef(0);

  // Brouillon lié à UN espace : il survit à la fermeture de la page, mais
  // jamais à un changement d'espace (sinon des paires pensées pour l'ancien
  // espace seraient enregistrées dans le nouveau, le côté partenaire étant
  // retrouvé par nom). Un espaceId transitoirement vide (rechargement) ne
  // vide rien : seul un passage à un AUTRE espace réinitialise.
  const refEspaceBrouillon = useRef(espaceId);
  useEffect(() => {
    if (!espaceId) return;
    if (refEspaceBrouillon.current && refEspaceBrouillon.current !== espaceId) {
      setNouvelles([]);
      setNomsSaisis({});
      setIconesFoyer({});
    }
    refEspaceBrouillon.current = espaceId;
  }, [espaceId]);

  // Compteur de liaisons en attente → badge de la roue crantée.
  useEffect(() => {
    onEnAttenteChange?.(nouvelles.length);
  }, [nouvelles.length, onEnAttenteChange]);

  // Liaisons manuelles : à l'ouverture et après chaque enregistrement.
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

  // ── Paires affichées : auto + manuelles + nouvelles (sans doublon) ──
  const mesIds = new Set(objStore.enveloppes.map((e) => e.id));
  const paires: Paire[] = [];
  const clesPaires = new Set<string>();
  const ajouter = (p: Paire) => {
    const k = `${p.de}→${p.vers}`;
    if (clesPaires.has(k)) return;
    clesPaires.add(k);
    paires.push(p);
  };
  colonneMoi
    .filter((c) => c.fusionnee)
    .forEach((c) =>
      ajouter({
        cle: `auto:${c.id}`,
        de: cleMoi(c),
        vers: clePart(c),
        type: "auto",
        groupe: groupeParNom(c.nom),
        nomFoyer: c.nom,
      }),
    );
  (mappings ?? []).forEach((m) => {
    const monId = mesIds.has(m.userCategoryId)
      ? m.userCategoryId
      : mesIds.has(m.partnerCategoryId)
        ? m.partnerCategoryId
        : null;
    if (!monId) return;
    const autreId = monId === m.userCategoryId ? m.partnerCategoryId : m.userCategoryId;
    const nomAutre = donneesPartenaire?.enveloppes.find((e) => e.id === autreId)?.nom;
    const gauche = colonneMoi.find((c) => c.moiIds.includes(monId));
    const droite = nomAutre
      ? colonnePartenaire.find((c) => cleNom(c.nom) === cleNom(nomAutre))
      : undefined;
    if (!gauche || !droite) return;
    const nom = m.nomFoyer?.trim() ?? "";
    ajouter({
      cle: `m:${m.id}`,
      de: cleMoi(gauche),
      vers: clePart(droite),
      type: "manuelle",
      groupe: nom ? groupeParNom(nom) : `m:${m.id}`,
      nomFoyer: nom,
      mappingId: m.id,
      auteurId: m.auteurId,
    });
  });
  nouvelles.forEach(ajouter);

  // ── Regroupement en foyers (ordre d'apparition) ──
  const foyers: Foyer[] = [];
  const foyerParGroupe = new Map<string, Foyer>();
  paires.forEach((p) => {
    let f = foyerParGroupe.get(p.groupe);
    if (!f) {
      f = { groupe: p.groupe, nom: p.nomFoyer, paires: [] };
      foyerParGroupe.set(p.groupe, f);
      foyers.push(f);
    }
    f.paires.push(p);
  });
  const blocsLies = new Set(paires.flatMap((p) => [p.de, p.vers]));
  // Type d'un foyer : Entrée (revenus) si sa 1re catégorie est une Entrée.
  const estRevenuFoyer = (f: Foyer) =>
    colonneMoi.find((c) => cleMoi(c) === f.paires[0].de)?.type === "Entrée";

  // Mesure des blocs et nœuds (après rendu, et au redimensionnement).
  const cleMesure = [
    ...colonneMoi.map(cleMoi),
    ...colonnePartenaire.map(clePart),
    ...foyers.map((f) => cleNoeud(f.groupe)),
  ].join("|");
  useEffect(() => {
    if (!visible || typeof window === "undefined") return;
    const mesurer = () => {
      const conteneur = refConteneur.current as unknown as ElementDom | null;
      if (!conteneur) return;
      const rc = conteneur.getBoundingClientRect();
      const lues: Record<string, Ancre> = {};
      refsBlocs.current.forEach((el, cle) => {
        const dom = el as unknown as ElementDom | null;
        if (!dom) return;
        const r = dom.getBoundingClientRect();
        lues[cle] = {
          gauche: r.left - rc.left,
          droite: r.right - rc.left,
          milieuY: r.top - rc.top + r.height / 2,
        };
      });
      setAncres(lues);
      setTaille({ largeur: rc.width, hauteur: rc.height });
    };
    const id = window.requestAnimationFrame(mesurer);
    window.addEventListener("resize", mesurer);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener("resize", mesurer);
    };
  }, [visible, cleMesure]);

  // Fermeture : le brouillon (liaisons en attente) est CONSERVÉ.
  const fermer = () => {
    setMessage(null);
    onClose();
  };
  useEffect(() => {
    if (!visible || typeof window === "undefined") return;
    const auClavier = (e: KeyboardEvent) => {
      if (e.key === "Escape") fermer();
    };
    window.addEventListener("keydown", auClavier);
    return () => window.removeEventListener("keydown", auClavier);
  });

  // Id RÉEL de l'enveloppe du partenaire derrière une ligne (fusion-…).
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

  const nomBloc = (cle: string) =>
    [...colonneMoi.map((c) => [cleMoi(c), c.nom]), ...colonnePartenaire.map((c) => [clePart(c), c.nom])]
      .find(([k]) => k === cle)?.[1] ?? "";

  // Cible valide pour un glissement parti de `depuis` : bloc de l'AUTRE
  // côté, ou nœud Foyer.
  const cibleValide = (depuis: string, cle: string | null) =>
    !!cle &&
    (cle.startsWith("foyer:") ||
      (depuis.startsWith("moi:") && cle.startsWith("part:")) ||
      (depuis.startsWith("part:") && cle.startsWith("moi:")));
  const cleSous = (x: number, y: number) => {
    const el = document
      .elementsFromPoint(x, y)
      .map((e) => (e as HTMLElement).closest?.("[data-bloc]"))
      .find((e): e is Element => !!e);
    return el?.getAttribute("data-bloc") ?? null;
  };

  // Dépôt de `depuis` sur `vers` → paires NOUVELLES (en attente).
  const relier = (depuis: string, vers: string) => {
    const aCreer: Paire[] = [];
    if (vers.startsWith("foyer:")) {
      const foyer = foyers.find((f) => cleNoeud(f.groupe) === vers);
      if (!foyer) return;
      // Foyer sans nom : prend celui de la catégorie glissée ; un nom
      // existant (ou déjà saisi) n'est jamais écrasé.
      const nomActuel = (nomsSaisis[foyer.groupe] ?? foyer.nom).trim();
      const nomRetenu = nomActuel || nomFoyerParDefaut(nomBloc(depuis));
      if (!nomActuel) majNomFoyer(foyer.groupe, nomRetenu);
      const cotePart = depuis.startsWith("part:");
      const enFace = [...new Set(foyer.paires.map((p) => (cotePart ? p.de : p.vers)))];
      enFace.forEach((autre) => {
        const de = cotePart ? autre : depuis;
        const a = cotePart ? depuis : autre;
        if (!clesPaires.has(`${de}→${a}`)) {
          aCreer.push({
            cle: `n:${de}→${a}`,
            de,
            vers: a,
            type: "nouvelle",
            groupe: foyer.groupe,
            nomFoyer: nomRetenu,
          });
        }
      });
      if (aCreer.length === 0) {
        setMessage("Cette catégorie fait déjà partie de ce foyer.");
        return;
      }
    } else {
      const de = depuis.startsWith("moi:") ? depuis : vers;
      const a = depuis.startsWith("moi:") ? vers : depuis;
      if (clesPaires.has(`${de}→${a}`)) {
        setMessage("Ces deux catégories sont déjà reliées.");
        return;
      }
      // Many-to-one : si la cible (en priorité) ou la source appartient
      // déjà à un foyer, la nouvelle paire REJOINT ce foyer (même groupe,
      // même nom) — un seul nœud, toutes les lignes y arrivent. Sinon,
      // nouveau foyer, nom pré-rempli avec la catégorie SOURCE.
      const foyerDe = (bloc: string) =>
        foyers.find((f) => f.paires.some((p) => p.de === bloc || p.vers === bloc));
      const existant = foyerDe(vers) ?? foyerDe(depuis);
      if (!existant) compteurGroupe.current += 1;
      // Foyer existant mais sans nom : nom de la catégorie glissée.
      if (existant && !(nomsSaisis[existant.groupe] ?? existant.nom).trim()) {
        majNomFoyer(existant.groupe, nomFoyerParDefaut(nomBloc(depuis)));
      }
      aCreer.push({
        cle: `n:${de}→${a}`,
        de,
        vers: a,
        type: "nouvelle",
        groupe: existant ? existant.groupe : `g:${compteurGroupe.current}`,
        nomFoyer:
          existant && (nomsSaisis[existant.groupe] ?? existant.nom).trim()
            ? (nomsSaisis[existant.groupe] ?? existant.nom)
            : nomFoyerParDefaut(nomBloc(depuis)),
      });
    }
    setMessage(null);
    setNouvelles((n) => [...n, ...aCreer]);
  };

  // Glisser-relier : écouteurs fenêtre actifs seulement pendant un glissement.
  useEffect(() => {
    if (!glisse || typeof window === "undefined") return;
    // Glissement commencé au doigt : la souris ne le déplace ni ne le
    // termine (portable tactile avec souris) — isolation dans les 2 sens.
    const auMouvement = (e: MouseEvent) => {
      if (glisse.idContact !== undefined) return;
      const rc = (refConteneur.current as unknown as ElementDom | null)?.getBoundingClientRect();
      if (rc) setGlisse((g) => (g ? { ...g, x: e.clientX - rc.left, y: e.clientY - rc.top } : g));
      const sous = cleSous(e.clientX, e.clientY);
      setCible(cibleValide(glisse.depuis, sous) ? sous : null);
    };
    const auRelachement = (e: MouseEvent) => {
      if (glisse.idContact !== undefined) return;
      const depuis = glisse.depuis;
      setGlisse(null);
      setCible(null);
      const vers = cleSous(e.clientX, e.clientY);
      if (vers && cibleValide(depuis, vers)) relier(depuis, vers);
    };
    // Tactile (écran tactile / tablette, web bureau, 2026-12-06) : même logique que la souris, events
    // touch natifs. touchmove NON passif : preventDefault bloque le
    // défilement de la page pendant le glissement. touchend : preventDefault
    // supprime les mousedown/mouseup émulés par le navigateur après un
    // toucher (sinon un glissement souris fantôme pourrait redémarrer).
    // touchcancel (geste interrompu par le système) : abandon sans liaison.
    // Le contact suivi : celui qui a commencé le glissement (multi-touch :
    // un autre doigt ne déplace ni ne termine jamais la liaison).
    const contactSuivi = (liste: TouchList) =>
      Array.from(liste).find((t) => t.identifier === glisse.idContact);
    const auMouvementTactile = (e: TouchEvent) => {
      if (glisse.idContact === undefined) return;
      const touch = contactSuivi(e.touches);
      if (!touch) return;
      e.preventDefault();
      const rc = (refConteneur.current as unknown as ElementDom | null)?.getBoundingClientRect();
      if (rc) setGlisse((g) => (g ? { ...g, x: touch.clientX - rc.left, y: touch.clientY - rc.top } : g));
      const sous = cleSous(touch.clientX, touch.clientY);
      setCible(cibleValide(glisse.depuis, sous) ? sous : null);
    };
    const auRelachementTactile = (e: TouchEvent) => {
      if (glisse.idContact === undefined) return;
      const touch = contactSuivi(e.changedTouches);
      // Un AUTRE doigt levé : le glissement continue.
      if (!touch) return;
      const depuis = glisse.depuis;
      setGlisse(null);
      setCible(null);
      if (e.cancelable) e.preventDefault();
      const vers = cleSous(touch.clientX, touch.clientY);
      if (vers && cibleValide(depuis, vers)) relier(depuis, vers);
    };
    const auAbandonTactile = (e: TouchEvent) => {
      if (glisse.idContact === undefined || !contactSuivi(e.changedTouches)) return;
      setGlisse(null);
      setCible(null);
    };
    window.addEventListener("mousemove", auMouvement);
    window.addEventListener("mouseup", auRelachement);
    window.addEventListener("touchmove", auMouvementTactile, { passive: false });
    window.addEventListener("touchend", auRelachementTactile);
    window.addEventListener("touchcancel", auAbandonTactile);
    return () => {
      window.removeEventListener("mousemove", auMouvement);
      window.removeEventListener("mouseup", auRelachement);
      window.removeEventListener("touchmove", auMouvementTactile);
      window.removeEventListener("touchend", auRelachementTactile);
      window.removeEventListener("touchcancel", auAbandonTactile);
    };
  });

  const commencerGlisse =
    (cle: string) => (e: { nativeEvent: MouseEvent; preventDefault?: () => void }) => {
      e.preventDefault?.();
      const rc = (refConteneur.current as unknown as ElementDom | null)?.getBoundingClientRect();
      if (!rc) return;
      setGlisse({ depuis: cle, x: e.nativeEvent.clientX - rc.left, y: e.nativeEvent.clientY - rc.top });
    };
  // Début de glissement tactile. Pas de preventDefault ici : React enregistre
  // touchstart en passif (il serait ignoré, avec un avertissement) — le
  // défilement est bloqué par le touchmove non passif ci-dessus. Le point de
  // contact est lu sur nativeEvent (react-native-web) ou sur l'événement
  // lui-même ; clientX absent → pageX moins le défilement de la fenêtre.
  type PointContact = {
    identifier: number;
    clientX?: number;
    clientY?: number;
    pageX: number;
    pageY: number;
  };
  const commencerGlisseTactile =
    (cle: string) =>
    (e: {
      nativeEvent?: { touches?: ArrayLike<PointContact>; changedTouches?: ArrayLike<PointContact> };
      touches?: ArrayLike<PointContact>;
      changedTouches?: ArrayLike<PointContact>;
    }) => {
      // Glissement déjà en cours (un 2e doigt sur un autre bloc) : ignoré.
      if (glisse) return;
      // Le doigt qui VIENT de toucher le bloc (changedTouches), pas le
      // premier doigt posé ailleurs sur l'écran.
      const touch =
        e.nativeEvent?.changedTouches?.[0] ??
        e.changedTouches?.[0] ??
        e.nativeEvent?.touches?.[0] ??
        e.touches?.[0];
      if (!touch) return;
      const rc = (refConteneur.current as unknown as ElementDom | null)?.getBoundingClientRect();
      if (!rc) return;
      const x = touch.clientX ?? touch.pageX - window.scrollX;
      const y = touch.clientY ?? touch.pageY - window.scrollY;
      setGlisse({ depuis: cle, x: x - rc.left, y: y - rc.top, idContact: touch.identifier });
    };

  const enregistrer = async () => {
    if (!espaceId || !objStore.userId || nouvelles.length === 0) return;
    const aEcrire = nouvelles
      .map((p) => {
        const gauche = colonneMoi.find((c) => cleMoi(c) === p.de);
        const droite = colonnePartenaire.find((c) => clePart(c) === p.vers);
        const partnerCategoryId = droite ? idReelPartenaire(droite) : null;
        return gauche && partnerCategoryId
          ? {
              userCategoryId: gauche.moiIds[0],
              partnerCategoryId,
              nomFoyer: nomsSaisis[p.groupe] ?? p.nomFoyer,
            }
          : null;
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);
    if (aEcrire.length === 0) {
      setMessage("Liaisons impossibles : catégories introuvables.");
      return;
    }
    setEnregistrement(true);
    const ok = await enregistrerCorrespondancesCategories(espaceId, objStore.userId, aEcrire);
    setEnregistrement(false);
    if (!ok) {
      setMessage("Enregistrement impossible pour l'instant — réessaie plus tard.");
      return;
    }
    setNouvelles([]);
    setMessage(aEcrire.length > 1 ? `${aEcrire.length} liaisons enregistrées.` : "Liaison enregistrée.");
    setVersionMappings((v) => v + 1);
  };

  if (!visible) return null;

  const refBloc = (cle: string) => (el: View | null) => {
    refsBlocs.current.set(cle, el);
  };
  // Lignes courbes SANS pointe (le sens n'a pas d'importance) : courbe
  // de Bézier cubique, points de contrôle horizontaux.
  const controles = (x1: number, y1: number, x2: number, y2: number) => {
    const sens = x2 >= x1 ? 1 : -1;
    const dx = Math.max(30, Math.abs(x2 - x1) / 2) * sens;
    return [x1, y1, x1 + dx, y1, x2 - dx, y2, x2, y2] as const;
  };
  const courbe = (x1: number, y1: number, x2: number, y2: number) => {
    const [, , c1x, c1y, c2x, c2y] = controles(x1, y1, x2, y2);
    return `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
  };
  const pointCourbe = (x1: number, y1: number, x2: number, y2: number, t: number) => {
    const [ax, ay, bx, by, cx, cy, dx, dy] = controles(x1, y1, x2, y2);
    const u = 1 - t;
    return {
      x: u * u * u * ax + 3 * u * u * t * bx + 3 * u * t * t * cx + t * t * t * dx,
      y: u * u * u * ay + 3 * u * u * t * by + 3 * u * t * t * cy + t * t * t * dy,
    };
  };

  const bloc = (cat: CategorieFusionnee, cle: string, couleur: string) => {
    const estCible = cible === cle;
    const lie = blocsLies.has(cle);
    return (
      <View
        key={cle}
        ref={refBloc(cle)}
        style={[
          styles.bloc,
          STYLE_GLISSABLE,
          { backgroundColor: T.carte, borderColor: T.bordure },
          // Catégorie sans aucune liaison : bordure pointillée discrète
          // (reste lisible, invite à la relier).
          !lie && !estCible && glisse?.depuis !== cle && styles.nonLie,
          glisse?.depuis === cle && { borderColor: TEAL },
          estCible && styles.cible,
        ]}
        {...({
          dataSet: { bloc: cle },
          onMouseDown: commencerGlisse(cle),
          onTouchStart: commencerGlisseTactile(cle),
        } as object)}
      >
        <View style={[styles.point, { backgroundColor: couleur }]} />
        <IconeLucide nom={iconePour(cat.id, cat.nom)} taille={16} couleur={T.texte} />
        <Text style={[styles.texteBloc, { color: T.texte }]} numberOfLines={1}>
          {cat.nom}
        </Text>
      </View>
    );
  };

  const noeudFoyer = (f: Foyer) => {
    const cle = cleNoeud(f.groupe);
    const survole = survol === f.groupe;
    const estCible = cible === cle;
    const types = new Set(f.paires.map((p) => p.type));
    const suppressionNoeud = evaluerSuppression(f.paires);
    const aDesNouvelles = types.has("nouvelle");
    const libelleType = aDesNouvelles
      ? "Non enregistrée"
      : types.size === 1
        ? types.has("auto")
          ? "Automatique"
          : "Manuelle"
        : "Automatique et manuelle";
    const premiere = f.paires[0];
    const catIcone = colonneMoi.find((c) => cleMoi(c) === premiere.de);
    const icone: NomIconeEnveloppe =
      iconesFoyer[f.groupe] ?? (catIcone ? iconePour(catIcone.id, catIcone.nom) : "Tag");
    const nomAffiche = nomsSaisis[f.groupe] ?? f.nom;
    return (
      <View
        key={cle}
        ref={refBloc(cle)}
        style={[
          styles.noeud,
          { backgroundColor: T.carte, borderColor: T.bordure },
          survole && { borderColor: "rgba(29,158,117,0.6)" },
          estCible && styles.cible,
          // Picker ouvert : au-dessus des nœuds suivants.
          pickerOuvert === f.groupe && { zIndex: 30 },
        ]}
        {...({
          dataSet: { bloc: cle },
          onMouseEnter: () => setSurvol(f.groupe),
          onMouseLeave: () => setSurvol((s) => (s === f.groupe ? null : s)),
        } as object)}
      >
        {survole && (
          <View style={[styles.infobulle, { backgroundColor: T.infobulle }]} pointerEvents="none">
            <Text style={styles.texteInfobulle}>{libelleType}</Text>
          </View>
        )}
        {/* Icône du foyer : clic → choix parmi les 22 icônes. */}
        <View
          accessibilityRole="button"
          accessibilityLabel="Changer l'icône du foyer"
          style={[styles.boutonIcone, STYLE_CLIQUABLE]}
          {...({
            dataSet: { suppression: "1" },
            onClick: (e: { stopPropagation: () => void }) => {
              e.stopPropagation();
              setPickerOuvert((o) => (o === f.groupe ? null : f.groupe));
            },
          } as object)}
        >
          <IconeLucide nom={icone} taille={16} couleur={TEAL} />
        </View>
        {pickerOuvert === f.groupe && (
          <View
            style={[styles.picker, { backgroundColor: T.carte, borderColor: T.bordure }]}
            {...({ dataSet: { suppression: "1" } } as object)}
          >
            {ICONES_ENVELOPPE.map((nom) => (
              <View
                key={nom}
                accessibilityRole="button"
                accessibilityLabel={nom}
                style={[
                  styles.choixIcone,
                  STYLE_CLIQUABLE,
                  nom === icone && { backgroundColor: "rgba(29,158,117,0.18)" },
                ]}
                {...({
                  onClick: (e: { stopPropagation: () => void }) => {
                    e.stopPropagation();
                    setIconesFoyer((m) => ({ ...m, [f.groupe]: nom }));
                    setPickerOuvert(null);
                  },
                } as object)}
              >
                <IconeLucide nom={nom} taille={16} couleur={T.texte} />
              </View>
            ))}
          </View>
        )}
        {/* <input type="text"> HTML NATIF (page web uniquement : rendue
            dans PortailWeb, jamais dans l'app native). Modifiable dès que le foyer
            contient une liaison NON enregistrée ; le nom s'applique à ces
            liaisons à l'enregistrement. Foyer entièrement enregistré ou
            automatique : lecture seule (aucune policy UPDATE en V1). */}
        <input
          type="text"
          value={nomAffiche}
          readOnly={!aDesNouvelles}
          maxLength={50}
          title={aDesNouvelles ? undefined : "Modification bientôt disponible"}
          onChange={(e) => majNomFoyer(f.groupe, e.target.value)}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: "13px",
            padding: "4px 0",
            border: "none",
            outline: "none",
            background: "transparent",
            color: aDesNouvelles ? T.texte : T.attenue,
            // Même pile que les <Text> de react-native-web (une <div> n'en
            // porte aucune : "inherit" seul donnerait la police par défaut
            // du document).
            fontFamily: POLICE_GRAPHIQUE ?? "inherit",
            cursor: aDesNouvelles ? "text" : "not-allowed",
          }}
        />
        <AvecInfobulle
          texte={suppressionNoeud.ok ? "Supprimer ce foyer et ses liaisons" : suppressionNoeud.raison}
          fond={T.infobulle}
        >
          <View
            accessibilityRole="button"
            accessibilityLabel={
              suppressionNoeud.ok ? "Supprimer ce foyer et ses liaisons" : suppressionNoeud.raison
            }
            style={[
              styles.croixNoeud,
              { backgroundColor: T.bouton },
              suppressionNoeud.ok ? STYLE_CLIQUABLE : [STYLE_INTERDIT, styles.desactive],
            ]}
            {...({
              dataSet: { suppression: "1" },
              onClick: (e: { stopPropagation: () => void }) => {
                e.stopPropagation();
                if (suppressionNoeud.ok) void supprimerPaires(f.paires);
              },
            } as object)}
          >
            <X size={12} color={T.texte} />
          </View>
        </AvecInfobulle>
      </View>
    );
  };

  // Lignes : catégorie de gauche — Foyer — catégorie de droite (une ligne
  // par couple bloc/foyer, quel que soit le nombre de paires).
  type Ligne = { cle: string; x1: number; y1: number; x2: number; y2: number; nouvelle: boolean; groupe: string; bloc: string };
  const fleches: Ligne[] = [];
  const vues = new Set<string>();
  foyers.forEach((f) => {
    const n = ancres[cleNoeud(f.groupe)];
    if (!n) return;
    f.paires.forEach((p) => {
      const a = ancres[p.de];
      const b = ancres[p.vers];
      const nouvelle = p.type === "nouvelle";
      if (a && !vues.has(`${p.de}|${f.groupe}`)) {
        vues.add(`${p.de}|${f.groupe}`);
        fleches.push({ cle: `${p.de}|${f.groupe}`, x1: a.droite, y1: a.milieuY, x2: n.gauche, y2: n.milieuY, nouvelle, groupe: f.groupe, bloc: p.de });
      }
      if (b && !vues.has(`${f.groupe}|${p.vers}`)) {
        vues.add(`${f.groupe}|${p.vers}`);
        fleches.push({ cle: `${f.groupe}|${p.vers}`, x1: n.droite, y1: n.milieuY, x2: b.gauche, y2: b.milieuY, nouvelle, groupe: f.groupe, bloc: p.vers });
      }
    });
  });

  // Suppression : clic sur une ligne → surlignée + × en son milieu (ou ×
  // du nœud Foyer pour toutes ses lignes). Supprimable = toutes les paires
  // concernées sont NOUVELLES (retrait local) ou ENREGISTRÉES PAR MOI
  // (policy DELETE : auteur seulement → supprimerMappingCategorie, après
  // confirmation). Automatique (même nom des deux côtés) ou créée par le
  // partenaire : × désactivé, raison en infobulle.
  const selection = fleches.find((fl) => fl.cle === ligneSelectionnee);
  const pairesDeLigne = (fl: Ligne) =>
    paires.filter((p) => p.groupe === fl.groupe && (p.de === fl.bloc || p.vers === fl.bloc));
  const evaluerSuppression = (cibles: Paire[]): { ok: boolean; raison: string } => {
    if (cibles.some((p) => p.type === "auto")) {
      return { ok: false, raison: "Liaison automatique : même nom des deux côtés" };
    }
    if (cibles.some((p) => p.type === "manuelle" && p.auteurId !== objStore.userId)) {
      return {
        ok: false,
        raison: `Créée par ${prenomPartenaire} : seule cette personne peut la supprimer`,
      };
    }
    return { ok: cibles.length > 0, raison: "" };
  };
  const supprimerPaires = async (cibles: Paire[]) => {
    const enregistrees = cibles.filter((p) => p.type === "manuelle" && p.mappingId);
    if (enregistrees.length > 0) {
      // Confirmation explicite (CLAUDE.md) — page web uniquement, où
      // Alert.alert de react-native-web n'affiche rien.
      const texte =
        enregistrees.length > 1
          ? `Supprimer ces ${enregistrees.length} liaisons ? Cette suppression est définitive.`
          : "Supprimer cette liaison ? Cette suppression est définitive.";
      if (typeof window === "undefined" || !window.confirm(texte)) return;
      if (!objStore.userId) return;
      const resultats = await Promise.all(
        enregistrees.map((p) => supprimerMappingCategorie(p.mappingId!, objStore.userId!)),
      );
      const echecs = resultats.filter((ok) => !ok).length;
      setMessage(
        echecs > 0
          ? "Certaines liaisons n'ont pas pu être supprimées — réessaie plus tard."
          : enregistrees.length > 1
            ? `${enregistrees.length} liaisons supprimées.`
            : "Liaison supprimée.",
      );
      setVersionMappings((v) => v + 1);
    }
    const nouvellesCles = new Set(cibles.filter((p) => p.type === "nouvelle").map((p) => p.cle));
    if (nouvellesCles.size > 0) setNouvelles((n) => n.filter((p) => !nouvellesCles.has(p.cle)));
    setLigneSelectionnee(null);
  };
  const suppressionSelection = selection
    ? evaluerSuppression(pairesDeLigne(selection))
    : { ok: false, raison: "" };
  const selectionSupprimable = suppressionSelection.ok;
  const supprimerSelection = () => {
    if (selection) void supprimerPaires(pairesDeLigne(selection));
  };
  // Clic dans la zone des colonnes (hors blocs/nœuds) : ligne la plus
  // proche du curseur (échantillonnage de la courbe, tolérance 8px).
  const auClicZone = (e: { nativeEvent: MouseEvent }) => {
    const cibleClic = e.nativeEvent.target as HTMLElement | null;
    if (cibleClic?.closest?.("[data-bloc]") || cibleClic?.closest?.("[data-suppression]")) return;
    const rc = (refConteneur.current as unknown as ElementDom | null)?.getBoundingClientRect();
    if (!rc) return;
    const x = e.nativeEvent.clientX - rc.left;
    const y = e.nativeEvent.clientY - rc.top;
    let meilleure: { cle: string; d: number } | null = null;
    fleches.forEach((fl) => {
      for (let i = 0; i <= 30; i++) {
        const pt = pointCourbe(fl.x1, fl.y1, fl.x2, fl.y2, i / 30);
        const d = Math.hypot(pt.x - x, pt.y - y);
        if (d <= 8 && (!meilleure || d < meilleure.d)) meilleure = { cle: fl.cle, d };
      }
    });
    setLigneSelectionnee((meilleure as { cle: string } | null)?.cle ?? null);
    setPickerOuvert(null);
  };
  const milieuSelection = selection
    ? pointCourbe(selection.x1, selection.y1, selection.x2, selection.y2, 0.5)
    : null;

  // Dépenses puis revenus (Entrées), chaque groupe précédé de son label ;
  // séparateur entre les deux. Groupe vide : ni label ni séparateur.
  function sectionsTypees<E>(
    elements: E[],
    estRevenu: (e: E) => boolean,
    rendre: (e: E) => React.ReactNode,
  ) {
    const depenses = elements.filter((e) => !estRevenu(e));
    const revenus = elements.filter(estRevenu);
    return (
      <>
        {depenses.length > 0 && (
          <Text style={[styles.labelSection, { color: T.attenue }]}>DÉPENSES</Text>
        )}
        {depenses.map(rendre)}
        {depenses.length > 0 && revenus.length > 0 && (
          <View style={[styles.separateur, { backgroundColor: T.bordure }]} />
        )}
        {revenus.length > 0 && (
          <Text style={[styles.labelSection, { color: T.attenue }]}>REVENUS</Text>
        )}
        {revenus.map(rendre)}
      </>
    );
  }

  const depart = glisse ? ancres[glisse.depuis] : undefined;
  const departX = depart
    ? glisse!.depuis.startsWith("moi:")
      ? depart.droite
      : depart.gauche
    : 0;

  return (
    <PortailWeb>
      <View style={[styles.page, { backgroundColor: T.fond }, STYLE_PLEIN_ECRAN]}>
        <View style={styles.entete}>
          <View style={styles.blocTitre}>
            <Text style={[styles.titre, { color: T.texte }]}>Cartographie des catégories</Text>
            <Text style={[styles.sousTitre, { color: T.attenue }]}>
              Reliez vos catégories à celles de votre partenaire pour créer une vision commune
              de votre budget.
            </Text>
          </View>
          <Pressable onPress={fermer} style={[styles.boutonFermer, { backgroundColor: T.bouton }]} accessibilityLabel="Fermer">
            <X size={20} color={T.texte} />
          </Pressable>
        </View>
        {(message || mappings === null) && (
          <Text style={[styles.message, { color: mappings === null && !message ? ERREUR : TEAL }]}>
            {message ?? "Liaisons manuelles indisponibles pour l'instant."}
          </Text>
        )}

        <ScrollView style={styles.defilement} contentContainerStyle={styles.contenu}>
          <View
            ref={refConteneur}
            style={styles.colonnes}
            {...({ onClick: auClicZone } as object)}
          >
            <View style={styles.colonne}>
              <Text style={[styles.titreColonne, { color: T.attenue }]}>Moi</Text>
              {sectionsTypees(colonneMoi, (c) => c.type === "Entrée", (c) =>
                bloc(c, cleMoi(c), couleurMoi),
              )}
            </View>
            <View style={styles.colonneFoyer}>
              <View style={styles.titreFoyer}>
                <Text style={[styles.titreColonne, { color: T.attenue, marginBottom: 0 }]}>Foyer</Text>
                <AvecInfobulle
                  texte="Regroupez ici vos catégories communes pour leur donner un nom partagé"
                  fond={T.infobulle}
                >
                  <Info size={14} color={T.attenue} />
                </AvecInfobulle>
              </View>
              {sectionsTypees(foyers, estRevenuFoyer, noeudFoyer)}
              {foyers.length === 0 && (
                <Text style={[styles.vide, { color: T.attenue }]}>
                  Glisse une catégorie vers une catégorie de l&apos;autre colonne.
                </Text>
              )}
            </View>
            <View style={styles.colonne}>
              <Text style={[styles.titreColonne, { color: T.attenue }]}>{prenomPartenaire}</Text>
              {sectionsTypees(colonnePartenaire, (c) => c.type === "Entrée", (c) =>
                bloc(c, clePart(c), couleurPartenaire),
              )}
            </View>

            {/* Superposition des flèches (react-native-svg web n'applique
                pas pointerEvents : la View enveloppante l'assure). */}
            {taille.largeur > 0 && (
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Svg width={taille.largeur} height={taille.hauteur}>
                  {fleches.map((fl) => {
                    const choisie = ligneSelectionnee === fl.cle;
                    const estompee =
                      (ligneSelectionnee && !choisie) || (survol && survol !== fl.groupe);
                    return (
                      <G key={fl.cle} opacity={estompee ? 0.3 : 1}>
                        <Path
                          d={courbe(fl.x1, fl.y1, fl.x2, fl.y2)}
                          stroke={TEAL}
                          strokeWidth={choisie ? 4 : survol === fl.groupe ? 3 : 2}
                          strokeDasharray={fl.nouvelle ? "6,4" : undefined}
                          fill="none"
                        />
                      </G>
                    );
                  })}
                  {glisse && depart && (
                    <G opacity={0.8}>
                      <Path
                        d={courbe(departX, depart.milieuY, glisse.x, glisse.y)}
                        stroke={TEAL}
                        strokeWidth={2}
                        strokeDasharray="6,4"
                        fill="none"
                      />
                    </G>
                  )}
                </Svg>
              </View>
            )}
            {selection && milieuSelection && (
              <AvecInfobulle
                texte={selectionSupprimable ? "Supprimer cette liaison" : suppressionSelection.raison}
                fond={T.infobulle}
                style={{ position: "absolute", left: milieuSelection.x - 11, top: milieuSelection.y - 11 }}
              >
                <View
                  accessibilityRole="button"
                  accessibilityLabel={
                    selectionSupprimable ? "Supprimer cette liaison" : suppressionSelection.raison
                  }
                  style={[
                    styles.croixLigne,
                    { backgroundColor: selectionSupprimable ? TEAL : T.bouton },
                    selectionSupprimable ? STYLE_CLIQUABLE : STYLE_INTERDIT,
                  ]}
                  {...({
                    dataSet: { suppression: "1" },
                    onClick: (e: { stopPropagation: () => void }) => {
                      e.stopPropagation();
                      if (selectionSupprimable) supprimerSelection();
                    },
                  } as object)}
                >
                  <X size={12} color={selectionSupprimable ? "#FFFFFF" : T.attenue} />
                </View>
              </AvecInfobulle>
            )}
          </View>
        </ScrollView>

        {nouvelles.length > 0 && (
          <Pressable
            onPress={enregistrer}
            disabled={enregistrement}
            accessibilityRole="button"
            style={[styles.boutonEnregistrer, STYLE_FIXE_BAS_DROITE, enregistrement && styles.desactive]}
          >
            <Check size={16} color="#FFFFFF" />
            <Text style={styles.texteEnregistrer}>
              {enregistrement ? "Enregistrement…" : `Enregistrer (${nouvelles.length})`}
            </Text>
          </Pressable>
        )}
      </View>
    </PortailWeb>
  );
}

// CSS pur (cast) : page fixe plein écran, bouton fixe en bas à droite,
// blocs glissables.
const STYLE_PLEIN_ECRAN = {
  position: "fixed",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 9000,
} as unknown as ViewStyle;
const STYLE_FIXE_BAS_DROITE = { position: "fixed", right: 32, bottom: 32 } as unknown as ViewStyle;
// touchAction "none" : le navigateur ne fait pas défiler la page quand un
// glissement tactile commence sur un bloc (dès le premier contact, sans
// attendre l'écouteur touchmove) ; WebkitTouchCallout : pas de menu
// contextuel iOS à l'appui long.
const STYLE_GLISSABLE = {
  cursor: "grab",
  userSelect: "none",
  touchAction: "none",
  WebkitTouchCallout: "none",
} as unknown as ViewStyle;
const STYLE_CLIQUABLE = { cursor: "pointer" } as unknown as ViewStyle;
const STYLE_INTERDIT = { cursor: "not-allowed" } as unknown as ViewStyle;

const styles = StyleSheet.create({
  page: { paddingHorizontal: 40, paddingTop: 28 },
  entete: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  titre: { fontSize: 22, fontWeight: "600" },
  blocTitre: { flexShrink: 1, gap: 4 },
  sousTitre: { fontSize: 13 },
  porteurInfobulle: { position: "relative" },
  bulle: {
    position: "absolute",
    top: "100%",
    left: -8,
    marginTop: 6,
    width: 220,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    zIndex: 20,
  },
  labelSection: { fontSize: 10, fontWeight: "600", letterSpacing: 0.8, marginTop: 2 },
  separateur: { height: 1, marginVertical: 6 },
  boutonIcone: { padding: 2, borderRadius: 6 },
  picker: {
    position: "absolute",
    top: "100%",
    left: 0,
    marginTop: 6,
    width: 236,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    zIndex: 40,
  },
  choixIcone: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  croixNoeud: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  boutonFermer: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: "center",
    alignItems: "center",
  },
  message: { fontSize: 13, marginBottom: 12 },
  defilement: { flex: 1 },
  contenu: { paddingTop: 8, paddingBottom: 120 },
  colonnes: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    position: "relative",
  },
  colonne: { width: 260, gap: 10 },
  colonneFoyer: { width: 260, gap: 14, marginHorizontal: 40 },
  titreColonne: {
    fontSize: 12,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  titreFoyer: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  bloc: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  nonLie: { borderStyle: "dashed", borderColor: "rgba(29,158,117,0.45)" },
  cible: { borderColor: TEAL, borderWidth: 2, backgroundColor: "rgba(29,158,117,0.15)" },
  point: { width: 8, height: 8, borderRadius: 4 },
  texteBloc: { fontSize: 14, flexShrink: 1 },
  noeud: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 3,
    borderLeftColor: TEAL,
    paddingHorizontal: 10,
    paddingVertical: 6,
    position: "relative",
  },
  infobulle: {
    position: "absolute",
    top: -26,
    left: 10,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  texteInfobulle: { fontSize: 11, color: "#FFFFFF" },
  boutonRetirer: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
  },
  desactive: { opacity: 0.4 },
  croixLigne: {
    position: "absolute",
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  vide: { fontSize: 13 },
  boutonEnregistrer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: TEAL,
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  texteEnregistrer: { fontSize: 14, fontWeight: "600", color: "#FFFFFF" },
});
