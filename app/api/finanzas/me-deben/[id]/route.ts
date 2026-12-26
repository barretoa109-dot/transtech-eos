import { NextResponse } from "next/server";

import { hoyEnParaguay } from "@/lib/fecha";
import { entrarPorAmbito, fallo, HEADERS } from "@/lib/finanzas/accesoPorAmbito";
import { validarMeDeben } from "@/lib/finanzas/meDeben";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const noEsta = () => fallo(404, "no_existe", "No encontramos esa deuda.");

/** Corrige los datos que se manden, o `{ recordado: true }` cuando la persona ya le escribió. */
export async function PATCH(request: Request, { params }: Contexto) {
  const { respuesta, acceso } = await entrarPorAmbito("", "personal", true);
  if (respuesta) return respuesta;
  const { supabase, duenio } = acceso;
  const { id } = await params;
  if (!UUID.test(id)) return noEsta();

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return fallo(400, "cuerpo_invalido", "Faltan datos.");

  let cambios: Record<string, unknown>;
  if (body.recordado === true) {
    cambios = { recordado_en: new Date().toISOString() };
  } else {
    const { data: actual, error } = await supabase
      .from("eos_me_deben_v292")
      .select("nombre,telefono,moneda,monto,fecha,vence_el,nota")
      .eq("id", id)
      .eq("usuario_id", duenio.id)
      .maybeSingle();
    if (error) {
      console.error("Me deben: no se pudo leer:", error);
      return fallo(503, "no_disponible", "No pudimos leer esa deuda.");
    }
    if (!actual) return noEsta();
    const datos = validarMeDeben({ ...actual, monto: Number(actual.monto), ...body }, hoyEnParaguay());
    if ("codigo" in datos) return fallo(400, datos.codigo, datos.error);
    cambios = datos.valor;
  }

  const { data, error } = await supabase
    .from("eos_me_deben_v292")
    .update(cambios)
    .eq("id", id)
    .eq("usuario_id", duenio.id)
    .select("id")
    .maybeSingle();
  if (error?.message?.includes("EOS_ME_DEBEN_YA_COBRADO")) {
    return fallo(409, "ya_cobrado", "Ya te devolvió más que ese monto, o cambiaste la moneda después de un pago.");
  }
  if (error) {
    console.error("Me deben: no se pudo corregir:", error);
    return fallo(503, "no_disponible", "No pudimos guardarlo. Probá de nuevo.");
  }
  return data ? NextResponse.json({ ok: true }, { headers: HEADERS }) : noEsta();
}

/** Borra la deuda y su lista de pagos. Los ingresos que se anotaron quedan: esa plata entró. */
export async function DELETE(_request: Request, { params }: Contexto) {
  const { respuesta, acceso } = await entrarPorAmbito("", "personal", true);
  if (respuesta) return respuesta;
  const { id } = await params;
  if (!UUID.test(id)) return noEsta();

  const { data, error } = await acceso.supabase
    .from("eos_me_deben_v292")
    .delete()
    .eq("id", id)
    .eq("usuario_id", acceso.duenio.id)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Me deben: no se pudo borrar:", error);
    return fallo(503, "no_disponible", "No pudimos borrarla. Probá de nuevo.");
  }
  return data ? NextResponse.json({ ok: true }, { headers: HEADERS }) : noEsta();
}
