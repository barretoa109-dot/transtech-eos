import assert from "node:assert/strict";
import test from "node:test";

import { compararLectura, type Guardado } from "./releer.ts";

const guardado = (cambios: Partial<Guardado>): Guardado => ({
  id: "m1",
  usuario_id: "u1",
  origen: "chat",
  tipo: "gasto",
  monto: 50_000,
  moneda: "PYG",
  fecha: "2026-12-01",
  descripcion: null,
  texto: "gasté 50 mil en nafta",
  evidencia: null,
  original: null,
  ...cambios,
});

test("lo bien guardado no aparece", () => {
  assert.equal(compararLectura(guardado({})), null);
});

test("encuentra los importes mal leídos", () => {
  const d = compararLectura(guardado({ texto: "hosting 12.50 usd", monto: 1_250, moneda: "USD" }));
  assert.equal(d?.motivo, "monto");
  assert.equal(d?.deberia?.monto, 12.5);

  const correo = compararLectura(guardado({ origen: "correo", texto: null, evidencia: "Gs. 1.500.000,00", monto: 150_000_000 }));
  assert.equal(correo?.deberia?.monto, 1_500_000);
});

test("el signo se lista aparte: pudo elegirlo la persona", () => {
  // Se guardó como ingreso por el "entro" de "centro".
  const texto = "almuerzo en el centro 50 mil";
  assert.equal(compararLectura(guardado({ texto, tipo: "ingreso", confianza: 0.95 }))?.motivo, "tipo");
  // Y este lo eligió la persona.
  assert.equal(compararLectura(guardado({ texto, tipo: "ingreso", confianza: 0.65 })), null);
  assert.equal(compararLectura(guardado({ texto: "me depositaron 50 mil" }))?.motivo, "tipo");
});

test("lo que la persona ya corrigió no se toca", () => {
  const original = { tipo: "gasto", monto: 1_250, moneda: "USD" };
  assert.equal(compararLectura(guardado({ texto: "hosting 12.50 usd", monto: 13, moneda: "USD", original })), null);
});

test("lo que hoy no se guardaría queda para preguntar", () => {
  assert.equal(compararLectura(guardado({ texto: "50.000 pan y 20.000 leche" }))?.motivo, "dudoso");
});
