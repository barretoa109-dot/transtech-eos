import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { leerVencimientos } from "@/lib/finanzas/vencimientos";
import { exigirModulo } from "@/lib/modulos/acceso";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Lo que vence en los próximos siete días, con la etapa del aviso de cada cosa.
 *
 * `?ambito=negocio` para el negocio; sin eso, lo personal, que está en todos los
 * planes. Es la misma lista que usa el aviso de cada mañana.
 */
export async function GET(request: Request) {
  const ambito = new URL(request.url).searchParams.get("ambito") === "negocio" ? "negocio" : "personal";
  const puerta = await exigirModulo(ambito === "negocio" ? "erp" : "dashboard");
  if (puerta.respuesta) return puerta.respuesta;

  const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
  const hoy = hoyEnParaguay();

  try {
    const vencimientos = await leerVencimientos(await createClient(), puerta.usuarioId, ambito, hoy);
    return NextResponse.json({ hoy, ambito, vencimientos }, { headers });
  } catch (error) {
    console.error("Vencimientos: no se pudieron leer:", error);
    return NextResponse.json({ error: "No pudimos leer tus vencimientos." }, { status: 503, headers });
  }
}
