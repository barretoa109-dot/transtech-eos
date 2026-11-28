import { createHmac, timingSafeEqual } from "node:crypto";

import type { Aviso, EstadoSuscripcion, EventoN8n } from "./revenuecat.ts";

/**
 * Lo que EOS entiende de Polar (cobro de la web). Todo puro: sin red ni base,
 * para probar cada evento con su payload de ejemplo.
 *
 * Mismo criterio que con RevenueCat: el webhook dice QUIÉN cambió y QUÉ avisar
 * a n8n, pero el estado que se guarda sale de pedirle a Polar la suscripción
 * tal como está ahora (GET /v1/subscriptions/{id}). Polar entrega cada webhook
 * "al menos una vez", reintenta y no promete orden: un evento repetido o
 * desordenado no puede dejar un estado viejo.
 */

// ============================================================
// Firma (Standard Webhooks)
// ============================================================

/** Cinco minutos, como el SDK de Polar. Más viejo que eso es una repetición. */
export const TOLERANCIA_FIRMA_SEGUNDOS = 5 * 60;

/**
 * Las claves HMAC posibles para un secreto de Polar.
 *
 * Standard Webhooks: el secreto es `whsec_<base64>` y la clave son los bytes
 * del base64. Polar avisa que los secretos creados antes del 08/09/2026 usan
 * como clave los bytes UTF-8 del texto completo (`whsec_…` incluido). No hay
 * forma de saber de cuál es el que cargó el dueño, así que se prueban las dos.
 */
export function clavesDelSecreto(secreto: string): Buffer[] {
  const limpio = secreto.trim();
  const claves: Buffer[] = [];
  const base64 = limpio.startsWith("whsec_") ? limpio.slice("whsec_".length) : limpio;
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    const decodificada = Buffer.from(base64, "base64");
    if (decodificada.length > 0) claves.push(decodificada);
  }
  claves.push(Buffer.from(limpio, "utf8"));
  return claves;
}

export function firmar(clave: Buffer, id: string, timestamp: string, cuerpo: string): string {
  return createHmac("sha256", clave).update(`${id}.${timestamp}.${cuerpo}`).digest("base64");
}

export type Cabeceras = {
  id: string | null;
  timestamp: string | null;
  firma: string | null;
};

/**
 * ¿El cuerpo viene de Polar? Compara contra cada firma del header
 * (`v1,<base64> v1,<base64>`, puede traer varias mientras se rota el secreto)
 * en tiempo constante. Sin secreto configurado, nunca.
 */
export function firmaValida(
  cabeceras: Cabeceras,
  cuerpo: string,
  secreto: string | undefined,
  ahoraMs: number,
): { ok: true } | { ok: false; motivo: string } {
  if (!secreto?.trim()) return { ok: false, motivo: "sin_secreto" };
  const { id, timestamp, firma } = cabeceras;
  if (!id || !timestamp || !firma) return { ok: false, motivo: "faltan_cabeceras" };

  const segundos = Number(timestamp);
  if (!Number.isFinite(segundos)) return { ok: false, motivo: "timestamp_invalido" };
  if (Math.abs(ahoraMs / 1000 - segundos) > TOLERANCIA_FIRMA_SEGUNDOS) return { ok: false, motivo: "timestamp_fuera_de_tolerancia" };

  const recibidas = firma
    .split(" ")
    .map((parte) => parte.trim())
    .filter((parte) => parte.startsWith("v1,"))
    .map((parte) => Buffer.from(parte.slice(3), "base64"));
  if (recibidas.length === 0) return { ok: false, motivo: "firma_sin_v1" };

  for (const clave of clavesDelSecreto(secreto)) {
    const esperada = Buffer.from(firmar(clave, id, timestamp, cuerpo), "base64");
    for (const recibida of recibidas) {
      if (recibida.length === esperada.length && timingSafeEqual(recibida, esperada)) return { ok: true };
    }
  }
  return { ok: false, motivo: "firma_no_coincide" };
}

// ============================================================
// Lo que manda Polar
// ============================================================

export type ClientePolar = {
  id?: string;
  external_id?: string | null;
  email?: string | null;
};

/** La suscripción de Polar (GET /v1/subscriptions/{id}, y el `data` de subscription.*). Solo lo que usamos. */
export type SuscripcionPolar = {
  id: string;
  status: string;
  product_id?: string | null;
  customer_id?: string | null;
  customer?: ClientePolar | null;
  current_period_end?: string | null;
  cancel_at_period_end?: boolean | null;
  ended_at?: string | null;
  ends_at?: string | null;
  trial_end?: string | null;
  amount?: number | null;
  currency?: string | null;
  recurring_interval?: string | null;
  metadata?: Record<string, unknown> | null;
};

/** El `data` de order.* (solo lo que usamos). */
export type OrdenPolar = {
  id: string;
  status?: string | null;
  billing_reason?: string | null;
  subscription_id?: string | null;
  product_id?: string | null;
  total_amount?: number | null;
  currency?: string | null;
  customer?: ClientePolar | null;
  metadata?: Record<string, unknown> | null;
};

export type WebhookPolar = {
  type: string;
  timestamp?: string;
  data: Record<string, unknown>;
};

/** Lo que recibe `eos_aplicar_suscripcion_tienda_v268`, con source `polar`. */
export type FotoPolar = {
  user_id: string;
  source: "polar";
  external_subscription_id: string;
  external_customer_id: string;
  product_id: string;
  status: EstadoSuscripcion;
  trial_ends_at: string | null;
  current_period_ends_at: string | null;
  cancel_at_period_end: boolean;
  environment: "production" | "sandbox";
  estado_al_ms: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ¿De qué suscripción habla este evento? Los subscription.* traen la
 * suscripción en `data`; los order.* traen `subscription_id`. Lo demás
 * (checkout, cliente, beneficios, reembolsos sueltos) no cambia nada que EOS
 * guarde.
 */
export function suscripcionDelEvento(evento: WebhookPolar): string | null {
  const data = evento.data ?? {};
  if (evento.type.startsWith("subscription.")) {
    return typeof data.id === "string" && data.id ? data.id : null;
  }
  if (evento.type.startsWith("order.")) {
    const sub = (data as OrdenPolar).subscription_id;
    return typeof sub === "string" && sub ? sub : null;
  }
  return null;
}

/**
 * El `user_id` de Supabase: el checkout lo manda como `external_customer_id`,
 * y Polar lo devuelve en `customer.external_id`. La metadata del checkout
 * (`user_id`) es el respaldo, por si el cliente de Polar ya existía con otro
 * id externo.
 */
export function usuarioDe(objeto: { customer?: ClientePolar | null; metadata?: Record<string, unknown> | null } | null | undefined): string | null {
  const candidatos = [objeto?.customer?.external_id, objeto?.metadata?.user_id];
  return candidatos.find((c): c is string => typeof c === "string" && UUID.test(c)) ?? null;
}

function ms(fecha: string | null | undefined): number | null {
  if (!fecha) return null;
  const n = Date.parse(fecha);
  return Number.isFinite(n) ? n : null;
}

function iso(n: number | null): string | null {
  return n === null ? null : new Date(n).toISOString();
}

/**
 * El estado de EOS a partir del de Polar.
 *
 *   incomplete, incomplete_expired  nunca se pagó: no hay nada que aplicar.
 *   trialing                        trialing (los planes hoy no tienen prueba de Polar).
 *   active                          active, o canceled si se apagó la renovación.
 *   past_due, unpaid                past_due: Polar está reintentando el cobro.
 *   paused                          paused.
 *   canceled                        canceled mientras dura lo pagado; expired si ya terminó.
 *   trial_ended                     expired.
 *
 * `ended_at` en el pasado gana sobre todo: la suscripción ya no da acceso
 * (subscription.revoked).
 */
export function estadoDePolar(
  s: SuscripcionPolar,
  ahoraMs: number,
): { ok: true; status: EstadoSuscripcion; finMs: number | null } | { ok: false; motivo: string } {
  const fin = ms(s.current_period_end);
  const terminada = ms(s.ended_at);
  const estado = String(s.status ?? "").toLowerCase();

  if (estado === "incomplete" || estado === "incomplete_expired") return { ok: false, motivo: `sin_pago:${estado}` };
  if (terminada !== null && terminada <= ahoraMs) return { ok: true, status: "expired", finMs: terminada };

  switch (estado) {
    case "trialing":
      return { ok: true, status: "trialing", finMs: ms(s.trial_end) ?? fin };
    case "active":
      return { ok: true, status: s.cancel_at_period_end ? "canceled" : "active", finMs: fin };
    case "past_due":
    case "unpaid":
      return { ok: true, status: "past_due", finMs: fin };
    case "paused":
      return { ok: true, status: "paused", finMs: fin };
    case "canceled": {
      const hasta = ms(s.ends_at) ?? fin;
      return hasta !== null && hasta > ahoraMs
        ? { ok: true, status: "canceled", finMs: hasta }
        : { ok: true, status: "expired", finMs: hasta };
    }
    case "trial_ended":
      return { ok: true, status: "expired", finMs: fin };
    default:
      return { ok: false, motivo: `estado_desconocido:${estado || "(vacío)"}` };
  }
}

/** La foto que se aplica en la base, o por qué no hay ninguna. */
export function fotoDePolar(
  s: SuscripcionPolar,
  entorno: "production" | "sandbox",
  ahoraMs: number,
): { ok: true; foto: FotoPolar } | { ok: false; motivo: string } {
  const usuario = usuarioDe(s);
  if (!usuario) return { ok: false, motivo: "sin_usuario_de_supabase" };
  if (!s.product_id) return { ok: false, motivo: "sin_producto" };

  const e = estadoDePolar(s, ahoraMs);
  if (!e.ok) return e;

  return {
    ok: true,
    foto: {
      user_id: usuario,
      source: "polar",
      external_subscription_id: s.id,
      external_customer_id: s.customer?.id ?? s.customer_id ?? usuario,
      product_id: s.product_id,
      status: e.status,
      trial_ends_at: e.status === "trialing" ? iso(e.finMs) : null,
      current_period_ends_at: iso(e.finMs),
      cancel_at_period_end: Boolean(s.cancel_at_period_end) && e.status !== "expired",
      environment: entorno,
      // La foto se pidió recién: vale por el momento en que se pidió. Una
      // pedida antes (otro webhook en paralelo) no la pisa.
      estado_al_ms: ahoraMs,
    },
  };
}

// ============================================================
// Avisos a n8n
// ============================================================

/**
 * Qué se le avisa a n8n por este evento. Mismos nombres que con RevenueCat.
 *
 * El cobro de verdad lo dice `order.paid`: el primero (`subscription_create`),
 * cada renovación (`subscription_cycle`) y el ajuste al cambiar de plan
 * (`subscription_update`). Un cobro después de uno fallido avisa también
 * `recovered`. `payment_succeeded` lleva monto y moneda: es el que va a usar
 * la factura electrónica cuando el contador la defina.
 */
export function avisosDePolar(
  webhookId: string,
  evento: WebhookPolar,
  foto: FotoPolar,
  estadoPrevio: EstadoSuscripcion | null,
  plan: { plan: string; periodicidad: string } | null,
): Aviso[] {
  const tipos: EventoN8n[] = [];
  const orden = evento.type.startsWith("order.") ? (evento.data as OrdenPolar) : null;

  switch (evento.type) {
    case "order.paid":
      if (orden?.billing_reason === "subscription_cycle" && estadoPrevio === "past_due") tipos.push("recovered");
      if (orden?.billing_reason === "subscription_create" && foto.status === "trialing") tipos.push("trial_started");
      else if (Number(orden?.total_amount ?? 0) > 0) tipos.push("payment_succeeded");
      break;
    case "subscription.past_due":
      tipos.push("payment_failed");
      break;
    case "subscription.canceled":
      tipos.push("canceled");
      break;
    case "subscription.revoked":
      tipos.push("expired");
      break;
  }

  return tipos.map((t) => ({
    clave: `polar:${webhookId}:${t}`,
    payload: {
      user_id: foto.user_id,
      source: "polar",
      event: t,
      plan: plan?.plan ?? null,
      interval: plan?.periodicidad ?? null,
      amount: t === "payment_succeeded" && orden?.total_amount != null ? orden.total_amount / 100 : null,
      currency: t === "payment_succeeded" && orden?.currency ? orden.currency.toUpperCase() : null,
      amount_usd:
        t === "payment_succeeded" && orden?.total_amount != null && String(orden.currency ?? "").toLowerCase() === "usd"
          ? orden.total_amount / 100
          : null,
      environment: foto.environment,
      external_subscription_id: foto.external_subscription_id,
      external_order_id: orden?.id ?? null,
      occurred_at: evento.timestamp ?? new Date().toISOString(),
    },
  }));
}
