/**
 * Los avisos de suscripción hacia n8n.
 *
 * Se guardan en `eos_suscripciones_n8n` en la misma transacción que el estado
 * (v268) y se mandan desde acá: en el momento, al terminar el webhook, y cada
 * cinco minutos desde el reloj de pg_cron (`/api/cron/suscripciones-n8n`) para
 * los que fallaron. Si n8n no contesta, el webhook de la tienda no se entera.
 *
 * Variables: `N8N_SUSCRIPCIONES_URL` (el webhook de n8n) y
 * `N8N_SUSCRIPCIONES_SECRETO` (viaja en `x-eos-secreto` para que n8n descarte
 * lo que no venga de EOS). Sin URL no se manda nada y los avisos esperan.
 */

export type AvisoPendiente = {
  id: string;
  clave: string;
  payload: Record<string, unknown>;
  intentos: number;
};

export type DepsEnvio = {
  url: string | undefined;
  secreto: string | undefined;
  tomar(limite: number): Promise<AvisoPendiente[]>;
  marcarEnviado(id: string): Promise<void>;
  marcarFallido(id: string, error: string, proximoIntento: Date): Promise<void>;
  fetch: typeof fetch;
  ahora(): number;
  log(mensaje: string, datos?: Record<string, unknown>): void;
};

/** 1, 2, 4, 8… minutos, hasta seis horas. Con 12 intentos cubre más de un día. */
export function esperaTrasFallo(intentos: number): number {
  const minutos = Math.min(2 ** Math.max(0, intentos - 1), 360);
  return minutos * 60_000;
}

export async function enviarAvisosPendientes(
  deps: DepsEnvio,
  limite = 20,
): Promise<{ sinConfigurar: boolean; enviados: number; fallidos: number }> {
  if (!deps.url) return { sinConfigurar: true, enviados: 0, fallidos: 0 };

  let pendientes: AvisoPendiente[];
  try {
    pendientes = await deps.tomar(limite);
  } catch (error) {
    deps.log("n8n suscripciones: no se pudieron leer los pendientes", { error: String(error) });
    return { sinConfigurar: false, enviados: 0, fallidos: 0 };
  }

  let enviados = 0;
  let fallidos = 0;

  for (const aviso of pendientes) {
    try {
      const respuesta = await deps.fetch(deps.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(deps.secreto ? { "x-eos-secreto": deps.secreto } : {}),
          "x-eos-aviso": aviso.clave,
        },
        body: JSON.stringify(aviso.payload),
        signal: AbortSignal.timeout(8_000),
      });
      if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
      await deps.marcarEnviado(aviso.id);
      enviados++;
    } catch (error) {
      fallidos++;
      const mensaje = error instanceof Error ? error.message : String(error);
      const proximo = new Date(deps.ahora() + esperaTrasFallo(aviso.intentos));
      deps.log("n8n suscripciones: falló el envío, se reintenta", { clave: aviso.clave, intentos: aviso.intentos, error: mensaje });
      try {
        await deps.marcarFallido(aviso.id, mensaje, proximo);
      } catch {
        // Si ni esto se pudo guardar, el plazo de `eos_tomar_avisos_n8n_v268` lo devuelve solo.
      }
    }
  }

  return { sinConfigurar: false, enviados, fallidos };
}
