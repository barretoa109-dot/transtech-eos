import assert from "node:assert/strict";
import test from "node:test";

import { leerNumeroLocal } from "./numeroLocal.ts";

test("el mismo número escrito de cualquier forma vale lo mismo", () => {
  for (const [texto, valor] of [
    ["1.500.000", 1_500_000],
    ["1.500.000,00", 1_500_000],
    ["1,500,000.00", 1_500_000],
    ["1500000.00", 1_500_000],
    ["1.250", 1_250],
    ["12.50", 12.5],
    ["12,5", 12.5],
    ["1,250.50.", 1_250.5],
    ["146473.876", 146_473.876],
    ["0.125", 0.125],
    ["7350", 7_350],
  ] as const) {
    assert.equal(leerNumeroLocal(texto), valor, texto);
  }
});

test("lo que no cierra no se adivina", () => {
  for (const texto of ["1.50.000", "1.2345.678", "", "abc", "12a", "."]) {
    assert.equal(leerNumeroLocal(texto), null, texto);
  }
});
