import { NextResponse } from "next/server";

import { leerPartidas } from "@/lib/finanzas/leerPresupuestos";
import { cambiarPresupuesto, entrarAPresupuesto, fallo, HEADERS, leerCuerpo } from "@/lib/finanzas/presupuestosAcceso";
import { validarPartidas } from "@/lib/finanzas/presupuestosMensuales";

export const dynamic = "force-dynamic";

/**
 * `{ version, partidas: [...] }`: POST suma, PATCH cambia y DELETE quita.
 * El lote entra entero o no entra.
 */
function ruta(accion: "sumar" | "cambiar" | "quitar") {
  return async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const body = await leerCuerpo(request);
    if (!body) return fallo(400, "cuerpo_invalido", "Cuerpo inválido.");
    if (!Number.isInteger(body.version)) return fallo(400, "version_invalida", "Falta la versión del presupuesto.");

    const { respuesta, acceso } = await entrarAPresupuesto((await params).id, true);
    if (respuesta) return respuesta;
    const { supabase, presupuesto } = acceso;

    const lote = validarPartidas(body.partidas, accion, presupuesto.moneda);
    if ("codigo" in lote) return fallo(400, lote.codigo, lote.error);

    const cambio = await cambiarPresupuesto(acceso, body.version as number, accion, lote.partidas);
    if (cambio.respuesta) return cambio.respuesta;

    try {
      return NextResponse.json(
        {
          presupuesto: { ...presupuesto, version: cambio.version },
          partidas: await leerPartidas(supabase, presupuesto.id),
        },
        { status: accion === "sumar" ? 201 : 200, headers: HEADERS },
      );
    } catch (error) {
      // El cambio ya entró: decir que falló haría que la persona lo repita.
      console.error("Presupuestos: se guardó, pero no se pudieron releer las partidas:", error);
      return NextResponse.json({ presupuesto: { ...presupuesto, version: cambio.version } }, { headers: HEADERS });
    }
  };
}

export const POST = ruta("sumar");
export const PATCH = ruta("cambiar");
export const DELETE = ruta("quitar");
