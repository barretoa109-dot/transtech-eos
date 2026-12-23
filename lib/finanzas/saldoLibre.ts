import type { EgresoPanorama } from "./panorama.ts";
import type { MovimientoProyectado } from "./recurrencia.ts";

/**
 * El Saldo Libre Real con lo que hace falta para mostrarlo, ya resuelto.
 *
 * El monto NO se calcula acá: es el `disponible_real` del panel. Lo que se
 * junta es lo que cada pantalla venía derivando por su cuenta (cuánto por día,
 * qué viene), que es donde dos pantallas terminan mostrando cifras distintas.
 */
export type SaldoLibre = {
  monto: number;
  /** Primer día que ya no hay que cubrir con esta plata. */
  hasta: string;
  /** `true` si ese día entra plata; `false` si es el mes por defecto. */
  hasta_un_ingreso: boolean;
  dias: number;
  /** Nunca negativo. `null` si no quedan días que repartir. */
  por_dia: number | null;
  /** Todo lo que sale en el tramo: anotado, previsible y cuotas. */
  pagos: { total: number; cantidad: number };
  proximo_pago: { fecha: string; descripcion: string | null; monto: number } | null;
};

export function armarSaldoLibre(datos: {
  hoy: string;
  disponibleReal: number;
  tramo: { horizonte: string; egresos: EgresoPanorama[]; proximoIngreso: MovimientoProyectado | null };
}): SaldoLibre {
  const { hoy, disponibleReal, tramo } = datos;
  const dias = Math.round((Date.parse(tramo.horizonte) - Date.parse(hoy)) / 86_400_000);
  const proximo = tramo.egresos.reduce<EgresoPanorama | null>(
    (antes, e) => (antes === null || e.fecha < antes.fecha ? e : antes),
    null,
  );

  return {
    monto: redondear(disponibleReal),
    hasta: tramo.horizonte,
    hasta_un_ingreso: tramo.proximoIngreso !== null,
    dias: Math.max(0, dias),
    // Hacia abajo: por día nunca se promete más de lo que hay.
    por_dia: dias > 0 ? Math.floor((Math.max(0, disponibleReal) / dias) * 100) / 100 : null,
    pagos: {
      total: redondear(tramo.egresos.reduce((t, e) => t + e.monto, 0)),
      cantidad: tramo.egresos.length,
    },
    proximo_pago: proximo
      ? { fecha: proximo.fecha, descripcion: proximo.descripcion, monto: redondear(proximo.monto) }
      : null,
  };
}

function redondear(valor: number) {
  return Math.round(valor * 100) / 100;
}
