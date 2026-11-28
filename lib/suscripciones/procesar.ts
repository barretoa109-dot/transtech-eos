import {
  avisosDelEvento,
  EVENTOS_IGNORADOS,
  fotoDelEvento,
  usuarioDelEvento,
  type Aviso,
  type EstadoSuscripcion,
  type Foto,
  type SubscriberRest,
  type WebhookRevenueCat,
} from "./revenuecat.ts";

/**
 * Un webhook de RevenueCat, de punta a punta, con las dependencias de afuera
 * inyectadas para poder probar el recorrido sin red ni base.
 *
 * ============================================================
 * QUÉ CONTESTA Y POR QUÉ
 * ============================================================
 *
 * RevenueCat reintenta (hasta cinco veces, ~80 minutos) todo lo que no sea un
 * 200. Entonces:
 *
 *   · `reintentar: true` (→ 500) cuando el problema puede pasar solo: la API
 *     de RevenueCat o la base no contestaron. El evento queda guardado sin
 *     `processed_at` y el reintento lo vuelve a procesar.
 *   · `reintentar: false` (→ 200) cuando reintentar no cambia nada: un evento
 *     repetido, uno que no nos importa, o uno que no se puede aplicar (sin
 *     usuario de Supabase, producto que no está en `eos_productos_tienda`).
 *     Este último queda con `error` en `subscription_events` y en el log, para
 *     corregirlo a mano: es plata cobrada sin acceso entregado.
 */

export type Dependencias = {
  /**
   * Guarda el evento crudo. Devuelve `nuevo` si es la primera vez, `pendiente`
   * si ya llegó pero no se terminó de procesar, `procesado` si ya se aplicó.
   */
  registrarEvento(e: {
    externalEventId: string;
    eventType: string;
    userId: string | null;
    payload: unknown;
  }): Promise<{ id: string; estado: "nuevo" | "pendiente" | "procesado" }>;
  marcarEvento(id: string, resultado: { error: string | null }): Promise<void>;
  obtenerSubscriber(appUserId: string): Promise<SubscriberRest>;
  estadoPrevio(source: Foto["source"], externalSubscriptionId: string): Promise<EstadoSuscripcion | null>;
  aplicar(foto: Foto & { avisos_n8n: Aviso[] }): Promise<Record<string, unknown>>;
  /** Intenta mandar ya los avisos pendientes. Nunca tira: lo que falle, lo reintenta el reloj. */
  enviarAvisos(): Promise<void>;
  ahora(): number;
  log(mensaje: string, datos?: Record<string, unknown>): void;
};

export type Resultado = {
  reintentar: boolean;
  resultado:
    | "duplicado"
    | "ignorado"
    | "aplicado"
    | "no_aplicable"
    | "error_transitorio";
  detalle?: string;
};

/** Los errores de la base que reintentar no arregla. */
const ERRORES_PERMANENTES = /EOS_PRODUCTO_TIENDA_DESCONOCIDO|EOS_SUSCRIPCION_USUARIO_NO_EXISTE|EOS_SUSCRIPCION_DATOS_INCOMPLETOS/;

function mensajeDe(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return String(error);
}

export async function procesarWebhook(cuerpo: WebhookRevenueCat, deps: Dependencias): Promise<Resultado> {
  const evento = cuerpo?.event;
  if (!evento?.id || !evento?.type) {
    deps.log("revenuecat: cuerpo sin event.id o event.type");
    return { reintentar: false, resultado: "no_aplicable", detalle: "cuerpo_invalido" };
  }

  const usuario = usuarioDelEvento(evento);

  let registro: Awaited<ReturnType<Dependencias["registrarEvento"]>>;
  try {
    registro = await deps.registrarEvento({
      externalEventId: evento.id,
      eventType: evento.type,
      userId: usuario,
      payload: cuerpo,
    });
  } catch (error) {
    deps.log("revenuecat: no se pudo guardar el evento", { evento: evento.id, error: mensajeDe(error) });
    return { reintentar: true, resultado: "error_transitorio", detalle: "registrar" };
  }

  if (registro.estado === "procesado") {
    deps.log("revenuecat: evento repetido, sin cambios", { evento: evento.id, tipo: evento.type });
    return { reintentar: false, resultado: "duplicado" };
  }

  if (EVENTOS_IGNORADOS.has(evento.type)) {
    await deps.marcarEvento(registro.id, { error: null });
    deps.log("revenuecat: evento sin efecto en EOS", { evento: evento.id, tipo: evento.type });
    return { reintentar: false, resultado: "ignorado" };
  }

  if (!usuario) {
    const detalle = "sin_usuario_de_supabase";
    await deps.marcarEvento(registro.id, { error: detalle });
    deps.log("revenuecat: evento sin usuario de Supabase", { evento: evento.id, tipo: evento.type });
    return { reintentar: false, resultado: "no_aplicable", detalle };
  }

  let subscriber: SubscriberRest;
  try {
    subscriber = await deps.obtenerSubscriber(usuario);
  } catch (error) {
    deps.log("revenuecat: la API no devolvió el cliente", { evento: evento.id, error: mensajeDe(error) });
    return { reintentar: true, resultado: "error_transitorio", detalle: "subscriber" };
  }

  const armada = fotoDelEvento(evento, subscriber, deps.ahora());
  if (!armada.ok) {
    await deps.marcarEvento(registro.id, { error: armada.motivo });
    deps.log("revenuecat: no hay estado que aplicar", { evento: evento.id, tipo: evento.type, motivo: armada.motivo });
    return { reintentar: false, resultado: "no_aplicable", detalle: armada.motivo };
  }

  try {
    const previo = await deps.estadoPrevio(armada.foto.source, armada.foto.external_subscription_id);
    const avisos = avisosDelEvento(evento, armada.foto, previo);
    const r = await deps.aplicar({ ...armada.foto, avisos_n8n: avisos });
    await deps.marcarEvento(registro.id, { error: null });
    deps.log("revenuecat: aplicado", {
      evento: evento.id,
      tipo: evento.type,
      usuario,
      status: armada.foto.status,
      producto: armada.foto.product_id,
      avisos: avisos.map((a) => a.payload.event),
      ...r,
    });
  } catch (error) {
    const mensaje = mensajeDe(error);
    if (ERRORES_PERMANENTES.test(mensaje)) {
      await deps.marcarEvento(registro.id, { error: mensaje });
      deps.log("revenuecat: NO SE PUDO APLICAR (revisar a mano)", { evento: evento.id, usuario, error: mensaje });
      return { reintentar: false, resultado: "no_aplicable", detalle: mensaje };
    }
    deps.log("revenuecat: la base falló al aplicar", { evento: evento.id, error: mensaje });
    return { reintentar: true, resultado: "error_transitorio", detalle: "aplicar" };
  }

  await deps.enviarAvisos();
  return { reintentar: false, resultado: "aplicado" };
}
