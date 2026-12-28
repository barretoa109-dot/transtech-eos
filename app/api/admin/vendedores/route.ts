import { NextResponse } from "next/server";

import { enviarBienvenidaVendedor, type VendedorAceptado } from "@/lib/referidos/correo";
import { leerComisiones } from "@/lib/referidos/comision";
import { createClient } from "@/lib/supabase/server";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
 * Los vendedores y sus códigos de referido (v292). Entra por sesión y por
 * ADMIN_EMAILS, como /admin/pagos.
 *
 *   GET    → { vendedores, comisiones } con sus clientes, lo cobrado este mes y su comisión por mes
 *   POST   { nombre, correo, codigo } → alta; le manda su código por correo
 *   PATCH  { id, activo } → un código inactivo no acepta clientes nuevos
 */

async function esAdministrador(): Promise<boolean> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  const email = user?.email?.trim().toLowerCase();
  const permitidos = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return !error && Boolean(email) && permitidos.includes(email!);
}

const sinPermiso = () => NextResponse.json({ error: "No tenés permiso para acceder a esta sección." }, { status: 403 });

const ERRORES: Record<string, string> = {
  EOS_VENDEDOR_CODIGO_INVALIDO: "El código lleva entre 3 y 30 letras o números.",
  EOS_VENDEDOR_CODIGO_REPETIDO: "Ese código ya es de otro vendedor.",
  EOS_VENDEDOR_CORREO_REPETIDO: "Ya hay un vendedor con ese correo.",
};

export async function GET() {
  if (!(await esAdministrador())) return sinPermiso();

  const [{ data, error }, comisiones] = await Promise.all([
    adminSinTipos().rpc("eos_vendedores_resumen_v292"),
    leerComisiones(),
  ]);
  if (error) {
    console.error("Vendedores: no se pudieron listar:", error);
    return NextResponse.json({ error: "No se pudieron cargar los vendedores." }, { status: 500 });
  }
  return NextResponse.json({ vendedores: data ?? [], comisiones }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!(await esAdministrador())) return sinPermiso();

  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const texto = (v: unknown, maximo: number) => (typeof v === "string" ? v.trim().slice(0, maximo) : "");
  const nombre = texto(b?.nombre, 120);
  const correo = texto(b?.correo, 180);
  const codigo = texto(b?.codigo, 60);
  if (nombre.length < 2 || !/^\S+@\S+\.\S+$/.test(correo)) {
    return NextResponse.json({ error: "Completá el nombre y un correo válido." }, { status: 400 });
  }

  const { data, error } = await adminSinTipos().rpc("eos_crear_vendedor_v292", {
    p_nombre: nombre,
    p_correo: correo,
    p_codigo: codigo,
  });
  if (error) {
    const conocido = Object.keys(ERRORES).find((clave) => String(error.message).includes(clave));
    if (conocido) return NextResponse.json({ error: ERRORES[conocido] }, { status: 409 });
    console.error("Vendedores: no se pudo crear:", error);
    return NextResponse.json({ error: "No se pudo crear el vendedor." }, { status: 500 });
  }
  const correoEnviado = await enviarBienvenidaVendedor(data as VendedorAceptado);
  return NextResponse.json({ ok: true, correo_enviado: correoEnviado });
}

export async function PATCH(request: Request) {
  if (!(await esAdministrador())) return sinPermiso();

  const b = (await request.json().catch(() => null)) as { id?: unknown; activo?: unknown } | null;
  if (typeof b?.id !== "string" || !/^[0-9a-f-]{36}$/i.test(b.id) || typeof b.activo !== "boolean") {
    return NextResponse.json({ error: "El vendedor no es válido." }, { status: 400 });
  }

  const admin = adminSinTipos();
  const { error } = await admin.from("eos_vendedores").update({ activo: b.activo }).eq("id", b.id);
  if (error) {
    console.error("Vendedores: no se pudo cambiar el estado:", error);
    return NextResponse.json({ error: "No se pudo guardar el cambio." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
