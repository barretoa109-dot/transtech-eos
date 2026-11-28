import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/**
 * v271: lo que el agente de Reportes puede leer y cómo le escribe al dueño.
 *
 * `eos_tablero_semanal_v213` y las tablas de pagos se reproducen acá con lo
 * mínimo: lo que se prueba es lo que agrega la v271 (MRR, churn, cobros
 * fallidos, pruebas, escalamientos) y los permisos.
 */

const REAL = "11111111-1111-4111-8111-111111111111";
const OTRA_REAL = "22222222-2222-4222-8222-222222222222";
const QA = "33333333-3333-4333-8333-333333333333";
const VERSION = "abcdefabcdef";
const HASTA = "2026-11-30T11:00:00Z";

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    create table public.eos_analitica_usuario_v172 (usuario_id uuid, tipo text);
    create table public.solicitudes_pago (
      usuario_id uuid, estado text, periodicidad text, monto bigint, moneda text,
      pagado_at timestamptz, updated_at timestamptz default now());
    create table public.eos_usuario_modulos (usuario_id uuid, origen text, inicio timestamptz);
    create function public.eos_tablero_semanal_v213(p_hasta timestamptz) returns jsonb
      language sql stable as $$ select jsonb_build_object('reales', 2, 'nuevas', 1, 'hasta', p_hasta) $$;
    revoke all on function public.eos_tablero_semanal_v213(timestamptz) from public;
    grant all on all tables in schema public to anon, authenticated, service_role;

    insert into public.eos_analitica_usuario_v172 values
      ('${REAL}', 'real'), ('${OTRA_REAL}', 'real'), ('${QA}', 'qa');
  `);
  for (const v of ["20261121151000", "20261121152000", "20261121160000"]) await db.exec(migracion(v));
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

async function semana(db: PGlite, hasta = HASTA) {
  return como(db, "agente_reportes", async () =>
    (await db.query<{ r: Record<string, number> }>("select agentes.reportes_semana($1) as r", [hasta])).rows[0].r,
  );
}

async function prender(db: PGlite, agente: string) {
  await db.query("select public.eos_agentes_aprobar_v267($1, $2, 'dueño')", [agente, VERSION]);
  await db.query("select public.eos_agentes_cambiar_v267($1, true, 'dueño')", [agente]);
}

async function corrida(db: PGlite, agente: string): Promise<string> {
  return como(db, `agente_${agente}`, async () =>
    (await db.query<{ r: { run_id: string } }>("select agentes.empezar_run('cron', $1) as r", [VERSION])).rows[0].r.run_id,
  );
}

describe("v271: la semana del agente de Reportes", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  test("solo agente_reportes la lee; ni otro agente ni anon", async () => {
    for (const rol of ["agente_cobranza", "agente_soporte", "anon", "authenticated"]) {
      await como(db, rol, () =>
        assert.rejects(db.query("select agentes.reportes_semana(now())"), /permission denied/, rol),
      );
    }
    // Reportes tampoco lee las tablas de pagos directo: solo la función.
    await como(db, "agente_reportes", () =>
      assert.rejects(db.query("select * from public.solicitudes_pago"), /permission denied/),
    );
  });

  test("MRR, churn y cobros fallidos, solo de cuentas reales", async () => {
    await db.exec(`
      insert into public.solicitudes_pago (usuario_id, estado, periodicidad, monto, moneda, pagado_at, updated_at) values
        -- Cubre el final de la semana: cuenta para el MRR.
        ('${REAL}', 'pagado', 'mensual', 100000, 'PYG', '2026-11-20', '2026-11-20'),
        -- Anual: 1.200.000 / 12 = 100.000 por mes.
        ('${OTRA_REAL}', 'pagado', 'anual', 1200000, 'PYG', '2026-06-01', '2026-06-01'),
        -- QA: no cuenta para nada.
        ('${QA}', 'pagado', 'mensual', 999000, 'PYG', '2026-11-20', '2026-11-20'),
        ('${QA}', 'vencido', 'mensual', 50000, 'PYG', null, '2026-11-28'),
        -- Cobro fallido de una cuenta real dentro de la semana.
        ('${OTRA_REAL}', 'rechazado', 'mensual', 50000, 'PYG', null, '2026-11-27');
    `);
    const r = await semana(db);
    assert.equal(Number(r.mrr_pyg), 200000);
    assert.equal(r.cobros_fallidos, 1);
    assert.equal(r.churn, 0);
    // Lo del tablero de los viernes viene junto.
    assert.equal(r.reales, 2);
  });

  test("churn: tenía un pago al empezar la semana y al terminarla no", async () => {
    await db.exec(`
      insert into public.solicitudes_pago (usuario_id, estado, periodicidad, monto, moneda, pagado_at) values
        ('${REAL}', 'pagado', 'mensual', 100000, 'PYG', '2026-10-26');
    `);
    const r = await semana(db);
    assert.equal(r.pagando_al_inicio, 1);
    assert.equal(r.churn, 1);
    assert.equal(Number(r.mrr_pyg), 0);
  });

  test("pruebas iniciadas en la semana", async () => {
    await db.exec(`
      insert into public.eos_usuario_modulos values
        ('${REAL}', 'prueba', '2026-11-25'), ('${REAL}', 'prueba', '2026-11-25'),
        ('${OTRA_REAL}', 'prueba', '2026-11-01'), ('${QA}', 'prueba', '2026-11-26');
    `);
    assert.equal((await semana(db)).pruebas_iniciadas, 1);
  });

  test("no devuelve ids, correos ni nombres: solo números", async () => {
    await db.exec(`insert into public.solicitudes_pago (usuario_id, estado, periodicidad, monto, moneda, pagado_at)
      values ('${REAL}', 'pagado', 'mensual', 100000, 'PYG', '2026-11-20')`);
    const texto = JSON.stringify(await semana(db));
    assert.doesNotMatch(texto, /1111|2222|3333|@/);
  });
});

describe("v271: mandarle al dueño", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  async function alDueno(run: string, plantilla = "reportes/semana@2026-11-30") {
    return como(db, "agente_reportes", async () =>
      (await db.query<{ id: string | null }>("select agentes.autorizar_envio_al_dueno($1, 'email', $2) as id", [run, plantilla])).rows[0].id,
    );
  }

  test("el mismo reporte no sale dos veces; el de la semana siguiente sí", async () => {
    await prender(db, "reportes");
    const run = await corrida(db, "reportes");
    assert.ok(await alDueno(run));
    assert.equal(await alDueno(run), null);
    assert.ok(await alDueno(run, "reportes/semana@2026-12-07"));
  });

  test("un reporte fallado se puede volver a mandar", async () => {
    await prender(db, "reportes");
    const run = await corrida(db, "reportes");
    const id = await alDueno(run);
    await como(db, "agente_reportes", () => db.query("select agentes.marcar_entrega($1, 'fallado')", [id]));
    assert.ok(await alDueno(run));
  });

  test("no cuenta para el tope de nadie y queda sin persona", async () => {
    await prender(db, "reportes");
    const run = await corrida(db, "reportes");
    await alDueno(run);
    const fila = (await db.query<{ usuario_id: string | null; al_dueno: boolean; cuenta_tope: boolean }>(
      "select usuario_id, al_dueno, cuenta_tope from agentes.agent_messages",
    )).rows[0];
    assert.deepEqual(fila, { usuario_id: null, al_dueno: true, cuenta_tope: false });
  });

  test("apagado o sin aprobar no sale", async () => {
    await prender(db, "reportes");
    const run = await corrida(db, "reportes");
    await db.query("select public.eos_agentes_cambiar_v267('reportes', false, 'dueño')");
    assert.equal(await alDueno(run), null);
  });

  test("Cobranza, Activación y Soporte no le escriben al dueño por esta puerta", async () => {
    for (const agente of ["cobranza", "activacion", "soporte"]) {
      await prender(db, agente);
      const run = await corrida(db, agente);
      await como(db, `agente_${agente}`, () =>
        assert.rejects(
          db.query("select agentes.autorizar_envio_al_dueno($1, 'email', 'x')", [run]),
          /permission denied|EOS_AGENTE_NO_LE_ESCRIBE_AL_DUENO/,
          agente,
        ),
      );
    }
  });

  test("un mensaje a una persona sigue necesitando persona", async () => {
    await assert.rejects(
      db.query(`insert into agentes.agent_messages (agente, usuario_id, canal, plantilla, estado)
                values ('sistema', null, 'push', 'x', 'autorizado')`),
      /agent_messages_persona_o_dueno/,
    );
  });
});
