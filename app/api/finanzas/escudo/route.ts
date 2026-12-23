import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { leerEscudo } from "@/lib/finanzas/escudo";
import { exigirModulo } from "@/lib/modulos/acceso";
import { createClient } from "@/lib/supabase/server";
import type { ClienteSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

function entrar(ambito: "personal" | "negocio") {
  return exigirModulo(ambito === "negocio" ? "erp" : "dashboard");
}

/** Los cobros que conviene mirar dos veces. `?ambito=negocio` para el negocio. */
export async function GET(request: Request) {
  const ambito = new URL(request.url).searchParams.get("ambito") === "negocio" ? "negocio" : "personal";
  const puerta = await entrar(ambito);
  if (puerta.respuesta) return puerta.respuesta;

  const hoy = hoyEnParaguay();
  try {
    const escudo = await leerEscudo(await createClient(), puerta.usuarioId, ambito, hoy);
    return NextResponse.json({ hoy, ambito, ...escudo }, { headers });
  } catch (error) {
    console.error("Escudo: no se pudo leer:", error);
    return NextResponse.json({ error: "No pudimos revisar tus cobros." }, { status: 503, headers });
  }
}

/** `{ clave, ambito, accion: "reconocer" | "volver_a_mostrar" }`. No toca ningún movimiento. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const ambito = body?.ambito === "negocio" ? "negocio" : "personal";
  const puerta = await entrar(ambito);
  if (puerta.respuesta) return puerta.respuesta;

  const clave = typeof body?.clave === "string" ? body.clave.trim() : "";
  const accion = body?.accion;
  if (!clave || clave.length > 400 || (accion !== "reconocer" && accion !== "volver_a_mostrar")) {
    return NextResponse.json({ error: "Faltan datos." }, { status: 400, headers });
  }

  const tabla = ((await createClient()) as ClienteSinTipos).from("eos_escudo_descartes_v281");
  const { error } =
    accion === "reconocer"
      ? await tabla.upsert(
          { usuario_id: puerta.usuarioId, ambito, clave },
          { onConflict: "usuario_id,ambito,clave", ignoreDuplicates: true },
        )
      : await tabla.delete().eq("usuario_id", puerta.usuarioId).eq("ambito", ambito).eq("clave", clave);

  if (error) {
    console.error("Escudo: no se pudo guardar la respuesta:", error);
    return NextResponse.json({ error: "No pudimos guardar tu respuesta." }, { status: 503, headers });
  }
  return NextResponse.json({ ok: true }, { headers });
}
