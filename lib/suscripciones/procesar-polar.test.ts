import assert from "node:assert/strict";
import test from "node:test";

import type { SuscripcionPolar, WebhookPolar } from "./polar.ts";
import { procesarWebhookPolar, type DependenciasPolar } from "./procesar-polar.ts";

const USUARIO = "6f1c2a1e-1b2c-4d3e-8f90-1234567890ab";
const AHORA = Date.parse("2026-12-01T12:00:00Z");
const PRODUCTO = "0b9a4c1e-2222-4333-8444-555566667777";

const SUSCRIPCION: SuscripcionPolar = {
  id: "sub_1",
  status: "active",
  product_id: PRODUCTO,
  customer: { id: "cus_1", external_id: USUARIO },
  current_period_end: "2026-12-31T12:00:00Z",
  cancel_at_period_end: false,
};

function pago(billing_reason = "subscription_create"): WebhookPolar {
  return {
    type: "order.paid",
    timestamp: "2026-12-01T12:00:00Z",
    data: {
      id: "ord_1",
      billing_reason,
      subscription_id: "sub_1",
      total_amount: 1999,
      currency: "usd",
      customer: { id: "cus_1", external_id: USUARIO },
    },
  };
}

/** Una base en memoria que imita lo que hacen las tablas de la v269/v270. */
function falsas(over: Partial<DependenciasPolar> = {}, suscripcion: SuscripcionPolar = SUSCRIPCION) {
  const eventos = new Map<string, { id: string; procesado: boolean; error: string | null }>();
  const estados = new Map<string, string>();
  const aplicados: Record<string, unknown>[] = [];
  const logs: string[] = [];
  let envios = 0;

  const deps: DependenciasPolar = {
    entorno: "sandbox",
    async registrarEvento({ externalEventId }) {
      const previo = eventos.get(externalEventId);
      if (previo) return { id: previo.id, estado: previo.procesado ? "procesado" : "pendiente" };
      const id = `row-${eventos.size + 1}`;
      eventos.set(externalEventId, { id, procesado: false, error: null });
      return { id, estado: "nuevo" };
    },
    async marcarEvento(id, { error }) {
      for (const e of eventos.values()) if (e.id === id) Object.assign(e, { procesado: true, error });
    },
    async obtenerSuscripcion() {
      return suscripcion;
    },
    async planDelProducto(productId) {
      return productId === PRODUCTO ? { plan: "full", periodicidad: "mensual" } : null;
    },
    async estadoPrevio(id) {
      return (estados.get(id) as never) ?? null;
    },
    async aplicar(foto) {
      aplicados.push(foto);
      estados.set(foto.external_subscription_id, foto.status);
      return { ok: true, aplicado: true };
    },
    async enviarAvisos() {
      envios++;
    },
    ahora: () => AHORA,
    log: (m) => logs.push(m),
    ...over,
  };

  return { deps, eventos, estados, aplicados, logs, envios: () => envios };
}

test("primer pago: aplica active con el período y avisa payment_succeeded", async () => {
  const f = falsas();
  const r = await procesarWebhookPolar("msg_1", pago(), f.deps);
  assert.deepEqual(r, { reintentar: false, resultado: "aplicado" });
  assert.equal(f.aplicados.length, 1);
  const foto = f.aplicados[0] as Record<string, unknown> & { avisos_n8n: { payload: { event: string } }[] };
  assert.equal(foto.status, "active");
  assert.equal(foto.source, "polar");
  assert.equal(foto.user_id, USUARIO);
  assert.equal(foto.current_period_ends_at, "2026-12-31T12:00:00.000Z");
  assert.deepEqual(foto.avisos_n8n.map((a) => a.payload.event), ["payment_succeeded"]);
  assert.equal(f.envios(), 1);
  assert.equal(f.eventos.get("msg_1")?.procesado, true);
});

test("el mismo webhook dos veces no aplica dos veces", async () => {
  const f = falsas();
  await procesarWebhookPolar("msg_1", pago(), f.deps);
  const r = await procesarWebhookPolar("msg_1", pago(), f.deps);
  assert.equal(r.resultado, "duplicado");
  assert.equal(f.aplicados.length, 1);
});

test("un evento que llegó pero no se terminó de procesar se vuelve a procesar", async () => {
  let falla = true;
  const f = falsas({
    async obtenerSuscripcion() {
      if (falla) throw new Error("timeout");
      return SUSCRIPCION;
    },
  });
  const primera = await procesarWebhookPolar("msg_1", pago(), f.deps);
  assert.deepEqual(primera, { reintentar: true, resultado: "error_transitorio", detalle: "suscripcion" });
  falla = false;
  const segunda = await procesarWebhookPolar("msg_1", pago(), f.deps);
  assert.equal(segunda.resultado, "aplicado");
  assert.equal(f.aplicados.length, 1);
});

test("cobro fallido: past_due y aviso payment_failed", async () => {
  const f = falsas({}, { ...SUSCRIPCION, status: "past_due" });
  await procesarWebhookPolar("msg_2", { type: "subscription.past_due", data: { ...SUSCRIPCION, status: "past_due" } }, f.deps);
  const foto = f.aplicados[0] as Record<string, unknown> & { avisos_n8n: { payload: { event: string } }[] };
  assert.equal(foto.status, "past_due");
  assert.deepEqual(foto.avisos_n8n.map((a) => a.payload.event), ["payment_failed"]);
});

test("pago recuperado: después de past_due, la renovación avisa recovered", async () => {
  const f = falsas();
  f.estados.set("sub_1", "past_due");
  await procesarWebhookPolar("msg_3", pago("subscription_cycle"), f.deps);
  const foto = f.aplicados[0] as Record<string, unknown> & { avisos_n8n: { payload: { event: string } }[] };
  assert.equal(foto.status, "active");
  assert.deepEqual(foto.avisos_n8n.map((a) => a.payload.event), ["recovered", "payment_succeeded"]);
});

test("cancelada: sigue con acceso hasta el fin del período y avisa canceled", async () => {
  const cancelada = { ...SUSCRIPCION, cancel_at_period_end: true };
  const f = falsas({}, cancelada);
  await procesarWebhookPolar("msg_4", { type: "subscription.canceled", data: cancelada }, f.deps);
  const foto = f.aplicados[0] as Record<string, unknown> & { avisos_n8n: { payload: { event: string } }[] };
  assert.equal(foto.status, "canceled");
  assert.equal(foto.cancel_at_period_end, true);
  assert.equal(foto.current_period_ends_at, "2026-12-31T12:00:00.000Z");
  assert.deepEqual(foto.avisos_n8n.map((a) => a.payload.event), ["canceled"]);
});

test("reanudada: vuelve a active sin aviso", async () => {
  const f = falsas();
  await procesarWebhookPolar("msg_5", { type: "subscription.uncanceled", data: SUSCRIPCION }, f.deps);
  const foto = f.aplicados[0] as Record<string, unknown> & { avisos_n8n: unknown[] };
  assert.equal(foto.status, "active");
  assert.deepEqual(foto.avisos_n8n, []);
});

test("vencida (revoked): expired y aviso expired", async () => {
  const revocada = { ...SUSCRIPCION, status: "canceled", ended_at: "2026-12-01T11:00:00Z" };
  const f = falsas({}, revocada);
  await procesarWebhookPolar("msg_6", { type: "subscription.revoked", data: revocada }, f.deps);
  const foto = f.aplicados[0] as Record<string, unknown> & { avisos_n8n: { payload: { event: string } }[] };
  assert.equal(foto.status, "expired");
  assert.deepEqual(foto.avisos_n8n.map((a) => a.payload.event), ["expired"]);
});

test("un evento desordenado aplica el estado actual de Polar, no el del evento", async () => {
  // Llega tarde un subscription.past_due viejo, pero Polar ya la tiene activa.
  const f = falsas();
  await procesarWebhookPolar("msg_7", { type: "subscription.past_due", data: { ...SUSCRIPCION, status: "past_due" } }, f.deps);
  assert.equal((f.aplicados[0] as { status: string }).status, "active");
});

test("eventos que no tocan una suscripción: se registran y se ignoran", async () => {
  const f = falsas();
  const r = await procesarWebhookPolar("msg_8", { type: "checkout.updated", data: { id: "chk_1" } }, f.deps);
  assert.equal(r.resultado, "ignorado");
  assert.equal(f.aplicados.length, 0);
  assert.equal(f.eventos.get("msg_8")?.procesado, true);
});

test("suscripción todavía sin pagar (incomplete): se ignora sin marcar error", async () => {
  const f = falsas({}, { ...SUSCRIPCION, status: "incomplete" });
  const r = await procesarWebhookPolar("msg_9", { type: "subscription.created", data: SUSCRIPCION }, f.deps);
  assert.equal(r.resultado, "ignorado");
  assert.equal(f.eventos.get("msg_9")?.error, null);
  assert.equal(f.aplicados.length, 0);
});

test("sin usuario de Supabase: no se aplica, queda el error para revisar y contesta 200", async () => {
  const f = falsas({}, { ...SUSCRIPCION, customer: { id: "cus_1", external_id: null } });
  const r = await procesarWebhookPolar("msg_10", pago(), f.deps);
  assert.deepEqual(r, { reintentar: false, resultado: "no_aplicable", detalle: "sin_usuario_de_supabase" });
  assert.equal(f.eventos.get("msg_10")?.error, "sin_usuario_de_supabase");
});

test("producto que no está anotado: error permanente, no se reintenta", async () => {
  const f = falsas({
    async aplicar() {
      throw new Error("EOS_PRODUCTO_TIENDA_DESCONOCIDO: otro");
    },
  });
  const r = await procesarWebhookPolar("msg_11", pago(), f.deps);
  assert.equal(r.reintentar, false);
  assert.equal(r.resultado, "no_aplicable");
  assert.match(f.eventos.get("msg_11")?.error ?? "", /EOS_PRODUCTO_TIENDA_DESCONOCIDO/);
});

test("la base caída al aplicar: se reintenta", async () => {
  const f = falsas({
    async aplicar() {
      throw new Error("connection reset");
    },
  });
  const r = await procesarWebhookPolar("msg_12", pago(), f.deps);
  assert.deepEqual(r, { reintentar: true, resultado: "error_transitorio", detalle: "aplicar" });
  assert.equal(f.eventos.get("msg_12")?.procesado, false);
});

test("si no se puede guardar el evento, se reintenta antes de tocar nada", async () => {
  const f = falsas({
    async registrarEvento() {
      throw new Error("db down");
    },
  });
  const r = await procesarWebhookPolar("msg_13", pago(), f.deps);
  assert.equal(r.reintentar, true);
  assert.equal(f.aplicados.length, 0);
});

test("cuerpo inválido: no se aplica nada", async () => {
  const f = falsas();
  const r = await procesarWebhookPolar("msg_14", { type: "", data: {} } as WebhookPolar, f.deps);
  assert.equal(r.resultado, "no_aplicable");
});
