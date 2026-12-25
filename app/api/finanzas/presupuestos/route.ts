import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { COLUMNAS_PRESUPUESTO, leerPartidas, leerPropuesta, monedaBase } from "@/lib/finanzas/leerPresupuestos";
import { entrarAPresupuestos, fallo, HEADERS, leerCuerpo } from "@/lib/finanzas/presupuestosAcceso";
import { esUuid, mesPresupuestable, type PartidaNueva, type Presupuesto } from "@/lib/finanzas/presupuestosMensuales";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/** Cinco años de presupuestos mensuales. */
const MAX_LISTA = 60;

/** `?ambito=personal|negocio`. Del mes más nuevo al más viejo. */
export async function GET(request: Request) {
  const { respuesta, acceso } = await entrarAPresupuestos(new URL(request.url).searchParams.get("ambito"), false);
  if (respuesta) return respuesta;
  const { supabase, ambito, duenio, permiso } = acceso;

  const { data, error } = await supabase
    .from("eos_presupuestos_v289")
    .select(COLUMNAS_PRESUPUESTO)
    .eq("ambito", ambito)
    .eq(duenio.columna, duenio.id)
    .order("desde", { ascending: false })
    .limit(MAX_LISTA);
  if (error) {
    console.error("Presupuestos: no se pudo leer la lista:", error);
    return fallo(503, "no_disponible", "No pudimos cargar tus presupuestos.");
  }
  return NextResponse.json({ permiso, presupuestos: data }, { headers: HEADERS });
}

/**
 * `{ ambito, tipo: "mensual", mes: "AAAA-MM", desde, copiado_de? }`.
 *
 * `desde: "propuesta"` nace en borrador, para que la persona la acepte. Los que
 * arma ella, desde cero o copiando otro, nacen activos.
 */
export async function POST(request: Request) {
  const body = await leerCuerpo(request);
  if (!body) return fallo(400, "cuerpo_invalido", "Cuerpo inválido.");

  const { respuesta, acceso } = await entrarAPresupuestos(body.ambito, true);
  if (respuesta) return respuesta;
  const { supabase, ambito } = acceso;
  const duenio = { ambito, id: acceso.duenio.id };
  const hoy = hoyEnParaguay();

  const { mes, desde } = body;
  if (body.tipo !== "mensual") return fallo(400, "tipo_invalido", "Por ahora los presupuestos son por mes.");
  if (!mesPresupuestable(mes, hoy)) return fallo(400, "mes_invalido", "Elegí este mes o uno de los próximos doce.");
  if (desde !== "propuesta" && desde !== "cero" && desde !== "copia") {
    return fallo(400, "desde_invalido", "Elegí cómo empezar el presupuesto.");
  }

  try {
    let moneda: string;
    let partidas: PartidaNueva[] = [];

    if (desde === "propuesta") {
      const propuesta = await leerPropuesta(supabase, adminSinTipos, duenio, hoy);
      if (!propuesta) {
        return fallo(409, "sin_historial", "Todavía no hay un mes completo anotado para proponerte montos.");
      }
      ({ moneda, partidas } = propuesta);
    } else if (desde === "copia") {
      if (!esUuid(body.copiado_de)) return fallo(400, "id_invalido", "Falta qué presupuesto copiar.");
      const { data: original, error } = await supabase
        .from("eos_presupuestos_v289")
        .select(COLUMNAS_PRESUPUESTO)
        .eq("id", body.copiado_de)
        .eq("ambito", ambito)
        .eq(acceso.duenio.columna, duenio.id)
        .maybeSingle();
      if (error) throw error;
      if (!original) return fallo(404, "no_encontrado", "El presupuesto que querés copiar ya no está.");
      moneda = original.moneda;
      partidas = await leerPartidas(supabase, original.id);
    } else {
      moneda = await monedaBase(supabase, duenio, hoy);
    }

    const { data: id, error } = await supabase.rpc("eos_presupuesto_crear_v289", {
      p_nombre: `Presupuesto ${mes}`,
      p_empresa_id: ambito === "negocio" ? duenio.id : null,
      p_moneda: moneda,
      p_mes: `${mes}-01`,
      p_estado: desde === "propuesta" ? "borrador" : "activo",
      p_partidas: partidas,
    });
    if (error?.code === "23505") return fallo(409, "ya_existe", "Ese mes ya tiene un presupuesto.");
    if (error) throw error;

    const { data: presupuesto, error: errorLectura } = await supabase
      .from("eos_presupuestos_v289")
      .select(COLUMNAS_PRESUPUESTO)
      .eq("id", id)
      .eq("ambito", ambito)
      .single();
    if (errorLectura) throw errorLectura;
    return NextResponse.json({ presupuesto: presupuesto as Presupuesto }, { status: 201, headers: HEADERS });
  } catch (error) {
    console.error("Presupuestos: no se pudo crear:", error);
    return fallo(503, "no_disponible", "No pudimos crear el presupuesto.");
  }
}
