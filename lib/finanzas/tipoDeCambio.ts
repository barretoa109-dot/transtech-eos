/** Cómo se muestran las cotizaciones de `GET /api/cotizaciones`, en la app y en la web. */

import type { CotizacionesDelDia } from "./cotizacionBcp.ts";

export type TipoDeCambio = Extract<CotizacionesDelDia, { disponible: true }>;
export type CotizacionConNombre = TipoDeCambio["cotizaciones"][number] & { nombre: string };

/**
 * "dólar estadounidense": en singular, para "1 dólar estadounidense".
 * `nombreDeMonedaEn` dice "Dólares".
 */
export function nombreCompleto(moneda: string, idioma: string): string {
  try {
    return new Intl.DisplayNames(idioma, { type: "currency" }).of(moneda) ?? moneda;
  } catch {
    return moneda;
  }
}

/** Las principales, en el orden en que llegan, y el resto por nombre. */
export function separar(
  cotizaciones: TipoDeCambio["cotizaciones"],
  idioma: string,
): { principales: CotizacionConNombre[]; otras: CotizacionConNombre[] } {
  const todas = cotizaciones.map((c) => ({ ...c, nombre: nombreCompleto(c.moneda, idioma) }));
  return {
    principales: todas.filter((c) => c.principal),
    otras: todas.filter((c) => !c.principal).sort((a, b) => a.nombre.localeCompare(b.nombre, idioma)),
  };
}

const simple = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Por nombre o por código, sin importar tildes ni mayúsculas. */
export function buscarMoneda(lista: CotizacionConNombre[], texto: string): CotizacionConNombre[] {
  const buscado = simple(texto);
  return lista.filter((c) => simple(`${c.nombre} ${c.moneda}`).includes(buscado));
}
