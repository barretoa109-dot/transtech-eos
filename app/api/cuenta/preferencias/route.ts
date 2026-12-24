import { NextResponse } from "next/server";

import { guardarCambio, leerCambio, leerGuardadas } from "@/lib/regional/preferencias";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

/** La pantalla traduce por `codigo`; `error` es el respaldo en español. */
function fallo(status: number, codigo: string, error: string, extra: object = {}) {
  return NextResponse.json({ codigo, error, ...extra }, { status, headers });
}

const MENSAJE = {
  cuerpo_invalido: "Faltan datos.",
  idioma_no_disponible: "Ese idioma todavía no está disponible.",
  formato_no_disponible: "Ese formato todavía no está disponible.",
  moneda_no_disponible: "Esa moneda no está disponible.",
} as const;

async function entrar() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return { supabase, usuarioId: error ? null : (data.user?.id ?? null) };
}

/** `{ preferencias, version }`. Sin nada guardado devuelve las de siempre, con versión 0. */
export async function GET() {
  const { supabase, usuarioId } = await entrar();
  if (!usuarioId) return fallo(401, "sin_sesion", "Sesión no válida.");

  try {
    return NextResponse.json(await leerGuardadas(supabase, usuarioId), { headers });
  } catch (error) {
    console.error("Preferencias regionales: no se pudieron leer:", error);
    return fallo(503, "no_disponible", "No pudimos cargar tus preferencias.");
  }
}

/**
 * `{ version, idioma?, formato?, moneda_visual? }`, con la `version` que leyó.
 * Si cambió desde entonces responde 409 con lo que hay guardado ahora.
 */
export async function PATCH(request: Request) {
  const { supabase, usuarioId } = await entrar();
  if (!usuarioId) return fallo(401, "sin_sesion", "Sesión no válida.");

  const pedido = leerCambio(await request.json().catch(() => null));
  if ("codigo" in pedido) return fallo(400, pedido.codigo, MENSAJE[pedido.codigo]);

  try {
    const guardadas = await guardarCambio(supabase, usuarioId, pedido.cambio, pedido.version);
    if (guardadas) return NextResponse.json(guardadas, { headers });
    return fallo(
      409,
      "version_vieja",
      "Cambiaste esto en otro dispositivo. Te mostramos lo último.",
      await leerGuardadas(supabase, usuarioId),
    );
  } catch (error) {
    console.error("Preferencias regionales: no se pudieron guardar:", error);
    return fallo(503, "no_disponible", "No pudimos guardar tu preferencia.");
  }
}
