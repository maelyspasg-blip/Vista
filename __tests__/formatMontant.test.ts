import { describe, expect, it } from "@jest/globals";
import { arrondirMontant, formaterEuros, formaterMontant } from "../utils/montant";

const N = " ";

describe("formaterMontant / formaterEuros — format français unique", () => {
  it("entier sans décimales, milliers séparés", () => {
    expect(formaterEuros(3345)).toBe(`3${N}345${N}€`);
    expect(formaterEuros(0)).toBe(`0${N}€`);
    expect(formaterEuros(1234567)).toBe(`1${N}234${N}567${N}€`);
  });
  it("centimes toujours sur deux décimales", () => {
    expect(formaterEuros(557.5)).toBe(`557,50${N}€`);
    expect(formaterEuros(1611.3)).toBe(`1${N}611,30${N}€`);
    expect(formaterMontant(0.05)).toBe("0,05");
  });
  it("arrondit le bruit flottant", () => {
    expect(formaterMontant(32.019999999999996)).toBe("32,02");
    expect(formaterMontant(0.1 + 0.2)).toBe("0,30");
    expect(formaterMontant(9.999)).toBe("10");
    expect(arrondirMontant(32.019999999999996)).toBe(32.02);
  });
  it("négatifs et signe", () => {
    expect(formaterEuros(-1250.5)).toBe(`-1${N}250,50${N}€`);
    expect(formaterEuros(12, { signe: true })).toBe(`+12${N}€`);
    expect(formaterEuros(-0.001)).toBe(`0${N}€`);
  });
});
