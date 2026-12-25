import { NextResponse } from "next/server";

import { miEmpresa } from "../empresa/acceso";
import { exigirModulo, exigirModuloParaEscribir } from "../modulos/acceso";
import { createClient } from "../supabase/server";
import type { ClienteSinTipos } from "../supabase/sin-tipos";

/** Quién puede entrar a lo que la persona y la empresa guardan por separado. */

export const HEADERS = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

export type Ambito = "personal" | "negocio";
export type AccesoPorAmbito = {
  supabase: ClienteSinTipos;
  ambito: Ambito;
  /** La columna y el valor que dicen de quién son los datos. */
  duenio: { columna: "usuario_id" | "empresa_id"; id: string };
  permiso: "editar" | "ver";
};

export function fallo(status: number, codigo: string, error: string, extra: object = {}) {
  return NextResponse.json({ codigo, error, ...extra }, { status, headers: HEADERS });
}

export async function entrarPorAmbito(
  /** La función de la base que da el permiso: 'editar', 'ver' o null. */
  funcionPermiso: string,
  valorAmbito: unknown,
  escribir: boolean,
): Promise<{ respuesta: NextResponse; acceso?: undefined } | { respuesta?: undefined; acceso: AccesoPorAmbito }> {
  const ambito = valorAmbito ?? "personal";
  if (ambito !== "personal" && ambito !== "negocio") {
    return { respuesta: fallo(400, "ambito_invalido", "Elegí Personal o Negocio.") };
  }

  // En Personal no se mira el rol en la empresa: un contador invitado a un
  // negocio sigue pudiendo cargar lo suyo.
  const puerta =
    ambito === "personal"
      ? await exigirModulo("dashboard")
      : await (escribir ? exigirModuloParaEscribir : exigirModulo)("erp");
  if (puerta.respuesta) return { respuesta: puerta.respuesta };

  const supabase = (await createClient()) as ClienteSinTipos;
  if (ambito === "personal") {
    return {
      acceso: { supabase, ambito, duenio: { columna: "usuario_id", id: puerta.usuarioId }, permiso: "editar" },
    };
  }

  const empresaId = await miEmpresa(supabase);
  if (!empresaId) return { respuesta: fallo(409, "sin_empresa", "Todavía no tenés una empresa activa.") };

  const { data, error } = await supabase.rpc(funcionPermiso, { p_empresa_id: empresaId });
  if (error) {
    console.error(`No se pudo leer el permiso (${funcionPermiso}):`, error);
    return { respuesta: fallo(503, "no_disponible", "No pudimos confirmar tus permisos. Probá de nuevo.") };
  }
  if (data !== "editar" && (escribir || data !== "ver")) {
    return { respuesta: fallo(403, "sin_permiso", "Tu rol en esta empresa no te da acceso a esto.") };
  }

  return { acceso: { supabase, ambito, duenio: { columna: "empresa_id", id: empresaId }, permiso: data } };
}
