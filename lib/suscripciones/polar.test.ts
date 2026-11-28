import assert from "node:assert/strict";
import test from "node:test";

import { PLANES } from "../modulos/planes.ts";
import {
  avisosDePolar,
  clavesDelSecreto,
  estadoDePolar,
  firmar,
  firmaValida,
  fotoDePolar,
  suscripcionDelEvento,
  type SuscripcionPolar,
  type WebhookPolar,
} from "./polar.ts";
import { configPolar } from "./polar-api.ts";
import { GUARANIES_POR_DOLAR, PRECIOS_USD_CENTAVOS, precioUsdCentavos } from "./precios-usd.ts";

const USUARIO = "6f1c2a1e-1b2c-4d3e-8f90-1234567890ab";
const AHORA = Date.parse("2026-12-01T12:00:00Z");
const PRODUCTO = "0b9a4c1e-2222-4333-8444-555566667777";

function sub(extra: Partial<SuscripcionPolar> = {}): SuscripcionPolar {
  return {
    id: "sub_1",
    status: "active",
    product_id: PRODUCTO,
    customer: { id: "cus_1", external_id: USUARIO, email: "a@b.c" },
    current_period_end: "2026-12-31T12:00:00Z",
    cancel_at_period_end: false,
    ended_at: null,
    ...extra,
  };
}

// ============================================================
// Firma
// ============================================================

const SECRETO = `whsec_${Buffer.from("un-secreto-de-prueba-de-32-bytes!").toString("base64")}`;
const CUERPO = JSON.stringify({ type: "order.paid", data: { id: "ord_1" } });
const TS = String(Math.floor(AHORA / 1000));

function firmaCon(clave: Buffer, cuerpo = CUERPO, ts = TS, id = "msg_1") {
  return `v1,${firmar(clave, id, ts, cuerpo)}`;
}

test("firma: acepta la de Standard Webhooks (clave = base64 del secreto)", () => {
  const clave = Buffer.from("un-secreto-de-prueba-de-32-bytes!");
  const r = firmaValida({ id: "msg_1", timestamp: TS, firma: firmaCon(clave) }, CUERPO, SECRETO, AHORA);
  assert.deepEqual(r, { ok: true });
});

test("firma: acepta la de los secretos viejos de Polar (clave = texto completo)", () => {
  const clave = Buffer.from(SECRETO, "utf8");
  const r = firmaValida({ id: "msg_1", timestamp: TS, firma: firmaCon(clave) }, CUERPO, SECRETO, AHORA);
  assert.deepEqual(r, { ok: true });
});

test("firma: acepta si una de varias firmas coincide (rotación del secreto)", () => {
  const buena = firmaCon(clavesDelSecreto(SECRETO)[0]);
  const r = firmaValida({ id: "msg_1", timestamp: TS, firma: `v1,AAAA ${buena}` }, CUERPO, SECRETO, AHORA);
  assert.deepEqual(r, { ok: true });
});

test("firma: rechaza cuerpo cambiado, otro secreto, timestamp viejo y sin secreto", () => {
  const buena = firmaCon(clavesDelSecreto(SECRETO)[0]);
  const cab = { id: "msg_1", timestamp: TS, firma: buena };
  assert.equal(firmaValida(cab, CUERPO.replace("ord_1", "ord_2"), SECRETO, AHORA).ok, false);
  assert.equal(firmaValida(cab, CUERPO, "whsec_b3Rybw==", AHORA).ok, false);
  assert.equal(firmaValida(cab, CUERPO, SECRETO, AHORA + 10 * 60_000).ok, false);
  assert.equal(firmaValida(cab, CUERPO, undefined, AHORA).ok, false);
  assert.equal(firmaValida({ ...cab, id: "msg_2" }, CUERPO, SECRETO, AHORA).ok, false);
  assert.equal(firmaValida({ ...cab, firma: null }, CUERPO, SECRETO, AHORA).ok, false);
});

// ============================================================
// Qué suscripción y qué estado
// ============================================================

test("suscripción del evento: subscription.* usa data.id, order.* usa subscription_id, el resto nada", () => {
  assert.equal(suscripcionDelEvento({ type: "subscription.updated", data: { id: "sub_9" } }), "sub_9");
  assert.equal(suscripcionDelEvento({ type: "order.paid", data: { id: "ord_1", subscription_id: "sub_9" } }), "sub_9");
  assert.equal(suscripcionDelEvento({ type: "order.paid", data: { id: "ord_1", subscription_id: null } }), null);
  assert.equal(suscripcionDelEvento({ type: "checkout.updated", data: { id: "chk_1" } }), null);
  assert.equal(suscripcionDelEvento({ type: "customer.state_changed", data: { id: "cus_1" } }), null);
});

test("estado: cada estado de Polar en el de EOS", () => {
  const casos: [Partial<SuscripcionPolar>, string][] = [
    [{ status: "active" }, "active"],
    [{ status: "active", cancel_at_period_end: true }, "canceled"],
    [{ status: "trialing", trial_end: "2026-12-10T00:00:00Z" }, "trialing"],
    [{ status: "past_due" }, "past_due"],
    [{ status: "unpaid" }, "past_due"],
    [{ status: "paused" }, "paused"],
    [{ status: "canceled", ends_at: "2026-12-31T12:00:00Z" }, "canceled"],
    [{ status: "canceled", current_period_end: "2026-11-30T00:00:00Z" }, "expired"],
    [{ status: "canceled", ended_at: "2026-11-30T00:00:00Z" }, "expired"],
    [{ status: "trial_ended" }, "expired"],
  ];
  for (const [extra, esperado] of casos) {
    const r = estadoDePolar(sub(extra), AHORA);
    assert.ok(r.ok, JSON.stringify(extra));
    assert.equal(r.ok && r.status, esperado, JSON.stringify(extra));
  }
});

test("estado: revocada (ended_at en el pasado) le gana a active", () => {
  const r = estadoDePolar(sub({ status: "active", ended_at: "2026-11-30T00:00:00Z" }), AHORA);
  assert.ok(r.ok && r.status === "expired");
});

test("estado: incomplete no se aplica (todavía no pagó)", () => {
  assert.deepEqual(estadoDePolar(sub({ status: "incomplete" }), AHORA), { ok: false, motivo: "sin_pago:incomplete" });
  assert.equal(estadoDePolar(sub({ status: "raro" }), AHORA).ok, false);
});

test("foto: lleva user_id, source polar, período y entorno", () => {
  const r = fotoDePolar(sub(), "sandbox", AHORA);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.foto.user_id, USUARIO);
  assert.equal(r.foto.source, "polar");
  assert.equal(r.foto.external_subscription_id, "sub_1");
  assert.equal(r.foto.external_customer_id, "cus_1");
  assert.equal(r.foto.product_id, PRODUCTO);
  assert.equal(r.foto.current_period_ends_at, "2026-12-31T12:00:00.000Z");
  assert.equal(r.foto.environment, "sandbox");
  assert.equal(r.foto.estado_al_ms, AHORA);
});

test("foto: sin external_id usa la metadata del checkout; sin ninguno, no se aplica", () => {
  const conMeta = fotoDePolar(sub({ customer: { id: "cus_1", external_id: null }, metadata: { user_id: USUARIO } }), "production", AHORA);
  assert.ok(conMeta.ok && conMeta.foto.user_id === USUARIO);
  const sin = fotoDePolar(sub({ customer: { id: "cus_1", external_id: "no-es-uuid" } }), "production", AHORA);
  assert.deepEqual(sin, { ok: false, motivo: "sin_usuario_de_supabase" });
});

// ============================================================
// Avisos a n8n
// ============================================================

function foto() {
  const r = fotoDePolar(sub(), "production", AHORA);
  assert.ok(r.ok);
  return r.ok ? r.foto : (null as never);
}

const PLAN = { plan: "full", periodicidad: "mensual" };

function orden(billing_reason: string, total = 1999): WebhookPolar {
  return {
    type: "order.paid",
    timestamp: "2026-12-01T12:00:00Z",
    data: { id: "ord_1", billing_reason, subscription_id: "sub_1", total_amount: total, currency: "usd" },
  };
}

test("avisos: primer cobro → payment_succeeded con monto en dólares", () => {
  const [a, ...resto] = avisosDePolar("msg_1", orden("subscription_create"), foto(), null, PLAN);
  assert.equal(resto.length, 0);
  assert.equal(a.clave, "polar:msg_1:payment_succeeded");
  assert.equal(a.payload.event, "payment_succeeded");
  assert.equal(a.payload.amount, 19.99);
  assert.equal(a.payload.currency, "USD");
  assert.equal(a.payload.amount_usd, 19.99);
  assert.equal(a.payload.plan, "full");
  assert.equal(a.payload.source, "polar");
  assert.equal(a.payload.user_id, USUARIO);
});

test("avisos: renovación después de un cobro fallido → recovered y payment_succeeded", () => {
  const eventos = avisosDePolar("msg_2", orden("subscription_cycle"), foto(), "past_due", PLAN).map((a) => a.payload.event);
  assert.deepEqual(eventos, ["recovered", "payment_succeeded"]);
});

test("avisos: renovación normal → solo payment_succeeded", () => {
  const eventos = avisosDePolar("msg_3", orden("subscription_cycle"), foto(), "active", PLAN).map((a) => a.payload.event);
  assert.deepEqual(eventos, ["payment_succeeded"]);
});

test("avisos: cobro fallido, cancelación y vencimiento", () => {
  const de = (type: string) =>
    avisosDePolar("m", { type, data: { id: "sub_1" } }, foto(), "active", PLAN).map((a) => a.payload.event);
  assert.deepEqual(de("subscription.past_due"), ["payment_failed"]);
  assert.deepEqual(de("subscription.canceled"), ["canceled"]);
  assert.deepEqual(de("subscription.revoked"), ["expired"]);
  assert.deepEqual(de("subscription.updated"), []);
  assert.deepEqual(de("subscription.uncanceled"), []);
});

test("avisos: orden en cero no avisa un cobro", () => {
  assert.deepEqual(avisosDePolar("m", orden("subscription_update", 0), foto(), "active", PLAN), []);
});

// ============================================================
// Configuración y precios
// ============================================================

test("config: sin token no hay Polar; sandbox solo si se pide", () => {
  assert.equal(configPolar({}), null);
  assert.equal(configPolar({ POLAR_ACCESS_TOKEN: "t" })?.base, "https://api.polar.sh");
  assert.equal(configPolar({ POLAR_ACCESS_TOKEN: "t", POLAR_SERVER: "sandbox" })?.base, "https://sandbox-api.polar.sh");
});

test("precios USD: uno por cada plan que se vende, anual = 10 meses", () => {
  assert.deepEqual(Object.keys(PRECIOS_USD_CENTAVOS).sort(), PLANES.map((p) => p.codigo).sort());
  for (const p of PLANES) {
    const usd = PRECIOS_USD_CENTAVOS[p.codigo];
    assert.equal(usd.anual, usd.mensual * 10 + 9, `${p.codigo}: anual = mensual × 10 redondeado a ,99`);
  }
  assert.equal(precioUsdCentavos("full", "anual"), 19_999);
  assert.equal(precioUsdCentavos("no_existe", "mensual"), null);
});

test("precios USD: no se separan más de 5 % del precio en guaraníes", () => {
  for (const p of PLANES) {
    const usd = PRECIOS_USD_CENTAVOS[p.codigo].mensual / 100;
    const enGuaranies = usd * GUARANIES_POR_DOLAR;
    const diferencia = Math.abs(enGuaranies - p.precio_mensual_pyg) / p.precio_mensual_pyg;
    assert.ok(
      diferencia <= 0.05,
      `${p.codigo}: USD ${usd} = Gs. ${Math.round(enGuaranies)} contra Gs. ${p.precio_mensual_pyg} (${(diferencia * 100).toFixed(1)} %). Revisar precios-usd.ts.`,
    );
  }
});
