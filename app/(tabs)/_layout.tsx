import { Ionicons } from "@expo/vector-icons";
import {
  createMaterialTopTabNavigator,
  MaterialTopTabNavigationEventMap,
  MaterialTopTabNavigationOptions,
} from "expo-router/js-top-tabs";
import { ParamListBase, TabNavigationState } from "expo-router/react-navigation";
import { withLayoutContext } from "expo-router";
import { useEffect } from "react";
import { AppState, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccessibilite } from "../AccessibiliteContext";
import { EspaceDissousBanner } from "../EspaceDissousBanner";
import { EchelleBureauProvider } from "../EchelleBureauContext";
import { useEspacePartage } from "../EspacePartageContext";
import { GuestBanner } from "../GuestBanner";
import { PagerSwipeProvider, usePagerSwipe } from "../PagerSwipeContext";
import { RecurrenceSuggestionBanner } from "../RecurrenceSuggestionBanner";
import { SynchronisationBanner } from "../SynchronisationBanner";
import { SyncErrorBanner } from "../SyncErrorBanner";
import { useObjectifs } from "../store";
import { useTheme } from "../ThemeContext";
import { useEstBureauWeb } from "../useTablette";

const INTERVALLE_VERIFICATION_MS = 60000;

const { Navigator } = createMaterialTopTabNavigator();

const MaterialTopTabs = withLayoutContext<
  MaterialTopTabNavigationOptions,
  typeof Navigator,
  TabNavigationState<ParamListBase>,
  MaterialTopTabNavigationEventMap
>(Navigator);

function TabsNavigator() {
  const { couleurs: C } = useTheme();
  const { echelleTexte } = useAccessibilite();
  const { swipeOngletsActif } = usePagerSwipe();
  const insets = useSafeAreaInsets();
  // Bureau web : tab bar remplacée par la sidebar (components/SidebarWeb.tsx,
  // montée par app/_layout.tsx) et swipe désactivé (glisser à la souris
  // changerait d'onglet par erreur) — cf. RÈGLE dans app/useTablette.ts.
  const estBureauWeb = useEstBureauWeb();

  return (
    <MaterialTopTabs
      tabBarPosition="bottom"
      tabBar={estBureauWeb ? () => null : undefined}
      screenOptions={{
        swipeEnabled: swipeOngletsActif && !estBureauWeb,
        tabBarShowIcon: true,
        tabBarIndicatorStyle: { height: 0 },
        tabBarStyle: {
          backgroundColor: C.carte,
          borderTopColor: C.carteBorder,
          borderTopWidth: 1,
          height: 60 + insets.bottom,
          paddingBottom: 8 + insets.bottom,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarActiveTintColor: C.tabActif,
        tabBarInactiveTintColor: C.tabInactif,
        tabBarLabelStyle: {
          fontSize: 10 * echelleTexte,
          fontWeight: "500",
          textTransform: "none",
        },
        tabBarItemStyle: { paddingTop: 6 },
      }}
    >
      <MaterialTopTabs.Screen
        name="index"
        options={{
          title: "Aperçu",
          tabBarIcon: ({ color }) => (
            <Ionicons name="search-outline" size={22} color={color} />
          ),
        }}
      />
      <MaterialTopTabs.Screen
        name="budget"
        options={{
          title: "Budget",
          tabBarIcon: ({ color }) => (
            <Ionicons name="wallet-outline" size={22} color={color} />
          ),
        }}
      />
      <MaterialTopTabs.Screen
        name="planning"
        options={{
          title: "Planning",
          tabBarIcon: ({ color }) => (
            <Ionicons name="calendar-outline" size={22} color={color} />
          ),
        }}
      />
      <MaterialTopTabs.Screen
        name="analytics"
        options={{
          title: "Statistiques",
          tabBarIcon: ({ color }) => (
            <Ionicons name="bar-chart-outline" size={22} color={color} />
          ),
        }}
      />
    </MaterialTopTabs>
  );
}

export default function TabLayout() {
  const objStore = useObjectifs();
  // Bureau web : typographie réduite des 4 onglets (EchelleBureauProvider).
  const estBureauWeb = useEstBureauWeb();
  const { rafraichirEspace } = useEspacePartage();

  useEffect(() => {
    // RÈGLE À NE JAMAIS CASSER — ARCHIVAGE TOUJOURS EN PREMIER, ATTENDU
    // AVANT LES AUTRES VÉRIFICATIONS : les autres verifier* (échéances
    // fixes, événements financiers, motifs récurrents) lisent/écrivent sur
    // etat.enveloppes — les lancer AVANT que verifierArchivageMois() ait
    // fini de rattraper un éventuel retard (snapshot + remise à zéro +
    // reconduction des entrées récurrentes) les ferait tourner sur des
    // données d'un mois précédent encore présentes, avec le risque qu'ils
    // marquent une échéance "payée" ou créent un événement à partir de
    // montants qui vont être écrasés une fraction de seconde plus tard par
    // l'archivage. verifierArchivageMois() retourne maintenant sa Promise
    // explicitement pour permettre cet ordre (les autres restent
    // fire-and-forget, indépendants les uns des autres). Même raisonnement
    // pour verifierIntegriteDonnees() (vérification d'intégrité
    // Variable-only, cf. RÈGLE dans app/store.ts) : attendue juste après
    // l'archivage, jamais avant, pour ne comparer depense aux transactions
    // QUE sur le mois déjà rattrapé.
    const verifierEtat = async () => {
      await objStore.verifierArchivageMois();
      await objStore.verifierIntegriteDonnees();
      objStore.verifierEcheancesFixes();
      objStore.verifierVersementsObjectifs();
      objStore.verifierEvenementsFinanciers();
      objStore.verifierMotifsRecurrents();
      // RÈGLE : décision produit du 2026-09-18 — comble le délai de
      // détection d'une dissolution d'espace partagé pendant une session
      // active (pas de Realtime Supabase dans ce projet, cf. RÈGLE détaillée
      // dans EspacePartageContext.tsx::rafraichirEspace). Fire-and-forget,
      // indépendant des autres vérifications ci-dessus (pas de lien avec
      // l'archivage/les échéances). No-op silencieux si le Provider n'est
      // pas monté (rafraichirEspace retombe sur son défaut async () => {}).
      rafraichirEspace();
    };

    (async () => {
      await Promise.all([
        objStore.chargerEnveloppes(),
        objStore.chargerObjectifs(),
        objStore.chargerEvenements(),
        objStore.chargerTransactions(),
        objStore.chargerModelesDepenses(),
        objStore.chargerHistoriquePaiements(),
        objStore.chargerHistoriquesMois(),
      ]);
      // RÈGLE À NE JAMAIS CASSER — RATTRAPAGE FORCÉ SI TROP EN RETARD
      // (demande explicite du 2026-10-02, point 1) : etat.dernierMoisArchive
      // vient d'être chargé par chargerObjectifs() ci-dessus — on peut donc
      // déjà juger ici, AVANT marquerChargementInitialTermine(), si l'app a
      // raté plus d'un changement de mois complet. Dans ce cas (seulement),
      // on attend que l'archivage ait fini de rattraper avant de lever le
      // flag qui autorise l'affichage — jamais pour le cas normal (1 mois de
      // retard, l'état courant), qui reste géré en tâche de fond par
      // verifierEtat() ci-dessous comme avant, sans ralentir le lancement.
      await objStore.verifierArchivageMoisAuLancement();
      // RÈGLE À NE JAMAIS CASSER — cf. EtatStore.chargementInitialTermine :
      // posé ICI, juste après ce premier Promise.all, avant verifierEtat()
      // (qui peut lui-même prendre du temps) — c'est le signal que
      // enveloppes/transactions reflètent enfin la réalité du compte, pas
      // juste ETAT_INITIAL le temps que Supabase réponde.
      objStore.marquerChargementInitialTermine();
      await verifierEtat();
    })();

    const intervalle = setInterval(verifierEtat, INTERVALLE_VERIFICATION_MS);
    const abonnement = AppState.addEventListener("change", (etatApp) => {
      if (etatApp === "active") verifierEtat();
    });

    return () => {
      clearInterval(intervalle);
      abonnement.remove();
    };
  }, []);

  return (
    <PagerSwipeProvider>
      <View style={{ flex: 1 }}>
        <GuestBanner topSafeArea />
        <SyncErrorBanner />
        <EspaceDissousBanner />
        <RecurrenceSuggestionBanner />
        <SynchronisationBanner />
        <EchelleBureauProvider actif={estBureauWeb}>
          <TabsNavigator />
        </EchelleBureauProvider>
      </View>
    </PagerSwipeProvider>
  );
}
