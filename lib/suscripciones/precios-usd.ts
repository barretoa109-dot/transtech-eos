import type { CodigoPlan } from "../modulos/planes.ts";

/**
 * Los precios en dólares de los planes, para Polar (web) y la App Store.
 *
 * Los aprobó el dueño el 27/11/2026. Salen del precio en guaraníes de
 * `lib/modulos/planes.ts`, convertido a Gs. 6.401 por dólar (referencia del BCP
 * de ese día), redondeado a un precio terminado en ,99. El anual sigue siendo
 * diez meses, como en la web.
 *
 * ESTE ARCHIVO NO COBRA. Lo que se cobra es el precio que tiene cargado cada
 * producto en Polar o en App Store Connect. Esto existe para que
 * `scripts/polar-productos.mts` compruebe que lo cargado coincide con lo
 * aprobado antes de anotar el producto, y para que el test avise si alguien
 * cambia un precio en guaraníes sin mirar el de dólares.
 *
 * Revisar cada tres meses, o antes si la diferencia con la web pasa del 5 %.
 */

export const GUARANIES_POR_DOLAR = 6_401;
export const FECHA_COTIZACION = "2026-11-27";

/** En centavos de dólar, como los maneja Polar. */
export const PRECIOS_USD_CENTAVOS: Readonly<Record<CodigoPlan, { mensual: number; anual: number }>> = {
  finanzas_personales: { mensual: 799, anual: 7_999 },
  inicial: { mensual: 1_099, anual: 10_999 },
  emprendedor: { mensual: 1_599, anual: 15_999 },
  full: { mensual: 1_999, anual: 19_999 },
};

export function precioUsdCentavos(plan: string, periodicidad: "mensual" | "anual"): number | null {
  const precios = (PRECIOS_USD_CENTAVOS as Record<string, { mensual: number; anual: number }>)[plan];
  return precios ? precios[periodicidad] : null;
}

/** "USD 7,99" */
export function formatoUsd(centavos: number): string {
  return `USD ${(centavos / 100).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
