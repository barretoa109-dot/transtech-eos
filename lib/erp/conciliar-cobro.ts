import type { LecturaComprobante } from "../pagos/comprobante-ia.ts";
import { estaPendiente, saldoDe, type DocumentoCartera } from "./cartera.ts";

/**
 * De qué venta es el comprobante que mandó un cliente.
 *
 * Propone; nunca registra. Un cobro mal imputado deja a un cliente debiendo lo
 * que ya pagó y a otro sin deuda, así que la última palabra es de la persona.
 * Puro, sin I/O.
 */

export type Candidata = {
  venta_id: string;
  cliente: string | null;
  fecha: string;
  vence_el: string | null;
  saldo: number;
  /** Lo que se cobraría de esta venta con este comprobante. */
  monto: number;
  /** Cubre el saldo exacto. */
  exacta: boolean;
  /** El nombre de quien pagó coincide con el del cliente. */
  mismo_nombre: boolean;
};

export type Propuesta = {
  candidatas: Candidata[];
  /**
   * La que se puede traer elegida: única con el saldo exacto, o única con ese
   * nombre. Con dos parecidas no se elige ninguna.
   */
  sugerida: string | null;
  /** La plata alcanza para más de una venta del mismo cliente: de la más vieja a la más nueva. */
  reparto: { venta_id: string; monto: number }[] | null;
  advertencias: string[];
};

const MAX_CANDIDATAS = 10;

function palabras(nombre: string | null | undefined): Set<string> {
  return new Set(
    (nombre ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((p) => p.length > 2),
  );
}

/** Dos palabras en común, o la única que tiene el más corto ("Ferretería López" y "LOPEZ FERRETERIA SA"). */
export function mismoNombre(a: string | null | undefined, b: string | null | undefined): boolean {
  const [x, y] = [palabras(a), palabras(b)];
  if (x.size === 0 || y.size === 0) return false;
  const comunes = [...x].filter((p) => y.has(p)).length;
  return comunes >= 2 || (comunes === 1 && Math.min(x.size, y.size) === 1);
}

export function conciliarComprobante(lectura: LecturaComprobante, documentos: DocumentoCartera[], hoy: string): Propuesta {
  const advertencias: string[] = [];
  const vacia = { candidatas: [], sugerida: null, reparto: null, advertencias };

  if (lectura.estado_operacion === "rechazada") {
    advertencias.push("El comprobante dice que la operación fue rechazada.");
    return vacia;
  }
  if (lectura.estado_operacion === "pendiente") advertencias.push("La operación figura pendiente: fijate que haya entrado antes de registrarla.");
  if (lectura.senales_de_edicion.length > 0) advertencias.push("La imagen parece editada. Confirmá en tu banco antes de registrarla.");
  if (!lectura.numero_operacion) advertencias.push("No se ve el número de operación: no podemos saber si ya lo cargaste.");
  if (lectura.fecha && lectura.fecha > hoy) advertencias.push("La fecha del comprobante es futura.");
  if (lectura.monto === null) {
    advertencias.push("No se ve el monto.");
    return vacia;
  }

  const monto = lectura.monto;
  const moneda = (lectura.moneda ?? "PYG").toUpperCase();
  const pendientes = documentos.filter((d) => d.moneda === moneda && estaPendiente(d));

  const candidatas = pendientes
    .map((d): Candidata => {
      const saldo = saldoDe(d);
      return {
        venta_id: d.id,
        cliente: d.contacto_nombre,
        fecha: d.fecha,
        vence_el: d.vence_el,
        saldo,
        monto: Math.min(monto, saldo),
        exacta: saldo === monto,
        mismo_nombre: mismoNombre(lectura.titular_origen, d.contacto_nombre),
      };
    })
    // Ni el monto ni el nombre dicen nada de las demás.
    .filter((c) => c.exacta || c.mismo_nombre)
    .sort(
      (a, b) =>
        Number(b.exacta) + Number(b.mismo_nombre) - Number(a.exacta) - Number(a.mismo_nombre) ||
        Number(b.exacta) - Number(a.exacta) ||
        a.fecha.localeCompare(b.fecha),
    );

  const unica = (lista: Candidata[]) => (lista.length === 1 ? lista[0].venta_id : null);
  const exactas = candidatas.filter((c) => c.exacta);
  const conNombre = candidatas.filter((c) => c.mismo_nombre);
  const lasDos = exactas.filter((c) => c.mismo_nombre);
  // Una que coincide solo en el monto, con otra del mismo nombre dando vueltas, es una duda.
  const sugerida = lasDos.length > 0 ? unica(lasDos) : exactas.length > 0 && conNombre.length > 0 ? null : unica(exactas) ?? (exactas.length ? null : unica(conNombre));

  return {
    candidatas: candidatas.slice(0, MAX_CANDIDATAS),
    sugerida,
    reparto: exactas.length === 0 ? repartir(monto, conNombre) : null,
    advertencias,
  };
}

function repartir(monto: number, ventas: Candidata[]): Propuesta["reparto"] {
  // Dos clientes con nombre parecido no se reparten un pago.
  if (ventas.length < 2 || new Set(ventas.map((v) => v.cliente)).size > 1) return null;
  const orden = [...ventas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (monto <= orden[0].saldo) return null;

  const reparto: { venta_id: string; monto: number }[] = [];
  let resto = monto;
  for (const v of orden) {
    if (resto <= 0) break;
    const parte = Math.min(resto, v.saldo);
    reparto.push({ venta_id: v.venta_id, monto: parte });
    resto -= parte;
  }
  // Pagó más de lo que debe: algo no cierra, que lo mire la persona.
  return resto > 0 ? null : reparto;
}
