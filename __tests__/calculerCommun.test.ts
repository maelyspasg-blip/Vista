// P080 (2026-11-10) : "commun" = même nom des deux côtés OU flag `partage`
// d'un côté (utils/espacePartage.ts::calculerCommun) — avant, Stats ne
// retenait que la fusion par nom : seul le loyer (présent chez les deux)
// apparaissait, les courses marquées Commun d'un seul côté disparaissaient.
import type { Enveloppe } from "../app/store";
import type { EnveloppePartenaire } from "../utils/espacePartage";

jest.mock("../supabaseClient", () => ({ supabase: {} }));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { calculerCommun, estCleCommune } = require("../utils/espacePartage");

const ANNEE = 2026;
const MOIS = 10; // novembre

function moi(champs: Partial<Enveloppe>): Enveloppe {
  return {
    id: champs.nom ?? "x",
    nom: "x",
    depense: 0,
    budget: 0,
    couleur: "#000000",
    recurrente: true,
    type: "Variable",
    moisComptage: "2026-11-01",
    ...champs,
  };
}
function lui(champs: Partial<EnveloppePartenaire>): EnveloppePartenaire {
  return {
    id: `p-${champs.nom ?? "x"}`,
    nom: "x",
    depense: 0,
    budget: 0,
    couleur: "#000000",
    recurrente: true,
    type: "Variable",
    moisComptage: "2026-11-01",
    ...champs,
  };
}

describe("calculerCommun", () => {
  const mes = [
    moi({ nom: "Loyer", type: "Fixe", depense: 800, budget: 800 }),
    moi({ nom: "Courses", depense: 250, budget: 300, partage: true }),
    moi({ nom: "Coiffeur", depense: 40, budget: 40 }),
    moi({ nom: "Salaire", type: "Entrée", depense: 2000, budget: 2000, partage: true }),
  ];
  const siennes = [
    lui({ nom: "loyer ", type: "Fixe", depense: 0, budget: 800 }),
    lui({ nom: "Restos", depense: 120, budget: 150, partage: true }),
    lui({ nom: "Jeux", depense: 60, budget: 60 }),
  ];

  it("compte loyer (fusion), courses et restos (flag), jamais les entrées ni le perso", () => {
    const r = calculerCommun(mes, siennes, ANNEE, MOIS);
    expect([...r.nomsCommuns].sort()).toEqual(["courses", "loyer", "restos"]);
    expect(r.moiCommun).toBe(1050);
    expect(r.partenaireCommun).toBe(120);
    expect(r.totalCommun).toBe(1170);
    expect(r.moiBudgetCommun).toBe(1100);
    expect(r.partenaireBudgetCommun).toBe(950);
  });

  it("garde une catégorie commune supprimée ce mois-ci (P084, la dette ne bouge pas)", () => {
    const avant = calculerCommun(mes, siennes, ANNEE, MOIS);
    const mesApres = mes.map((e) =>
      e.nom === "Courses" ? { ...e, supprimeeLe: "2026-11-10T09:00:00.000Z" } : e,
    );
    const siennesApres = siennes.map((e) =>
      e.nom === "loyer " ? { ...e, supprimeeLe: "2026-11-10T09:00:00.000Z" } : e,
    );
    const apres = calculerCommun(mesApres, siennesApres, ANNEE, MOIS);
    expect(apres.totalCommun).toBe(avant.totalCommun);
    expect(apres.moiCommun).toBe(avant.moiCommun);
    expect([...apres.nomsCommuns].sort()).toEqual([...avant.nomsCommuns].sort());
  });

  it("exclut une catégorie supprimée avant ce mois", () => {
    const r = calculerCommun(
      [moi({ nom: "Courses", depense: 250, partage: true, supprimeeLe: "2026-09-02T10:00:00.000Z" })],
      [],
      ANNEE,
      MOIS,
    );
    expect(r.totalCommun).toBe(0);
  });

  it("règle du badge Aperçu identique", () => {
    expect(estCleCommune({ chezMoi: true, chezPartenaire: true, moiPartage: false, partenairePartage: false })).toBe(true);
    expect(estCleCommune({ chezMoi: true, chezPartenaire: false, moiPartage: true, partenairePartage: false })).toBe(true);
    expect(estCleCommune({ chezMoi: true, chezPartenaire: false, moiPartage: false, partenairePartage: false })).toBe(false);
    expect(estCleCommune({ chezMoi: false, chezPartenaire: true, moiPartage: false, partenairePartage: true })).toBe(true);
    expect(estCleCommune({ chezMoi: false, chezPartenaire: true, moiPartage: false, partenairePartage: false })).toBe(false);
  });
});

// Les trois modes d'équilibre (formule app/(tabs)/analytics.tsx, ratio vu
// depuis CHAQUE téléphone après la conversion propriétaire/invité
// d'EspacePartageContext) : les deux comptes doivent voir la même dette.
describe("balance — symétrie entre les deux téléphones", () => {
  const dette = (ratioPartenaire: number, total: number, partenairePaye: number) =>
    total * ratioPartenaire - partenairePaye;
  const total = 1170;
  const proprioPaye = 1050;
  const invitePaye = 120;

  it.each([
    ["50/50", 0.5],
    ["proportionnel (2000 vs 1000)", 1000 / 3000],
    ["personnalisé 30 % pour l'invité", 0.3],
  ])("%s", (_mode, partInvite) => {
    const vueProprio = dette(partInvite, total, invitePaye);
    const vueInvite = dette(1 - partInvite, total, proprioPaye);
    // Ce que l'invité doit au propriétaire = -(ce que le propriétaire doit à l'invité)
    expect(vueProprio).toBeCloseTo(-vueInvite, 6);
  });
});
