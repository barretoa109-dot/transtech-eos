/**
 * El Saldo Libre Real del negocio: la caja menos lo que ya tiene que pagar.
 *
 *     libre = caja de hoy − compras a pagar − gastos fijos − cuotas − tarjetas
 *
 * ============================================================
 * QUÉ SE RESTA Y QUÉ NO
 * ============================================================
 *
 * Se mira a treinta días. Un negocio no tiene un "próximo sueldo" que cierre el
 * tramo, como la persona, así que el corte es un mes.
 *
 *   · Una compra VENCIDA sin pagar se resta: esa plata ya se debe.
 *   · Una compra pendiente SIN vencimiento no se resta, porque no se sabe
 *     cuándo se paga. Se informa en `sin_fecha`, para que nadie lea el número
 *     como si no existiera.
 *   · Lo que falta COBRAR no se suma: no se gasta plata que todavía no entró.
 *
 * ============================================================
 * SIN CAJA NO HAY NÚMERO
 * ============================================================
 *
 * Si no cargaron el saldo de ninguna caja, `monto` es null y no cero. Los pagos
 * se devuelven igual: eso sí se sabe.
 *
 * Cada moneda va por separado, sin convertir. Todo acá es puro.
 */

import { sumarDias } from "../fecha.ts";
import { estaPendiente, saldoDe, type DocumentoCartera } from "../erp/cartera.ts";
import { cuotasPendientes, esDeUnPago, estaViva, sinDuplicar, type Deuda } from "../finanzas/deudas.ts";
import { periodoAnterior, periodoDe, proximoVencimientoSinPagar, vencimientoEn } from "../finanzas/estado-fijo.ts";
import type { MovimientoProyectado } from "../finanzas/recurrencia.ts";
import type { SaldoMoneda } from "./caja.ts";

export const DIAS_DEL_TRAMO = 30;

export type FijoNegocio = {
  descripcion: string;
  monto: number;
  moneda: string;
  dia_del_mes: number;
  pagado_hasta: string | null;
};

export type PagoNegocio = {
  fecha: string;
  descripcion: string;
  monto: number;
  origen: "compra" | "fijo" | "cuota";
  vencido: boolean;
};

export type SaldoLibreNegocio = {
  moneda: string;
  /** `caja` menos `pagos.total`. Null cuando no se conoce la caja. */
  monto: number | null;
  caja: number | null;
  /** De 0 a 1: baja con los días que tiene el saldo cargado. Null sin caja. */
  confianza: number | null;
  /** Primer día que queda afuera. */
  hasta: string;
  dias: number;
  pagos: { total: number; cantidad: number; vencido: number };
  proximo_pago: PagoNegocio | null;
  /** Cada pago que se resta, del más viejo al más nuevo. Suma `pagos.total`. */
  detalle: PagoNegocio[];
  /** Compras pendientes que no se restaron por no tener vencimiento. */
  sin_fecha: { total: number; cantidad: number };
  /** Lo que hace falta para que el número sea completo, listo para mostrar. */
  faltantes: string[];
};

export function saldoLibreDelNegocio(datos: {
  hoy: string;
  caja: SaldoMoneda[];
  compras: DocumentoCartera[];
  /** Solo los gastos: un ingreso fijo todavía no entró. */
  fijos: FijoNegocio[];
  deudas: Deuda[];
  /** Lo que hay que pagar de las tarjetas del negocio, de `leerTarjetas`. */
  tarjetas?: MovimientoProyectado[];
}): SaldoLibreNegocio[] {
  const { hoy, caja, fijos } = datos;
  const hasta = sumarDias(hoy, DIAS_DEL_TRAMO);
  const pendientes = datos.compras.filter(estaPendiente);
  const deudas = datos.deudas.filter((d) => d.estado !== "saldada");
  const tarjetas = (datos.tarjetas ?? []).filter((t) => t.fecha >= hoy && t.fecha < hasta);

  const monedas = new Set([...caja, ...pendientes, ...fijos, ...deudas, ...tarjetas].map((x) => x.moneda ?? "PYG"));

  return [...monedas].sort().map((moneda) => {
    const compras = pendientes.filter((c) => c.moneda === moneda);
    const deLaMoneda = deudas.filter((d) => d.moneda === moneda);

    const gastosFijos = fijos
      .filter((f) => f.moneda === moneda && f.monto > 0)
      .flatMap((f) => vencimientosDelFijo(f, hoy, hasta));

    // La cuota de un préstamo a veces está cargada también como gasto fijo.
    const deDeudas = sinDuplicar(
      cuotasPendientes(deLaMoneda, { desde: hoy, hasta: sumarDias(hasta, -1) }),
      gastosFijos,
    );
    const cuotas = [
      ...deDeudas,
      ...sinDuplicar(tarjetas.filter((t) => (t.moneda ?? "PYG") === moneda), [...gastosFijos, ...deDeudas]),
    ];

    const detalle: PagoNegocio[] = [
      ...compras
        .filter((c): c is DocumentoCartera & { vence_el: string } => c.vence_el !== null && c.vence_el < hasta)
        .map((c) => ({
          fecha: c.vence_el,
          descripcion: c.contacto_nombre ? `Compra a ${c.contacto_nombre}` : "Compra a pagar",
          monto: saldoDe(c),
          origen: "compra" as const,
          vencido: c.vence_el < hoy,
        })),
      ...gastosFijos.map((m) => comoPago(m, "fijo")),
      ...cuotas.map((m) => comoPago(m, "cuota")),
    ].sort((a, b) => a.fecha.localeCompare(b.fecha));

    const total = sumar(detalle);

    // `cajas: 0` es una moneda con cajas pero sin saldo cargado: no se sabe.
    const filaCaja = caja.find((c) => c.moneda === moneda && c.cajas > 0);
    const saldoCaja = filaCaja ? redondear(filaCaja.saldo) : null;

    const sinFecha = compras.filter((c) => c.vence_el === null);
    const cuotasSinDatos = deLaMoneda.filter(
      (d) => !estaViva(d) && !esDeUnPago(d) && (d.cuota_monto === null || d.cuota_dia === null),
    ).length;

    const faltantes: string[] = [];
    if (!filaCaja) faltantes.push("Falta cargar cuánta plata hay en la caja.");
    if (sinFecha.length > 0) {
      faltantes.push(
        sinFecha.length === 1
          ? "Hay 1 compra sin pagar que no tiene vencimiento y no se restó."
          : `Hay ${sinFecha.length} compras sin pagar que no tienen vencimiento y no se restaron.`,
      );
    }
    if (cuotasSinDatos > 0) {
      faltantes.push(
        cuotasSinDatos === 1
          ? "Hay 1 deuda sin cuota o sin día de pago y no se restó."
          : `Hay ${cuotasSinDatos} deudas sin cuota o sin día de pago y no se restaron.`,
      );
    }
    if (filaCaja) faltantes.push(...filaCaja.avisos);

    return {
      moneda,
      monto: saldoCaja === null ? null : redondear(saldoCaja - total),
      caja: saldoCaja,
      confianza: filaCaja ? filaCaja.confianza : null,
      hasta,
      dias: DIAS_DEL_TRAMO,
      pagos: {
        total,
        cantidad: detalle.length,
        vencido: sumar(detalle.filter((p) => p.vencido)),
      },
      proximo_pago: detalle.find((p) => !p.vencido) ?? null,
      detalle,
      sin_fecha: {
        total: redondear(sinFecha.reduce((t, c) => t + saldoDe(c), 0)),
        cantidad: sinFecha.length,
      },
      faltantes,
    };
  });
}

/** En treinta días un fijo puede caer dos veces: el 1 de febrero y el 1 de marzo. */
function vencimientosDelFijo(fijo: FijoNegocio, hoy: string, hasta: string): MovimientoProyectado[] {
  const salida: MovimientoProyectado[] = [];
  let fecha = proximoVencimientoSinPagar({ dia_del_mes: fijo.dia_del_mes, pagado_hasta: fijo.pagado_hasta, hoy });

  while (fecha < hasta) {
    salida.push({
      tipo: "gasto",
      descripcion: fijo.descripcion.trim() || "Gasto fijo",
      monto: fijo.monto,
      fecha,
      periodicidad: "mensual",
      confianza: 1,
    });
    fecha = vencimientoEn(periodoAnterior(periodoDe(fecha), -1), fijo.dia_del_mes);
  }

  return salida;
}

function comoPago(m: MovimientoProyectado, origen: "fijo" | "cuota"): PagoNegocio {
  return { fecha: m.fecha, descripcion: m.descripcion, monto: m.monto, origen, vencido: false };
}

function sumar(pagos: PagoNegocio[]): number {
  return redondear(pagos.reduce((t, p) => t + p.monto, 0));
}

function redondear(valor: number): number {
  return Math.round(valor * 100) / 100;
}
