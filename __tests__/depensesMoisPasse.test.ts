// P087 (2026-11-10) : modifier / ajouter / supprimer une dépense d'un mois
// ARCHIVÉ met à jour son snapshot (par delta), jamais `depense` vivant du
// mois en cours — et le passage au mois suivant ne perd ni ne recompte
// rien. Harnais repris de archivageMensuel.test.ts.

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
jest.mock("../supabaseClient", () => {
  const client = mockCreerSupabaseMock({});
  const fromOrigine = client.from;
  // Un id de snapshot DISTINCT par mois (le harnais d'origine renvoie
  // toujours "snap-test-1"), et un id pour chaque transaction insérée.
  client.from = (table: string) => {
    const t = fromOrigine(table);
    if (table === "snapshots_mois") {
      return {
        ...t,
        upsert: (charge: unknown) => {
          const { mois, annee } = charge as { mois: number; annee: number };
          const res = { data: { id: `snap-${annee}-${mois}` }, error: null };
          const chain: Record<string, unknown> = {
            select: () => chain,
            single: () => chain,
            then: (r: (v: unknown) => unknown) => Promise.resolve(res).then(r),
          };
          return chain;
        },
      };
    }
    if (table === "transactions") {
      return {
        ...t,
        insert: (chargeBrute: unknown) => {
          const charge = chargeBrute as Record<string, unknown>;
          const res = { data: { ...charge, id: `tx-${String(charge.date)}-${String(charge.montant)}` }, error: null };
          const chain: Record<string, unknown> = {
            select: () => chain,
            single: () => chain,
            then: (r: (v: unknown) => unknown) => Promise.resolve(res).then(r),
          };
          return chain;
        },
      };
    }
    return t;
  };
  return { supabase: client };
});

// useObjectifs() n'utilise que useState : remplacé par une version
// minimale pour appeler les vraies fonctions du store hors composant.
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useState: (init: unknown) => [
    typeof init === "function" ? (init as () => unknown)() : init,
    () => {},
  ],
}));

import { __testArchivage, useObjectifs, type Enveloppe } from "../app/store";

const attendre = () => new Promise((r) => setTimeout(r, 0));

function enveloppe(partiel: Partial<Enveloppe> & Pick<Enveloppe, "id" | "nom" | "type">): Enveloppe {
  return { depense: 0, budget: 0, couleur: "#000000", recurrente: false, ...partiel };
}

const snap = (mois: number) =>
  __testArchivage.obtenirEtatPourTest().historiquesMois.find((s) => s.mois === mois && s.annee === 2026);
const ligne = (mois: number, id: string) => snap(mois)?.enveloppes.find((e) => e.id === id)?.depense;
const vivant = (id: string) =>
  __testArchivage.obtenirEtatPourTest().enveloppes.find((e) => e.id === id)?.depense;

describe("dépenses d'un mois archivé", () => {
  beforeEach(async () => {
    __testArchivage.definirEtatPourTest({
      userId: "test-user-id",
      dernierMoisArchive: null,
      epargneMois: 0,
      objectifs: [],
      historiquesMois: [],
      argentDisponibleReportAuto: false,
      transactions: [
        { id: "t-sept", nom: "Supermarché", montant: 150, enveloppeId: "env-courses", date: "2026-09-15" },
      ],
      enveloppes: [
        enveloppe({ id: "env-courses", nom: "Courses", type: "Variable", depense: 150, budget: 300, recurrente: true }),
        enveloppe({ id: "env-resto", nom: "Restos", type: "Variable", depense: 0, budget: 100, recurrente: true }),
        // Créée en octobre : absente du snapshot de septembre.
        enveloppe({ id: "env-sport", nom: "Sport", type: "Variable", depense: 0, budget: 50, moisComptage: "2026-10-01" }),
      ],
    });
    await __testArchivage.archiverMoisActuelInterneCoeur(8, 2026);
    // Octobre (mois en cours) : 40 € de courses.
    const store = useObjectifs();
    await store.ajouterTransaction("Marché", 40, "env-courses", "2026-10-03");
  });

  it("septembre archivé, octobre vivant", () => {
    expect(ligne(8, "env-courses")).toBe(150);
    expect(snap(8)?.totalDepense).toBe(150);
    expect(vivant("env-courses")).toBe(40);
  });

  it("modifier une dépense de septembre met à jour septembre, jamais octobre", async () => {
    const store = useObjectifs();
    expect(await store.modifierTransaction("t-sept", "Supermarché", 200, "env-courses", "2026-09-15")).toBe(true);
    expect(ligne(8, "env-courses")).toBe(200);
    expect(snap(8)?.totalDepense).toBe(200);
    expect(vivant("env-courses")).toBe(40);
  });

  it("changer la catégorie d'une dépense de septembre déplace le montant dans le snapshot", async () => {
    const store = useObjectifs();
    await store.modifierTransaction("t-sept", "Supermarché", 150, "env-resto", "2026-09-15");
    expect(ligne(8, "env-courses")).toBe(0);
    expect(ligne(8, "env-resto")).toBe(150);
    expect(snap(8)?.totalDepense).toBe(150);
  });

  it("ajouter puis supprimer une dépense de septembre", async () => {
    const store = useObjectifs();
    const tx = await store.ajouterTransaction("Oubli", 30, "env-courses", "2026-09-30");
    expect(tx).not.toBeNull();
    expect(ligne(8, "env-courses")).toBe(180);
    expect(vivant("env-courses")).toBe(40);
    store.supprimerTransaction("t-sept");
    await attendre();
    await attendre();
    expect(ligne(8, "env-courses")).toBe(30);
    expect(snap(8)?.totalDepense).toBe(30);
    expect(vivant("env-courses")).toBe(40);
  });

  it("refuse une catégorie absente du mois archivé, sans rien écrire", async () => {
    const store = useObjectifs();
    const tx = await store.ajouterTransaction("Salle", 25, "env-sport", "2026-09-20");
    expect(tx).toBeNull();
    expect(snap(8)?.totalDepense).toBe(150);
    expect(__testArchivage.obtenirEtatPourTest().transactions).toHaveLength(2);
  });

  it("déplacer une dépense de septembre à octobre", async () => {
    const store = useObjectifs();
    await store.modifierTransaction("t-sept", "Supermarché", 150, "env-courses", "2026-10-02");
    expect(ligne(8, "env-courses")).toBe(0);
    expect(vivant("env-courses")).toBe(190);
  });

  it("passage à novembre après modification : rien n'est perdu ni recompté", async () => {
    const store = useObjectifs();
    await store.modifierTransaction("t-sept", "Supermarché", 120, "env-courses", "2026-09-15");
    await store.ajouterTransaction("Oubli", 10, "env-courses", "2026-09-28");
    await __testArchivage.archiverMoisActuelInterneCoeur(9, 2026);
    expect(ligne(8, "env-courses")).toBe(130);
    expect(snap(8)?.totalDepense).toBe(130);
    expect(ligne(9, "env-courses")).toBe(40);
    expect(snap(9)?.totalDepense).toBe(40);
    expect(vivant("env-courses")).toBe(0);
    // Après l'archivage d'octobre, modifier octobre touche son snapshot.
    const txOct = __testArchivage.obtenirEtatPourTest().transactions.find((t) => t.date === "2026-10-03");
    await store.modifierTransaction(txOct!.id, "Marché", 55, "env-courses", "2026-10-03");
    expect(ligne(9, "env-courses")).toBe(55);
    expect(snap(9)?.totalDepense).toBe(55);
    expect(ligne(8, "env-courses")).toBe(130);
    expect(vivant("env-courses")).toBe(0);
    expect(__testArchivage.obtenirEtatPourTest().transactions).toHaveLength(3);
  });
});

// P089 (2026-11-10) : après une correction du mois PRÉCÉDENT, le report du
// mois en cours n'est mis à jour qu'après accord ; jamais en chaîne pour un
// mois plus ancien.
describe("report du mois précédent après correction", () => {
  const ajouterReportOctobre = (montant: number) => {
    const etat = __testArchivage.obtenirEtatPourTest();
    __testArchivage.definirEtatPourTest({
      enveloppes: [
        ...etat.enveloppes,
        enveloppe({
          id: "env-report",
          nom: "Report du mois précédent",
          type: "Entrée",
          depense: montant,
          budget: montant,
          payee: true,
          moisComptage: "2026-10-01",
          dateFixe: "2026-10-01",
        }),
      ],
    });
  };

  beforeEach(async () => {
    __testArchivage.definirEtatPourTest({
      userId: "test-user-id",
      dernierMoisArchive: null,
      epargneMois: 0,
      objectifs: [],
      historiquesMois: [],
      argentDisponibleReportAuto: false,
      propositionReport: null,
      transactions: [
        { id: "t-sept", nom: "Supermarché", montant: 150, enveloppeId: "env-courses", date: "2026-09-15" },
      ],
      enveloppes: [
        enveloppe({ id: "env-courses", nom: "Courses", type: "Variable", depense: 150, budget: 300, recurrente: true }),
        enveloppe({
          id: "env-salaire", nom: "Salaire", type: "Entrée", depense: 1000, budget: 1000,
          payee: true, moisComptage: "2026-09-01", dateFixe: "2026-09-01",
        }),
      ],
    });
    await __testArchivage.archiverMoisActuelInterneCoeur(8, 2026);
    // Reste de septembre : 1000 − 150 = 850, reporté en octobre.
    ajouterReportOctobre(850);
  });

  const report = () =>
    __testArchivage.obtenirEtatPourTest().enveloppes.find((e) => e.id === "env-report");

  it("propose 850 → 800 après +50 € en septembre, et applique si accepté", async () => {
    const store = useObjectifs();
    await store.modifierTransaction("t-sept", "Supermarché", 200, "env-courses", "2026-09-15");
    expect(__testArchivage.obtenirEtatPourTest().propositionReport).toMatchObject({
      mois: 9,
      annee: 2026,
      ancien: 850,
      nouveau: 800,
    });
    expect(report()?.depense).toBe(850);
    store.accepterPropositionReport();
    expect(report()?.depense).toBe(800);
    expect(report()?.budget).toBe(800);
    expect(__testArchivage.obtenirEtatPourTest().propositionReport).toBeNull();
  });

  it("refus : rien ne change dans le mois en cours", async () => {
    const store = useObjectifs();
    await store.modifierTransaction("t-sept", "Supermarché", 200, "env-courses", "2026-09-15");
    store.refuserPropositionReport();
    expect(report()?.depense).toBe(850);
    expect(__testArchivage.obtenirEtatPourTest().propositionReport).toBeNull();
  });

  it("aucune proposition pour un mois plus ancien (pas de recalcul en chaîne)", async () => {
    const store = useObjectifs();
    // Octobre archivé à son tour : septembre n'est plus le mois précédent.
    await __testArchivage.archiverMoisActuelInterneCoeur(9, 2026);
    await store.modifierTransaction("t-sept", "Supermarché", 200, "env-courses", "2026-09-15");
    expect(__testArchivage.obtenirEtatPourTest().propositionReport).toBeNull();
  });
});
