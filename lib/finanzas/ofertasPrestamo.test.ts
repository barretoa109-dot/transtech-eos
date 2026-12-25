import assert from "node:assert/strict";
import { test } from "node:test";

import { ofertaDesdeFila, validarOferta } from "./ofertasPrestamo.ts";

const entrada = {
  moneda: "USD",
  capital: 1500.5,
  tasa: { valor: 10, tipo: "TEA" },
  plazo_meses: 6,
  sistema: "aleman",
  cargos: [{ nombre: "Seguro", tipo: "fijo", valor: 2.5, momento: "cada_cuota" }],
  iva_interes_pct: null,
  primera_cuota: "2027-01-15",
};

test("lo que se guarda vuelve igual y con su resultado", () => {
  const guardada = validarOferta({ entidad: " Cooperativa ", entrada });
  assert.ok("fila" in guardada);

  const oferta = ofertaDesdeFila(
    { ...guardada.fila, id: "x", ambito: "personal", version: 3, actualizado_en: "2026-12-24" },
    [],
    "2026-12",
  );
  assert.equal(oferta.entidad, "Cooperativa");
  assert.deepEqual(oferta.entrada, entrada);
  assert.equal(oferta.version, 3);
  assert.equal(oferta.resultado.tea, 10);
  assert.equal("cuotas" in oferta.resultado, false);
});

test("sin entidad o con una entrada mala dice qué falta", () => {
  assert.equal((validarOferta({ entrada }) as { codigo: string }).codigo, "entidad_invalida");
  assert.equal((validarOferta({ entidad: "Banco" }) as { codigo: string }).codigo, "moneda_invalida");
});
