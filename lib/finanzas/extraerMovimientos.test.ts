import assert from "node:assert/strict";
import test from "node:test";

import { inferirTipo, parsearImporte } from "./extraerMovimientos.ts";

test("lee el importe de un documento sin multiplicarlo ni achicarlo", () => {
  for (const [texto, monto, moneda] of [
    ["Gs. 1.500.000", 1_500_000, "PYG"],
    ["Gs. 1500000.00", 1_500_000, "PYG"],
    ["Gs. 1.234.567,00", 1_234_567, "PYG"],
    ["Gs. 1,5 millones", 1_500_000, "PYG"],
    ["50 mil guaraníes", 50_000, "PYG"],
    ["USD 1,500.50", 1_500.5, "USD"],
  ] as const) {
    assert.deepEqual(parsearImporte(texto), { monto, moneda }, texto);
  }
});

test("lo que no puede ser ese importe no se propone", () => {
  for (const texto of ["Gs. 12.50", "R$ 50", "50 €", "5,5%", "Gs. 000123"]) {
    assert.equal(parsearImporte(texto), null, texto);
  }
});

test("una palabra adentro de otra no decide la dirección", () => {
  assert.equal(inferirTipo("Retiro por ventanilla").tipo, "gasto");
  assert.equal(inferirTipo("Ventas del día").tipo, "ingreso");
  assert.equal(inferirTipo("Pago recibido del cliente").tipo, "ingreso");
});
