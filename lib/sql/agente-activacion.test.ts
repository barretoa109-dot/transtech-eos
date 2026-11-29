import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/** v274: a quién le toca el correo de primer registro y a quién se escala. */

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";
const QA = "33333333-3333-4333-8333-333333333333";
const VERSION = "abcdefabcdef";
const AHORA = "2026-12-10T15:00:00Z";

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    create table public.usuarios (id uuid primary key, nombre text, email text);
    create table public.eos_analitica_usuario_v172 (usuario_id uuid, tipo text, registro timestamptz);
    create table public.eos_action_commands (usuario_id uuid, accion text, estado text, completed_at timestamptz);
    create table public.eos_whatsapp_vinculos_v162 (usuario_id uuid, verificado_at timestamptz);
    create table public.eos_followup_preferences (usuario_id uuid, correos_motivacionales boolean);
    grant all on all tables in schema public to anon, authenticated, service_role;

    insert into public.usuarios values
      ('${ANA}', 'Ana María', 'ana@example.com'), ('${BETO}', 'Beto', 'beto@example.com'), ('${QA}', 'QA', 'qa@example.com');
  `);
  for (const v of ["20261121151000", "20261121152000", "20261121163000"]) await db.exec(migracion(v));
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

type Pend = {
  primeros: { usuario_id: string; nombre: string | null; email: string; accion: string; whatsapp: boolean }[];
  sin_registro: { usuario_id: string; horas: number; whatsapp: boolean }[];
};

async function pendientes(db: PGlite, ahora = AHORA): Promise<Pend> {
  return como(db, "agente_activacion", async () =>
    (await db.query<{ r: Pend }>("select agentes.activacion_pendientes($1) as r", [ahora])).rows[0].r,
  );
}

async function cuenta(db: PGlite, id: string, registro: string, tipo = "real") {
  await db.query("insert into public.eos_analitica_usuario_v172 values ($1, $2, $3)", [id, tipo, registro]);
}

async function accion(db: PGlite, id: string, verbo: string, cuando: string, estado = "completada") {
  await db.query("insert into public.eos_action_commands values ($1, $2, $3, $4)", [id, verbo, estado, cuando]);
}

describe("v274: primer registro", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  test("le toca a quien hizo su primer registro en los últimos 3 días, con su primer verbo", async () => {
    await cuenta(db, ANA, "2026-12-08T12:00:00Z");
    await accion(db, ANA, "GUARDAR_MEMORIA", "2026-12-08T13:00:00Z");
    await accion(db, ANA, "REGISTRAR_VENTA", "2026-12-09T10:00:00Z");
    await accion(db, ANA, "REGISTRAR_COMPRA", "2026-12-09T11:00:00Z");
    await db.query("insert into public.eos_whatsapp_vinculos_v162 values ($1, now())", [ANA]);
    assert.deepEqual((await pendientes(db)).primeros, [
      { usuario_id: ANA, nombre: "Ana", email: "ana@example.com", accion: "REGISTRAR_VENTA", whatsapp: true },
    ]);
  });

  test("una memoria, una respuesta o una acción fallida no cuentan como registro", async () => {
    await cuenta(db, ANA, "2026-12-08T12:00:00Z");
    await accion(db, ANA, "GUARDAR_MEMORIA", "2026-12-09T10:00:00Z");
    await accion(db, ANA, "RESPONDER", "2026-12-09T10:00:00Z");
    await accion(db, ANA, "ANULAR_VENTA", "2026-12-09T10:00:00Z");
    await accion(db, ANA, "REGISTRAR_VENTA", "2026-12-09T10:00:00Z", "fallida");
    assert.deepEqual((await pendientes(db)).primeros, []);
  });

  test("un primer registro viejo, una cuenta vieja o una cuenta de prueba: nada", async () => {
    await cuenta(db, ANA, "2026-12-01T12:00:00Z");
    await accion(db, ANA, "REGISTRAR_VENTA", "2026-12-02T10:00:00Z"); // hace 8 días
    await cuenta(db, BETO, "2026-11-01T12:00:00Z"); // cuenta de hace más de 2 semanas
    await accion(db, BETO, "REGISTRAR_VENTA", "2026-12-09T10:00:00Z");
    await cuenta(db, QA, "2026-12-08T12:00:00Z", "qa");
    await accion(db, QA, "REGISTRAR_VENTA", "2026-12-09T10:00:00Z");
    assert.deepEqual((await pendientes(db)).primeros, []);
  });

  test("quien se dio de baja de los correos no lo recibe", async () => {
    await cuenta(db, ANA, "2026-12-08T12:00:00Z");
    await accion(db, ANA, "REGISTRAR_VENTA", "2026-12-09T10:00:00Z");
    await db.query("insert into public.eos_followup_preferences values ($1, false)", [ANA]);
    assert.deepEqual((await pendientes(db)).primeros, []);
  });

  test("sale una sola vez", async () => {
    await cuenta(db, ANA, "2026-12-08T12:00:00Z");
    await accion(db, ANA, "REGISTRAR_VENTA", "2026-12-09T10:00:00Z");
    await db.query("select public.eos_agentes_aprobar_v267('activacion', $1, 'dueño')", [VERSION]);
    await db.query("select public.eos_agentes_cambiar_v267('activacion', true, 'dueño')");
    await como(db, "agente_activacion", async () => {
      const run = (await db.query<{ r: { run_id: string } }>("select agentes.empezar_run('cron', $1) as r", [VERSION])).rows[0].r.run_id;
      await db.query("select agentes.autorizar_envio($1, $2, 'email', $3)", [run, ANA, `activacion/primer_registro@${VERSION}`]);
    });
    assert.deepEqual((await pendientes(db)).primeros, []);
  });
});

describe("v274: sin registro a las 72 horas", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  test("entre 72 y 120 horas sin registrar nada se escala; antes o después, no", async () => {
    await cuenta(db, ANA, "2026-12-07T12:00:00Z"); // 75 h
    await cuenta(db, BETO, "2026-12-08T12:00:00Z"); // 51 h
    await cuenta(db, QA, "2026-12-07T12:00:00Z", "qa");
    const { sin_registro } = await pendientes(db);
    assert.deepEqual(sin_registro, [{ usuario_id: ANA, horas: 75, whatsapp: false }]);
    assert.deepEqual((await pendientes(db, "2026-12-13T12:00:00Z")).sin_registro.map((s) => s.usuario_id), []);
  });

  test("con un registro ya no se escala", async () => {
    await cuenta(db, ANA, "2026-12-07T12:00:00Z");
    await accion(db, ANA, "CREAR_PRODUCTO", "2026-12-07T13:00:00Z");
    assert.deepEqual((await pendientes(db)).sin_registro, []);
  });
});

describe("v274: permisos", () => {
  test("solo agente_activacion la lee, y no lee tablas directo", async () => {
    const db = await base();
    for (const rol of ["agente_cobranza", "agente_reportes", "agente_soporte", "anon", "authenticated"]) {
      await como(db, rol, () => assert.rejects(db.query("select agentes.activacion_pendientes(now())"), /permission denied/, rol));
    }
    await como(db, "agente_activacion", async () => {
      for (const q of ["select * from public.usuarios", "select * from public.eos_action_commands"]) {
        await assert.rejects(db.query(q), /permission denied/, q);
      }
    });
  });
});
