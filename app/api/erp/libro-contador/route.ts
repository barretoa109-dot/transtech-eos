import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { exigirModulo } from "@/lib/modulos/acceso";
import { adminSinTipos, type ClienteSinTipos } from "@/lib/supabase/sin-tipos";
import { hoyEnParaguay } from "@/lib/fecha";
import { leerLibro, leerPeriodo } from "@/lib/erp/leer-libro";
import { crearExcelContador } from "@/lib/erp/libro-contador-excel";

export const dynamic = "force-dynamic";

/**
 * El Excel para el contador (negocio-03 del tablero de lanzamiento).
 *
 *   GET /api/erp/libro-contador?desde=2026-09-01&hasta=2026-09-30
 *
 * Sin fechas, el mes pasado entero: es lo que el contador pide a principio de
 * mes. Lee con la sesión de la persona (RLS) y el filtro de su empresa, igual
 * que la pantalla de Ventas: el archivo nunca puede traer algo que la pantalla
 * no muestra. Se lee en `lib/erp/leer-libro.ts` y la cuenta la hace
 * `lib/erp/libro-contador.ts`.
 */

export async function GET(request: Request) {
  const puerta = await exigirModulo("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const periodo = leerPeriodo(new URL(request.url).searchParams, hoyEnParaguay());
  if (!periodo) {
    return NextResponse.json({ error: "Elegí un período de hasta un año." }, { status: 400, headers: noStore() });
  }
  const { desde, hasta } = periodo;

  const supabase = await createClient();
  let libro;
  try {
    libro = await leerLibro(supabase as ClienteSinTipos, adminSinTipos(), puerta.usuarioId, periodo);
  } catch (error) {
    console.error("Libro del contador: no se pudo leer:", error);
    return NextResponse.json({ error: "No disponible." }, { status: 503, headers: noStore() });
  }

  const { data: perfil } = await supabase.from("usuarios").select("nombre").eq("id", puerta.usuarioId).maybeSingle();
  const negocio = (perfil?.nombre as string | null)?.trim() || "Mi negocio";

  const cuerpo = Buffer.from(await crearExcelContador(libro, negocio));
  const nombre = `libro-contador-${desde}-a-${hasta}.xlsx`;

  return new Response(new Uint8Array(cuerpo), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Length": String(cuerpo.length),
      "Content-Disposition": `attachment; filename="${nombre}"`,
      "Cache-Control": "private, no-store, max-age=0",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}
