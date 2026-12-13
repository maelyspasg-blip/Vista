import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
// Imports icône par icône (jamais la racine du paquet : Metro n'élague pas,
// toute la bibliothèque Lucide serait embarquée).
import ArrowRightLeft from "lucide-react-native/icons/arrow-right-left";
import Baby from "lucide-react-native/icons/baby";
import Banknote from "lucide-react-native/icons/banknote";
import BookOpen from "lucide-react-native/icons/book-open";
import Building2 from "lucide-react-native/icons/building-2";
import Car from "lucide-react-native/icons/car";
import Coffee from "lucide-react-native/icons/coffee";
import Dog from "lucide-react-native/icons/dog";
import Dumbbell from "lucide-react-native/icons/dumbbell";
import Gamepad2 from "lucide-react-native/icons/gamepad-2";
import HandCoins from "lucide-react-native/icons/hand-coins";
import Heart from "lucide-react-native/icons/heart";
import Home from "lucide-react-native/icons/house";
import Music from "lucide-react-native/icons/music";
import Plane from "lucide-react-native/icons/plane";
import PiggyBank from "lucide-react-native/icons/piggy-bank";
import ShoppingBag from "lucide-react-native/icons/shopping-bag";
import ShoppingCart from "lucide-react-native/icons/shopping-cart";
import Tag from "lucide-react-native/icons/tag";
import UtensilsCrossed from "lucide-react-native/icons/utensils-crossed";
import Wallet from "lucide-react-native/icons/wallet";
import Wifi from "lucide-react-native/icons/wifi";
import {
  getIconForEnveloppe,
  ICONES_ENVELOPPE,
  NomIconeEnveloppe,
} from "../utils/iconeEnveloppe";

// RÈGLE À NE JAMAIS CASSER — ICÔNES D'ENVELOPPE (2026-11-29 bureau web,
// mobile et web mobile depuis le 2026-12-13) : icônes Lucide dans le ruban
// de la carte "pilule", sombres (#1F3D36) ou blanches selon le contraste
// avec la couleur du ruban (couleurIconeSurRuban, components/
// PiluleEnveloppe.tsx). Choix manuel stocké en local UNIQUEMENT
// (AsyncStorage, clé `icone_enveloppe_${id}`, jamais Supabase) : lu d'abord,
// sinon auto-détection par le nom (utils/iconeEnveloppe.ts). Composants de
// présentation : aucune écriture Supabase. (L'icône nue dans la couleur de
// la catégorie, mobile du 2026-12-04, est remplacée par le ruban.)
export const COULEUR_ICONE_ENVELOPPE = "#1F3D36";

const COMPOSANTS: Record<
  NomIconeEnveloppe,
  typeof Wallet
> = {
  Home,
  ShoppingCart,
  Car,
  Heart,
  UtensilsCrossed,
  Gamepad2,
  Wifi,
  ShoppingBag,
  Banknote,
  PiggyBank,
  Building2,
  Plane,
  ArrowRightLeft,
  HandCoins,
  Coffee,
  Music,
  BookOpen,
  Dumbbell,
  Baby,
  Dog,
  Wallet,
  Tag,
};

export function IconeLucide({
  nom,
  taille = 18,
  couleur = COULEUR_ICONE_ENVELOPPE,
}: {
  nom: NomIconeEnveloppe;
  taille?: number;
  couleur?: string;
}) {
  const Composant = COMPOSANTS[nom] ?? Wallet;
  return <Composant size={taille} color={couleur} strokeWidth={2} />;
}

const cleStockage = (id: string) => `icone_enveloppe_${id}`;

const estNomIcone = (v: string | null): v is NomIconeEnveloppe =>
  v !== null && (ICONES_ENVELOPPE as readonly string[]).includes(v);

// Icônes choisies à la main pour une liste d'enveloppes (lecture groupée
// AsyncStorage, best-effort : une erreur = auto-détection), + enregistrement.
export function useIconesEnveloppes(ids: string[]) {
  const [choix, setChoix] = useState<Record<string, NomIconeEnveloppe>>({});
  const cle = ids.join("|");
  useEffect(() => {
    let annule = false;
    const liste = cle ? cle.split("|") : [];
    if (liste.length === 0) return;
    AsyncStorage.multiGet(liste.map(cleStockage))
      .then((paires) => {
        if (annule) return;
        const lus: Record<string, NomIconeEnveloppe> = {};
        paires.forEach(([, v], i) => {
          if (estNomIcone(v)) lus[liste[i]] = v;
        });
        setChoix(lus);
      })
      .catch(() => {});
    return () => {
      annule = true;
    };
  }, [cle]);

  const iconePour = (id: string, nom: string): NomIconeEnveloppe =>
    choix[id] ?? getIconForEnveloppe(nom);

  const choisirIcone = (id: string, icone: NomIconeEnveloppe) => {
    setChoix((c) => ({ ...c, [id]: icone }));
    AsyncStorage.setItem(cleStockage(id), icone).catch(() => {});
  };

  return { iconePour, choisirIcone };
}
