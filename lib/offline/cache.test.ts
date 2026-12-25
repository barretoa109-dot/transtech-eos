import assert from "node:assert/strict";
import test from "node:test";

import { antiguedad, borrarCache, guardarSnapshot, leerSnapshot } from "./cache.ts";

// Node no tiene `indexedDB`: exactamente el mismo camino que un navegador
// viejo o un modo privado estricto. Sirve para probar que ninguno de los
// dos lanza ni rompe la pantalla que los llama.

test("sin indexedDB, guardarSnapshot no lanza", async () => {
  await assert.doesNotReject(guardarSnapshot("clave", { a: 1 }));
});

test("sin indexedDB, leerSnapshot devuelve null en vez de lanzar", async () => {
  assert.equal(await leerSnapshot("clave"), null);
});

test("sin indexedDB, borrarCache no lanza", async () => {
  // T-10: se llama al cerrar sesión. Si lanzara, dejaría a alguien con la
  // sesión a medio cerrar en un navegador sin indexedDB (modo privado).
  await assert.doesNotReject(borrarCache());
});

test("antiguedad: minutos, horas y días", () => {
  const ahora = new Date("2026-11-07T12:00:00Z");

  assert.deepEqual(antiguedad("2026-11-07T11:59:45Z", ahora), { unidad: "instantes", cantidad: 0 });
  assert.deepEqual(antiguedad("2026-11-07T11:59:00Z", ahora), { unidad: "minutos", cantidad: 1 });
  assert.deepEqual(antiguedad("2026-11-07T11:30:00Z", ahora), { unidad: "minutos", cantidad: 30 });
  assert.deepEqual(antiguedad("2026-11-07T11:00:00Z", ahora), { unidad: "horas", cantidad: 1 });
  assert.deepEqual(antiguedad("2026-11-07T06:00:00Z", ahora), { unidad: "horas", cantidad: 6 });
  assert.deepEqual(antiguedad("2026-11-06T12:00:00Z", ahora), { unidad: "dias", cantidad: 1 });
  assert.deepEqual(antiguedad("2026-11-04T12:00:00Z", ahora), { unidad: "dias", cantidad: 3 });
});

test("antiguedad: una fecha ilegible no lanza (NaN en vez de un número negativo)", () => {
  assert.deepEqual(antiguedad("no es fecha"), { unidad: "instantes", cantidad: 0 });
});
