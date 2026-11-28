import assert from "node:assert/strict";
import test from "node:test";

import {
  avisosDelEvento,
  estadoDeSuscripcion,
  fotoDelEvento,
  planDelProducto,
  usuarioDelEvento,
  webhookAutorizado,
  type SubscriberRest,
  type WebhookRevenueCat,
} from "./revenuecat.ts";

/*
 * Payloads de ejemplo con la forma de la documentación de RevenueCat
 * (webhooks api_version 1.0 y GET /v1/subscribers), uno por evento que el
 * encargo pide cubrir: compra, renovación, cancelación, expiración, problema
 * de cobro y reactivación.
 */

const USUARIO = "6f1c2a1e-1b2c-4d3e-8f90-1234567890ab";
const AHORA = Date.parse("2026-12-01T12:00:00Z");
const PRODUCTO = "com.transtech.eos.emprendedor.mensual";

const EN_30_DIAS = "2026-12-31T12:00:00Z";
const HACE_1_DIA = "2026-11-30T12:00:00Z";

function evento(type: string, extra: Partial<WebhookRevenueCat["event"]> = {}): WebhookRevenueCat["event"] {
  return {
    id: `evt-${type}`,
    type,
    event_timestamp_ms: AHORA,
    app_user_id: USUARIO,
    original_app_user_id: USUARIO,
    aliases: [USUARIO],
    product_id: PRODUCTO,
    period_type: "NORMAL",
    environment: "SANDBOX",
    store: "APP_STORE",
    transaction_id: "2000000999",
    original_transaction_id: "2000000111",
    price: 15.99,
    price_in_purchased_currency: 15.99,
    currency: "USD",
    ...extra,
  };
}

function foto(datos: Record<string, unknown>, productId = PRODUCTO): SubscriberRest {
  return {
    request_date_ms: AHORA,
    subscriber: {
      original_app_user_id: USUARIO,
      subscriptions: {
        [productId]: {
          expires_date: EN_30_DIAS,
          purchase_date: "2026-12-01T12:00:00Z",
          period_type: "normal",
          store: "app_store",
          is_sandbox: true,
          unsubscribe_detected_at: null,
          billing_issues_detected_at: null,
          grace_period_expires_date: null,
          refunded_at: null,
          ...datos,
        },
      },
    },
  };
}

function aplicarFoto(type: string, datos: Record<string, unknown> = {}, extra: Partial<WebhookRevenueCat["event"]> = {}) {
  const r = fotoDelEvento(evento(type, extra), foto(datos), AHORA);
  assert.ok(r.ok, r.ok ? "" : r.motivo);
  return r.foto;
}

test("el header: igual pasa, distinto o sin secreto configurado no", () => {
  assert.equal(webhookAutorizado("Bearer abc123", "abc123"), true);
  assert.equal(webhookAutorizado("abc123", "Bearer abc123"), true);
  assert.equal(webhookAutorizado("Bearer abc124", "abc123"), false);
  assert.equal(webhookAutorizado(null, "abc123"), false);
  assert.equal(webhookAutorizado("Bearer ", "abc123"), false);
  assert.equal(webhookAutorizado("abc123", undefined), false, "sin secreto, nunca");
});

test("el usuario sale del id de Supabase, aunque la compra haya empezado anónima", () => {
  assert.equal(usuarioDelEvento(evento("INITIAL_PURCHASE")), USUARIO);
  assert.equal(
    usuarioDelEvento(evento("INITIAL_PURCHASE", { app_user_id: "$RCAnonymousID:abc", original_app_user_id: "$RCAnonymousID:abc" })),
    USUARIO,
  );
  assert.equal(usuarioDelEvento(evento("INITIAL_PURCHASE", { app_user_id: "x", original_app_user_id: "y", aliases: [] })), null);
  assert.equal(
    usuarioDelEvento(evento("TRANSFER", { transferred_from: [USUARIO], transferred_to: ["$RCAnonymousID:b", "0a1c2a1e-1b2c-4d3e-8f90-1234567890ab"] })),
    "0a1c2a1e-1b2c-4d3e-8f90-1234567890ab",
  );
});

test("el plan sale del id de producto", () => {
  assert.deepEqual(planDelProducto("com.transtech.eos.full.anual"), { plan: "full", periodicidad: "anual" });
  assert.deepEqual(planDelProducto("com.transtech.eos.inicial.mensual:p1m"), { plan: "inicial", periodicidad: "mensual" });
  assert.equal(planDelProducto("com.otra.app.full.anual"), null);
  assert.equal(planDelProducto("com.transtech.eos.full.semanal"), null);
});

test("compra inicial: active hasta el fin del período", () => {
  const f = aplicarFoto("INITIAL_PURCHASE");
  assert.equal(f.status, "active");
  assert.equal(f.current_period_ends_at, new Date(EN_30_DIAS).toISOString());
  assert.equal(f.external_subscription_id, "2000000111");
  assert.equal(f.environment, "sandbox");
  assert.equal(f.cancel_at_period_end, false);
});

test("compra con prueba de la tienda: trialing", () => {
  const f = aplicarFoto("INITIAL_PURCHASE", { period_type: "trial" }, { period_type: "TRIAL" });
  assert.equal(f.status, "trialing");
  assert.equal(f.trial_ends_at, new Date(EN_30_DIAS).toISOString());
});

test("renovación: active con el período nuevo", () => {
  const f = aplicarFoto("RENEWAL", { expires_date: "2027-01-31T12:00:00Z" });
  assert.equal(f.status, "active");
  assert.equal(f.current_period_ends_at, "2027-01-31T12:00:00.000Z");
});

test("cancelación (apagó la renovación): canceled, con acceso hasta el fin", () => {
  const f = aplicarFoto("CANCELLATION", { unsubscribe_detected_at: "2026-12-01T11:00:00Z" }, { cancel_reason: "UNSUBSCRIBE" });
  assert.equal(f.status, "canceled");
  assert.equal(f.cancel_at_period_end, true);
});

test("cancelación por reembolso: expired en el acto", () => {
  const f = aplicarFoto("CANCELLATION", { refunded_at: "2026-12-01T11:00:00Z" }, { cancel_reason: "CUSTOMER_SUPPORT" });
  assert.equal(f.status, "expired");
  assert.equal(f.current_period_ends_at, "2026-12-01T11:00:00.000Z");
});

test("expiración: expired", () => {
  const f = aplicarFoto("EXPIRATION", { expires_date: HACE_1_DIA, unsubscribe_detected_at: "2026-11-20T00:00:00Z" });
  assert.equal(f.status, "expired");
  assert.equal(f.cancel_at_period_end, false);
});

test("problema de cobro en gracia: past_due y el acceso sigue hasta el fin de la gracia", () => {
  const f = aplicarFoto("BILLING_ISSUE", {
    expires_date: HACE_1_DIA,
    billing_issues_detected_at: "2026-11-30T12:05:00Z",
    grace_period_expires_date: "2026-12-07T12:00:00Z",
  });
  assert.equal(f.status, "past_due");
  assert.equal(f.current_period_ends_at, "2026-12-07T12:00:00.000Z");
});

test("problema de cobro sin gracia y vencido: expired", () => {
  const f = aplicarFoto("BILLING_ISSUE", { expires_date: HACE_1_DIA, billing_issues_detected_at: "2026-11-30T12:05:00Z" });
  assert.equal(f.status, "expired");
});

test("reactivación (volvió a prender la renovación): active", () => {
  const f = aplicarFoto("UNCANCELLATION", { unsubscribe_detected_at: null });
  assert.equal(f.status, "active");
  assert.equal(f.cancel_at_period_end, false);
});

test("cambio de plan: manda la suscripción que vence más tarde", () => {
  const sub: SubscriberRest = {
    request_date_ms: AHORA,
    subscriber: {
      subscriptions: {
        "com.transtech.eos.inicial.mensual": { expires_date: "2026-12-05T00:00:00Z", store: "app_store" },
        "com.transtech.eos.full.mensual": { expires_date: EN_30_DIAS, store: "app_store" },
        "otra.app.producto": { expires_date: "2030-01-01T00:00:00Z", store: "app_store" },
      },
    },
  };
  const r = fotoDelEvento(evento("PRODUCT_CHANGE", { new_product_id: "com.transtech.eos.full.mensual" }), sub, AHORA);
  assert.ok(r.ok);
  assert.equal(r.foto.product_id, "com.transtech.eos.full.mensual");
});

test("sin usuario de Supabase, sin transacción o sin suscripción de EOS: no hay foto", () => {
  const anon = fotoDelEvento(
    evento("INITIAL_PURCHASE", { app_user_id: "$RCAnonymousID:a", original_app_user_id: "$RCAnonymousID:a", aliases: [] }),
    foto({}),
    AHORA,
  );
  assert.deepEqual(anon, { ok: false, motivo: "sin_usuario_de_supabase" });
  assert.deepEqual(fotoDelEvento(evento("INITIAL_PURCHASE", { original_transaction_id: "" }), foto({}), AHORA), {
    ok: false,
    motivo: "sin_original_transaction_id",
  });
  assert.deepEqual(fotoDelEvento(evento("INITIAL_PURCHASE"), { subscriber: { subscriptions: {} } }, AHORA), {
    ok: false,
    motivo: "sin_suscripcion_de_eos_en_la_foto",
  });
});

test("estado: el reembolso le gana a todo", () => {
  assert.equal(estadoDeSuscripcion({ expires_date: EN_30_DIAS, refunded_at: HACE_1_DIA, period_type: "trial" }, AHORA).status, "expired");
});

test("avisos a n8n por evento", () => {
  const f = aplicarFoto("INITIAL_PURCHASE");
  const tipos = (type: string, extra = {}, previo: Parameters<typeof avisosDelEvento>[2] = null) =>
    avisosDelEvento(evento(type, extra), f, previo).map((a) => a.payload.event);

  assert.deepEqual(tipos("INITIAL_PURCHASE"), ["payment_succeeded"]);
  assert.deepEqual(tipos("INITIAL_PURCHASE", { period_type: "TRIAL" }), ["trial_started"]);
  assert.deepEqual(tipos("RENEWAL"), ["payment_succeeded"]);
  assert.deepEqual(tipos("RENEWAL", {}, "past_due"), ["recovered", "payment_succeeded"]);
  assert.deepEqual(tipos("BILLING_ISSUE"), ["payment_failed"]);
  assert.deepEqual(tipos("CANCELLATION"), ["canceled"]);
  assert.deepEqual(tipos("EXPIRATION"), ["expired"]);
  assert.deepEqual(tipos("UNCANCELLATION"), []);
  assert.deepEqual(tipos("PRODUCT_CHANGE"), []);
});

test("el aviso de pago lleva plan, monto y moneda; los otros no llevan monto", () => {
  const f = aplicarFoto("RENEWAL");
  const [pago] = avisosDelEvento(evento("RENEWAL"), f, "active");
  assert.equal(pago.clave, "revenuecat:evt-RENEWAL:payment_succeeded");
  assert.deepEqual(
    { ...pago.payload },
    {
      user_id: USUARIO,
      source: "app_store",
      event: "payment_succeeded",
      plan: "emprendedor",
      interval: "mensual",
      amount: 15.99,
      currency: "USD",
      amount_usd: 15.99,
      environment: "sandbox",
      external_subscription_id: "2000000111",
      occurred_at: new Date(AHORA).toISOString(),
    },
  );
  const [fallo] = avisosDelEvento(evento("BILLING_ISSUE"), f, "active");
  assert.equal(fallo.payload.amount, null);
});
