import mensajes from "@/mensajes/es/loans.json";
import { crearTextos } from "../textos";

export const t = crearTextos(mensajes);

const porciento = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 2 });

export function escribirTasa(valor: number): string {
  return `${porciento.format(valor)} %`;
}

/** "24,5", "24.5" y "24,5 %" son lo mismo. */
export function leerTasa(texto: string): number | null {
  const limpio = texto.replace("%", "").trim().replace(",", ".");
  const valor = Number(limpio);
  return limpio !== "" && Number.isFinite(valor) && valor >= 0 && valor <= 1000 ? valor : null;
}

export function escribirMeses(n: number): string {
  return t("calculadora.meses", { n });
}

/** "24/1/27" a partir de "2027-01-24", sin pasar por la zona horaria. */
export function escribirFecha(iso: string): string {
  const [anio, mes, dia] = iso.split("-").map(Number);
  return `${dia}/${mes}/${String(anio).slice(2)}`;
}
