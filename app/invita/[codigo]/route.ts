import { NextResponse } from "next/server";

import { codigoValido, COOKIE_INVITACION, DIAS_INVITACION } from "@/lib/eos-pay/invitacion";

export const dynamic = "force-dynamic";

/** El enlace para compartir: recuerda quién invitó y lleva a EOS Pay, pasando por el registro si hace falta. */
export async function GET(request: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const destino = new URL("/login", request.url);
  destino.searchParams.set("next", "/eos/chat?vista=eos-pay");

  const respuesta = NextResponse.redirect(destino);
  respuesta.headers.set("Cache-Control", "private, no-store, max-age=0");

  const codigo = codigoValido((await params).codigo);
  if (codigo) {
    respuesta.cookies.set(COOKIE_INVITACION, codigo, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: DIAS_INVITACION * 86_400,
    });
  }
  return respuesta;
}
