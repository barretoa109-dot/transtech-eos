import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { codigoValido, COOKIE_INVITACION } from "@/lib/eos-pay/invitacion";
import { createClient } from "@/lib/supabase/server";
import type { ClienteSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

/**
 * La lista de espera de EOS Pay, para quien tiene cuenta. Está en todos los planes.
 *
 * Los tres devuelven lo mismo: total real, si está anotado, su puesto, su
 * código, su enlace para invitar y cuántos invitados suyos se anotaron.
 */
export async function GET(request: Request) {
  return responder(request, "eos_pay_lista_estado_v282");
}

/** Anotarse. `{ codigo }` es opcional: si no viene, se usa el del enlace de invitación. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { codigo?: unknown } | null;
  const codigo = codigoValido(body?.codigo) ?? codigoValido((await cookies()).get(COOKIE_INVITACION)?.value);
  return responder(request, "eos_pay_lista_unirme_v282", { p_codigo: codigo });
}

/** Salir. Si vuelve, entra al final. */
export async function DELETE(request: Request) {
  return responder(request, "eos_pay_lista_salir_v282");
}

async function responder(request: Request, funcion: string, args: Record<string, unknown> = {}) {
  const supabase = (await createClient()) as ClienteSinTipos;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión no válida." }, { status: 401, headers });

  const { data, error } = await supabase.rpc(funcion, args);
  if (error || !data) {
    console.error(`EOS Pay: falló ${funcion}:`, error);
    return NextResponse.json({ error: "No pudimos abrir la lista de espera." }, { status: 503, headers });
  }

  const estado = data as { codigo: string | null };
  const enlace = estado.codigo ? new URL(`/invita/${estado.codigo}`, request.url).toString() : null;
  return NextResponse.json({ ...estado, enlace }, { headers });
}
