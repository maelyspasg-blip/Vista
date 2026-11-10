// P092 (2026-11-10) : seule une catégorie PONCTUELLE, à 0 €, affichée hors
// de son propre mois est masquée dans la vue d'un mois passé.
import type { Enveloppe } from "../app/store";
import { estLigneFantomeArchive } from "../utils/budget";

const OCTOBRE = { annee: 2026, mois: 9 };

function live(champs: Partial<Enveloppe>): Enveloppe {
  return {
    id: "x", nom: "Électroménager", depense: 0, budget: 0, couleur: "#000000",
    recurrente: false, type: "Variable", ...champs,
  };
}

describe("estLigneFantomeArchive", () => {
  it("Variable ponctuelle de septembre, 0 € en octobre → masquée", () => {
    expect(estLigneFantomeArchive({ depense: 0 }, live({ moisComptage: "2026-09-01" }), OCTOBRE.annee, OCTOBRE.mois)).toBe(true);
  });
  it("Fixe ponctuelle de septembre, 0 € en octobre → masquée", () => {
    expect(estLigneFantomeArchive({ depense: 0 }, live({ type: "Fixe", dateFixe: "2026-09-20" }), OCTOBRE.annee, OCTOBRE.mois)).toBe(true);
  });
  it("récurrente à 0 € → affichée (0 € / 150 €)", () => {
    expect(estLigneFantomeArchive({ depense: 0 }, live({ recurrente: true, budget: 150 }), OCTOBRE.annee, OCTOBRE.mois)).toBe(false);
  });
  it("ponctuelle dans son propre mois, à 0 € → affichée", () => {
    expect(estLigneFantomeArchive({ depense: 0 }, live({ moisComptage: "2026-10-01" }), OCTOBRE.annee, OCTOBRE.mois)).toBe(false);
  });
  it("ponctuelle hors de son mois mais non nulle (démo, montant réel) → affichée", () => {
    expect(estLigneFantomeArchive({ depense: 132 }, live({ moisComptage: "2026-11-01" }), OCTOBRE.annee, OCTOBRE.mois)).toBe(false);
  });
  it("catégorie vivante introuvable ou mois inconnu → affichée", () => {
    expect(estLigneFantomeArchive({ depense: 0 }, undefined, OCTOBRE.annee, OCTOBRE.mois)).toBe(false);
    expect(estLigneFantomeArchive({ depense: 0 }, live({}), OCTOBRE.annee, OCTOBRE.mois)).toBe(false);
  });
});
