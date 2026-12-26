import { NextResponse } from "next/server";

import { leerCotizacionesDelDia } from "@/lib/finanzas/cotizacionBcp";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/**
 * La cotización oficial del día (BCP), para la app y para la web.
 *
 * Es pública a propósito: la web la muestra sin sesión, y no hay ningún dato de
 * nadie. `disponible: false` cuando todavía no se leyó ninguna: la pantalla no
 * muestra nada, no inventa un cero.
 */
export async function GET() {
  const cotizaciones = await leerCotizacionesDelDia(adminSinTipos());

  return NextResponse.json(cotizaciones, {
    headers: {
      "Cache-Control": cotizaciones.disponible ? "public, max-age=300, s-maxage=900" : "no-store",
    },
  });
}
