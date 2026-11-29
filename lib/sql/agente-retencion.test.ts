import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/** v276: a quién le toca el correo de uso en baja, con solo contadores. */

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";
const AHORA = "2026-12-20T15:00:00Z";

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    create table public.usuarios (id uuid primary key, nombre text, email text);
    create table public.eos_analitica_usuario_v172 (usuario_id uuid, tipo text, registro timestamptz);
    create table public.eos_action_commands (usuario_id uuid, accion text, estado text, completed_at timestamptz);
    create table public.eos_followup_preferences (usuario_id uuid, correos_motivacionales boolean);
    grant all on all tables in schema public to anon, authenticated, service_role;
    insert into public.usuarios values ('${ANA}', 'Ana María', 'ana@example.com'), ('${BETO}', 'Beto', 'beto@example.com');
    insert into public.eos_analitica_usuario_v172 values ('${ANA}', 'real', '2026-09-01'), ('${BETO}', 'real', '2026-09-01');
  `);
  for (const v of ["20261121151000", "20261121152000", "20261121165000"]) await db.exec(migracion(v));
  return db;
}

async function registros(db: PGlite, id: string, verbo: string, n: number, hasta: string) {
  for (let i = 0; i < n; i++) {
    await db.query("insert into public.eos_action_commands values ($1, $2, 'completada', $3::timestamptz - ($4 || ' days')::interval)", [id, verbo, hasta, String(i)]);
  }
}

async function pendientes(db: PGlite) {
  await db.exec("set session authorization agente_retencion");
  try {
    return (await db.query<{ r: { usuario_id: string; conteos: Record<string, number>; dias_sin_uso: number }[] }>("select agentes.retencion_pendientes($1) as r", [AHORA])).rows[0].r;
  } finally {
    await db.exec("set session authorization postgres");
  }
}

describe("v276: uso en baja", () => {
  test("quien usaba y lleva 14 a 21 días sin registrar, con sus conteos", async () => {
    const db = await base();
    await registros(db, ANA, "REGISTRAR_VENTA", 4, "2026-12-04T12:00:00Z"); // último hace ~16 días
    await registros(db, ANA, "REGISTRAR_COMPRA", 2, "2026-12-03T12:00:00Z");
    await registros(db, ANA, "GUARDAR_MEMORIA", 9, "2026-12-04T12:00:00Z");
    const r = await pendientes(db);
    assert.equal(r.length, 1);
    assert.deepEqual(r[0].conteos, { REGISTRAR_VENTA: 4, REGISTRAR_COMPRA: 2 });
    assert.equal(r[0].dias_sin_uso, 16);
    assert.doesNotMatch(JSON.stringify(r), /monto|total/);
  });

  test("poco uso, uso reciente o baja de correos: nada", async () => {
    const db = await base();
    await registros(db, ANA, "REGISTRAR_VENTA", 3, "2026-12-04T12:00:00Z"); // menos de 5
    await registros(db, BETO, "REGISTRAR_VENTA", 8, "2026-12-15T12:00:00Z"); // usó hace 5 días
    assert.deepEqual(await pendientes(db), []);
    await registros(db, ANA, "REGISTRAR_COBRO", 3, "2026-12-04T12:00:00Z");
    await db.query("insert into public.eos_followup_preferences values ($1, false)", [ANA]);
    assert.deepEqual(await pendientes(db), []);
  });

  test("solo agente_retencion la lee", async () => {
    const db = await base();
    for (const rol of ["agente_cobranza", "agente_soporte", "anon", "authenticated"]) {
      await db.exec(`set session authorization ${rol}`);
      try {
        await assert.rejects(db.query("select agentes.retencion_pendientes(now())"), /permission denied/, rol);
      } finally {
        await db.exec("set session authorization postgres");
      }
    }
  });
});
