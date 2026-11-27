import { timingSafeEqual } from "node:crypto";

/**
 * Lo que EOS entiende de RevenueCat. Todo puro: sin red ni base, para poder
 * probar cada evento con su payload de ejemplo.
 *
 * ============================================================
 * POR QUÉ UNA FOTO Y NO EL EVENTO
 * ============================================================
 *
 * RevenueCat entrega cada webhook "al menos una vez", reintenta hasta cinco
 * veces y no promete orden. Su propia documentación recomienda, después de
 * cualquier webhook, pedir el estado actual del cliente (GET /v1/subscribers)
 * y trabajar con eso. Así lo hace EOS: el evento dice QUIÉN cambió y QUÉ avisar
 * a n8n; el estado que se guarda sale de la foto. Un evento repetido o
 * desordenado no puede dejar un estado viejo.
 */

export type EstadoSuscripcion = "trialing" | "active" | "past_due" | "paused" | "canceled" | "expired";

/** Los eventos normalizados que recibe n8n (Parte 4 del encargo). */
export type EventoN8n =
  | "trial_started"
  | "payment_succeeded"
  | "payment_failed"
  | "canceled"
  | "expired"
  | "recovered";

/** El cuerpo de un webhook de RevenueCat (api_version 1.0). Solo lo que usamos. */
export type WebhookRevenueCat = {
  api_version?: string;
  event: {
    id: string;
    type: string;
    event_timestamp_ms?: number;
    app_user_id?: string;
    original_app_user_id?: string;
    aliases?: string[];
    product_id?: string;
    new_product_id?: string | null;
    period_type?: string;
    purchased_at_ms?: number;
    expiration_at_ms?: number | null;
    environment?: "SANDBOX" | "PRODUCTION";
    store?: string;
    transaction_id?: string;
    original_transaction_id?: string;
    price?: number | null;
    price_in_purchased_currency?: number | null;
    currency?: string | null;
    cancel_reason?: string | null;
    expiration_reason?: string | null;
    transferred_from?: string[];
    transferred_to?: string[];
  };
};

/** Una entrada de `subscriber.subscriptions[product_id]` de GET /v1/subscribers. */
export type SuscripcionRest = {
  expires_date: string | null;
  purchase_date?: string | null;
  original_purchase_date?: string | null;
  period_type?: string | null;
  store?: string | null;
  is_sandbox?: boolean;
  unsubscribe_detected_at?: string | null;
  billing_issues_detected_at?: string | null;
  grace_period_expires_date?: string | null;
  refunded_at?: string | null;
  store_transaction_id?: string | null;
};

export type SubscriberRest = {
  request_date_ms?: number;
  subscriber: {
    original_app_user_id?: string;
    management_url?: string | null;
    subscriptions?: Record<string, SuscripcionRest>;
  };
};

/** Lo que recibe `eos_aplicar_suscripcion_tienda_v268`. */
export type Foto = {
  user_id: string;
  source: "app_store" | "play_store";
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

/** Todos los productos de EOS en las tiendas empiezan así (`eos_productos_tienda`). */
export const PREFIJO_PRODUCTO = "com.transtech.eos.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ¿Trae el header que configuramos en RevenueCat? Comparación de tiempo
 * constante. Sin secreto configurado, nunca: un webhook abierto activaría
 * planes a cualquiera que sepa la URL.
 */
export function webhookAutorizado(header: string | null, esperado: string | undefined): boolean {
  if (!esperado) return false;
  const recibido = String(header ?? "").replace(/^Bearer\s+/i, "").trim();
  const limpio = esperado.replace(/^Bearer\s+/i, "").trim();
  if (!recibido || !limpio) return false;
  const a = Buffer.from(recibido);
  const b = Buffer.from(limpio);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * El `user_id` de Supabase del evento.
 *
 * La app configura RevenueCat con el id de Supabase como `app_user_id`. Si
 * alguien compró antes de iniciar sesión, RevenueCat usa un id anónimo
 * (`$RCAnonymousID:…`) y después lo une al de Supabase: por eso se busca en
 * los tres lugares. En un TRANSFER manda el destino.
 */
export function usuarioDelEvento(evento: WebhookRevenueCat["event"]): string | null {
  const candidatos =
    evento.type === "TRANSFER"
      ? [...(evento.transferred_to ?? [])]
      : [evento.app_user_id, evento.original_app_user_id, ...(evento.aliases ?? [])];
  return candidatos.find((c): c is string => typeof c === "string" && UUID.test(c)) ?? null;
}

/** El plan y la periodicidad que dice el id de producto, para el aviso a n8n. */
export function planDelProducto(productId: string | null | undefined): { plan: string; periodicidad: string } | null {
  // En el webhook puede venir con sufijo de plan de Google (`id:base-plan`).
  const id = String(productId ?? "").split(":")[0];
  if (!id.startsWith(PREFIJO_PRODUCTO)) return null;
  const [plan, periodicidad] = id.slice(PREFIJO_PRODUCTO.length).split(".");
  if (!plan || (periodicidad !== "mensual" && periodicidad !== "anual")) return null;
  return { plan, periodicidad };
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
 * El estado de UNA suscripción a partir de la foto de RevenueCat.
 *
 * El orden importa: un reembolso le gana a todo; con el período vigente, un
 * problema de cobro en gracia es `past_due` (la tienda sigue dando acceso),
 * la prueba es `trialing`, la renovación apagada es `canceled` y lo demás
 * `active`. Con el período vencido, `expired`.
 */
export function estadoDeSuscripcion(s: SuscripcionRest, ahoraMs: number): {
  status: EstadoSuscripcion;
  finMs: number | null;
} {
  const vence = ms(s.expires_date);
  const gracia = ms(s.grace_period_expires_date);
  const fin = Math.max(vence ?? 0, gracia ?? 0) || null;

  if (s.refunded_at) return { status: "expired", finMs: Math.min(fin ?? ahoraMs, ms(s.refunded_at) ?? ahoraMs) };
  if (fin === null || fin <= ahoraMs) return { status: "expired", finMs: fin };
  if (s.billing_issues_detected_at && (vence === null || vence <= ahoraMs)) return { status: "past_due", finMs: fin };
  if (s.billing_issues_detected_at && gracia !== null && gracia > ahoraMs) return { status: "past_due", finMs: fin };
  if (String(s.period_type ?? "").toLowerCase() === "trial") return { status: "trialing", finMs: fin };
  if (s.unsubscribe_detected_at) return { status: "canceled", finMs: fin };
  return { status: "active", finMs: fin };
}

/**
 * De todas las suscripciones de la foto, la de EOS que manda: la que vence
 * más tarde. Al cambiar de plan, Apple deja dos entradas (la vieja hasta su
 * fin y la nueva); la que dura más es la vigente.
 */
export function suscripcionVigente(
  subscriber: SubscriberRest,
): { productId: string; datos: SuscripcionRest } | null {
  const todas = Object.entries(subscriber.subscriber.subscriptions ?? {}).filter(([id]) =>
    id.startsWith(PREFIJO_PRODUCTO),
  );
  if (todas.length === 0) return null;
  todas.sort(([, a], [, b]) => (ms(b.expires_date) ?? 0) - (ms(a.expires_date) ?? 0));
  const [productId, datos] = todas[0];
  return { productId, datos };
}

function fuente(store: string | null | undefined): Foto["source"] | null {
  const s = String(store ?? "").toLowerCase();
  if (s === "app_store" || s === "mac_app_store") return "app_store";
  if (s === "play_store") return "play_store";
  return null;
}

/**
 * La foto que se aplica en la base, o por qué no hay ninguna.
 *
 * El id estable de la suscripción es el `original_transaction_id` del evento:
 * no cambia con las renovaciones ni con un cambio de plan dentro del mismo
 * grupo, y la foto REST no lo trae.
 */
export function fotoDelEvento(
  evento: WebhookRevenueCat["event"],
  subscriber: SubscriberRest,
  ahoraMs: number,
): { ok: true; foto: Foto } | { ok: false; motivo: string } {
  const usuario = usuarioDelEvento(evento);
  if (!usuario) return { ok: false, motivo: "sin_usuario_de_supabase" };

  const subId = String(evento.original_transaction_id ?? "").trim();
  if (!subId) return { ok: false, motivo: "sin_original_transaction_id" };

  const vigente = suscripcionVigente(subscriber);
  if (!vigente) return { ok: false, motivo: "sin_suscripcion_de_eos_en_la_foto" };

  const source = fuente(vigente.datos.store ?? evento.store);
  if (!source) return { ok: false, motivo: `tienda_no_soportada:${vigente.datos.store ?? evento.store ?? "?"}` };

  const { status, finMs } = estadoDeSuscripcion(vigente.datos, ahoraMs);
  const sandbox = vigente.datos.is_sandbox ?? evento.environment === "SANDBOX";

  return {
    ok: true,
    foto: {
      user_id: usuario,
      source,
      external_subscription_id: subId,
      external_customer_id: subscriber.subscriber.original_app_user_id ?? evento.app_user_id ?? usuario,
      product_id: vigente.productId,
      status,
      trial_ends_at: status === "trialing" ? iso(finMs) : null,
      current_period_ends_at: iso(finMs),
      cancel_at_period_end: Boolean(vigente.datos.unsubscribe_detected_at) && status !== "expired",
      environment: sandbox ? "sandbox" : "production",
      estado_al_ms: subscriber.request_date_ms ?? ahoraMs,
    },
  };
}

/** Los eventos que no cambian nada que EOS guarde: se registran y se contestan 200. */
export const EVENTOS_IGNORADOS = new Set([
  "TEST",
  "SUBSCRIBER_ALIAS",
  "EXPERIMENT_ENROLLMENT",
  "VIRTUAL_CURRENCY_TRANSACTION",
  "INVOICE_ISSUANCE",
  "PRICE_INCREASE_CONSENT_REQUIRED",
  "PRICE_INCREASE_CONSENT_APPROVED",
  "NON_RENEWING_PURCHASE",
  /*
   * RevenueCat da hasta 24 h de acceso cuando no puede validar con la tienda,
   * y después manda el INITIAL_PURCHASE de verdad (o un EXPIRATION). El
   * evento no trae transacción, así que no hay suscripción que guardar:
   * EOS espera el evento real.
   */
  "TEMPORARY_ENTITLEMENT_GRANT",
]);

export type Aviso = { clave: string; payload: Record<string, unknown> };

/**
 * Qué se le avisa a n8n por este evento.
 *
 * `payment_succeeded` lleva monto y moneda: es el que va a usar la factura
 * electrónica cuando el contador la defina. Una renovación después de un cobro
 * fallido avisa `recovered` y también `payment_succeeded`, porque las dos cosas
 * pasaron.
 */
export function avisosDelEvento(
  evento: WebhookRevenueCat["event"],
  foto: Foto,
  estadoPrevio: EstadoSuscripcion | null,
): Aviso[] {
  const tipos: EventoN8n[] = [];
  switch (evento.type) {
    case "INITIAL_PURCHASE":
      tipos.push(String(evento.period_type).toUpperCase() === "TRIAL" ? "trial_started" : "payment_succeeded");
      break;
    case "RENEWAL":
      if (estadoPrevio === "past_due") tipos.push("recovered");
      tipos.push("payment_succeeded");
      break;
    case "BILLING_ISSUE":
      tipos.push("payment_failed");
      break;
    case "CANCELLATION":
      tipos.push("canceled");
      break;
    case "EXPIRATION":
      tipos.push("expired");
      break;
  }

  const plan = planDelProducto(evento.product_id ?? foto.product_id);
  const conMonto = (t: EventoN8n) => t === "payment_succeeded";

  return tipos.map((t) => ({
    clave: `revenuecat:${evento.id}:${t}`,
    payload: {
      user_id: foto.user_id,
      source: foto.source,
      event: t,
      plan: plan?.plan ?? null,
      interval: plan?.periodicidad ?? null,
      amount: conMonto(t) ? (evento.price_in_purchased_currency ?? null) : null,
      currency: conMonto(t) ? (evento.currency ?? null) : null,
      amount_usd: conMonto(t) ? (evento.price ?? null) : null,
      environment: foto.environment,
      external_subscription_id: foto.external_subscription_id,
      occurred_at: new Date(evento.event_timestamp_ms ?? Date.now()).toISOString(),
    },
  }));
}
