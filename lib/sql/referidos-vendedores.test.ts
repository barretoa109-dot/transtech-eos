import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/** Códigos de referido (v292): de quién es el cliente y qué ventas se anotan. */

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";
const AUGUSTO = "33333333-3333-4333-8333-333333333333";

async function base(): Promise<PGlite> {
  const db = await baseDePrueba();
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ANA}', 'ana@cliente.com'), ('${BETO}', 'beto@cliente.com'), ('${AUGUSTO}', 'Augusto@vende.com');
    create table public.solicitudes_pago (
      id uuid primary key default gen_random_uuid(), usuario_id uuid not null, plan_codigo text not null,
      periodicidad text not null, moneda text not null default 'PYG', monto bigint not null, proveedor text not null,
      estado text not null, pagado_at timestamptz, metadata jsonb not null default '{}'
    );
    create table public.eos_planes_armados (id uuid primary key default gen_random_uuid(), paquete text);
    create table public.subscriptions (user_id uuid, environment text not null default 'production');
    create table public.eos_productos_tienda (product_id text primary key, source text, paquete text, periodicidad text, entorno text);
    insert into public.eos_productos_tienda values
      ('com.transtech.eos.full.mensual', 'app_store', 'full', 'mensual', 'production'),
      ('prod', 'polar', 'full', 'mensual', 'production'), ('prueba', 'polar', 'full', 'mensual', 'sandbox');
    create table public.subscription_events (
      id uuid primary key default gen_random_uuid(), provider text, event_type text, external_event_id text,
      user_id uuid, payload jsonb, received_at timestamptz not null default now()
    );
  `);
  await db.exec(migracion("20261224134000"));
  await db.query("select public.eos_crear_vendedor_v292('Augusto', 'augusto@vende.com', 'EOS augusto')");
  await db.query("select public.eos_crear_vendedor_v292('Nuñez', 'nunez@vende.com', 'Nuñez')");
  return db;
}

describe("v292: códigos de referido", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await base();
  });

  async function vincular(cliente: string, codigo: string) {
    const r = await db.query<{ r: { ok: boolean; motivo?: string; codigo?: string } }>(
      "select public.eos_vincular_referido_v292($1, $2) as r", [cliente, codigo]);
    return r.rows[0].r;
  }
  async function pagar(cliente: string, monto = 100_000, metadata = {}) {
    const r = await db.query<{ id: string }>(
      `insert into public.solicitudes_pago (usuario_id, plan_codigo, periodicidad, monto, proveedor, estado, metadata)
       values ($1, 'pro', 'mensual', $2, 'transferencia', 'en_revision', $3) returning id`,
      [cliente, monto, JSON.stringify(metadata)]);
    await db.query("update public.solicitudes_pago set estado = 'pagado', pagado_at = now() where id = $1", [r.rows[0].id]);
    return r.rows[0].id;
  }
  async function polar(tipo: string, orden: Record<string, unknown>) {
    await db.query(
      "insert into public.subscription_events (provider, event_type, user_id, payload) values ('polar', $1, $2, $3)",
      [tipo, ANA, JSON.stringify({ type: tipo, timestamp: new Date().toISOString(), data: orden })]);
  }
  async function ventas() {
    const r = await db.query<{ codigo: string; proveedor: string; monto: string; moneda: string; plan: string; estado: string }>(
      `select e.codigo, v.proveedor, v.monto::text, v.moneda, v.plan, v.estado
       from public.eos_ventas_referidas v join public.eos_vendedores e on e.id = v.vendedor_id order by v.creado_en`);
    return r.rows;
  }
  async function resumen(codigo: string) {
    const r = await db.query<Record<string, unknown>>(
      "select * from public.eos_vendedores_resumen_v292() where codigo = $1", [codigo]);
    return r.rows[0];
  }

  test("el código se reconoce escrito de cualquier forma", async () => {
    for (const c of ["EOS augusto", "eos-AUGUSTO", " augusto "]) assert.equal((await vincular(ANA, c)).ok, true, c);
    assert.equal((await vincular(BETO, "eos nunez")).codigo, "nunez");
  });

  test("rechaza el que no existe, el inactivo, el vacío y el propio", async () => {
    assert.equal((await vincular(ANA, "nadie")).motivo, "no_existe");
    assert.equal((await vincular(ANA, "")).motivo, "no_existe");
    assert.equal((await vincular(AUGUSTO, "augusto")).motivo, "propio");
    await db.query("update public.eos_vendedores set activo = false where codigo = 'augusto'");
    assert.equal((await vincular(ANA, "augusto")).motivo, "no_existe");
  });

  test("se puede cambiar antes del primer pago y no después", async () => {
    await vincular(ANA, "augusto");
    assert.equal((await vincular(ANA, "nunez")).ok, true);
    await pagar(ANA);
    assert.equal((await vincular(ANA, "augusto")).motivo, "ya_es_cliente");
    assert.equal((await vincular(ANA, "nunez")).ok, true);
    assert.deepEqual((await ventas()).map((v) => v.codigo), ["nunez"]);
  });

  test("quien ya pagaba sin código no pasa a ser de nadie", async () => {
    await pagar(ANA);
    assert.equal((await vincular(ANA, "augusto")).motivo, "ya_es_cliente");
    assert.deepEqual(await ventas(), []);
  });

  test("cada pago es una venta, con el plan del armado, y el cliente cuenta una vez", async () => {
    const a = await db.query<{ id: string }>("insert into public.eos_planes_armados (paquete) values ('full') returning id");
    await vincular(ANA, "augusto");
    await pagar(ANA, 100_000, { armado_id: a.rows[0].id });
    await pagar(ANA, 150_000);
    await pagar(BETO);
    assert.deepEqual((await ventas()).map((v) => v.plan), ["full", "pro"]);
    const r = await resumen("augusto");
    assert.equal(r.clientes, 1);
    assert.equal(r.clientes_nuevos_mes, 1);
    assert.equal(r.ventas_mes, 2);
    assert.equal(Number((r.recibido_mes as Record<string, number>).PYG), 250_000);
  });

  test("un pago anulado deja de contar", async () => {
    await vincular(ANA, "augusto");
    const id = await pagar(ANA);
    await db.query("update public.solicitudes_pago set estado = 'reversado' where id = $1", [id]);
    assert.equal((await ventas())[0].estado, "anulada");
    assert.equal((await resumen("augusto")).clientes, 0);
  });

  test("Polar: anota sin impuestos, no repite, y anula si se devuelve entero", async () => {
    await vincular(ANA, "augusto");
    const orden = { id: "o1", product_id: "prod", net_amount: 1900, tax_amount: 190, total_amount: 2090, currency: "usd", status: "paid" };
    await polar("order.paid", orden);
    await polar("order.paid", orden);
    assert.deepEqual(await ventas(), [
      { codigo: "augusto", proveedor: "polar", monto: "19.00", moneda: "USD", plan: "full", estado: "acreditada" },
    ]);
    await polar("order.refunded", { ...orden, status: "partially_refunded" });
    assert.equal((await ventas())[0].estado, "acreditada");
    await polar("order.refunded", { ...orden, status: "refunded" });
    assert.equal((await ventas())[0].estado, "anulada");
  });

  test("Polar: el neto descuenta la tarifa, aunque se informe después", async () => {
    const neto = async () => (await db.query<{ neto: string | null }>("select neto::text from public.eos_ventas_referidas")).rows[0].neto;
    await vincular(ANA, "augusto");
    const orden = { id: "o3", product_id: "prod", net_amount: 1900, currency: "usd", status: "paid", platform_fee_currency: "usd" };
    await polar("order.paid", { ...orden, platform_fee_amount: 0 });
    assert.equal(await neto(), null);
    assert.equal((await resumen("augusto")).sin_neto_mes, 1);
    await polar("order.updated", { ...orden, platform_fee_amount: 135 });
    assert.equal(await neto(), "17.65");
    assert.deepEqual((await resumen("augusto")).recibido_mes, { USD: 17.65 });
  });

  test("lo de prueba de Polar no suma", async () => {
    await vincular(ANA, "augusto");
    await polar("order.paid", { id: "o2", product_id: "prueba", net_amount: 1900, currency: "usd" });
    assert.equal((await resumen("augusto")).ventas_mes, 0);
  });

  test("Apple: anota compra y renovación sin impuesto, y la devolución anula solo ese pago", async () => {
    const apple = (tipo: string, extra: Record<string, unknown>) =>
      db.query("insert into public.subscription_events (provider, event_type, user_id, payload) values ('revenuecat', $1, $2, $3)", [
        tipo, ANA,
        JSON.stringify({ event: { id: "e", type: tipo, store: "APP_STORE", environment: "PRODUCTION", currency: "USD",
          product_id: "com.transtech.eos.full.mensual", purchased_at_ms: Date.now(), tax_percentage: 0.1, commission_percentage: 0.15, ...extra } }),
      ]);
    await vincular(ANA, "augusto");
    await apple("INITIAL_PURCHASE", { transaction_id: "t0", price_in_purchased_currency: 0, period_type: "TRIAL" });
    assert.deepEqual(await ventas(), []);
    await apple("INITIAL_PURCHASE", { transaction_id: "t1", price_in_purchased_currency: 20 });
    await apple("RENEWAL", { transaction_id: "t2", price_in_purchased_currency: 20, tax_percentage: null });
    await apple("RENEWAL", { transaction_id: "t3", price_in_purchased_currency: 20, environment: "SANDBOX" });
    await apple("CANCELLATION", { transaction_id: "t2", cancel_reason: "UNSUBSCRIBE", price_in_purchased_currency: 0 });
    assert.deepEqual((await ventas()).map((v) => [v.proveedor, v.monto, v.plan, v.estado]), [
      ["app_store", "18.00", "full", "acreditada"], ["app_store", "20.00", "full", "acreditada"], ["app_store", "18.00", "full", "acreditada"],
    ]);
    assert.equal((await resumen("augusto")).ventas_mes, 2);
    const netos = await db.query<{ neto: string | null }>("select neto::text from public.eos_ventas_referidas order by creado_en");
    assert.deepEqual(netos.rows.map((v) => v.neto), ["15.00", null, "15.00"]);
    await apple("CANCELLATION", { transaction_id: "t2", cancel_reason: "CUSTOMER_SUPPORT", price_in_purchased_currency: -20 });
    assert.deepEqual((await ventas()).map((v) => v.estado), ["acreditada", "anulada", "acreditada"]);
    await apple("REFUND_REVERSED", { transaction_id: "t2" });
    assert.equal((await ventas())[1].estado, "acreditada");
  });

  test("si la venta no se puede anotar, el pago se acredita igual", async () => {
    await vincular(ANA, "augusto");
    await db.exec("alter table public.eos_ventas_referidas rename column plan to plan_roto");
    const id = await pagar(ANA);
    const r = await db.query<{ estado: string }>("select estado from public.solicitudes_pago where id = $1", [id]);
    assert.equal(r.rows[0].estado, "pagado");
  });

  test("al borrar la cuenta del cliente la venta queda, sin su id", async () => {
    await vincular(ANA, "augusto");
    await pagar(ANA);
    await db.query("delete from auth.users where id = $1", [ANA]);
    const r = await db.query<{ cliente_id: string | null }>("select cliente_id from public.eos_ventas_referidas");
    assert.deepEqual(r.rows, [{ cliente_id: null }]);
    assert.equal((await resumen("augusto")).clientes, 1);
  });

  test("código y correo no se repiten, y nadie del lado cliente lee las tablas", async () => {
    await assert.rejects(db.query("select public.eos_crear_vendedor_v292('Otro', 'otro@v.com', 'Augusto')"), /CODIGO_REPETIDO/);
    await assert.rejects(db.query("select public.eos_crear_vendedor_v292('Otro', 'augusto@vende.com', 'otro')"), /CORREO_REPETIDO/);
    await db.exec("set role authenticated");
    for (const tabla of ["eos_vendedores", "eos_referidos", "eos_ventas_referidas"]) {
      await assert.rejects(db.query(`select * from public.${tabla}`), /permission denied/);
    }
    await db.exec("reset role");
  });
});
