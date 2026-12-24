import { NextResponse } from "next/server";

import { armarCierre } from "@/lib/erp/cierre";
import { leerLibro, leerPeriodo } from "@/lib/erp/leer-libro";
import { hoyEnParaguay } from "@/lib/fecha";
import { exigirModulo } from "@/lib/modulos/acceso";
import { adminSinTipos, type ClienteSinTipos } from "@/lib/supabase/sin-tipos";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * El cierre del mes: los totales, lo que falta resolver y el enlace al Excel.
 * `?desde=&hasta=`; sin fechas, el mes pasado.
 *
 * No manda nada al contador: la persona descarga el archivo y lo comparte.
 */
export async function GET(request: Request) {
  const puerta = await exigirModulo("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const hoy = hoyEnParaguay();
  const periodo = leerPeriodo(new URL(request.url).searchParams, hoy);
  if (!periodo) return responder({ error: "Elegí un período de hasta un año." }, 400);

  try {
    const supabase = (await createClient()) as ClienteSinTipos;
    const [libro, facturas] = await Promise.all([
      leerLibro(supabase, adminSinTipos(), puerta.usuarioId, periodo),
      // Una factura sin fecha legible también puede ser de este mes.
      supabase
        .from("eos_facturas_recibidas")
        .select("id", { count: "exact", head: true })
        .eq("estado", "pendiente")
        .or(`fecha.is.null,and(fecha.gte.${periodo.desde},fecha.lte.${periodo.hasta})`),
    ]);
    if (facturas.error) throw facturas.error;

    return responder({
      ...armarCierre(libro, { hoy, facturasPorConfirmar: facturas.count ?? 0 }),
      archivo: `/api/erp/libro-contador?desde=${periodo.desde}&hasta=${periodo.hasta}`,
    });
  } catch (error) {
    console.error("Cierre: no se pudo armar:", error);
    return responder({ error: "No pudimos armar el cierre. Probá de nuevo." }, 503);
  }
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
