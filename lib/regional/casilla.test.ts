import assert from "node:assert/strict";
import test from "node:test";

import { hayIlegible, ILEGIBLE, valorDeCasilla } from "./casilla.ts";
import { crearFormato } from "./formato.ts";

const py = crearFormato("es-PY");

test("una casilla de precio lee lo que la persona escribió", () => {
  assert.equal(valorDeCasilla(py, "800.000", "PYG"), "800000");
  assert.equal(valorDeCasilla(py, "₲ 1.500.000", "PYG"), "1500000");
  assert.equal(valorDeCasilla(py, "12,50", "USD"), "12.5");
  assert.equal(valorDeCasilla(py, "12.50", "USD"), "12.5");
  assert.equal(valorDeCasilla(py, "  ", "PYG"), "");
});

test("lo que no se entiende no se convierte en otro número", () => {
  // Antes "12.50" se guardaba como 1250.
  assert.equal(valorDeCasilla(py, "12.50", "PYG"), ILEGIBLE);
  assert.equal(valorDeCasilla(py, "12a", "PYG"), ILEGIBLE);
  assert.ok(hayIlegible("", "5", ILEGIBLE));
  assert.ok(Number.isNaN(Number(ILEGIBLE)));
});
