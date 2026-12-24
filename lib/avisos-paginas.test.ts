import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { leerPorPaginas } from "./avisos-paginas.ts";

const base = (total: number) => Array.from({ length: total }, (_, i) => ({ usuario_id: `u${i}` }));

test("lee a todas las cuentas, también cuando el total cae justo en el borde de una página", async () => {
  for (const total of [0, 1, 49, 50, 51, 100, 250]) {
    const todas = base(total);
    const { filas, error } = await leerPorPaginas<{ usuario_id: string }>(
      async (desde, hasta) => ({ data: todas.slice(desde, hasta + 1), error: null }),
      50,
    );
    assert.equal(error, null);
    assert.deepEqual(filas, todas);
  }
});

test("si falla una página, devuelve lo leído y el error", async () => {
  const todas = base(120);
  const { filas, error } = await leerPorPaginas(
    async (desde, hasta) => (desde < 100 ? { data: todas.slice(desde, hasta + 1), error: null } : { data: null, error: "caída" }),
    50,
  );
  assert.equal(filas.length, 100);
  assert.equal(error, "caída");
});

test("ningún aviso diario de plata, negocio o CRM vuelve a tener tope de cuentas", () => {
  for (const archivo of ["finanzas/avisarRiesgos.ts", "finanzas/avisarVencimientos.ts", "erp/avisar-negocio.ts", "crm/avisar-crm.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(archivo, import.meta.url), "utf8"), /\.limit\(MAX_/, archivo);
  }
});
