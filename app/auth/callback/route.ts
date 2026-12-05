import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { destinoSeguro } from "@/lib/auth/destino";
import { errorDeCallback } from "@/lib/auth/confirmacion";
import { destinoTrasSesion } from "@/lib/auth/tras-sesion";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const next = destinoSeguro(
    requestUrl.searchParams.get("next") || requestUrl.searchParams.get("redirect"),
    requestUrl.origin,
  );

  if (!code) {
    return NextResponse.redirect(
      new URL("/login?error=callback_sin_codigo", requestUrl.origin),
    );
  }

  const supabase = await createClient();
  const { error: sessionError } = await supabase.auth.exchangeCodeForSession(code);

  if (sessionError) {
    const motivo = errorDeCallback(sessionError, next);

    // Abrir el enlace en otro navegador no es una falla del sistema: se
    // registra como aviso, sin el objeto entero (que no aporta nada más que
    // el mensaje de la librería) para que no dispare alertas de error.
    if (motivo === "sesion_no_valida") {
      console.error("Error intercambiando sesión:", sessionError);
    } else {
      console.warn(`Callback sin verificador PKCE (${motivo}): enlace abierto en otro navegador.`);
    }

    return NextResponse.redirect(
      new URL(`/login?error=${motivo}`, requestUrl.origin),
    );
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.redirect(
      new URL("/login?error=usuario_no_encontrado", requestUrl.origin),
    );
  }

  // El trigger auth.users -> public.handle_new_user() es el único dueño de la
  // creación inicial del perfil y fuerza el plan comercial desde el servidor.
  // El callback nunca debe escribir plan/rol/estado desde user_metadata.
  const destino = await destinoTrasSesion(supabase, user, next);

  return NextResponse.redirect(new URL(destino, requestUrl.origin));
}
