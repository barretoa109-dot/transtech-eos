import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";

export type TarjetaConTasa = { id: string; emisor: string; nombre: string | null; moneda: string; tasa_anual: number | null };

/** Postgres y la API avisan distinto que una columna no existe. */
const SIN_COLUMNA = ["42703", "PGRST204"];

/**
 * La tasa de cada tarjeta, en una lectura aparte de `leerTarjetas`.
 *
 * Aparte a propósito: el código llega a producción antes que la migración v291,
 * y pedir la columna ahí dejaría sin tarjetas al Saldo Libre mientras tanto.
 * `null` si la columna todavía no existe. Tira si falla por otra cosa.
 */
export async function leerTasas(cliente: ClienteSinTipos, usuarioId: string): Promise<TarjetaConTasa[] | null> {
  const { data, error } = await cliente
    .from("eos_finanzas_tarjetas")
    .select("id,emisor,nombre,moneda,tasa_anual")
    .eq("ambito", "personal")
    .eq("usuario_id", usuarioId);

  if (error) {
    if (SIN_COLUMNA.includes(error.code)) return null;
    throw error;
  }

  return ((data ?? []) as Record<string, unknown>[]).map((t) => ({
    id: String(t.id),
    emisor: String(t.emisor ?? ""),
    nombre: (t.nombre as string | null) ?? null,
    moneda: String(t.moneda ?? "PYG"),
    tasa_anual: t.tasa_anual === null ? null : Number(t.tasa_anual),
  }));
}

/**
 * La tasa que queda guardada al reemplazar las tarjetas.
 *
 * Si quien guarda no manda el dato (una pantalla que todavía no lo conoce), se
 * conserva la que había: guardar un cambio de saldo no puede borrar la tasa.
 */
export function tasaAGuardar(cruda: Record<string, unknown>, previas: TarjetaConTasa[]): number | null {
  if (!Object.hasOwn(cruda, "tasa_anual")) {
    const limpio = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
    const moneda = cruda.moneda === "USD" ? "USD" : "PYG";
    const misma = previas.filter(
      (p) => limpio(p.emisor) === limpio(cruda.emisor) && limpio(p.nombre) === limpio(cruda.nombre) && p.moneda === moneda,
    );
    // Dos tarjetas con el mismo nombre: no se sabe de cuál es cada tasa, salvo que sea la misma.
    return new Set(misma.map((p) => p.tasa_anual)).size === 1 ? misma[0].tasa_anual : null;
  }

  // Solo un número de verdad: "45,5" y "45.5" los lee la pantalla.
  const t = cruda.tasa_anual;
  return typeof t === "number" && Number.isFinite(t) && t >= 0 && t <= 500 ? Math.round(t * 100) / 100 : null;
}
