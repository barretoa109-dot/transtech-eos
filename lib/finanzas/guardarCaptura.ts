import { leerPorPaginas } from "../avisos-paginas.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import {
  idDeMovimiento,
  leerMovimiento,
  marcarRepetidos,
  MAX_MOVIMIENTOS,
  rangoDe,
  type Anotado,
  type MovimientoLeido,
} from "./captura.ts";
import { limpiarCategoria } from "./destinos.ts";

export type Ambito = "personal" | "negocio";

/** Lo ya anotado en esas fechas, en los dos ámbitos: el mismo gasto puede estar del otro lado. */
export async function leerAnotados(
  supabase: ClienteSinTipos,
  usuarioId: string,
  movimientos: { fecha: string | null }[],
): Promise<Anotado[]> {
  const rango = rangoDe(movimientos);
  if (!rango) return [];

  const filas: Record<string, unknown>[] = [];
  for (const ambito of ["personal", "negocio"] as const) {
    const pagina = await leerPorPaginas<Record<string, unknown>>((desde, fin) =>
      supabase
        .from("eos_movimientos_financieros")
        .select("id,tipo,monto,moneda,descripcion,fecha,ambito")
        .eq("usuario_id", usuarioId)
        .eq("ambito", ambito)
        .gte("fecha", rango.desde)
        .lte("fecha", rango.hasta)
        .order("id")
        .range(desde, fin),
    );
    // Sin poder mirar lo anotado no se puede decir que algo es nuevo.
    if (pagina.error) throw pagina.error;
    filas.push(...pagina.filas);
  }

  return filas.map((f) => ({
    id: String(f.id),
    tipo: f.tipo as Anotado["tipo"],
    monto: Number(f.monto),
    moneda: f.moneda === "USD" ? "USD" : "PYG",
    descripcion: String(f.descripcion ?? ""),
    fecha: String(f.fecha).slice(0, 10),
    ambito: f.ambito === "negocio" ? "negocio" : "personal",
  }));
}

export type Confirmado = MovimientoLeido & {
  indice: number;
  fecha: string;
  ambito: Ambito;
  categoria: string | null;
  aunque_repetido: boolean;
};

export type Pedido = { captura: string; movimientos: Confirmado[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que la persona confirmó, validado entero. Con un renglón mal no se guarda ninguno. */
export function leerPedido(crudo: unknown, hoy: string): Pedido | { error: string } {
  const c = (crudo ?? {}) as Record<string, unknown>;
  if (typeof c.captura !== "string" || !UUID.test(c.captura)) return { error: "Falta el identificador de la captura." };
  if (!Array.isArray(c.movimientos) || c.movimientos.length === 0) return { error: "No hay nada para guardar." };
  if (c.movimientos.length > MAX_MOVIMIENTOS) return { error: `Guardá hasta ${MAX_MOVIMIENTOS} movimientos por vez.` };

  const movimientos: Confirmado[] = [];
  const indices = new Set<number>();
  for (const m of c.movimientos as Record<string, unknown>[]) {
    const leido = leerMovimiento(m, hoy);
    if (!leido) return { error: "Hay un movimiento con el monto, el tipo o la moneda mal." };
    if (!leido.fecha) return { error: `Falta la fecha de "${leido.descripcion}", o es futura.` };
    if (m.ambito !== "personal" && m.ambito !== "negocio") return { error: "Elegí si cada movimiento es Personal o del Negocio." };
    const indice = m.indice;
    if (typeof indice !== "number" || !Number.isInteger(indice) || indice < 0 || indice >= MAX_MOVIMIENTOS || indices.has(indice)) {
      return { error: "Hay renglones repetidos o sin número." };
    }
    indices.add(indice);
    movimientos.push({
      ...leido,
      fecha: leido.fecha,
      indice,
      ambito: m.ambito,
      categoria: (typeof m.categoria === "string" && limpiarCategoria(m.categoria)) || null,
      aunque_repetido: m.aunque_repetido === true,
    });
  }
  return { captura: c.captura.toLowerCase(), movimientos };
}

export type Guardado = {
  guardados: (Confirmado & { id: string })[];
  /** Ya estaban de un intento anterior de esta misma captura. */
  ya_guardados: number;
  /** No se guardaron: hay uno igual. Se mandan de nuevo con `aunque_repetido` si de verdad son otros. */
  repetidos: { indice: number; con: Anotado }[];
};

/**
 * Vuelve a buscar repetidos justo antes de guardar: entre que se leyó el papel y
 * se confirmó pudo entrar el mismo movimiento por correo o por el chat.
 */
export async function guardarCaptura(supabase: ClienteSinTipos, usuarioId: string, pedido: Pedido): Promise<Guardado> {
  const conId = pedido.movimientos.map((m) => ({ ...m, id: idDeMovimiento(usuarioId, pedido.captura, m.indice) }));
  const propios = new Set(conId.map((m) => m.id));

  const anotados = await leerAnotados(supabase, usuarioId, conId);
  const previos = new Set(anotados.filter((a) => propios.has(a.id)).map((a) => a.id));
  const pendientes = conId.filter((m) => !previos.has(m.id));

  const marcados = marcarRepetidos(pendientes, anotados.filter((a) => !propios.has(a.id)));
  const nuevos = marcados.filter((m) => m.repetido === null || m.aunque_repetido);
  const repetidos = marcados.flatMap((m) => (m.repetido && !m.aunque_repetido ? [{ indice: m.indice, con: m.repetido }] : []));

  let insertados = new Set<string>();
  if (nuevos.length > 0) {
    const { data, error } = await supabase
      .from("eos_movimientos_financieros")
      .upsert(
        nuevos.map((m) => ({
          id: m.id,
          usuario_id: usuarioId,
          tipo: m.tipo,
          monto: m.monto,
          moneda: m.moneda,
          descripcion: m.descripcion,
          fecha: m.fecha,
          categoria: m.categoria,
          ambito: m.ambito,
          origen: "documento",
          metadata: { captura: pedido.captura, renglon: m.indice },
        })),
        { onConflict: "id", ignoreDuplicates: true },
      )
      .select("id");
    if (error) throw error;
    insertados = new Set(((data ?? []) as { id: string }[]).map((f) => f.id));
  }

  const guardados = nuevos.filter((m) => insertados.has(m.id));
  return { guardados, ya_guardados: previos.size + (nuevos.length - guardados.length), repetidos };
}
