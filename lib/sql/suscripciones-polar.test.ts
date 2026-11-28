import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/**
 * La web con Polar (v269) sobre la base de la v268, contra un Postgres de verdad:
 *   · `polar` entra como origen en las tres tablas;
 *   · un producto de Polar por plan, periodicidad y entorno;
 *   · una suscripción de Polar prende y apaga módulos igual que una de la App Store,
 *     sin pisar lo que la App Store prendió.
 */

const ANA = "11111111-1111-4111-8111-111111111111";
const PRODUCTO = "0b9a4c1e-2222-4333-8444-555566667777";
const EN_UN_MES = new Date(Date.now() + 30 * 86_400_000).toISOString();
const AYER = new Date(Date.now() - 86_400_000).toISOString();

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    insert into auth.users (id) values ('${ANA}');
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
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `);
  await db.exec(migracion("20261121152000"));
  await db.exec(migracion("20261121153000"));
  await db.query(
    `insert into public.eos_productos_tienda (product_id, source, paquete, periodicidad, entorno)
     values ($1, 'polar', 'full', 'mensual', 'sandbox')`,
    [PRODUCTO],
  );
  return db;
}

function foto(extra: Record<string, unknown> = {}) {
  return {
    user_id: ANA,
    source: "polar",
    external_subscription_id: "sub_1",
    external_customer_id: "cus_1",
    product_id: PRODUCTO,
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
    "select public.eos_aplicar_suscripcion_tienda_v268($1::jsonb) as r",
    [JSON.stringify(p)],
  );
  return r.rows[0].r;
}

async function activos(db: PGlite) {
  const r = await db.query<{ modulo_codigo: string; referencia_pago: string | null }>(
    "select modulo_codigo, referencia_pago from public.eos_usuario_modulos where usuario_id = $1 and estado = 'activo' order by 1",
    [ANA],
  );
  return r.rows;
}

describe("v269: suscripciones de la web con Polar", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  test("los productos de la App Store de la v268 quedan en production", async () => {
    const r = await db.query<{ n: number }>(
      "select count(*)::int as n from public.eos_productos_tienda where source = 'app_store' and entorno = 'production'",
    );
    assert.equal(r.rows[0].n, 8);
  });

  test("un solo producto de Polar por plan, periodicidad y entorno", async () => {
    await assert.rejects(
      db.query(
        `insert into public.eos_productos_tienda (product_id, source, paquete, periodicidad, entorno)
         values ('otro', 'polar', 'full', 'mensual', 'sandbox')`,
      ),
    );
    // El mismo plan en producción es otro producto: entra.
    await db.query(
      `insert into public.eos_productos_tienda (product_id, source, paquete, periodicidad, entorno)
       values ('otro', 'polar', 'full', 'mensual', 'production')`,
    );
    await assert.rejects(
      db.query(
        `insert into public.eos_productos_tienda (product_id, source, paquete, periodicidad, entorno)
         values ('raro', 'polar', 'full', 'mensual', 'staging')`,
      ),
    );
  });

  test("pagar con Polar prende el plan con referencia polar:<id>", async () => {
    const r = await aplicar(db, foto());
    assert.equal(r.aplicado, true);
    assert.equal(r.plan, "full");
    assert.deepEqual(
      (await activos(db)).map((m) => m.referencia_pago),
      Array(6).fill("polar:sub_1"),
    );
    const s = await db.query<{ source: string; status: string }>("select source, status from public.subscriptions");
    assert.deepEqual(s.rows, [{ source: "polar", status: "active" }]);
  });

  test("la misma foto dos veces deja lo mismo", async () => {
    await aplicar(db, foto());
    const antes = await activos(db);
    await aplicar(db, foto());
    assert.deepEqual(await activos(db), antes);
    const s = await db.query<{ n: number }>("select count(*)::int as n from public.subscriptions");
    assert.equal(s.rows[0].n, 1);
  });

  test("vencida en Polar: apaga solo lo suyo, no lo que prendió la App Store", async () => {
    await aplicar(db, {
      ...foto(),
      source: "app_store",
      external_subscription_id: "2000000111",
      product_id: "com.transtech.eos.inicial.mensual",
      current_period_ends_at: new Date(Date.now() + 90 * 86_400_000).toISOString(),
    });
    await aplicar(db, foto());
    await aplicar(db, foto({ status: "expired", current_period_ends_at: AYER, estado_al_ms: 2000 }));
    assert.deepEqual(
      (await activos(db)).map((m) => [m.modulo_codigo, m.referencia_pago]),
      [
        ["conversaciones_full", "app_store:2000000111"],
        ["dashboard", "app_store:2000000111"],
        ["erp", "app_store:2000000111"],
      ],
    );
  });

  test("eventos de Polar entran en subscription_events y se deduplican", async () => {
    const ins = `insert into public.subscription_events (provider, event_type, external_event_id, payload)
                 values ('polar', 'order.paid', 'msg_1', '{}') on conflict (provider, external_event_id) do nothing`;
    await db.query(ins);
    await db.query(ins);
    const r = await db.query<{ n: number }>("select count(*)::int as n from public.subscription_events");
    assert.equal(r.rows[0].n, 1);
  });
});
