import { adminSinTipos } from "../supabase/sin-tipos.ts";
import { enviarAvisosPendientes, type AvisoPendiente, type DepsEnvio } from "./n8n.ts";
import type { Dependencias } from "./procesar.ts";
import type { SubscriberRest } from "./revenuecat.ts";

/**
 * Las dependencias de verdad: la base con el cliente de servicio y la API de
 * RevenueCat con la clave secreta. Solo del lado del servidor.
 *
 * Variables:
 *   REVENUECAT_WEBHOOK_AUTH   el header de autorización configurado en RevenueCat
 *   REVENUECAT_SECRET_API_KEY la clave secreta (sk_…) para GET /v1/subscribers
 *   N8N_SUSCRIPCIONES_URL / N8N_SUSCRIPCIONES_SECRETO (ver n8n.ts)
 */

function log(mensaje: string, datos?: Record<string, unknown>) {
  if (datos) console.log(`[suscripciones] ${mensaje}`, JSON.stringify(datos));
  else console.log(`[suscripciones] ${mensaje}`);
}

export function depsEnvioN8n(): DepsEnvio {
  const admin = adminSinTipos();
  return {
    url: process.env.N8N_SUSCRIPCIONES_URL?.trim() || undefined,
    secreto: process.env.N8N_SUSCRIPCIONES_SECRETO?.trim() || undefined,
    async tomar(limite) {
      const { data, error } = await admin.rpc("eos_tomar_avisos_n8n_v268", { p_limite: limite });
      if (error) throw error;
      return (data ?? []) as AvisoPendiente[];
    },
    async marcarEnviado(id) {
      const { error } = await admin
        .from("eos_suscripciones_n8n")
        .update({ enviado_en: new Date().toISOString(), ultimo_error: null })
        .eq("id", id);
      if (error) throw error;
    },
    async marcarFallido(id, mensaje, proximo) {
      const { error } = await admin
        .from("eos_suscripciones_n8n")
        .update({ ultimo_error: mensaje.slice(0, 500), proximo_intento: proximo.toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    fetch: globalThis.fetch,
    ahora: () => Date.now(),
    log,
  };
}

export async function obtenerSubscriberRevenueCat(appUserId: string): Promise<SubscriberRest> {
  const clave = process.env.REVENUECAT_SECRET_API_KEY?.trim();
  if (!clave) throw new Error("Falta REVENUECAT_SECRET_API_KEY");
  const respuesta = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId)}`, {
    headers: { authorization: `Bearer ${clave}`, accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!respuesta.ok) throw new Error(`RevenueCat GET /subscribers: HTTP ${respuesta.status}`);
  return (await respuesta.json()) as SubscriberRest;
}

export function depsWebhook(): Dependencias {
  const admin = adminSinTipos();
  return {
    async registrarEvento({ externalEventId, eventType, userId, payload }) {
      const { data: insertado, error } = await admin
        .from("subscription_events")
        .upsert(
          {
            provider: "revenuecat",
            external_event_id: externalEventId,
            event_type: eventType,
            user_id: userId,
            payload,
          },
          { onConflict: "provider,external_event_id", ignoreDuplicates: true },
        )
        .select("id");
      if (error) throw error;
      if (insertado && insertado.length > 0) return { id: insertado[0].id as string, estado: "nuevo" };

      const { data: previo, error: errorPrevio } = await admin
        .from("subscription_events")
        .select("id, processed_at")
        .eq("provider", "revenuecat")
        .eq("external_event_id", externalEventId)
        .single();
      if (errorPrevio) throw errorPrevio;
      return { id: previo.id as string, estado: previo.processed_at ? "procesado" : "pendiente" };
    },
    async marcarEvento(id, { error: mensaje }) {
      const { error } = await admin
        .from("subscription_events")
        .update({ processed_at: new Date().toISOString(), error: mensaje })
        .eq("id", id);
      if (error) log("no se pudo marcar el evento", { id, error: error.message });
    },
    obtenerSubscriber: obtenerSubscriberRevenueCat,
    async estadoPrevio(source, externalSubscriptionId) {
      const { data, error } = await admin
        .from("subscriptions")
        .select("status")
        .eq("source", source)
        .eq("external_subscription_id", externalSubscriptionId)
        .maybeSingle();
      if (error) throw error;
      return (data?.status as Awaited<ReturnType<Dependencias["estadoPrevio"]>>) ?? null;
    },
    async aplicar(foto) {
      const { data, error } = await admin.rpc("eos_aplicar_suscripcion_tienda_v268", { p: foto });
      if (error) throw error;
      return (data ?? {}) as Record<string, unknown>;
    },
    async enviarAvisos() {
      try {
        await enviarAvisosPendientes(depsEnvioN8n(), 10);
      } catch (error) {
        log("no se pudieron mandar los avisos a n8n (los reintenta el reloj)", { error: String(error) });
      }
    },
    ahora: () => Date.now(),
    log,
  };
}
