import { buscarImportes } from "./extraerDeCorreo.ts";
import { interpretar } from "./gastoRapido.ts";

/**
 * Qué movimientos ya guardados se leyeron mal.
 *
 * Los que se anotaron en una línea conservan lo que la persona escribió, y los
 * de un aviso del banco, el importe tal como venía. Se vuelven a leer con el
 * lector corregido y se comparan. No corrige nada: arma la lista para que
 * decida una persona. Puro, sin I/O.
 */

export type Guardado = {
  id: string;
  usuario_id: string;
  origen: string;
  tipo: string;
  monto: number;
  moneda: string | null;
  fecha: string;
  descripcion: string | null;
  texto: string | null;
  evidencia: string | null;
  /** La confianza con que se guardó. */
  confianza?: number | null;
  /** Lo que se guardó el primer día, según la bitácora. */
  original: { tipo?: string; monto?: number; moneda?: string } | null;
};

export type Diferencia = {
  movimiento: Guardado;
  /** `null` si hoy no se guardaría: hay que preguntarle a la persona. */
  deberia: { tipo: string; monto: number; moneda: string } | null;
  /**
   * `monto`: el importe o la moneda están mal. `tipo`: solo cambia si entró o
   * salió, y eso pudo elegirlo la persona con el botón. `dudoso`: el texto no
   * alcanza para saberlo.
   */
  motivo: "monto" | "tipo" | "dudoso";
};

export function compararLectura(m: Guardado): Diferencia | null {
  // Ya lo corrigió alguien a mano: lo que diga la persona vale más.
  const tocado =
    m.original !== null &&
    (Number(m.original.monto) !== m.monto ||
      m.original.tipo !== m.tipo ||
      (m.original.moneda ?? "PYG") !== (m.moneda ?? "PYG"));
  if (tocado) return null;

  const leido = m.texto
    ? interpretar(m.texto, m.fecha)
    : m.evidencia
      ? (buscarImportes(m.evidencia)[0] ?? null)
      : undefined;
  if (leido === undefined) return null;
  if (leido === null) return { movimiento: m, deberia: null, motivo: "dudoso" };

  const tipo = "tipo" in leido ? leido.tipo : m.tipo;
  const deberia = { tipo, monto: leido.monto, moneda: leido.moneda };

  if (leido.monto !== m.monto || leido.moneda !== (m.moneda ?? "PYG")) return { movimiento: m, deberia, motivo: "monto" };
  // Sin un verbo claro el gasto es una suposición, y no contradice al ingreso que
  // la persona eligió con el botón. Pero si se guardó con confianza alta, el
  // lector de antes creyó ver un verbo que no estaba ("almuerzo en el c-entro").
  const seguro = "confianza" in leido && leido.confianza >= 0.8;
  const creyoVerUnVerbo = Number(m.confianza ?? 0) >= 0.8;
  if (tipo !== m.tipo && (seguro || tipo === "ingreso" || creyoVerUnVerbo)) return { movimiento: m, deberia, motivo: "tipo" };
  return null;
}
