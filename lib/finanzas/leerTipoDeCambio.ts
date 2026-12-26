import type { TipoDeCambio } from "./tipoDeCambio";

/**
 * La última publicación guardada, o `null` si no hay ninguna.
 *
 * Todavía no existe de dónde leerla: hasta que esté, la web no muestra la
 * franja. No se pone ningún número de ejemplo.
 */
export async function leerTipoDeCambio(): Promise<TipoDeCambio | null> {
  return null;
}
