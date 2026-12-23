import { NextResponse } from "next/server";

import { esAppNativa } from "@/lib/app-nativa/plataforma";
import { createClient } from "@/lib/supabase/server";
import { configPolar, crearPortalPolar, ErrorPolar } from "@/lib/suscripciones/polar-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
 * "Administrar suscripción" en la web: abre el portal de cliente de Polar
 * (cambiar la tarjeta, ver facturas, cancelar). El enlace lo arma el servidor
 * con el `user_id` de la sesión, nunca con un id que mande el navegador, y
 * dura una hora.
 */

export async function POST(request: Request) {
  if (esAppNativa(request.headers.get("user-agent"))) {
    return NextResponse.json({ error: "Desde la app no se administra el pago de la web." }, { status: 403 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Iniciá sesión para continuar." }, { status: 401 });

  const config = configPolar();
  if (!config) return NextResponse.json({ error: "No disponible." }, { status: 503 });

  const origen = (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");

  try {
    const url = await crearPortalPolar(config, user.id, `${origen}/eos/chat?vista=ajustes&parte=plan`);
    return NextResponse.json({ url }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    // Sin cliente en Polar con ese id: nunca pagó con tarjeta en la web.
    if (e instanceof ErrorPolar && (e.status === 404 || e.status === 422)) {
      return NextResponse.json({ error: "No encontramos una suscripción pagada en la web." }, { status: 404 });
    }
    console.error(
      "[suscripciones] polar portal falló",
      e instanceof ErrorPolar ? JSON.stringify({ status: e.status, ruta: e.ruta, cuerpo: e.cuerpo }) : e,
    );
    return NextResponse.json({ error: "No pudimos abrir el portal. Probá de nuevo en un momento." }, { status: 502 });
  }
}
