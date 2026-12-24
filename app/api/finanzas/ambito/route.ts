import { NextResponse } from "next/server";

import { leerRegla } from "@/lib/finanzas/ambito";
import { leerReglasAmbito } from "@/lib/finanzas/reglasAmbito";
import type { ClienteSinTipos } from "@/lib/supabase/sin-tipos";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Las reglas de Personal o Negocio de la persona: verlas, escribir una y
 * olvidarla. Todo con su sesión: la RLS (v283) limita a lo suyo.
 */

async function sesion() {
  const supabase = (await createClient()) as ClienteSinTipos;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function GET() {
  const { supabase, user } = await sesion();
  if (!user) return responder({ error: "Sesión no válida." }, 401);
  const reglas = await leerReglasAmbito(supabase, user.id);
  return reglas ? responder({ reglas }) : responder({ error: "No pudimos cargar tus reglas." }, 503);
}

export async function POST(request: Request) {
  const { supabase, user } = await sesion();
  if (!user) return responder({ error: "Sesión no válida." }, 401);

  const regla = leerRegla(await request.json().catch(() => null));
  if ("error" in regla) return responder({ error: regla.error }, 400);

  const { data, error } = await supabase
    .from("eos_reglas_ambito_v283")
    .upsert(
      { ...regla, usuario_id: user.id, origen: "persona", veces: 1, actualizada_en: new Date().toISOString() },
      { onConflict: "usuario_id,clase,patron" },
    )
    .select("id")
    .single();

  if (error) {
    console.error("Finanzas: no se pudo guardar la regla de Personal o Negocio:", error);
    return responder({ error: "No pudimos guardar la regla." }, 503);
  }
  return responder({ ok: true, id: data.id }, 201);
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return responder({ error: "Regla no encontrada." }, 404);
  const { supabase, user } = await sesion();
  if (!user) return responder({ error: "Sesión no válida." }, 401);

  const { data, error } = await supabase
    .from("eos_reglas_ambito_v283")
    .delete()
    .eq("id", id)
    .eq("usuario_id", user.id)
    .select("id");

  if (error) {
    console.error("Finanzas: no se pudo olvidar la regla de Personal o Negocio:", error);
    return responder({ error: "No pudimos olvidarla." }, 503);
  }
  return data?.length ? responder({ ok: true }) : responder({ error: "Regla no encontrada." }, 404);
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
