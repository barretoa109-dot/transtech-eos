import { sumarDias } from "../fecha.ts";
import { formatearMonto } from "./formato.ts";
import { normalizarDescripcion, type MovimientoBase } from "./recurrencia.ts";
import type { SaldoLibre } from "./saldoLibre.ts";

/**
 * Si, gastando como viene gastando, la plata llega hasta el próximo ingreso.
 *
 * `riesgo.ts` avisa de un faltante con fecha: el 28 vence algo y no alcanza.
 * Esto mira lo otro, el goteo: los pagos están cubiertos, pero al ritmo de los
 * últimos días el Saldo Libre se termina antes. Puro, sin I/O.
 */

const VENTANA_DIAS = 14;
/** Con menos historia, un par de compras hacen el promedio. */
const MINIMO_DIAS = 7;
const MINIMO_GASTOS = 5;
/** Quedarse corto por un día es redondeo, no un problema. */
const TOLERANCIA_DIAS = 1;

export type Ritmo = {
  estado: "sin_datos" | "alcanza" | "no_alcanza";
  /** Lo que se le va por día en gastos del día a día. `null` sin datos. */
  por_dia: number | null;
  /** Lo que puede gastar por día para llegar. */
  puede_por_dia: number | null;
  /** El primer día sin Saldo Libre a este ritmo. `null` si llega o no hay datos. */
  se_acaba_el: string | null;
  /** Hasta dónde tiene que llegar. */
  hasta: string;
  hasta_un_ingreso: boolean;
  /** Una compra grande que se dejó afuera para no proyectarla todos los días. */
  apartado: number | null;
};

/**
 * ¿Este gasto es el pago de algo que ya estaba previsto? Lo usan el ritmo y el
 * presupuesto: el alquiler no es gasto del día a día en ninguno de los dos.
 */
export function reconocerObligaciones(datos: {
  previstos: string[];
  acreedores: string[];
}): (gasto: { descripcion: string | null }) => boolean {
  const previstos = new Set(datos.previstos.map(normalizarDescripcion).filter(Boolean));
  const acreedores = datos.acreedores.map(normalizarDescripcion).filter((a) => a.length >= 3);

  return (gasto) => {
    const nombre = normalizarDescripcion(gasto.descripcion);
    return previstos.has(nombre) || acreedores.some((a) => ` ${nombre} `.includes(` ${a} `));
  };
}

export function medirRitmo(datos: {
  hoy: string;
  movimientos: MovimientoBase[];
  /**
   * Los pagos que el Saldo Libre ya descuenta. Contarlos también en el ritmo
   * sería restarlos dos veces. Fijos y series por su nombre exacto; de un
   * acreedor o una tarjeta alcanza con que el gasto lo nombre ("pagué la
   * cuota de Ueno").
   */
  previstos: string[];
  acreedores: string[];
  saldoLibre: SaldoLibre;
}): Ritmo {
  const { hoy, movimientos, saldoLibre } = datos;
  const base = {
    puede_por_dia: saldoLibre.por_dia,
    se_acaba_el: null,
    hasta: saldoLibre.hasta,
    hasta_un_ingreso: saldoLibre.hasta_un_ingreso,
    apartado: null,
  };

  const yaDescontado = reconocerObligaciones(datos);
  const gastos = movimientos.filter((m) => m.tipo === "gasto");

  // Hoy no entra: el día recién empieza y bajaría el promedio.
  const primero = gastos.reduce((antes, g) => (g.fecha < antes ? g.fecha : antes), hoy);
  const dias = Math.min(VENTANA_DIAS, Math.round((Date.parse(hoy) - Date.parse(primero)) / 86_400_000));
  const desde = sumarDias(hoy, -dias);
  const delDia = gastos.filter((g) => g.fecha >= desde && g.fecha < hoy && !yaDescontado(g));

  // Las devoluciones van en negativo y restan solas (v141).
  let total = delDia.reduce((t, g) => t + g.monto, 0);
  if (dias < MINIMO_DIAS || delDia.length < MINIMO_GASTOS || total <= 0) {
    return { ...base, estado: "sin_datos", por_dia: null };
  }

  const mayor = Math.max(...delDia.map((g) => g.monto));
  const apartado = mayor > total / 2 ? mayor : null;
  if (apartado) total -= apartado;
  if (total <= 0) return { ...base, estado: "sin_datos", por_dia: null };

  const porDia = total / dias;
  const alcanzaPara = Math.floor(Math.max(0, saldoLibre.monto) / porDia);
  const noAlcanza = alcanzaPara < saldoLibre.dias - TOLERANCIA_DIAS;

  return {
    ...base,
    estado: noAlcanza ? "no_alcanza" : "alcanza",
    por_dia: Math.round(porDia * 100) / 100,
    se_acaba_el: noAlcanza ? sumarDias(hoy, alcanzaPara) : null,
    apartado,
  };
}

const diaYMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** El aviso, o `null` si no hay nada que decir. */
export function redactarRitmo(ritmo: Ritmo, moneda: string): string | null {
  if (ritmo.estado !== "no_alcanza" || !ritmo.se_acaba_el) return null;

  const meta = ritmo.hasta_un_ingreso ? `tu próximo ingreso es el ${diaYMes(ritmo.hasta)}` : "no veo cuándo te vuelve a entrar plata";
  if (!ritmo.puede_por_dia) {
    return `Ya no te queda Saldo Libre y ${meta}. Lo que hay está para tus pagos, tu reserva y tu ahorro.`;
  }
  return (
    `A este ritmo, tu Saldo Libre se termina el ${diaYMes(ritmo.se_acaba_el)} y ${meta}. ` +
    `Con hasta ${formatearMonto(Math.floor(ritmo.puede_por_dia), moneda)} por día, ${ritmo.hasta_un_ingreso ? "llegás" : `te dura hasta el ${diaYMes(ritmo.hasta)}`}.`
  );
}
