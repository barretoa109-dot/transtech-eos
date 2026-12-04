import { formatearMonto } from "./formato.ts";
import type { FilaAja, TarjetaAja } from "../erp/primer-aja.ts";

/**
 * El primer "ajá" de Personal: qué tarjeta mostrarle a quien acaba de contar
 * su primer gasto o ingreso (04/12/2026).
 *
 * Es la hermana de `lib/erp/primer-aja.ts`: la respuesta del chat ya dice
 * cuánto y dónde quedó, pero no muestra lo que esa frase hizo con su mes.
 *
 * REGLAS (cada una evita un número falso):
 *  - SOLO GUARANÍES Y SOLO INGRESO/GASTO. Si el mes tiene otra moneda o un
 *    tipo que no es claro (compromiso, devolución), no se muestra nada: sumar
 *    monedas o adivinar un signo daría un número equivocado.
 *  - LOS ANULADOS NO CUENTAN. `ANULAR_MOVIMIENTO` deja el monto en 0.
 *  - "DIFERENCIA DEL MES", NO "TE QUEDA". Entró menos salió no es el saldo de
 *    ninguna cuenta; llamarlo "te queda" prometería plata que quizá no está.
 *  - SIN INGRESOS NO HAY DIFERENCIA. Solo se muestra lo que salió, y se invita
 *    a contar lo que cobra para poder decir cuánto sobra.
 *  - SOLO AL COMIENZO. Con más de 5 movimientos en el mes ya no es un primer
 *    "ajá": es el uso normal, y la tarjeta sería ruido.
 */

export type MovimientoAjaPersonal = { tipo: string; monto: number; moneda: string | null };

const MAXIMO_PARA_SER_PRIMERO = 5;

export function decidirAjaPersonal(movimientos: MovimientoAjaPersonal[]): TarjetaAja | null {
  const vivos = movimientos.filter((m) => Number(m.monto) > 0);
  if (vivos.length === 0 || vivos.length > MAXIMO_PARA_SER_PRIMERO) return null;

  for (const m of vivos) {
    if ((m.moneda || "PYG").toUpperCase() !== "PYG") return null;
    if (m.tipo !== "ingreso" && m.tipo !== "gasto") return null;
  }

  const entro = vivos.filter((m) => m.tipo === "ingreso").reduce((t, m) => t + Number(m.monto), 0);
  const salio = vivos.filter((m) => m.tipo === "gasto").reduce((t, m) => t + Number(m.monto), 0);

  const filas: FilaAja[] = [];
  if (entro > 0) filas.push({ etiqueta: "Entró este mes", valor: formatearMonto(entro, "PYG") });
  if (salio > 0) filas.push({ etiqueta: "Salió este mes", valor: formatearMonto(salio, "PYG") });

  if (entro > 0 && salio > 0) {
    const dif = entro - salio;
    filas.push(
      dif >= 0
        ? { etiqueta: "Diferencia del mes", valor: formatearMonto(dif, "PYG") }
        : { etiqueta: "Salió más de lo que entró", valor: formatearMonto(-dif, "PYG"), tono: "alerta" },
    );
  }

  return {
    tipo: "venta",
    titulo: "Tu mes empezó a tomar forma",
    filas,
    cierre:
      entro > 0
        ? "Cada gasto o ingreso que me cuentes actualiza esto solo."
        : "Contame también lo que cobrás y te digo cuánto te sobra de verdad.",
  };
}
