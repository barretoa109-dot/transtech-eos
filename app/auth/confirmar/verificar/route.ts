import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { destinoSeguro } from "@/lib/auth/destino";
import { tipoConfirmacion, tokenHashValido } from "@/lib/auth/confirmacion";
import { destinoTrasSesion } from "@/lib/auth/tras-sesion";

/*
 * Canjea el `token_hash` del correo de confirmación por una sesión.
 *
 * Solo POST, desde el botón de `/auth/confirmar`: los escáneres de enlaces de
 * los clientes de correo (Outlook Safe Links y compañía) hacen GET a todo lo
 * que hay en el mensaje, y si el canje fuera en el GET gastarían el token
 * antes de que la persona lo toque. 303 para que el navegador siga con GET.
 */
export async function POST(request: Request) {
  const origen = new URL(request.url).origin;
  const form = await request.formData();

  const tokenHash = form.get("token_hash");
  const tipo = tipoConfirmacion(typeof form.get("type") === "string" ? (form.get("type") as string) : null);
  const nextRaw = form.get("next");
  const next = destinoSeguro(typeof nextRaw === "string" ? nextRaw : null, origen);

  if (typeof tokenHash !== "string" || !tokenHashValido(tokenHash) || !tipo) {
    return NextResponse.redirect(new URL("/login?error=callback_sin_codigo", origen), 303);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ type: tipo, token_hash: tokenHash });

  if (error || !data.user) {
    // Lo más común: el token ya se usó (doble toque) o venció. Si ya se usó,
    // el correo quedó confirmado igual, así que el aviso lo manda a entrar.
    console.warn("Confirmación por token_hash rechazada:", error?.code ?? "sin usuario");
    return NextResponse.redirect(new URL("/login?error=confirmacion_no_valida", origen), 303);
  }

  const destino = await destinoTrasSesion(supabase, data.user, next);

  return NextResponse.redirect(new URL(destino, origen), 303);
}
