import { esFechaISOValida, hoyEnParaguay, sumarDias } from "../fecha.ts";
import { REGION } from "../regional/formato.ts";
import type { Idioma } from "../regional/idiomas.ts";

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

/** "5 de enero", "January 5", "5 de janeiro". */
export function diaYMes(iso: string, idioma: Idioma = "es"): string {
  const dia = iso.slice(0, 10);
  if (!esFechaISOValida(dia)) return iso;
  // En español se dice como en Paraguay ("setiembre"), y no como lo escribe el navegador.
  if (idioma === "es") return `${Number(dia.slice(8, 10))} de ${MESES[Number(dia.slice(5, 7)) - 1]}`;
  return nombrar(dia, idioma, { day: "numeric", month: "long" });
}

/** "25/12", "Dec 25", "25/12": para una fila donde no entra el mes entero. */
export function diaMesCorto(iso: string, idioma: Idioma = "es"): string {
  const dia = iso.slice(0, 10);
  if (!esFechaISOValida(dia)) return iso;
  if (idioma === "es") return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  return nombrar(dia, idioma, idioma === "en" ? { day: "numeric", month: "short" } : { day: "2-digit", month: "2-digit" });
}

/** "31" si es de este mes; "5 de enero" si no: el número solo se entendería mal. En los otros idiomas, siempre con el mes. */
export function diaDelMes(iso: string, hoy: string = hoyEnParaguay(), idioma: Idioma = "es"): string {
  return idioma === "es" && iso.slice(0, 7) === hoy.slice(0, 7) ? String(Number(iso.slice(8, 10))) : diaYMes(iso, idioma);
}

/** Para elegir la palabra en `mensajes/`: "Hoy", "Ayer" o la fecha. */
export function cercania(iso: string, hoy: string = hoyEnParaguay()): "hoy" | "ayer" | "otro" {
  const fecha = iso.slice(0, 10);
  if (fecha === hoy) return "hoy";
  return fecha === sumarDias(hoy, -1) ? "ayer" : "otro";
}

/** "mar" o "martes". */
export function diaDeSemana(iso: string, idioma: Idioma, largo: "short" | "long"): string {
  return nombrar(iso.slice(0, 10), idioma, { weekday: largo }).replace(/\.$/, "");
}

/** "jueves, 24 de diciembre", "Thursday, December 24". */
export function diaCompleto(iso: string, idioma: Idioma): string {
  return nombrar(iso.slice(0, 10), idioma, { weekday: "long", day: "numeric", month: "long" });
}

/** "24 dic", "Dec 24", "24 de dez". */
export function diaYMesCorto(iso: string, idioma: Idioma): string {
  return nombrar(iso.slice(0, 10), idioma, { day: "numeric", month: "short" }).replace(/\.$/, "");
}

/** "marzo de 2028", "March 2028", "março de 2028", a partir de "2028-03". */
export function mesYAnio(mes: string, idioma: Idioma = "es"): string {
  const dia = `${mes.slice(0, 7)}-01`;
  if (!esFechaISOValida(dia)) return mes;
  if (idioma === "es") return `${MESES[Number(dia.slice(5, 7)) - 1]} de ${dia.slice(0, 4)}`;
  return nombrar(dia, idioma, { month: "long", year: "numeric" });
}

/** "04/12/2026", "Dec 4, 2026": con el año, para lo que puede ser del año pasado o del que viene. */
export function diaConAnio(iso: string, idioma: Idioma): string {
  const dia = iso.slice(0, 10);
  if (!esFechaISOValida(dia)) return iso;
  return nombrar(dia, idioma, idioma === "en" ? { dateStyle: "medium" } : { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** El día en Paraguay de un momento exacto: un mensaje de las 22 es de ese día, no del siguiente. */
export function diaDelMomento(momento: string): string {
  const d = new Date(momento);
  if (momento.length <= 10 || Number.isNaN(d.getTime())) return momento;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(d);
}

function nombrar(dia: string, idioma: Idioma, opciones: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(REGION[idioma], { ...opciones, timeZone: "UTC" }).format(new Date(`${dia}T00:00:00Z`));
}
