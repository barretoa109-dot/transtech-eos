import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { leerQuedaDelNegocio, leerQuedaPersonal } from "@/lib/finanzas/leerQuedaPorMes";
import { leerTopes } from "@/lib/finanzas/ofertasPrestamo";
import { entrarAPrestamos, fallo, HEADERS } from "@/lib/finanzas/prestamosAcceso";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/**
 * Lo que la calculadora no puede saber sola. `?ambito=personal|negocio`.
 *
 * `queda_por_mes` es lo que queda en un mes normal con todo pagado, o `null` si
 * todavía no hay datos para decirlo. Los topes del BCP van acá y no solo con las
 * ofertas, para que el aviso salga aunque no haya ninguna guardada.
 */
export async function GET(request: Request) {
  const { respuesta, acceso } = await entrarAPrestamos(new URL(request.url).searchParams.get("ambito"), false);
  if (respuesta) return respuesta;
  const { supabase, ambito, duenio } = acceso;
  const hoy = hoyEnParaguay();

  try {
    const [queda, topes] = await Promise.all([
      ambito === "personal"
        ? leerQuedaPersonal(supabase, duenio.id, hoy)
        : leerQuedaDelNegocio(adminSinTipos(), duenio.id, hoy),
      // Sin los topes la calculadora sirve igual: solo falta ese aviso.
      leerTopes(supabase).catch((error) => {
        console.error("Préstamos: no se pudieron leer los topes:", error);
        return [];
      }),
    ]);
    return NextResponse.json(
      { ambito, queda_por_mes: queda, mes_actual: hoy.slice(0, 7), topes },
      { headers: HEADERS },
    );
  } catch (error) {
    console.error("Préstamos: no se pudo calcular cuánto queda por mes:", error);
    return fallo(503, "no_disponible", "No pudimos calcular cuánto te queda por mes.");
  }
}
