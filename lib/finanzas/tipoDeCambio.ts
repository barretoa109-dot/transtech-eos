/**
 * El tipo de cambio oficial: la cotización referencial que publica el Banco
 * Central del Paraguay los días hábiles, en guaraníes por unidad de cada moneda.
 *
 * Es para mirar y para que la persona haga su cuenta. Ningún saldo se convierte
 * con esto (ver `monedas.ts`).
 */

export const PAGINA_DEL_BCP = "https://www.bcp.gov.py/webapps/web/cotizacion/monedas";

/** Las que van primero y destacadas, en este orden (decisión del dueño, 26/12/2026). */
const PRINCIPALES = ["USD", "BRL", "ARS", "EUR"];

export type CotizacionOficial = {
  /** El código de tres letras: "USD". */
  moneda: string;
  /** Guaraníes por una unidad, con los decimales que publica el Banco Central. */
  valor: number;
  /** El de la publicación anterior, para decir cuánto cambió. */
  anterior: number | null;
};

export type TipoDeCambio = {
  /** El día de la publicación, "AAAA-MM-DD". No es cuándo la leyó EOS. */
  fecha: string;
  fecha_anterior: string | null;
  /**
   * - `del_dia`: es la de hoy.
   * - `pendiente`: hoy es hábil y todavía no salió.
   * - `sin_publicacion`: fin de semana o feriado, no hay nueva.
   * - `atrasado`: ya tendría que haber una más nueva y EOS no la pudo leer.
   */
  situacion: "del_dia" | "pendiente" | "sin_publicacion" | "atrasado";
  cotizaciones: CotizacionOficial[];
};

/** "dólar estadounidense", en el idioma de la persona. */
export function nombreCompleto(moneda: string, idioma: string): string {
  try {
    return new Intl.DisplayNames(idioma, { type: "currency" }).of(moneda) ?? moneda;
  } catch {
    return moneda;
  }
}

export type CotizacionConNombre = CotizacionOficial & { nombre: string };

/** Las principales en su orden y el resto por nombre. */
export function separar(
  cotizaciones: CotizacionOficial[],
  idioma: string,
): { principales: CotizacionConNombre[]; otras: CotizacionConNombre[] } {
  const todas = cotizaciones.map((c) => ({ ...c, nombre: nombreCompleto(c.moneda, idioma) }));
  return {
    principales: PRINCIPALES.flatMap((codigo) => todas.filter((c) => c.moneda === codigo)),
    otras: todas
      .filter((c) => !PRINCIPALES.includes(c.moneda))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, idioma)),
  };
}

const simple = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Por nombre o por código, sin importar tildes ni mayúsculas. */
export function buscarMoneda(lista: CotizacionConNombre[], texto: string): CotizacionConNombre[] {
  const buscado = simple(texto);
  return lista.filter((c) => simple(`${c.nombre} ${c.moneda}`).includes(buscado));
}
