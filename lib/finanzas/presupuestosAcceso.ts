import type { NextResponse } from "next/server";

import { exigirModulo } from "../modulos/acceso";
import { createClient } from "../supabase/server";
import type { ClienteSinTipos } from "../supabase/sin-tipos";
import { entrarPorAmbito, fallo, type Ambito } from "./accesoPorAmbito";
import { COLUMNAS_PRESUPUESTO } from "./leerPresupuestos";
import { esUuid, type Presupuesto } from "./presupuestosMensuales";

export { fallo, HEADERS } from "./accesoPorAmbito";

/** Quién puede entrar a los presupuestos, igual para todas sus rutas. */
export const entrarAPresupuestos = (ambito: unknown, escribir: boolean) =>
  entrarPorAmbito("eos_presupuestos_permiso_v289", ambito, escribir);

export type AccesoPresupuesto = {
  supabase: ClienteSinTipos;
  usuarioId: string;
  presupuesto: Presupuesto;
  permiso: "editar" | "ver";
};

/**
 * A un presupuesto por su id. De quién es lo dice la base, no la dirección, así
 * que el rol que manda es el de la empresa dueña y no el de la que esté activa.
 */
export async function entrarAPresupuesto(
  id: string,
  escribir: boolean,
): Promise<{ respuesta: NextResponse; acceso?: undefined } | { respuesta?: undefined; acceso: AccesoPresupuesto }> {
  const supabase = (await createClient()) as ClienteSinTipos;
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion?.user) return { respuesta: fallo(401, "sin_sesion", "Sesión no válida.") };

  const noEsta = { respuesta: fallo(404, "no_encontrado", "Ese presupuesto ya no está.") };
  if (!esUuid(id)) return noEsta;

  const { data, error } = await supabase.rpc("eos_presupuesto_acceso_v289", { p_id: id });
  if (error) {
    console.error("Presupuestos: no se pudo leer el permiso:", error);
    return { respuesta: fallo(503, "no_disponible", "No pudimos confirmar tus permisos. Probá de nuevo.") };
  }
  const suyo = (data as { ambito: Ambito; permiso: "editar" | "ver" }[])[0];
  if (!suyo) return noEsta;

  const puerta = await exigirModulo(suyo.ambito === "personal" ? "dashboard" : "erp");
  if (puerta.respuesta) return { respuesta: puerta.respuesta };
  if (escribir && suyo.permiso !== "editar") {
    return { respuesta: fallo(403, "sin_permiso", "Tu rol en esta empresa no te deja cambiar presupuestos.") };
  }

  const { data: presupuesto, error: errorLectura } = await supabase
    .from("eos_presupuestos_v289")
    .select(COLUMNAS_PRESUPUESTO)
    .eq("id", id)
    .eq("ambito", suyo.ambito)
    .maybeSingle();
  if (errorLectura) {
    console.error("Presupuestos: no se pudo leer:", errorLectura);
    return { respuesta: fallo(503, "no_disponible", "No pudimos cargar tu presupuesto.") };
  }
  if (!presupuesto) return noEsta;

  return { acceso: { supabase, usuarioId: puerta.usuarioId, presupuesto, permiso: suyo.permiso } };
}

/** Aplica un cambio con la versión que leyó la pantalla, y contesta con la nueva. */
export async function cambiarPresupuesto(
  { supabase, presupuesto }: AccesoPresupuesto,
  version: number,
  accion: "activar" | "sumar" | "cambiar" | "quitar",
  partidas: Record<string, unknown>[] = [],
): Promise<{ respuesta: NextResponse; version?: undefined } | { respuesta?: undefined; version: number }> {
  const { data, error } = await supabase.rpc("eos_presupuesto_cambiar_v289", {
    p_id: presupuesto.id,
    p_version: version,
    p_accion: accion,
    p_partidas: partidas,
  });
  if (!error) return { version: data as number };

  if (error.message === "version_vieja") {
    const { data: actual } = await supabase
      .from("eos_presupuestos_v289")
      .select(COLUMNAS_PRESUPUESTO)
      .eq("id", presupuesto.id)
      .eq("ambito", presupuesto.ambito)
      .maybeSingle();
    return {
      respuesta: fallo(409, "version_vieja", "Este presupuesto cambió mientras lo editabas.", { presupuesto: actual }),
    };
  }
  if (error.message === "partida_no_encontrada") {
    return { respuesta: fallo(404, "partida_no_encontrada", "Esa partida ya no está.") };
  }
  if (error.message === "demasiadas_partidas") {
    return { respuesta: fallo(400, "demasiadas_partidas", "Un presupuesto puede tener hasta 200 partidas.") };
  }
  if (error.message === "sin_permiso") {
    return { respuesta: fallo(403, "sin_permiso", "Tu rol en esta empresa no te deja cambiar presupuestos.") };
  }
  if (error.code === "23505") {
    return { respuesta: fallo(400, "partida_repetida", "Esa categoría ya está en el presupuesto.") };
  }
  console.error("Presupuestos: no se pudo guardar el cambio:", error);
  return { respuesta: fallo(503, "no_disponible", "No pudimos guardar el cambio.") };
}

export async function leerCuerpo(request: Request): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}
