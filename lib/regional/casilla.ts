import { decimalesDe } from "../finanzas/monedas.ts";
import type { Formato } from "./formato.ts";

/** Lo que entrega una casilla con algo que no es un monto. `Number()` da NaN. */
export const ILEGIBLE = "NaN";

export const AVISO_ILEGIBLE = "No entendí uno de los montos. Escribilo con números, por ejemplo 1.500.000.";

/**
 * Lo escrito en una casilla de plata, como número en texto: "" si está vacía,
 * `ILEGIBLE` si no se entiende.
 *
 * Además de lo que acepta `leerDinero`, toma "12.50" y "12,50" en una moneda con
 * centavos: con una o dos cifras detrás, ningún formato lo lee como miles.
 */
export function valorDeCasilla(formato: Formato, texto: string, moneda: string): string {
  if (texto.trim() === "") return "";

  const valor = formato.leerDinero(texto, moneda);
  if (valor !== null) return String(valor);

  const suelto = texto.trim();
  return decimalesDe(moneda) > 0 && /^\d+[.,]\d{1,2}$/.test(suelto)
    ? String(Number(suelto.replace(",", ".")))
    : ILEGIBLE;
}

export function hayIlegible(...valores: string[]): boolean {
  return valores.includes(ILEGIBLE);
}
