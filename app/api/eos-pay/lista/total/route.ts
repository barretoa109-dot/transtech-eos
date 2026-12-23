import { NextResponse } from "next/server";

import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/** El contador real, para la web y sin sesión. Solo el número; se guarda un minuto en la red de Vercel. */
export async function GET() {
  const { data, error } = await adminSinTipos().rpc("eos_pay_lista_total_v282");
  if (error || data === null) {
    console.error("EOS Pay: no se pudo contar la lista:", error);
    // Sin número y no en cero: un cero sería un dato inventado.
    return NextResponse.json({ total: null }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(
    { total: Number(data) },
    { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
  );
}
