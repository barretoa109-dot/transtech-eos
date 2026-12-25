import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import {
  calcularPrestamo,
  validarEntradaPrestamo,
  type CodigoErrorPrestamo,
  type EntradaPrestamo,
  type ResultadoPrestamo,
  type TopeTasa,
} from "./prestamos.ts";

/** Entre la tabla `eos_prestamo_ofertas_v287` y lo que ve la pantalla. */

export type OfertaPrestamo = {
  id: string;
  ambito: "personal" | "negocio";
  entidad: string;
  entrada: EntradaPrestamo;
  /** Recalculado al leer. La tabla de cuotas la arma la pantalla con el mismo motor. */
  resultado: Omit<ResultadoPrestamo, "cuotas">;
  version: number;
  actualizado_en: string;
};

export const COLUMNAS_OFERTA =
  "id,ambito,entidad,moneda,capital,tasa_valor,tasa_tipo,plazo_meses,sistema,cargos," +
  "iva_interes_pct,primera_cuota,version,actualizado_en";

type Fila = Record<string, unknown>;

export function validarOferta(
  body: Record<string, unknown>,
): { fila: Fila } | { codigo: CodigoErrorPrestamo | "entidad_invalida"; error: string } {
  const entidad = typeof body.entidad === "string" ? body.entidad.trim() : "";
  if (entidad.length < 1 || entidad.length > 120) {
    return { codigo: "entidad_invalida", error: "Falta el nombre de quién te hace la oferta." };
  }

  const entrada = validarEntradaPrestamo((body.entrada ?? {}) as Record<string, unknown>);
  if ("codigo" in entrada) return entrada;

  const { tasa, ...resto } = entrada.valor;
  return { fila: { ...resto, entidad, tasa_valor: tasa.valor, tasa_tipo: tasa.tipo } };
}

export function ofertaDesdeFila(f: Fila, topes: TopeTasa[], mesActual: string): OfertaPrestamo {
  const entrada: EntradaPrestamo = {
    moneda: String(f.moneda),
    capital: Number(f.capital),
    tasa: { valor: Number(f.tasa_valor), tipo: f.tasa_tipo as "TNA" | "TEA" },
    plazo_meses: Number(f.plazo_meses),
    sistema: f.sistema as EntradaPrestamo["sistema"],
    cargos: f.cargos as EntradaPrestamo["cargos"],
    iva_interes_pct: f.iva_interes_pct === null ? null : Number(f.iva_interes_pct),
    primera_cuota: String(f.primera_cuota),
  };
  const resultado: Omit<ResultadoPrestamo, "cuotas"> & { cuotas?: unknown } = calcularPrestamo(entrada, {
    topes,
    mes_actual: mesActual,
  });
  delete resultado.cuotas;

  return {
    id: String(f.id),
    ambito: f.ambito as OfertaPrestamo["ambito"],
    entidad: String(f.entidad),
    entrada,
    resultado,
    version: Number(f.version),
    actualizado_en: String(f.actualizado_en),
  };
}

/** Los topes del BCP cargados, del más nuevo al más viejo. */
export async function leerTopes(supabase: ClienteSinTipos): Promise<TopeTasa[]> {
  const { data, error } = await supabase
    .from("eos_tasas_tope_v287")
    .select("mes,moneda,plazo_desde,plazo_hasta,tope_anual,fuente")
    .order("mes", { ascending: false })
    .limit(60);
  if (error) throw error;

  return ((data ?? []) as Fila[]).map((t) => ({
    mes: String(t.mes).slice(0, 7),
    moneda: String(t.moneda),
    plazo_desde: Number(t.plazo_desde),
    plazo_hasta: Number(t.plazo_hasta),
    tope_anual: Number(t.tope_anual),
    fuente: String(t.fuente),
  }));
}
