import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { leerDetalle } from "@/lib/finanzas/leerPresupuestos";
import { cambiarPresupuesto, entrarAPresupuesto, fallo, HEADERS, leerCuerpo } from "@/lib/finanzas/presupuestosAcceso";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

/** El presupuesto con lo real ya comparado. */
export async function GET(_request: Request, { params }: Contexto) {
  const { respuesta, acceso } = await entrarAPresupuesto((await params).id, false);
  if (respuesta) return respuesta;
  const { supabase, presupuesto, usuarioId, permiso } = acceso;

  try {
    const detalle = await leerDetalle(supabase, adminSinTipos, presupuesto, usuarioId, hoyEnParaguay());
    return NextResponse.json({ permiso, ...detalle }, { headers: HEADERS });
  } catch (error) {
    console.error("Presupuestos: no se pudo comparar con lo real:", error);
    return fallo(503, "no_disponible", "No pudimos cargar tu presupuesto.");
  }
}

/** `{ version, estado: "activo" }`: la persona acepta la propuesta. */
export async function PATCH(request: Request, { params }: Contexto) {
  const body = await leerCuerpo(request);
  if (!body) return fallo(400, "cuerpo_invalido", "Cuerpo inválido.");
  if (!Number.isInteger(body.version)) return fallo(400, "version_invalida", "Falta la versión del presupuesto.");
  if (body.estado !== "activo") return fallo(400, "estado_invalido", "Ese estado no se puede poner.");

  const { respuesta, acceso } = await entrarAPresupuesto((await params).id, true);
  if (respuesta) return respuesta;

  const cambio = await cambiarPresupuesto(acceso, body.version as number, "activar");
  if (cambio.respuesta) return cambio.respuesta;
  return NextResponse.json(
    { presupuesto: { ...acceso.presupuesto, estado: "activo", version: cambio.version } },
    { headers: HEADERS },
  );
}

/** Para empezar el mes de nuevo de otra forma: hay uno solo por mes. */
export async function DELETE(_request: Request, { params }: Contexto) {
  const { respuesta, acceso } = await entrarAPresupuesto((await params).id, true);
  if (respuesta) return respuesta;
  const { supabase, presupuesto } = acceso;

  const { error } = await supabase
    .from("eos_presupuestos_v289")
    .delete()
    .eq("id", presupuesto.id)
    .eq("ambito", presupuesto.ambito);
  if (error) {
    console.error("Presupuestos: no se pudo borrar:", error);
    return fallo(503, "no_disponible", "No pudimos borrar el presupuesto.");
  }
  return NextResponse.json({ ok: true }, { headers: HEADERS });
}
