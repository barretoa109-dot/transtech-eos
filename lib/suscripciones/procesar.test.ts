import assert from "node:assert/strict";
import test from "node:test";

import { enviarAvisosPendientes, esperaTrasFallo, type AvisoPendiente, type DepsEnvio } from "./n8n.ts";
import { procesarWebhook, type Dependencias } from "./procesar.ts";
import type { SubscriberRest, WebhookRevenueCat } from "./revenuecat.ts";

const USUARIO = "6f1c2a1e-1b2c-4d3e-8f90-1234567890ab";
const AHORA = Date.parse("2026-12-01T12:00:00Z");

function cuerpo(type: string, extra: Record<string, unknown> = {}): WebhookRevenueCat {
  return {
    api_version: "1.0",
    event: {
      id: `evt-${type}`,
      type,
      event_timestamp_ms: AHORA,
      app_user_id: USUARIO,
      original_app_user_id: USUARIO,
      aliases: [USUARIO],
      product_id: "com.transtech.eos.full.mensual",
      period_type: "NORMAL",
      environment: "SANDBOX",
      store: "APP_STORE",
      original_transaction_id: "2000000111",
      price: 19.99,
      price_in_purchased_currency: 19.99,
      currency: "USD",
      ...extra,
    },
  };
}

const SUBSCRIBER: SubscriberRest = {
  request_date_ms: AHORA,
  subscriber: {
    original_app_user_id: USUARIO,
    subscriptions: {
      "com.transtech.eos.full.mensual": { expires_date: "2026-12-31T12:00:00Z", store: "app_store", is_sandbox: true },
    },
  },
};

/** Una base en memoria que imita lo que hacen las tablas de la v268. */
function falsas(over: Partial<Dependencias> = {}) {
  const eventos = new Map<string, { id: string; procesado: boolean; error: string | null }>();
  const aplicados: Record<string, unknown>[] = [];
  const logs: string[] = [];
  let envios = 0;
  const deps: Dependencias = {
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
    async obtenerSubscriber() {
      return SUBSCRIBER;
    },
    async estadoPrevio() {
      return null;
    },
    async aplicar(foto) {
      aplicados.push(foto);
      return { ok: true };
    },
    async enviarAvisos() {
      envios++;
    },
    ahora: () => AHORA,
    log: (m) => logs.push(m),
    ...over,
  };
  return { deps, eventos, aplicados, logs, envios: () => envios };
}

test("una compra se aplica, con su aviso, y se intenta mandar a n8n", async () => {
  const f = falsas();
  const r = await procesarWebhook(cuerpo("INITIAL_PURCHASE"), f.deps);
  assert.deepEqual(r, { reintentar: false, resultado: "aplicado" });
  assert.equal(f.aplicados.length, 1);
  assert.equal(f.aplicados[0].status, "active");
  assert.deepEqual(
    (f.aplicados[0].avisos_n8n as { payload: { event: string } }[]).map((a) => a.payload.event),
    ["payment_succeeded"],
  );
  assert.equal(f.envios(), 1);
  assert.equal(f.eventos.get("evt-INITIAL_PURCHASE")?.procesado, true);
});

test("el mismo webhook dos veces se aplica una sola vez", async () => {
  const f = falsas();
  await procesarWebhook(cuerpo("RENEWAL"), f.deps);
  const segunda = await procesarWebhook(cuerpo("RENEWAL"), f.deps);
  assert.deepEqual(segunda, { reintentar: false, resultado: "duplicado" });
  assert.equal(f.aplicados.length, 1);
});

test("si la API de RevenueCat falla, se pide reintento y el reintento sí aplica", async () => {
  let falla = true;
  const f = falsas({
    async obtenerSubscriber() {
      if (falla) throw new Error("HTTP 503");
      return SUBSCRIBER;
    },
  });
  const primera = await procesarWebhook(cuerpo("RENEWAL"), f.deps);
  assert.equal(primera.reintentar, true);
  assert.equal(f.aplicados.length, 0);

  falla = false;
  const segunda = await procesarWebhook(cuerpo("RENEWAL"), f.deps);
  assert.deepEqual(segunda, { reintentar: false, resultado: "aplicado" });
  assert.equal(f.aplicados.length, 1);
});

test("si la base falla al aplicar, se pide reintento", async () => {
  const f = falsas({
    async aplicar() {
      throw new Error("connection reset");
    },
  });
  const r = await procesarWebhook(cuerpo("RENEWAL"), f.deps);
  assert.equal(r.reintentar, true);
  assert.equal(f.eventos.get("evt-RENEWAL")?.procesado, false);
});

test("un producto que no está en la tabla no se reintenta: queda con error para revisarlo", async () => {
  const f = falsas({
    async aplicar() {
      throw new Error("EOS_PRODUCTO_TIENDA_DESCONOCIDO: com.transtech.eos.raro.mensual");
    },
  });
  const r = await procesarWebhook(cuerpo("INITIAL_PURCHASE"), f.deps);
  assert.equal(r.reintentar, false);
  assert.equal(r.resultado, "no_aplicable");
  assert.match(f.eventos.get("evt-INITIAL_PURCHASE")?.error ?? "", /DESCONOCIDO/);
  assert.ok(f.logs.some((l) => l.includes("revisar a mano")));
});

test("un evento de prueba del panel o sin efecto se registra y contesta 200", async () => {
  const f = falsas();
  const r = await procesarWebhook(cuerpo("TEST"), f.deps);
  assert.deepEqual(r, { reintentar: false, resultado: "ignorado" });
  assert.equal(f.aplicados.length, 0);
});

test("sin usuario de Supabase no se aplica ni se reintenta", async () => {
  const f = falsas();
  const r = await procesarWebhook(
    cuerpo("INITIAL_PURCHASE", { app_user_id: "$RCAnonymousID:x", original_app_user_id: "$RCAnonymousID:x", aliases: [] }),
    f.deps,
  );
  assert.equal(r.reintentar, false);
  assert.equal(r.detalle, "sin_usuario_de_supabase");
  assert.equal(f.aplicados.length, 0);
});

test("una renovación después de un cobro fallido avisa recovered y payment_succeeded", async () => {
  const f = falsas({
    async estadoPrevio() {
      return "past_due";
    },
  });
  await procesarWebhook(cuerpo("RENEWAL"), f.deps);
  assert.deepEqual(
    (f.aplicados[0].avisos_n8n as { payload: { event: string } }[]).map((a) => a.payload.event),
    ["recovered", "payment_succeeded"],
  );
});

test("un pago fallido deja past_due y avisa payment_failed", async () => {
  const f = falsas({
    async obtenerSubscriber() {
      return {
        request_date_ms: AHORA,
        subscriber: {
          subscriptions: {
            "com.transtech.eos.full.mensual": {
              expires_date: "2026-11-30T12:00:00Z",
              billing_issues_detected_at: "2026-11-30T12:01:00Z",
              grace_period_expires_date: "2026-12-14T12:00:00Z",
              store: "app_store",
            },
          },
        },
      };
    },
  });
  await procesarWebhook(cuerpo("BILLING_ISSUE"), f.deps);
  assert.equal(f.aplicados[0].status, "past_due");
  assert.deepEqual(
    (f.aplicados[0].avisos_n8n as { payload: { event: string } }[]).map((a) => a.payload.event),
    ["payment_failed"],
  );
});

test("un cuerpo sin evento no rompe", async () => {
  const f = falsas();
  const r = await procesarWebhook({} as WebhookRevenueCat, f.deps);
  assert.equal(r.reintentar, false);
});

// ---------------------------------------------------------------- n8n

function envio(over: Partial<DepsEnvio> & { pendientes?: AvisoPendiente[] } = {}) {
  const enviados: string[] = [];
  const fallidos: { id: string; proximo: Date }[] = [];
  const deps: DepsEnvio = {
    url: "https://n8n.example/webhook/suscripciones",
    secreto: "s3",
    async tomar() {
      return over.pendientes ?? [{ id: "a1", clave: "k1", payload: { event: "payment_succeeded" }, intentos: 1 }];
    },
    async marcarEnviado(id) {
      enviados.push(id);
    },
    async marcarFallido(id, _e, proximo) {
      fallidos.push({ id, proximo });
    },
    fetch: (async () => new Response("{}", { status: 200 })) as typeof fetch,
    ahora: () => AHORA,
    log: () => {},
    ...over,
  };
  return { deps, enviados, fallidos };
}

test("n8n: sin URL no manda nada y los avisos esperan", async () => {
  const e = envio({ url: undefined });
  const r = await enviarAvisosPendientes(e.deps);
  assert.equal(r.sinConfigurar, true);
  assert.equal(e.enviados.length, 0);
});

test("n8n: lo que contesta 2xx queda enviado, con el secreto en el header", async () => {
  let headers: Record<string, string> = {};
  const e = envio({
    fetch: (async (_u: string, init: RequestInit) => {
      headers = init.headers as Record<string, string>;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch,
  });
  const r = await enviarAvisosPendientes(e.deps);
  assert.deepEqual(r, { sinConfigurar: false, enviados: 1, fallidos: 0 });
  assert.equal(headers["x-eos-secreto"], "s3");
  assert.equal(headers["x-eos-aviso"], "k1");
});

test("n8n caído: no tira, deja el aviso para más tarde", async () => {
  const e = envio({ fetch: (async () => new Response("no", { status: 502 })) as typeof fetch });
  const r = await enviarAvisosPendientes(e.deps);
  assert.deepEqual(r, { sinConfigurar: false, enviados: 0, fallidos: 1 });
  assert.equal(e.fallidos[0].proximo.getTime(), AHORA + 60_000);

  const red = envio({
    fetch: (async () => {
      throw new Error("ECONNREFUSED");
    }) as typeof fetch,
  });
  assert.equal((await enviarAvisosPendientes(red.deps)).fallidos, 1);
});

test("n8n: la espera crece y se topea en seis horas", () => {
  assert.equal(esperaTrasFallo(1), 60_000);
  assert.equal(esperaTrasFallo(4), 8 * 60_000);
  assert.equal(esperaTrasFallo(20), 360 * 60_000);
});
