import { hoyEnParaguay, sumarDias } from "../fecha.ts";

/**
 * Cómo se dice una fecha en el Inicio.
 *
 * Las fechas llegan como `2026-12-31`: se leen sin zona horaria, porque con
 * `new Date()` un 31 a la medianoche se vería como 30 en Paraguay.
 */

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "setiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

/** "31" si es de este mes; "5 de enero" si no: el número solo se entendería mal. */
export function diaDelMes(iso: string, hoy: string = hoyEnParaguay()): string {
  const dia = Number(iso.slice(8, 10));
  return iso.slice(0, 7) === hoy.slice(0, 7) ? String(dia) : `${dia} de ${MESES[Number(iso.slice(5, 7)) - 1]}`;
}

/** "Hoy", "Ayer" o "5 de enero". */
export function relativo(iso: string, hoy: string = hoyEnParaguay()): string {
  const fecha = iso.slice(0, 10);
  if (fecha === hoy) return "Hoy";
  if (fecha === sumarDias(hoy, -1)) return "Ayer";
  return `${Number(fecha.slice(8, 10))} de ${MESES[Number(fecha.slice(5, 7)) - 1]}`;
}
