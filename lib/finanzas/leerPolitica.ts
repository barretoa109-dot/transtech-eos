import { politicasDesdeCuentas } from "./capturarPulso.ts";
import { codigoMoneda } from "./monedas.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";

export type PoliticaPersonal = {
  moneda: string;
  saldo_inicial: number;
  saldo_inicial_fecha: string;
  reserva_minima: number;
  porcentaje_ahorro: number;
  /** No declaró sus datos base: se parte del saldo de sus cuentas, con reserva y ahorro en 0. */
  desde_cuentas: boolean;
};

/**
 * De dónde parte la plata personal: los datos base si los declaró, y si no, el
 * saldo de sus cuentas. Es la misma regla de `/api/finanzas/estado` y del score.
 *
 * Cada ruta la escribía por su lado y varias solo miraban los datos base: el
 * Inicio mostraba un saldo libre mientras el calendario y "¿Puedo comprarlo?"
 * contestaban "sin configurar" sobre la misma cuenta (24/12/2026).
 *
 * `null` si no hay ninguno de los dos, o si no se pudo leer: con una lectura
 * fallida no se puede afirmar que la reserva es 0.
 */
export async function leerPoliticaPersonal(
  supabase: ClienteSinTipos,
  usuarioId: string,
  hoy: string,
): Promise<PoliticaPersonal | null> {
  const { data, error } = await supabase
    .from("eos_finanzas_politica")
    .select("moneda,saldo_inicial,saldo_inicial_fecha,reserva_minima,porcentaje_ahorro")
    .eq("usuario_id", usuarioId)
    .maybeSingle();

  if (error) {
    console.error("Finanzas: no se pudieron leer los datos base:", error);
    return null;
  }
  if (data) return completar(data as Record<string, unknown>, false);

  const { data: cuentas, error: errorCuentas } = await supabase
    .from("eos_finanzas_cuentas")
    .select("usuario_id,moneda,saldo_declarado,saldo_declarado_el")
    .eq("usuario_id", usuarioId)
    .eq("ambito", "personal")
    .eq("activa", true);

  if (errorCuentas) {
    console.error("Finanzas: no se pudieron leer las cuentas personales:", errorCuentas);
    return null;
  }

  const [provisoria] = politicasDesdeCuentas((cuentas ?? []) as Record<string, unknown>[], hoy);
  return provisoria ? completar(provisoria, true) : null;
}

function completar(p: Record<string, unknown>, desdeCuentas: boolean): PoliticaPersonal {
  return {
    moneda: codigoMoneda(p.moneda, "PYG"),
    saldo_inicial: num(p.saldo_inicial),
    saldo_inicial_fecha: String(p.saldo_inicial_fecha),
    reserva_minima: num(p.reserva_minima),
    porcentaje_ahorro: num(p.porcentaje_ahorro),
    desde_cuentas: desdeCuentas,
  };
}

function num(valor: unknown): number {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
}
