// P086 (2026-11-10) : une catégorie PONCTUELLE (Fixe non répétée, Variable
// non récurrente) d'un mois archivé ne doit jamais réapparaître dans le
// snapshot d'un mois suivant — ni avec son montant (double comptage), ni
// en ligne fantôme à 0 €. Harnais copié de archivageMensuel.test.ts.
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

// RÈGLE : notifications/widgetsSync s'appuient sur des modules natifs
// (expo-notifications, expo-widgets...) sans intérêt pour ce test — mockés
// en no-op plutôt que de tirer toute leur chaîne de dépendances natives.
jest.mock("../app/notifications", () => ({
  annulerToutesNotifications: jest.fn(),
  envoyerNotificationEvenementCommun: jest.fn(),
}));
jest.mock("../utils/widgetsSync", () => ({
  synchroniserWidgetAjoutRapide: jest.fn(),
  synchroniserWidgetPlanning: jest.fn(),
}));

// RÈGLE — MOCK SUPABASE GÉNÉRIQUE : chaque maillon de chaîne (.select,
// .eq, .in, .single, .insert, .update, .upsert, .delete) renvoie le MÊME
// objet `chain`, qui est lui-même "thenable" — reproduit fidèlement la
// forme utilisée partout dans app/store.ts (ex.
// `.from(x).update(y).eq(z).then(cb)` aussi bien que
// `await .from(x).upsert(y).select().single()`) sans avoir à répliquer le
// vrai client Supabase. `reponses` permet de configurer le résultat par
// table+opération ; par défaut : `insert`/`upsert` ÉCHOENT la charge
// envoyée (comme le fait réellement `.insert(x).select()` côté Supabase —
// nécessaire ici pour que `snapshot_enveloppes` retourne bien AUTANT de
// lignes que fournies, cf. garde-fou `lignesInserees.length !==
// params.enveloppes.length` dans enregistrerSnapshotMoisSupabase),
// `select`/`update`/`delete` non configurés répondent `{ data: null,
// error: null }`, suffisant pour les écritures fire-and-forget de
// appliquerEnveloppes/majDernierMoisArchiveSupabase/majEpargneMoisSupabase
// déclenchées en cascade par l'archivage.
function mockCreerSupabaseMock(reponses: Record<string, Record<string, unknown>>) {
  function chainPour(table: string, operation: string, charge?: unknown) {
    const configure = reponses[table]?.[operation];
    const resultatParDefaut =
      operation === "insert" || operation === "upsert"
        ? { data: charge, error: null }
        : { data: null, error: null };
    const resultat = configure ?? resultatParDefaut;
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      single: () => chain,
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(resultat).then(resolve, reject),
    };
    return chain;
  }
  return {
    auth: {
      getUser: () =>
        Promise.resolve({ data: { user: { id: "test-user-id" } } }),
      // app/store.ts s'abonne à onAuthStateChange au chargement du module
      // (réinitialisation d'état à la déconnexion) — jamais déclenché dans
      // ce test, mock minimal pour que l'import du module ne plante pas.
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
    from: (table: string) => ({
      select: () => chainPour(table, "select"),
      insert: (charge: unknown) => chainPour(table, "insert", charge),
      update: () => chainPour(table, "update"),
      upsert: (charge: unknown) => chainPour(table, "upsert", charge),
      delete: () => chainPour(table, "delete"),
    }),
  };
}

// RÈGLE : mockCreerSupabaseMock() est appelée DANS la factory elle-même
// (jamais assignée à une const en dehors) — une fonction déclarée avec
// `function` est intégralement hoistée par JS, donc toujours disponible
// ici quel que soit l'ordre après le hoisting des appels jest.mock() par
// babel-plugin-jest-hoist ; une const externe, elle, ne l'aurait pas été.
jest.mock("../supabaseClient", () => ({
  supabase: mockCreerSupabaseMock({
    snapshots_mois: {
      upsert: { data: { id: "snap-test-1" }, error: null },
    },
  }),
}));

// Importé APRÈS les jest.mock ci-dessus (hoistés par Jest de toute façon,
// mais l'ordre de lecture reste plus clair ainsi).
import { __testArchivage, type Enveloppe } from "../app/store";

function enveloppe(partiel: Partial<Enveloppe> & Pick<Enveloppe, "id" | "nom" | "type">): Enveloppe {
  return { depense: 0, budget: 0, couleur: "#000000", recurrente: false, ...partiel };
}

describe("archivage — catégories ponctuelles d'un mois passé", () => {
  beforeEach(() => {
    __testArchivage.definirEtatPourTest({
      userId: "test-user-id",
      dernierMoisArchive: null,
      epargneMois: 0,
      objectifs: [],
      historiquesMois: [],
      transactions: [
        { id: "t-cadeau", nom: "Cadeau", montant: 60, enveloppeId: "env-cadeau", date: "2026-09-12" },
      ],
      argentDisponibleReportAuto: false,
      enveloppes: [
        enveloppe({
          id: "env-loyer", nom: "Loyer", type: "Fixe", depense: 900, budget: 900,
          repeteChaqueMois: true, payee: true, dateFixe: "2026-10-05",
        }),
        // Facture ponctuelle de septembre, payée.
        enveloppe({
          id: "env-garagiste", nom: "Garagiste", type: "Fixe", depense: 120, budget: 120,
          payee: true, dateFixe: "2026-09-20",
        }),
        // Variable ponctuelle de septembre.
        enveloppe({
          id: "env-cadeau", nom: "Cadeau", type: "Variable", depense: 60, budget: 60,
          moisComptage: "2026-09-01",
        }),
      ],
    });
  });

  it("septembre : le snapshot contient la facture et le cadeau", async () => {
    await __testArchivage.archiverMoisActuelInterneCoeur(8, 2026);
    const sept = __testArchivage.obtenirEtatPourTest().historiquesMois.find((s) => s.mois === 8);
    expect(sept?.enveloppes.map((e) => e.nom).sort()).toEqual(["Cadeau", "Garagiste", "Loyer"]);
    expect(sept?.totalDepense).toBe(1080);
  });

  it("octobre : ni la facture ni le cadeau de septembre ne sont recomptés", async () => {
    await __testArchivage.archiverMoisActuelInterneCoeur(8, 2026);
    // Octobre : seul le loyer est payé.
    const etat = __testArchivage.obtenirEtatPourTest();
    __testArchivage.definirEtatPourTest({
      enveloppes: etat.enveloppes.map((e) =>
        e.id === "env-loyer" ? { ...e, depense: 900, payee: true } : e,
      ),
    });
    await __testArchivage.archiverMoisActuelInterneCoeur(9, 2026);
    const apres = __testArchivage.obtenirEtatPourTest();
    const oct = apres.historiquesMois.find((s) => s.mois === 9);
    expect(oct?.totalDepense).toBe(900);
    expect(oct?.enveloppes.map((e) => e.nom)).toEqual(["Loyer"]);
    // Le snapshot de septembre n'est jamais touché.
    const sept = apres.historiquesMois.find((s) => s.mois === 8);
    expect(sept?.totalDepense).toBe(1080);
    // Les lignes vivantes ponctuelles gardent leur montant (vestigiales).
    expect(apres.enveloppes.find((e) => e.id === "env-garagiste")?.depense).toBe(120);
  });
});

// P091 (2026-11-10) : le montant d'un événement Planning appliqué sur une
// Variable n'est plus effacé par la réconciliation (transactions SEULES) —
// sauf événement de démo (P093, est_demo), déjà compté en transactions.
describe("archivage — événements Planning appliqués sur une Variable", () => {
  const preparer = (estDemo: boolean) =>
    __testArchivage.definirEtatPourTest({
      userId: "test-user-id",
      dernierMoisArchive: null,
      epargneMois: 0,
      objectifs: [],
      historiquesMois: [],
      argentDisponibleReportAuto: false,
      transactions: [
        { id: "t1", nom: "Marché", montant: 50, enveloppeId: "env-courses", date: "2026-09-10" },
      ],
      evenements: [
        { id: "ev1", nom: "Courses Lidl", date: "2026-09-20", estFinancier: true, montant: 30, categorieLiee: "Courses", montantApplique: true, estDemo },
        // Autre mois : jamais compté en septembre.
        { id: "ev2", nom: "Courses août", date: "2026-08-20", estFinancier: true, montant: 99, categorieLiee: "Courses", montantApplique: true },
      ] as unknown as ReturnType<typeof __testArchivage.obtenirEtatPourTest>["evenements"],
      enveloppes: [
        enveloppe({ id: "env-courses", nom: "Courses", type: "Variable", depense: 80, budget: 300, recurrente: true }),
      ],
    });

  it("le snapshot garde transactions + événement du mois (80 €)", async () => {
    preparer(false);
    await __testArchivage.archiverMoisActuelInterneCoeur(8, 2026);
    const sept = __testArchivage.obtenirEtatPourTest().historiquesMois.find((s) => s.mois === 8);
    expect(sept?.enveloppes.find((e) => e.id === "env-courses")?.depense).toBe(80);
    expect(sept?.totalDepense).toBe(80);
  });

  it("événement de démo (seed invité, aussi après conversion) : non additionné", async () => {
    preparer(true);
    await __testArchivage.archiverMoisActuelInterneCoeur(8, 2026);
    const sept = __testArchivage.obtenirEtatPourTest().historiquesMois.find((s) => s.mois === 8);
    expect(sept?.enveloppes.find((e) => e.id === "env-courses")?.depense).toBe(50);
  });
});

describe("vérification d'intégrité — montants d'événements déjà effacés (P091)", () => {
  const maintenant = new Date();
  const prefixe = `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, "0")}`;
  // Mois précédent déjà archivé : l'état porte bien le mois en cours
  // (cf. etatSurMoisEnCours, bug du 2026-12-01) — sans ça, la vérification
  // est volontairement reportée.
  const moisPrecedent = new Date(maintenant.getFullYear(), maintenant.getMonth() - 1, 1);
  const archivePrecedent = {
    mois: moisPrecedent.getMonth(),
    annee: moisPrecedent.getFullYear(),
  };
  const moisComptagePrecedent = `${moisPrecedent.getFullYear()}-${String(moisPrecedent.getMonth() + 1).padStart(2, "0")}-01`;

  it("retrouve le crédit d'un événement appliqué ce mois-ci (50 → 80)", async () => {
    __testArchivage.definirEtatPourTest({
      userId: "test-user-id",
      dernierMoisArchive: archivePrecedent,
      transactions: [
        { id: "t1", nom: "Marché", montant: 50, enveloppeId: "env-courses", date: `${prefixe}-02` },
      ],
      evenements: [
        { id: "ev1", nom: "Courses Lidl", date: `${prefixe}-01`, estFinancier: true, montant: 30, categorieLiee: "Courses", montantApplique: true },
      ] as unknown as ReturnType<typeof __testArchivage.obtenirEtatPourTest>["evenements"],
      enveloppes: [
        // Crédit de 30 € déjà effacé par une ancienne vérification.
        enveloppe({ id: "env-courses", nom: "Courses", type: "Variable", depense: 50, budget: 300, recurrente: true }),
        enveloppe({ id: "env-autre", nom: "Autre", type: "Variable", depense: 0, budget: 10, recurrente: true }),
      ],
    });
    await __testArchivage.verifierIntegriteDepensesInterne();
    expect(
      __testArchivage.obtenirEtatPourTest().enveloppes.find((e) => e.id === "env-courses")?.depense,
    ).toBe(80);
  });
  // Bug du 2026-12-01 : une Variable PONCTUELLE du mois passé (laissée
  // intacte par l'archivage, P086) était "corrigée" à 0 car comparée aux
  // transactions du mois en cours.
  it("ne remet jamais à zéro une Variable ponctuelle d'un mois passé", async () => {
    __testArchivage.definirEtatPourTest({
      userId: "test-user-id",
      dernierMoisArchive: archivePrecedent,
      transactions: [],
      evenements: [],
      enveloppes: [
        enveloppe({
          id: "env-ponctuelle",
          nom: "Courses exceptionnelles",
          type: "Variable",
          depense: 133,
          budget: 200,
          recurrente: false,
          moisComptage: moisComptagePrecedent,
        }),
      ],
    });
    await __testArchivage.verifierIntegriteDepensesInterne();
    expect(
      __testArchivage.obtenirEtatPourTest().enveloppes.find((e) => e.id === "env-ponctuelle")?.depense,
    ).toBe(133);
  });

  it("ne corrige rien tant que le mois précédent n'est pas archivé", async () => {
    const ilYADeuxMois = new Date(maintenant.getFullYear(), maintenant.getMonth() - 2, 1);
    __testArchivage.definirEtatPourTest({
      userId: "test-user-id",
      // Archivage en retard d'un mois : depense porte encore le mois passé.
      dernierMoisArchive: { mois: ilYADeuxMois.getMonth(), annee: ilYADeuxMois.getFullYear() },
      transactions: [],
      evenements: [],
      enveloppes: [
        enveloppe({ id: "env-rec", nom: "Restaurant", type: "Variable", depense: 34, budget: 100, recurrente: true }),
      ],
    });
    await __testArchivage.verifierIntegriteDepensesInterne();
    expect(
      __testArchivage.obtenirEtatPourTest().enveloppes.find((e) => e.id === "env-rec")?.depense,
    ).toBe(34);
  });
});
