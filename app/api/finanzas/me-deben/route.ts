import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { entrarPorAmbito, fallo, HEADERS } from "@/lib/finanzas/accesoPorAmbito";
import { leerMeDeben, MAX_ME_DEBEN, totalesMeDeben, validarMeDeben } from "@/lib/finanzas/meDeben";

export const dynamic = "force-dynamic";

/** A quién le prestó la persona, lo que falta cobrar y el recordatorio escrito. Solo Personal. */
export async function GET() {
  const { respuesta, acceso } = await entrarPorAmbito("", "personal", false);
  if (respuesta) return respuesta;
  const hoy = hoyEnParaguay();

  try {
    const lista = await leerMeDeben(acceso.supabase, acceso.duenio.id, hoy);
    return NextResponse.json({ hoy, me_deben: lista, totales: totalesMeDeben(lista) }, { headers: HEADERS });
  } catch (error) {
    console.error("Me deben: no se pudo leer:", error);
    return fallo(503, "no_disponible", "No pudimos leer lo que te deben.");
  }
}

/** `{ nombre, monto, telefono?, moneda?, fecha?, vence_el?, nota? }`. No anota ningún gasto. */
export async function POST(request: Request) {
  const { respuesta, acceso } = await entrarPorAmbito("", "personal", true);
  if (respuesta) return respuesta;
  const { supabase, duenio } = acceso;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const datos = validarMeDeben(body ?? {}, hoyEnParaguay());
  if ("codigo" in datos) return fallo(400, datos.codigo, datos.error);

  const { count, error: errorConteo } = await supabase
    .from("eos_me_deben_v292")
    .select("id", { count: "exact", head: true })
    .eq("usuario_id", duenio.id);
  if (!errorConteo && (count ?? 0) >= MAX_ME_DEBEN) {
    return fallo(409, "demasiadas", `Ya tenés ${MAX_ME_DEBEN} anotadas, que es el máximo. Borrá alguna ya cobrada.`);
  }

  const { data, error } = await supabase.from("eos_me_deben_v292").insert(datos.valor).select("id").single();
  if (error) {
    console.error("Me deben: no se pudo guardar:", error);
    return fallo(503, "no_disponible", "No pudimos guardarlo. Probá de nuevo.");
  }
  return NextResponse.json({ id: data.id }, { status: 201, headers: HEADERS });
}
