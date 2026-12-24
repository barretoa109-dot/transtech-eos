import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { leerPorPaginas, leerTodas } from "./avisos-paginas.ts";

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

test("leerTodas trae las 2.500 filas y no devuelve un saldo a medias si una página falla", async () => {
  const todas = base(2500);
  const bien = await leerTodas(async (a, b) => ({ data: todas.slice(a, b + 1), error: null }));
  assert.deepEqual(bien, { data: todas, error: null });

  const mal = await leerTodas<{ usuario_id: string }, string>(async (a, b) =>
    a < 2000 ? { data: todas.slice(a, b + 1), error: null } : { data: null, error: "caída" },
  );
  assert.deepEqual(mal, { data: null, error: "caída" });
});

/*
 * El error que esto evita: leer por fecha ascendente sin páginas pierde, pasadas
 * las 1.000 filas, los movimientos más nuevos, y el saldo sale mal sin error.
 */
test("ninguna lectura de movimientos por fecha ascendente queda sin paginar", () => {
  const raiz = new URL("..", import.meta.url);
  const sinPaginar: string[] = [];
  const archivos = ["app", "lib"].flatMap((carpeta) =>
    readdirSync(new URL(`${carpeta}/`, raiz), { recursive: true, encoding: "utf8" })
      .filter((a) => a.endsWith(".ts"))
      .map((a) => `${carpeta}/${a}`),
  );
  for (const archivo of archivos) {
    // `avisarRiesgos.ts` lo pagina el PR del aviso de ritmo (#424).
    if (archivo.endsWith(".test.ts") || archivo.endsWith("avisarRiesgos.ts")) continue;
    const partes = readFileSync(new URL(archivo, raiz), "utf8").split('.from("eos_movimientos_financieros")').slice(1);
    for (const parte of partes) {
      const consulta = parte.split(/\.from\(/)[0];
      const orden = consulta.indexOf('.order("fecha", { ascending: true })');
      if (orden >= 0 && !consulta.slice(orden).includes(".range(")) sinPaginar.push(archivo);
    }
  }
  assert.deepEqual(sinPaginar, []);
});
