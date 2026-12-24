import { createHash } from "node:crypto";

import { etiquetar, type Etiqueta, type ReglaAmbito } from "./ambito.ts";
import { mismoMovimiento } from "./conciliarExtracto.ts";

/**
 * Captura directa: un extracto, un ticket, una factura o un comprobante SIPAP
 * se convierte en movimientos PROPUESTOS, sin pasar por el chat.
 *
 * El modelo transcribe (`leerCaptura.ts`); acá se decide, con código común, qué
 * sirve de lo transcripto y qué ya estaba anotado. Nada se guarda hasta que la
 * persona confirma. Puro, sin I/O.
 */

export type ClaseCaptura = "extracto" | "ticket" | "factura" | "comprobante";
export type Moneda = "PYG" | "USD";

export type MovimientoLeido = {
  tipo: "ingreso" | "gasto";
  monto: number;
  moneda: Moneda;
  /** Null si no se ve: la pantalla la pide. Nunca se completa con "hoy". */
  fecha: string | null;
  /** "HH:MM" si el papel la dice: sirve para las reglas por horario. */
  hora: string | null;
  descripcion: string;
  /** Una transferencia entre dos cuentas de la misma persona no es ingreso ni gasto. */
  entre_cuentas_propias: boolean;
};

export type Captura = {
  clase: ClaseCaptura;
  movimientos: MovimientoLeido[];
  /** Quedaron movimientos sin leer, o renglones que no se vieron con claridad. */
  incompleta: boolean;
};

export type Anotado = {
  id: string;
  tipo: "ingreso" | "gasto" | "compromiso";
  monto: number;
  moneda: Moneda;
  descripcion: string;
  fecha: string;
  ambito: "personal" | "negocio";
};

export type Propuesta = MovimientoLeido & {
  indice: number;
  /** El que ya estaba y parece ser este mismo. */
  repetido: Anotado | null;
  /** Lo que conviene traer tildado. La persona decide. */
  incluir: boolean;
  /** Personal o Negocio según las reglas de la persona; null si ninguna aplica y hay que preguntar. */
  etiqueta: Etiqueta | null;
};

export const MAX_MOVIMIENTOS = 200;
const MAXIMO_RAZONABLE = 999_999_999_999;
const CLASES: readonly ClaseCaptura[] = ["extracto", "ticket", "factura", "comprobante"];

function monedaDe(valor: unknown): Moneda | null {
  const m = typeof valor === "string" ? valor.trim().toUpperCase() : "";
  return m === "PYG" || m === "USD" ? m : null;
}

export function fechaValida(valor: unknown, hoy: string): string | null {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const f = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(f.getTime()) || f.toISOString().slice(0, 10) !== valor) return null;
  return valor <= hoy ? valor : null;
}

export function horaValida(valor: unknown): string | null {
  return typeof valor === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(valor) ? valor : null;
}

/**
 * Un movimiento bien formado, o `null`. Vale para lo que manda el modelo y para
 * lo que manda la pantalla al confirmar: ninguno de los dos es de confianza.
 */
export function leerMovimiento(crudo: unknown, hoy: string): MovimientoLeido | null {
  if (!crudo || typeof crudo !== "object") return null;
  const c = crudo as Record<string, unknown>;
  const moneda = monedaDe(c.moneda);
  // Solo un número de verdad: el texto "1.500" se puede leer de dos maneras, y equivocarse es errarle por mil.
  if (typeof c.monto !== "number" || !Number.isFinite(c.monto) || c.monto <= 0 || c.monto > MAXIMO_RAZONABLE) return null;
  if (!moneda || (c.tipo !== "ingreso" && c.tipo !== "gasto")) return null;

  const monto = moneda === "PYG" ? Math.round(c.monto) : Math.round(c.monto * 100) / 100;
  if (monto <= 0) return null;

  const descripcion = typeof c.descripcion === "string" ? c.descripcion.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  return {
    tipo: c.tipo,
    monto,
    moneda,
    fecha: fechaValida(c.fecha, hoy),
    hora: horaValida(c.hora),
    descripcion: descripcion || (c.tipo === "ingreso" ? "Ingreso" : "Gasto"),
    entre_cuentas_propias: c.entre_cuentas_propias === true,
  };
}

/** Lo que devolvió el modelo. `null` si no es uno de los papeles que sabemos leer. */
export function interpretarCaptura(texto: string, hoy: string): Captura | null {
  const inicio = texto.indexOf("{");
  const fin = texto.lastIndexOf("}");
  if (inicio < 0 || fin <= inicio) return null;

  let datos: Record<string, unknown>;
  try {
    datos = JSON.parse(texto.slice(inicio, fin + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }

  const clase = CLASES.find((c) => c === datos.clase);
  if (!clase) return null;

  const crudos = Array.isArray(datos.movimientos) ? datos.movimientos : [];
  const leidos = crudos.slice(0, MAX_MOVIMIENTOS).map((m) => leerMovimiento(m, hoy));
  const movimientos = leidos.filter((m): m is MovimientoLeido => m !== null);
  return {
    clase,
    movimientos,
    incompleta: datos.incompleto === true || crudos.length > MAX_MOVIMIENTOS || movimientos.length < leidos.length,
  };
}

/**
 * Marca lo que ya estaba anotado: mismo tipo, moneda y monto, a dos días o menos.
 *
 * Cada anotado sirve para una sola línea. Dos pasajes iguales el mismo día, con
 * uno solo anotado, son uno repetido y uno nuevo. Dos líneas iguales DENTRO del
 * papel no se marcan entre sí: el banco no repite, y si las repite es el Escudo
 * el que lo mira.
 */
export function marcarRepetidos<T extends Omit<MovimientoLeido, "entre_cuentas_propias" | "hora">>(
  movimientos: T[],
  anotados: Anotado[],
): (T & { repetido: Anotado | null })[] {
  const usados = new Set<string>();
  const dias = (a: string, b: string | null) => (b ? Math.abs(Date.parse(a) - Date.parse(b)) : 0);

  return movimientos.map((m) => {
    // Sin fecha no se sabe si es el mismo o uno de hace meses: se decide cuando la persona la pone.
    const repetido = m.fecha
      ? (anotados
          .filter((a) => !usados.has(a.id) && mismoMovimiento(m, a))
          .sort((a, b) => dias(a.fecha, m.fecha) - dias(b.fecha, m.fecha))[0] ?? null)
      : null;
    if (repetido) usados.add(repetido.id);
    return { ...m, repetido };
  });
}

export function proponer(captura: Captura, anotados: Anotado[], reglas: ReglaAmbito[] = []): Propuesta[] {
  return marcarRepetidos(captura.movimientos, anotados).map((m, indice) => ({
    ...m,
    indice,
    incluir: m.repetido === null && m.fecha !== null && !m.entre_cuentas_propias,
    etiqueta: etiquetar(m, reglas),
  }));
}

/** El rango de fechas en el que hay que buscar repetidos, con los dos días de margen. `null` si ninguno tiene fecha. */
export function rangoDe(movimientos: { fecha: string | null }[]): { desde: string; hasta: string } | null {
  const fechas = movimientos.flatMap((m) => (m.fecha ? [m.fecha] : [])).sort();
  if (fechas.length === 0) return null;
  const mover = (iso: string, d: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  return { desde: mover(fechas[0], -2), hasta: mover(fechas[fechas.length - 1], 2) };
}

/**
 * El id de la fila sale de la captura y del renglón, no del azar: si la persona
 * toca "Guardar" dos veces o se corta la red y reintenta, la segunda choca con
 * la clave primaria en vez de duplicar la plata.
 */
export function idDeMovimiento(usuarioId: string, capturaId: string, indice: number): string {
  const h = createHash("sha256").update(`${usuarioId}:${capturaId.toLowerCase()}:${indice}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Si la persona puede corregir o borrar un movimiento desde el diario.
 *
 * Lo que escribió ella (a mano o en el chat), y lo que confirmó de una captura:
 * de esas no queda un documento guardado contra el cual conciliar.
 */
export function corregibleAMano(origen: unknown, metadata: unknown): boolean {
  if (origen === "manual" || origen === "chat") return true;
  return origen === "documento" && typeof (metadata as { captura?: unknown } | null)?.captura === "string";
}
