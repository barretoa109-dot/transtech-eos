import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/**
 * v273: a quién le toca qué aviso de Cobranza, y que el pago corta la
 * secuencia sin que nadie la marque.
 *
 * Las tablas de EOS se reproducen con lo mínimo que lee la función.
 */

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";
const QA = "33333333-3333-4333-8333-333333333333";
const VERSION = "abcdefabcdef";
// Vence el 10/12/2026 a las 15:00 de Asunción (18:00 UTC).
const VENCE = "2026-12-10T18:00:00Z";

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    create table public.usuarios (id uuid primary key, nombre text, email text);
    create table public.eos_analitica_usuario_v172 (usuario_id uuid, tipo text);
    create table public.eos_usuario_modulos (
      id uuid primary key default gen_random_uuid(), usuario_id uuid, modulo_codigo text,
      estado text default 'activo', vencimiento timestamptz, origen text, referencia_pago text);
    create table public.eos_planes_armados (usuario_id uuid, estado text);
    create table public.solicitudes_pago (
      usuario_id uuid, estado text, referencia_interna text,
      created_at timestamptz default now(), updated_at timestamptz default now());
    grant all on all tables in schema public to anon, authenticated, service_role;

    insert into public.usuarios values
      ('${ANA}', 'Ana María López', 'ana@example.com'),
      ('${BETO}', null, 'beto@example.com'),
      ('${QA}', 'QA', 'qa@example.com');
    insert into public.eos_analitica_usuario_v172 values ('${ANA}', 'real'), ('${BETO}', 'real'), ('${QA}', 'qa');
  `);
  for (const v of ["20261121151000", "20261121152000", "20261121162000"]) await db.exec(migracion(v));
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

type Fila = { usuario_id: string; nombre: string | null; email: string; paso: string; vence: string };

async function pendientes(db: PGlite, ahora: string): Promise<Fila[]> {
  return como(db, "agente_cobranza", async () =>
    (await db.query<{ r: Fila[] }>("select agentes.cobranza_pendientes($1) as r", [ahora])).rows[0].r,
  );
}

async function plan(db: PGlite, usuario: string, vence = VENCE, referencia = "EOSTR1", modulos = ["finanzas", "negocio"]) {
  for (const m of modulos) {
    await db.query(
      "insert into public.eos_usuario_modulos (usuario_id, modulo_codigo, vencimiento, origen, referencia_pago) values ($1, $2, $3, 'pago', $4)",
      [usuario, m, vence, referencia],
    );
  }
}

/** El paso de esa persona ese día (hora de Asunción), o null. */
async function pasoDe(db: PGlite, usuario: string, ahora: string) {
  return (await pendientes(db, ahora)).find((f) => f.usuario_id === usuario)?.paso ?? null;
}

async function marcarEnviado(db: PGlite, usuario: string, paso: string, vence = "2026-12-10") {
  await db.query("select public.eos_agentes_aprobar_v267('cobranza', $1, 'dueño')", [VERSION]);
  await db.query("select public.eos_agentes_cambiar_v267('cobranza', true, 'dueño')");
  await como(db, "agente_cobranza", async () => {
    const run = (await db.query<{ r: { run_id: string } }>("select agentes.empezar_run('cron', $1) as r", [VERSION])).rows[0].r.run_id;
    const id = (await db.query<{ id: string }>("select agentes.autorizar_envio($1, $2, 'email', $3) as id", [
      run, usuario, `cobranza/${paso}:${vence}@${VERSION}`,
    ])).rows[0].id;
    await db.query("select agentes.marcar_entrega($1, 'enviado')", [id]);
  });
}

describe("v273: los pasos de Cobranza", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  test("un vencimiento recorre aviso, día 0, día 3 y día 7, y después nada", async () => {
    await plan(db, ANA);
    const dias: [string, string | null][] = [
      ["2026-12-06T12:00:00Z", null], // faltan 4 días
      ["2026-12-07T12:00:00Z", "aviso"],
      ["2026-12-10T12:00:00Z", "aviso"], // vence hoy, todavía no venció
      ["2026-12-10T19:00:00Z", "dia0"], // ya venció
      ["2026-12-12T12:00:00Z", "dia0"],
      ["2026-12-13T12:00:00Z", "dia3"],
      ["2026-12-16T12:00:00Z", "dia3"],
      ["2026-12-17T12:00:00Z", "dia7"],
      ["2026-12-19T12:00:00Z", "dia7"],
      ["2026-12-20T12:00:00Z", null], // pasó la ventana: no se insiste
    ];
    for (const [ahora, esperado] of dias) assert.equal(await pasoDe(db, ANA, ahora), esperado, ahora);
  });

  test("lo mínimo: nombre de pila, correo, paso y fecha; nada de montos ni plan", async () => {
    await plan(db, ANA);
    const [fila] = await pendientes(db, "2026-12-11T12:00:00Z");
    assert.deepEqual(fila, { usuario_id: ANA, nombre: "Ana", email: "ana@example.com", paso: "dia0", vence: "2026-12-10" });
  });

  test("un pago nuevo corta la secuencia sin marcar nada", async () => {
    await plan(db, ANA);
    assert.equal(await pasoDe(db, ANA, "2026-12-13T12:00:00Z"), "dia3");
    await plan(db, ANA, "2027-01-13T18:00:00Z", "EOSTR2");
    assert.equal(await pasoDe(db, ANA, "2026-12-13T12:00:00Z"), null);
  });

  test("un comprobante en revisión frena los avisos", async () => {
    await plan(db, ANA);
    await db.query("insert into public.solicitudes_pago (usuario_id, estado, created_at) values ($1, 'en_revision', '2026-12-09')", [ANA]);
    assert.equal(await pasoDe(db, ANA, "2026-12-11T12:00:00Z"), null);
  });

  test("un paso que ya salió no se repite; el siguiente sí", async () => {
    await plan(db, ANA);
    await marcarEnviado(db, ANA, "dia0");
    assert.equal(await pasoDe(db, ANA, "2026-12-11T12:00:00Z"), null);
    assert.equal(await pasoDe(db, ANA, "2026-12-13T12:00:00Z"), "dia3");
  });

  test("quien se renueva solo no recibe aviso ni día 0, pero sí el día 3 si se quedó sin acceso", async () => {
    await plan(db, BETO, VENCE, "polar:sub_1");
    assert.equal(await pasoDe(db, BETO, "2026-12-08T12:00:00Z"), null);
    assert.equal(await pasoDe(db, BETO, "2026-12-11T12:00:00Z"), null);
    assert.equal(await pasoDe(db, BETO, "2026-12-13T12:00:00Z"), "dia3");

    await db.query("insert into public.eos_planes_armados values ($1, 'vigente')", [ANA]);
    await plan(db, ANA);
    assert.equal(await pasoDe(db, ANA, "2026-12-08T12:00:00Z"), null);
  });

  test("la App Store y Google Play quedan afuera: cobra y avisa la tienda", async () => {
    await plan(db, ANA, VENCE, "app_store:1000000");
    for (const ahora of ["2026-12-08T12:00:00Z", "2026-12-11T12:00:00Z", "2026-12-13T12:00:00Z"]) {
      assert.equal(await pasoDe(db, ANA, ahora), null, ahora);
    }
  });

  test("quien no pierde nada (una cortesía le sigue cubriendo todo) no recibe nada", async () => {
    await plan(db, ANA, VENCE, "EOSTR1", ["finanzas"]);
    await db.query(
      "insert into public.eos_usuario_modulos (usuario_id, modulo_codigo, origen) values ($1, 'finanzas', 'cortesia')",
      [ANA],
    );
    assert.equal(await pasoDe(db, ANA, "2026-12-11T12:00:00Z"), null);
  });

  test("solo cuentas reales", async () => {
    await plan(db, QA);
    assert.equal(await pasoDe(db, QA, "2026-12-11T12:00:00Z"), null);
  });

  test("vencimientos viejos (antes de prender el agente) no reciben nada", async () => {
    await plan(db, ANA, "2026-09-26T18:00:00Z");
    assert.deepEqual(await pendientes(db, "2026-12-11T12:00:00Z"), []);
  });
});

describe("v273: permisos", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  test("solo agente_cobranza lee la lista y los reembolsos", async () => {
    for (const rol of ["agente_reportes", "agente_soporte", "agente_activacion", "anon", "authenticated"]) {
      await como(db, rol, async () => {
        await assert.rejects(db.query("select agentes.cobranza_pendientes(now())"), /permission denied/, rol);
        await assert.rejects(db.query("select agentes.cobranza_reembolsos(now())"), /permission denied/, rol);
      });
    }
  });

  test("Cobranza no lee ni escribe pagos, módulos ni usuarios directo", async () => {
    await como(db, "agente_cobranza", async () => {
      for (const q of [
        "select * from public.usuarios",
        "select * from public.solicitudes_pago",
        "update public.eos_usuario_modulos set vencimiento = now()",
        "insert into public.solicitudes_pago (estado) values ('pagado')",
      ]) {
        await assert.rejects(db.query(q), /permission denied/, q);
      }
    });
  });

  test("reembolsos y reversiones de los últimos 2 días, sin montos", async () => {
    await db.exec(`
      insert into public.solicitudes_pago (usuario_id, estado, referencia_interna, updated_at) values
        ('${ANA}', 'reembolsado', 'EOSTR9', '2026-12-10T10:00:00Z'),
        ('${BETO}', 'reversado', 'EOSBC9', '2026-12-11T10:00:00Z'),
        ('${BETO}', 'reembolsado', 'EOSBC8', '2026-12-01T10:00:00Z'),
        ('${ANA}', 'pagado', 'EOSTR1', '2026-12-11T10:00:00Z');
    `);
    const r = await como(db, "agente_cobranza", async () =>
      (await db.query<{ r: unknown[] }>("select agentes.cobranza_reembolsos('2026-12-11T12:00:00Z') as r")).rows[0].r,
    );
    assert.deepEqual(r, [
      { usuario_id: ANA, referencia: "EOSTR9", estado: "reembolsado" },
      { usuario_id: BETO, referencia: "EOSBC9", estado: "reversado" },
    ]);
  });
});
