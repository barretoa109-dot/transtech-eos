import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, comoUsuario, migracion } from "./base-de-prueba.ts";

/**
 * Las suscripciones de tienda (v269), contra un Postgres de verdad.
 *
 * Lo que se prueba es lo que la base promete:
 *   · comprar en la tienda prende los módulos del plan, con el fin del período;
 *   · la misma foto dos veces no cambia nada, y una foto vieja no pisa a una nueva;
 *   · lo que la persona ya tenía por otro lado y le dura más no se toca;
 *   · al vencer o bajar de plan se apaga solo lo que prendió esta suscripción;
 *   · cada uno lee solo su suscripción y nadie del lado cliente escribe.
 */

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";

const EN_UN_MES = new Date(Date.now() + 30 * 86_400_000).toISOString();
const EN_DOS_MESES = new Date(Date.now() + 60 * 86_400_000).toISOString();
const AYER = new Date(Date.now() - 86_400_000).toISOString();

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  // Lo mínimo de producción que la migración usa, con las mismas columnas.
  await db.exec(`
    insert into auth.users (id) values ('${ANA}'), ('${BETO}');
    create table public.eos_modulos (codigo text primary key, activo boolean not null default true);
    insert into public.eos_modulos (codigo) values
      ('conversaciones_full'), ('dashboard'), ('erp'), ('crm'), ('briefing'), ('lectura');
    create table public.eos_paquetes (codigo text primary key, modulos text[] not null);
    insert into public.eos_paquetes values
      ('finanzas_personales', '{conversaciones_full,dashboard,lectura}'),
      ('inicial', '{conversaciones_full,dashboard,erp}'),
      ('emprendedor', '{conversaciones_full,dashboard,erp,crm}'),
      ('full', '{conversaciones_full,dashboard,lectura,erp,crm,briefing}');
    create table public.eos_usuario_modulos (
      id uuid primary key default gen_random_uuid(),
      usuario_id uuid not null references auth.users(id),
      modulo_codigo text not null references public.eos_modulos(codigo),
      estado text not null default 'activo' check (estado in ('activo', 'vencido', 'cancelado', 'suspendido')),
      inicio timestamptz not null default now(),
      vencimiento timestamptz,
      origen text not null default 'pago' check (origen in ('pago', 'cortesia', 'interno', 'prueba')),
      referencia_pago text,
      notas text,
      creado_en timestamptz not null default now(),
      actualizado_en timestamptz not null default now(),
      unique (usuario_id, modulo_codigo)
    );
    -- Supabase les da todo a sus roles en las tablas nuevas; la migración tiene que sacarlo.
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `);
  await db.exec(migracion("20261121154000"));
  return db;
}

function foto(extra: Record<string, unknown> = {}) {
  return {
    user_id: ANA,
    source: "app_store",
    external_subscription_id: "2000000111",
    external_customer_id: ANA,
    product_id: "com.transtech.eos.inicial.mensual",
    status: "active",
    current_period_ends_at: EN_UN_MES,
    cancel_at_period_end: false,
    environment: "sandbox",
    estado_al_ms: 1000,
    ...extra,
  };
}

async function aplicar(db: PGlite, p: Record<string, unknown>) {
  const r = await db.query<{ r: Record<string, unknown> }>(
    "select public.eos_aplicar_suscripcion_tienda_v269($1::jsonb) as r",
    [JSON.stringify(p)],
  );
  return r.rows[0].r;
}

async function modulos(db: PGlite, usuario = ANA) {
  const r = await db.query<{ modulo_codigo: string; estado: string; origen: string; referencia_pago: string | null }>(
    "select modulo_codigo, estado, origen, referencia_pago from public.eos_usuario_modulos where usuario_id = $1 order by modulo_codigo",
    [usuario],
  );
  return r.rows;
}

describe("v269: suscripciones de tienda", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  test("siembra los 8 productos con el formato acordado", async () => {
    const r = await db.query<{ product_id: string }>("select product_id from public.eos_productos_tienda order by 1");
    assert.equal(r.rows.length, 8);
    assert.ok(r.rows.some((x) => x.product_id === "com.transtech.eos.full.anual"));
    assert.ok(r.rows.some((x) => x.product_id === "com.transtech.eos.finanzas_personales.mensual"));
  });

  test("comprar prende los módulos del plan hasta el fin del período", async () => {
    const r = await aplicar(db, foto());
    assert.equal(r.aplicado, true);
    assert.deepEqual(
      (await modulos(db)).map((m) => [m.modulo_codigo, m.estado, m.origen, m.referencia_pago]),
      [
        ["conversaciones_full", "activo", "pago", "app_store:2000000111"],
        ["dashboard", "activo", "pago", "app_store:2000000111"],
        ["erp", "activo", "pago", "app_store:2000000111"],
      ],
    );
    const s = await db.query<{ plan: string; interval: string; status: string }>(
      "select plan, interval, status from public.subscriptions",
    );
    assert.deepEqual(s.rows, [{ plan: "inicial", interval: "mensual", status: "active" }]);
  });

  test("la misma foto dos veces deja todo igual", async () => {
    await aplicar(db, foto());
    type Fila = { modulo_codigo: string; estado: string; vencimiento: unknown };
    const antes = await db.query<Fila>("select * from public.eos_usuario_modulos order by modulo_codigo");
    await aplicar(db, foto());
    const despues = await db.query<Fila>("select * from public.eos_usuario_modulos order by modulo_codigo");
    assert.equal((await db.query("select 1 from public.subscriptions")).rows.length, 1);
    assert.deepEqual(
      despues.rows.map((x) => [x.modulo_codigo, x.estado, String(x.vencimiento)]),
      antes.rows.map((x) => [x.modulo_codigo, x.estado, String(x.vencimiento)]),
    );
  });

  test("una foto más vieja no pisa a la nueva", async () => {
    await aplicar(db, foto({ estado_al_ms: 2000, status: "expired", current_period_ends_at: AYER }));
    const r = await aplicar(db, foto({ estado_al_ms: 1000 }));
    assert.equal(r.aplicado, false);
    const s = await db.query<{ status: string }>("select status from public.subscriptions");
    assert.equal(s.rows[0].status, "expired");
  });

  test("al vencer se apaga solo lo que prendió la suscripción", async () => {
    // Una cortesía sin vencimiento que no tiene nada que ver con la tienda.
    await db.exec(`insert into public.eos_usuario_modulos (usuario_id, modulo_codigo, origen, vencimiento)
                   values ('${ANA}', 'briefing', 'cortesia', null)`);
    await aplicar(db, foto());
    await aplicar(db, foto({ status: "expired", current_period_ends_at: AYER, estado_al_ms: 2000 }));
    const m = await modulos(db);
    assert.deepEqual(
      m.map((x) => [x.modulo_codigo, x.estado]),
      [
        ["briefing", "activo"],
        ["conversaciones_full", "vencido"],
        ["dashboard", "vencido"],
        ["erp", "vencido"],
      ],
    );
  });

  test("lo que ya tenía por otro lado y le dura más no se toca", async () => {
    await db.exec(`insert into public.eos_usuario_modulos (usuario_id, modulo_codigo, origen, vencimiento, referencia_pago)
                   values ('${ANA}', 'erp', 'pago', '${EN_DOS_MESES}', 'transferencia:abc')`);
    const r = await aplicar(db, foto());
    assert.deepEqual(r.respetados, ["erp"]);
    await aplicar(db, foto({ status: "expired", current_period_ends_at: AYER, estado_al_ms: 2000 }));
    const erp = (await modulos(db)).find((x) => x.modulo_codigo === "erp");
    assert.equal(erp?.estado, "activo");
    assert.equal(erp?.referencia_pago, "transferencia:abc");
  });

  test("una prueba que dura menos que el período pasa a pago", async () => {
    await db.exec(`insert into public.eos_usuario_modulos (usuario_id, modulo_codigo, origen, vencimiento)
                   values ('${ANA}', 'erp', 'prueba', now() + interval '3 days')`);
    await aplicar(db, foto());
    const erp = (await modulos(db)).find((x) => x.modulo_codigo === "erp");
    assert.equal(erp?.origen, "pago");
  });

  test("bajar de plan apaga lo que el plan nuevo no trae", async () => {
    await aplicar(db, foto({ product_id: "com.transtech.eos.emprendedor.mensual" }));
    await aplicar(db, foto({ product_id: "com.transtech.eos.inicial.mensual", estado_al_ms: 2000 }));
    const crm = (await modulos(db)).find((x) => x.modulo_codigo === "crm");
    assert.equal(crm?.estado, "vencido");
  });

  test("cancelada con el período vigente sigue con acceso; past_due en gracia también", async () => {
    await aplicar(db, foto({ status: "canceled", cancel_at_period_end: true }));
    assert.ok((await modulos(db)).every((m) => m.estado === "activo"));
    await aplicar(db, foto({ status: "past_due", estado_al_ms: 2000 }));
    assert.ok((await modulos(db)).every((m) => m.estado === "activo"));
    const acceso = await db.query<{ a: boolean }>(`select public.has_active_access('${ANA}') as a`);
    assert.equal(acceso.rows[0].a, false, "past_due no cuenta para has_active_access, como pide el encargo");
  });

  test("has_active_access: activa, cancelada vigente, vencida", async () => {
    const acceso = async () =>
      (await db.query<{ a: boolean }>(`select public.has_active_access('${ANA}') as a`)).rows[0].a;
    assert.equal(await acceso(), false);
    await aplicar(db, foto());
    assert.equal(await acceso(), true);
    await aplicar(db, foto({ status: "canceled", estado_al_ms: 2000 }));
    assert.equal(await acceso(), true);
    await aplicar(db, foto({ status: "canceled", current_period_ends_at: AYER, estado_al_ms: 3000 }));
    assert.equal(await acceso(), false);
  });

  test("producto desconocido falla y no toca nada", async () => {
    await assert.rejects(aplicar(db, foto({ product_id: "otro" })), /EOS_PRODUCTO_TIENDA_DESCONOCIDO/);
    assert.equal((await modulos(db)).length, 0);
  });

  test("al transferirse a otra cuenta, la anterior pierde lo que prendió", async () => {
    await aplicar(db, foto());
    await aplicar(db, foto({ user_id: BETO, external_customer_id: BETO, estado_al_ms: 2000 }));
    assert.ok((await modulos(db, ANA)).every((m) => m.estado === "vencido"));
    assert.ok((await modulos(db, BETO)).every((m) => m.estado === "activo"));
  });

  test("el aviso a n8n se guarda una sola vez por clave", async () => {
    const avisos = [
      { clave: "revenuecat:e1:recovered", payload: { event: "recovered", user_id: ANA } },
      { clave: "revenuecat:e1:payment_succeeded", payload: { event: "payment_succeeded", user_id: ANA } },
    ];
    await aplicar(db, foto({ avisos_n8n: avisos }));
    await aplicar(db, foto({ avisos_n8n: avisos }));
    const r = await db.query("select 1 from public.eos_suscripciones_n8n");
    assert.equal(r.rows.length, 2);

    const tomados = await db.query("select * from public.eos_tomar_avisos_n8n_v269(10)");
    assert.equal(tomados.rows.length, 2);
    const otraVez = await db.query("select * from public.eos_tomar_avisos_n8n_v269(10)");
    assert.equal(otraVez.rows.length, 0, "uno ya tomado no se vuelve a tomar dentro del plazo");
  });

  test("cada uno lee solo su suscripción, nadie del lado cliente escribe ni aplica", async () => {
    await aplicar(db, foto());
    await aplicar(db, foto({ user_id: BETO, external_subscription_id: "999", estado_al_ms: 5 }));

    await comoUsuario(db, ANA);
    await db.exec("set role authenticated");
    try {
      const propias = await db.query<{ user_id: string }>("select user_id from public.subscriptions");
      assert.deepEqual(propias.rows.map((r) => r.user_id), [ANA]);
      await assert.rejects(db.query("update public.subscriptions set status = 'active'"), /permission denied/);
      await assert.rejects(db.query("select * from public.subscription_events"), /permission denied/);
      await assert.rejects(db.query("select * from public.eos_suscripciones_n8n"), /permission denied/);
      await assert.rejects(
        db.query("select public.eos_aplicar_suscripcion_tienda_v269('{}'::jsonb)"),
        /permission denied/,
      );
      await assert.rejects(db.query(`select public.has_active_access('${BETO}')`), /permission denied/);
      const mia = await db.query<{ a: boolean }>("select public.eos_tengo_suscripcion_activa() as a");
      assert.equal(mia.rows[0].a, true);
    } finally {
      await db.exec("reset role");
    }

    await db.exec("set role anon");
    try {
      await assert.rejects(db.query("select * from public.subscriptions"), /permission denied/);
      await assert.rejects(db.query("select public.eos_tengo_suscripcion_activa()"), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
  });
});
