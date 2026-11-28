import { adminSinTipos } from "../supabase/sin-tipos.ts";
import { depsEnvioN8n } from "./conexiones.ts";
import { enviarAvisosPendientes } from "./n8n.ts";
import { obtenerSuscripcionPolar, type ConfigPolar } from "./polar-api.ts";
import type { DependenciasPolar } from "./procesar-polar.ts";

/**
 * Las dependencias de verdad del webhook de Polar: la base con el cliente de
 * servicio y la API de Polar con el token. Solo del lado del servidor.
 * Mismo molde que `conexiones.ts` (RevenueCat), con `provider = 'polar'`.
 */

function log(mensaje: string, datos?: Record<string, unknown>) {
  if (datos) console.log(`[suscripciones] ${mensaje}`, JSON.stringify(datos));
  else console.log(`[suscripciones] ${mensaje}`);
}

export function depsWebhookPolar(config: ConfigPolar): DependenciasPolar {
  const admin = adminSinTipos();
  return {
    entorno: config.entorno,
    async registrarEvento({ externalEventId, eventType, userId, payload }) {
      const { data: insertado, error } = await admin
        .from("subscription_events")
        .upsert(
          { provider: "polar", external_event_id: externalEventId, event_type: eventType, user_id: userId, payload },
          { onConflict: "provider,external_event_id", ignoreDuplicates: true },
        )
        .select("id");
      if (error) throw error;
      if (insertado && insertado.length > 0) return { id: insertado[0].id as string, estado: "nuevo" };

      const { data: previo, error: errorPrevio } = await admin
        .from("subscription_events")
        .select("id, processed_at")
        .eq("provider", "polar")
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
    obtenerSuscripcion: (id) => obtenerSuscripcionPolar(config, id),
    async planDelProducto(productId) {
      const { data, error } = await admin
        .from("eos_productos_tienda")
        .select("paquete, periodicidad")
        .eq("source", "polar")
        .eq("product_id", productId)
        .maybeSingle();
      if (error) throw error;
      return data ? { plan: data.paquete as string, periodicidad: data.periodicidad as string } : null;
    },
    async estadoPrevio(externalSubscriptionId) {
      const { data, error } = await admin
        .from("subscriptions")
        .select("status")
        .eq("source", "polar")
        .eq("external_subscription_id", externalSubscriptionId)
        .maybeSingle();
      if (error) throw error;
      return (data?.status as Awaited<ReturnType<DependenciasPolar["estadoPrevio"]>>) ?? null;
    },
    async aplicar(foto) {
      const { data, error } = await admin.rpc("eos_aplicar_suscripcion_tienda_v269", { p: foto });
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

/** El producto de Polar que vende este plan en este entorno, o null si todavía no se anotó. */
export async function productoPolarDelPlan(
  plan: string,
  periodicidad: "mensual" | "anual",
  entorno: "production" | "sandbox",
): Promise<string | null> {
  const { data, error } = await adminSinTipos()
    .from("eos_productos_tienda")
    .select("product_id")
    .eq("source", "polar")
    .eq("paquete", plan)
    .eq("periodicidad", periodicidad)
    .eq("entorno", entorno)
    .maybeSingle();
  if (error) throw error;
  return (data?.product_id as string | undefined) ?? null;
}

/** ¿Tiene una suscripción vigente, de cualquier origen? Para no cobrarle dos veces. */
export async function suscripcionVigenteDe(userId: string): Promise<{ source: string; plan: string } | null> {
  const { data, error } = await adminSinTipos()
    .from("subscriptions")
    .select("source, plan, status, current_period_ends_at")
    .eq("user_id", userId)
    .in("status", ["trialing", "active", "past_due", "canceled"])
    .gt("current_period_ends_at", new Date().toISOString())
    .order("current_period_ends_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? { source: data.source as string, plan: data.plan as string } : null;
}
