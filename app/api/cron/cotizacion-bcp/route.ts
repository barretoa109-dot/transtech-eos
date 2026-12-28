import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

import { actualizarCotizacionBcp } from "@/lib/finanzas/cotizacionBcp";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/*
 * Lee la cotización del BCP y la guarda. La llama Vercel (`vercel.json`) de
 * lunes a viernes entre las 14:00 y las 14:59 y entre las 17:00 y las 17:59 de
 * Asunción: el plan Hobby elige el minuto dentro de la hora. De respaldo queda
 * `.github/workflows/cotizacion-bcp.yml`, que GitHub atrasa por horas (el
 * 28/12/2026, el primer día, ninguna lectura salió a tiempo).
 */

function autorizado(request: Request, esperado: string): boolean {
  const recibido = Buffer.from(request.headers.get("authorization") ?? "");
  const correcto = Buffer.from(`Bearer ${esperado}`);
  return recibido.length === correcto.length && timingSafeEqual(recibido, correcto);
}

export async function GET(request: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) {
    return NextResponse.json({ error: "Cron no configurado." }, { status: 503 });
  }
  if (!autorizado(request, secreto)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const resultado = await actualizarCotizacionBcp(adminSinTipos());
  return NextResponse.json(resultado, {
    status: resultado.ok ? 200 : 502,
    headers: { "Cache-Control": "no-store" },
  });
}
