import { leerTodas } from "../avisos-paginas.ts";
import { leerMovimientosDeCaja } from "../empresa/acceso.ts";
import { sumarDias } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import type { ReglaCategoria } from "./destinos.ts";
import { leerPoliticaPersonal } from "./leerPolitica.ts";
import { codigoMoneda, redondearMonto } from "./monedas.ts";
import { claveDeNombre } from "./nombreDePartida.ts";
import {
  comparar,
  proponerPartidas,
  type Clase,
  type MovimientoReal,
  type Partida,
  type PartidaNueva,
  type Presupuesto,
} from "./presupuestosMensuales.ts";
import { inicioDeLaHistoria } from "./quedaPorMes.ts";
import { cargarReglas } from "./reglasCategoria.ts";

/** Lo que `presupuestosMensuales.ts` necesita de la base. Si falla una lectura, tira. */

export const COLUMNAS_PRESUPUESTO = "id,ambito,empresa_id,nombre,moneda,tipo,desde,hasta,estado,version";

type Fila = Record<string, unknown>;
type ConMoneda = MovimientoReal & { moneda: string };
export type Duenio = { ambito: "personal" | "negocio"; id: string };

export async function leerPartidas(supabase: ClienteSinTipos, presupuestoId: string): Promise<Partida[]> {
  const { data, error } = await supabase
    .from("eos_presupuesto_partidas_v289")
    .select("id,orden,clase,nombre,categoria,cantidad,costo_unitario,origen,aviso_pct")
    .eq("presupuesto_id", presupuestoId)
    .order("orden")
    .order("id");
  if (error) throw error;

  return ((data ?? []) as Fila[]).map((p) => ({
    ...(p as unknown as Partida),
    padre_id: null,
    clave_nombre: claveDeNombre(p as unknown as Partida),
    cantidad: Number(p.cantidad),
    costo_unitario: Number(p.costo_unitario),
  }));
}

/**
 * Los ingresos y gastos de esas fechas, con las dos incluidas. Lo del negocio
 * es lo que entró y salió de la caja: una venta a crédito cuenta al cobrarla.
 *
 * `admin` es service_role y solo se usa en Negocio: quien llama ya comprobó que
 * la persona puede ver los presupuestos de esa empresa.
 */
async function leerMovimientos(
  supabase: ClienteSinTipos,
  admin: () => ClienteSinTipos,
  duenio: Duenio,
  desde: string,
  hasta: string,
): Promise<ConMoneda[]> {
  if (duenio.ambito === "negocio") {
    const caja = await leerMovimientosDeCaja(admin(), duenio.id, sumarDias(desde, -1));
    return caja
      .map((m) => {
        const tipo: Clase = m.clase ?? (m.monto >= 0 ? "ingreso" : "gasto");
        return {
          tipo,
          monto: tipo === "ingreso" ? m.monto : -m.monto,
          moneda: m.moneda,
          fecha: m.fecha.slice(0, 10),
          descripcion: m.descripcion ?? null,
          categoria: m.categoria ?? null,
        };
      })
      .filter((m) => m.fecha <= hasta);
  }

  const { data, error } = await leerTodas<Fila, unknown>((a, b) =>
    supabase
      .from("eos_movimientos_financieros")
      .select("tipo,monto,moneda,fecha,descripcion,categoria")
      .eq("usuario_id", duenio.id)
      .eq("ambito", "personal")
      .in("tipo", ["ingreso", "gasto"])
      .gte("fecha", desde)
      .lte("fecha", hasta)
      .order("fecha", { ascending: true })
      .order("id")
      .range(a, b),
  );
  if (error) throw error;

  return (data ?? []).map((m) => ({
    tipo: m.tipo as Clase,
    monto: Number(m.monto),
    moneda: codigoMoneda(m.moneda, "PYG"),
    fecha: String(m.fecha).slice(0, 10),
    descripcion: (m.descripcion as string | null) ?? null,
    categoria: (m.categoria as string | null) ?? null,
  }));
}

/** Las correcciones de categoría son de la persona, así que solo valen en Personal. */
async function leerReglas(supabase: ClienteSinTipos, duenio: Duenio): Promise<ReglaCategoria[]> {
  if (duenio.ambito === "negocio") return [];
  const { reglas, error } = await cargarReglas(supabase, duenio.id);
  if (error) throw new Error("No se pudieron leer las reglas de categoría.");
  return reglas;
}

export async function leerDetalle(
  supabase: ClienteSinTipos,
  admin: () => ClienteSinTipos,
  presupuesto: Presupuesto,
  usuarioId: string,
  hoy: string,
) {
  const duenio: Duenio = { ambito: presupuesto.ambito, id: presupuesto.empresa_id ?? usuarioId };
  // Lo anotado con fecha de mañana todavía no pasó.
  const hasta = presupuesto.hasta < hoy ? presupuesto.hasta : hoy;
  const [partidas, movimientos, reglas] = await Promise.all([
    leerPartidas(supabase, presupuesto.id),
    presupuesto.desde > hoy ? [] : leerMovimientos(supabase, admin, duenio, presupuesto.desde, hasta),
    leerReglas(supabase, duenio),
  ]);
  const { moneda } = presupuesto;

  return {
    presupuesto,
    partidas,
    ...comparar(partidas, movimientos.filter((m) => m.moneda === moneda), reglas, moneda),
    otras_monedas: totalesPorMoneda(movimientos.filter((m) => m.moneda !== moneda)),
  };
}

/** Lo que se movió en otras monedas. No se convierte ni se suma: se muestra aparte. */
export function totalesPorMoneda(movimientos: ConMoneda[]): { moneda: string; gasto: number; ingreso: number }[] {
  return [...new Set(movimientos.map((m) => m.moneda))].sort().map((moneda) => {
    const total = (tipo: Clase) =>
      redondearMonto(
        movimientos.filter((m) => m.moneda === moneda && m.tipo === tipo).reduce((t, m) => t + m.monto, 0),
        moneda,
      );
    return { moneda, gasto: total("gasto"), ingreso: total("ingreso") };
  });
}

/** La moneda con la que arranca un presupuesto vacío. */
export async function monedaBase(supabase: ClienteSinTipos, duenio: Duenio, hoy: string): Promise<string> {
  if (duenio.ambito === "negocio") return "PYG";
  return (await leerPoliticaPersonal(supabase, duenio.id, hoy))?.moneda ?? "PYG";
}

/**
 * En la moneda base o, para un negocio que no trabaja en guaraníes, en la que
 * más movimientos tiene. `null` si no hay historia para proponer.
 */
export async function leerPropuesta(
  supabase: ClienteSinTipos,
  admin: () => ClienteSinTipos,
  duenio: Duenio,
  hoy: string,
): Promise<{ moneda: string; partidas: PartidaNueva[] } | null> {
  const [base, movimientos, reglas] = await Promise.all([
    monedaBase(supabase, duenio, hoy),
    leerMovimientos(supabase, admin, duenio, inicioDeLaHistoria(hoy), hoy),
    leerReglas(supabase, duenio),
  ]);

  const cuantos = new Map<string, number>();
  for (const m of movimientos) cuantos.set(m.moneda, (cuantos.get(m.moneda) ?? 0) + 1);
  const otras = [...cuantos.keys()].filter((m) => m !== base).sort((a, b) => cuantos.get(b)! - cuantos.get(a)!);

  for (const moneda of duenio.ambito === "negocio" ? [base, ...otras] : [base]) {
    const partidas = proponerPartidas({ hoy, movimientos: movimientos.filter((m) => m.moneda === moneda), reglas, moneda });
    if (partidas) return { moneda, partidas };
  }
  return null;
}
