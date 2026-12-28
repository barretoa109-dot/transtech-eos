import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { leerEscudo } from "@/lib/finanzas/escudo";
import { MAX_ENTIDAD, redactarReclamo } from "@/lib/finanzas/reclamo";
import { exigirModulo } from "@/lib/modulos/acceso";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

/**
 * El reclamo de un cobro del Escudo: `{ clave, ambito, entidad? }`.
 *
 * Es POST para que el nombre del banco no quede en la dirección. No guarda ni
 * manda nada: los datos del cobro salen de lo anotado, no del pedido.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const ambito = body?.ambito === "negocio" ? "negocio" : "personal";
  const puerta = await exigirModulo(ambito === "negocio" ? "erp" : "dashboard");
  if (puerta.respuesta) return puerta.respuesta;

  const clave = typeof body?.clave === "string" ? body.clave.trim() : "";
  const entidad = body?.entidad ?? null;
  if (!clave || (entidad !== null && (typeof entidad !== "string" || entidad.trim().length > MAX_ENTIDAD))) {
    return NextResponse.json({ error: "Faltan datos, o el nombre de la entidad es muy largo." }, { status: 400, headers });
  }

  try {
    const supabase = await createClient();
    const [escudo, perfil] = await Promise.all([
      leerEscudo(supabase, puerta.usuarioId, ambito, hoyEnParaguay()),
      supabase.from("usuarios").select("nombre").eq("id", puerta.usuarioId).maybeSingle(),
    ]);
    const hallazgo = escudo.hallazgos.find((h) => h.clave === clave);
    // Sin el nombre se redacta igual, sin firma.
    const reclamo = hallazgo ? redactarReclamo({ hallazgo, entidad, nombreUsuario: perfil.data?.nombre }) : null;
    if (!reclamo) {
      return NextResponse.json({ error: "Ese cobro ya no está para reclamar." }, { status: 404, headers });
    }
    return NextResponse.json(reclamo, { headers });
  } catch (error) {
    console.error("Escudo: no se pudo redactar el reclamo:", error);
    return NextResponse.json({ error: "No pudimos redactar el reclamo. Probá de nuevo." }, { status: 503, headers });
  }
}
