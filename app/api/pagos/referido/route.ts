import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
 * El código de referido del vendedor, desde la pantalla de pago o su enlace.
 *
 *   GET   → { codigo } el que esta persona ya tiene puesto, o null
 *   POST  { codigo } → deja a la persona como cliente de ese vendedor
 *
 * Queda en la cuenta y no en el pedido: vale igual para la transferencia, la
 * tarjeta, la compra con Apple en la app y cada renovación. Las ventas las anota la base cuando el pago se
 * acredita (migración v291).
 */

const sinCache = { "cache-control": "no-store" };

const MOTIVOS: Record<string, string> = {
  no_existe: "No encontramos ese código. Revisalo con la persona que te lo pasó.",
  propio: "No podés usar tu propio código.",
  ya_es_cliente: "El código es para el primer pago, y tu cuenta ya tiene uno.",
};

async function usuarioActual() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return error ? null : user;
}

export async function GET() {
  const user = await usuarioActual();
  if (!user) return NextResponse.json({ error: "Iniciá sesión para continuar." }, { status: 401 });

  const admin = adminSinTipos();
  const { data, error } = await admin
    .from("eos_referidos")
    .select("eos_vendedores(codigo)")
    .eq("cliente_id", user.id)
    .maybeSingle();
  if (error) {
    console.error("Referidos: no se pudo leer el código del cliente:", error);
    return NextResponse.json({ codigo: null }, { headers: sinCache });
  }

  const vendedor = (data as { eos_vendedores?: { codigo?: string } | null } | null)?.eos_vendedores;
  return NextResponse.json({ codigo: vendedor?.codigo ?? null }, { headers: sinCache });
}

export async function POST(request: Request) {
  const user = await usuarioActual();
  if (!user) return NextResponse.json({ error: "Iniciá sesión para continuar." }, { status: 401 });

  const cuerpo = (await request.json().catch(() => null)) as { codigo?: unknown } | null;
  const codigo = typeof cuerpo?.codigo === "string" ? cuerpo.codigo.trim().slice(0, 60) : "";
  if (!codigo) return NextResponse.json({ error: MOTIVOS.no_existe, motivo: "no_existe" }, { status: 400 });

  const { data, error } = await adminSinTipos().rpc("eos_vincular_referido_v291", {
    p_cliente_id: user.id,
    p_codigo: codigo,
  });
  if (error) {
    console.error("Referidos: no se pudo guardar el código:", error);
    return NextResponse.json({ error: "No pudimos guardar el código. Probá de nuevo.", motivo: "no_guardo" }, { status: 500 });
  }

  const r = (data ?? {}) as { ok?: boolean; motivo?: string; codigo?: string };
  if (r.ok !== true) {
    const motivo = r.motivo && MOTIVOS[r.motivo] ? r.motivo : "no_existe";
    return NextResponse.json({ error: MOTIVOS[motivo], motivo }, { status: 409 });
  }
  return NextResponse.json({ ok: true, codigo: r.codigo }, { headers: sinCache });
}
