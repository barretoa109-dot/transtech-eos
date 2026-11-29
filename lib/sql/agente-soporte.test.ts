import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/** v275: Soporte toma las consultas del botón de ayuda, con lo mínimo para contestar. */

const ANA = "11111111-1111-4111-8111-111111111111";

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    create table public.usuarios (id uuid primary key, nombre text, email text, whatsapp text, plan text);
    grant all on all tables in schema public to anon, authenticated, service_role;
    insert into public.usuarios values ('${ANA}', 'Ana María López', 'ana@example.com', '+595981000000', 'full');
  `);
  for (const v of ["20261121151000", "20261121152000", "20261121164000"]) await db.exec(migracion(v));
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

async function emitir(db: PGlite, clave: string, mensaje: string) {
  await db.query("select public.eos_agentes_emitir_v267('mensaje_soporte', $1, $2, 'app', $3)", [
    clave, ANA, JSON.stringify({ mensaje, pantalla: "chat" }),
  ]);
}

describe("v275: soporte_tomar", () => {
  test("devuelve la consulta y solo nombre de pila y correo de quien preguntó", async () => {
    const db = await base();
    await emitir(db, "soporte:1", "¿Cómo conecto mi WhatsApp?");
    const r = await como(db, "agente_soporte", async () => (await db.query<{ r: Record<string, unknown>[] }>("select agentes.soporte_tomar(20) as r")).rows[0].r);
    assert.equal(r.length, 1);
    assert.deepEqual(Object.keys(r[0]).sort(), ["creado_en", "email", "id", "mensaje", "nombre", "pantalla", "usuario_id"]);
    assert.equal(r[0].nombre, "Ana");
    assert.equal(r[0].email, "ana@example.com");
    assert.doesNotMatch(JSON.stringify(r), /595981|full/);
  });

  test("una consulta tomada no se vuelve a tomar hasta 15 minutos después; cerrada, nunca", async () => {
    const db = await base();
    await emitir(db, "soporte:1", "Consulta uno");
    const tomar = () => como(db, "agente_soporte", async () => (await db.query<{ r: { id: string }[] }>("select agentes.soporte_tomar(20) as r")).rows[0].r);
    const [primera] = await tomar();
    assert.deepEqual(await tomar(), []);
    await db.exec("update agentes.eventos set tomado_en = now() - interval '16 minutes'");
    assert.equal((await tomar()).length, 1);
    await como(db, "agente_soporte", () => db.query("select agentes.cerrar_evento($1)", [primera.id]));
    await db.exec("update agentes.eventos set tomado_en = now() - interval '16 minutes'");
    assert.deepEqual(await tomar(), []);
  });

  test("solo agente_soporte la usa, y no lee usuarios directo", async () => {
    const db = await base();
    for (const rol of ["agente_cobranza", "agente_activacion", "agente_reportes", "anon", "authenticated"]) {
      await como(db, rol, () => assert.rejects(db.query("select agentes.soporte_tomar(20)"), /permission denied/, rol));
    }
    await como(db, "agente_soporte", () => assert.rejects(db.query("select * from public.usuarios"), /permission denied/));
  });
});
