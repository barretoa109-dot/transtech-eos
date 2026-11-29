import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/** v277: el lote semanal de Contenido y sus borradores. */

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  for (const v of ["20261121151000", "20261121152000", "20261121166000"]) await db.exec(migracion(v));
  return db;
}

async function como<T>(db: PGlite, rol: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set session authorization ${rol}`);
  try {
    return await fn();
  } finally {
    await db.exec("set session authorization postgres");
  }
}

describe("v277: contenido", () => {
  test("un lote por semana; guardar una sola vez", async () => {
    const db = await base();
    await como(db, "agente_contenido", async () => {
      const reg = (await db.query<{ r: boolean }>("select agentes.contenido_registrar_lote('2026-11-30', 'cobrar', 'b1') as r")).rows[0].r;
      assert.equal(reg, true);
      const otra = (await db.query<{ r: boolean }>("select agentes.contenido_registrar_lote('2026-11-30', 'cobrar', 'b2') as r")).rows[0].r;
      assert.equal(otra, false);
      const b = JSON.stringify([{ formato: "post", texto: "hola", revisar: false }, { formato: "articulo", texto: "chau", revisar: true }]);
      assert.equal((await db.query<{ r: number }>("select agentes.contenido_guardar('2026-11-30', $1) as r", [b])).rows[0].r, 2);
      assert.equal((await db.query<{ r: number }>("select agentes.contenido_guardar('2026-11-30', $1) as r", [b])).rows[0].r, 0);
      const lote = (await db.query<{ r: { estado: string } }>("select agentes.contenido_lote('2026-11-30') as r")).rows[0].r;
      assert.equal(lote.estado, "listo");
    });
    const filas = (await db.query<{ estado: string; revisar: boolean }>("select estado, revisar from agentes.contenido_borradores order by formato")).rows;
    assert.deepEqual(filas, [{ estado: "borrador", revisar: true }, { estado: "borrador", revisar: false }]);
  });

  test("solo agente_contenido; nadie lee las tablas directo", async () => {
    const db = await base();
    for (const rol of ["agente_reportes", "agente_soporte", "anon", "authenticated"]) {
      await como(db, rol, () => assert.rejects(db.query("select agentes.contenido_lote('2026-11-30')"), /permission denied/, rol));
    }
    await como(db, "agente_contenido", () => assert.rejects(db.query("select * from agentes.contenido_borradores"), /permission denied/));
  });
});
