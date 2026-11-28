import {
  avisosDePolar,
  fotoDePolar,
  suscripcionDelEvento,
  usuarioDe,
  type FotoPolar,
  type OrdenPolar,
  type SuscripcionPolar,
  type WebhookPolar,
} from "./polar.ts";
import type { Aviso, EstadoSuscripcion } from "./revenuecat.ts";

/**
 * Un webhook de Polar, de punta a punta, con lo de afuera inyectado para
 * probar el recorrido sin red ni base. Mismo contrato que `procesar.ts`
 * (RevenueCat):
 *
 *   · `reintentar: true` (→ 500) cuando el problema puede pasar solo: la API
 *     de Polar o la base no contestaron. Polar reintenta (10 veces, hasta 20
 *     minutos entre intentos) y el evento, guardado sin `processed_at`, se
 *     vuelve a procesar.
 *   · `reintentar: false` (→ 200/202) cuando reintentar no cambia nada:
 *     repetido, sin efecto en EOS, o imposible de aplicar (sin usuario de
 *     Supabase, producto que no está en `eos_productos_tienda`). Esto último
 *     queda con `error` en `subscription_events` y en el log: es plata cobrada
 *     sin acceso entregado, y se corrige a mano.
 *
 * Ojo: Polar desactiva el endpoint después de 10 eventos seguidos fallidos.
 * Por eso un error que no se arregla reintentando contesta 200, no 500.
 */

export type DependenciasPolar = {
  entorno: "production" | "sandbox";
  registrarEvento(e: {
    externalEventId: string;
    eventType: string;
    userId: string | null;
    payload: unknown;
  }): Promise<{ id: string; estado: "nuevo" | "pendiente" | "procesado" }>;
  marcarEvento(id: string, resultado: { error: string | null }): Promise<void>;
  obtenerSuscripcion(id: string): Promise<SuscripcionPolar>;
  /** El plan y la periodicidad del producto, según `eos_productos_tienda`. */
  planDelProducto(productId: string): Promise<{ plan: string; periodicidad: string } | null>;
  estadoPrevio(externalSubscriptionId: string): Promise<EstadoSuscripcion | null>;
  aplicar(foto: FotoPolar & { avisos_n8n: Aviso[] }): Promise<Record<string, unknown>>;
  enviarAvisos(): Promise<void>;
  ahora(): number;
  log(mensaje: string, datos?: Record<string, unknown>): void;
};

export type ResultadoPolar = {
  reintentar: boolean;
  resultado: "duplicado" | "ignorado" | "aplicado" | "no_aplicable" | "error_transitorio";
  detalle?: string;
};

const ERRORES_PERMANENTES = /EOS_PRODUCTO_TIENDA_DESCONOCIDO|EOS_SUSCRIPCION_USUARIO_NO_EXISTE|EOS_SUSCRIPCION_DATOS_INCOMPLETOS/;

function mensajeDe(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

export async function procesarWebhookPolar(
  webhookId: string,
  evento: WebhookPolar,
  deps: DependenciasPolar,
): Promise<ResultadoPolar> {
  if (!webhookId || !evento?.type || typeof evento.data !== "object" || evento.data === null) {
    deps.log("polar: cuerpo sin type o data");
    return { reintentar: false, resultado: "no_aplicable", detalle: "cuerpo_invalido" };
  }

  const usuarioDelEvento = usuarioDe(evento.data as OrdenPolar);

  let registro: Awaited<ReturnType<DependenciasPolar["registrarEvento"]>>;
  try {
    registro = await deps.registrarEvento({
      externalEventId: webhookId,
      eventType: evento.type,
      userId: usuarioDelEvento,
      payload: evento,
    });
  } catch (error) {
    deps.log("polar: no se pudo guardar el evento", { evento: webhookId, error: mensajeDe(error) });
    return { reintentar: true, resultado: "error_transitorio", detalle: "registrar" };
  }

  if (registro.estado === "procesado") {
    deps.log("polar: evento repetido, sin cambios", { evento: webhookId, tipo: evento.type });
    return { reintentar: false, resultado: "duplicado" };
  }

  const subId = suscripcionDelEvento(evento);
  if (!subId) {
    await deps.marcarEvento(registro.id, { error: null });
    deps.log("polar: evento sin efecto en EOS", { evento: webhookId, tipo: evento.type });
    return { reintentar: false, resultado: "ignorado" };
  }

  let suscripcion: SuscripcionPolar;
  try {
    suscripcion = await deps.obtenerSuscripcion(subId);
  } catch (error) {
    deps.log("polar: la API no devolvió la suscripción", { evento: webhookId, suscripcion: subId, error: mensajeDe(error) });
    return { reintentar: true, resultado: "error_transitorio", detalle: "suscripcion" };
  }

  const armada = fotoDePolar(suscripcion, deps.entorno, deps.ahora());
  if (!armada.ok) {
    // `incomplete` (todavía sin pagar) no es un error: llega antes del pago.
    const esperable = armada.motivo.startsWith("sin_pago:");
    await deps.marcarEvento(registro.id, { error: esperable ? null : armada.motivo });
    deps.log(esperable ? "polar: suscripción todavía sin pagar" : "polar: no hay estado que aplicar", {
      evento: webhookId,
      tipo: evento.type,
      suscripcion: subId,
      motivo: armada.motivo,
    });
    return { reintentar: false, resultado: esperable ? "ignorado" : "no_aplicable", detalle: armada.motivo };
  }

  try {
    const [previo, plan] = await Promise.all([
      deps.estadoPrevio(armada.foto.external_subscription_id),
      deps.planDelProducto(armada.foto.product_id),
    ]);
    const avisos = avisosDePolar(webhookId, evento, armada.foto, previo, plan);
    const r = await deps.aplicar({ ...armada.foto, avisos_n8n: avisos });
    await deps.marcarEvento(registro.id, { error: null });
    deps.log("polar: aplicado", {
      evento: webhookId,
      tipo: evento.type,
      usuario: armada.foto.user_id,
      status: armada.foto.status,
      producto: armada.foto.product_id,
      avisos: avisos.map((a) => a.payload.event),
      ...r,
    });
  } catch (error) {
    const mensaje = mensajeDe(error);
    if (ERRORES_PERMANENTES.test(mensaje)) {
      await deps.marcarEvento(registro.id, { error: mensaje });
      deps.log("polar: NO SE PUDO APLICAR (revisar a mano)", { evento: webhookId, usuario: armada.foto.user_id, error: mensaje });
      return { reintentar: false, resultado: "no_aplicable", detalle: mensaje };
    }
    deps.log("polar: la base falló al aplicar", { evento: webhookId, error: mensaje });
    return { reintentar: true, resultado: "error_transitorio", detalle: "aplicar" };
  }

  await deps.enviarAvisos();
  return { reintentar: false, resultado: "aplicado" };
}
