import { NextResponse } from "next/server";

import { miEmpresa } from "@/lib/empresa/acceso";
import { emparejar, limpiarCuentas, limpiarVencimientos } from "@/lib/eos/onboarding-asignar";
import { hoyEnParaguay } from "@/lib/fecha";
import { exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Guarda lo que se cargó en el onboarding, en el ámbito elegido.
 *
 * El saldo y el vencimiento se cargan antes de saber si son de la persona o del
 * negocio. Recién acá se escriben, y en un solo lugar: guardarlos antes como
 * "personal" mezclaría la plata del negocio con la de la casa.
 *
 * Solo suma o actualiza, nunca borra: quien ya tenía cuentas o vencimientos
 * cargados los conserva tal cual, con su fecha. Va con el cliente de sesión,
 * así que la RLS decide qué filas se pueden tocar.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return responder({ error: "Sesión no válida." }, 401);

  const cuerpo = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const modo = cuerpo?.modo;
  if (modo !== "personal" && modo !== "negocio") return responder({ error: "Elegí Personal o Negocio." }, 400);

  const hoy = hoyEnParaguay();
  const cuentas = limpiarCuentas(cuerpo?.cuentas, hoy);
  const vencimientos = limpiarVencimientos(cuerpo?.vencimientos);

  let empresaId: string | null = null;
  if (modo === "negocio") {
    const puerta = await exigirModuloParaEscribir("erp");
    if (puerta.respuesta) return puerta.respuesta;
    empresaId = await miEmpresa(supabase);
    if (empresaId === null) return responder({ error: "Todavía no tenés una empresa activa." }, 409);
  }

  try {
    const cuentasIds: string[] = [];
    const claveCuenta = (c: { nombre: string; moneda: string }) => `${c.nombre} ${c.moneda}`;

    if (cuentas.length > 0) {
      const lectura =
        modo === "negocio"
          ? await supabase
              .from("eos_empresa_cajas_v120")
              .select("id,nombre,moneda")
              .eq("empresa_id", empresaId as string)
              .eq("activa", true)
              .order("id")
          : await supabase
              .from("eos_finanzas_cuentas")
              .select("id,nombre,moneda")
              .eq("usuario_id", user.id)
              .eq("ambito", "personal")
              .eq("activa", true)
              .neq("tipo", "tarjeta_credito")
              .order("id");
      if (lectura.error) throw lectura.error;

      const guardadas = (lectura.data ?? []) as { id: string; nombre: string; moneda: string }[];
      const destinos = emparejar(cuentas, guardadas.map((g) => ({ id: g.id, clave: claveCuenta(g) })), claveCuenta);

      for (const [i, c] of cuentas.entries()) {
        const destino = destinos[i];
        const identidad = { nombre: c.nombre, tipo: c.tipo, moneda: c.moneda };
        const saldo = { saldo_declarado: c.saldo_declarado, saldo_declarado_el: c.saldo_declarado_el };
        const cuenta = { ...identidad, ...saldo };
        // Sin saldo nuevo, el que ya estaba guardado no se toca.
        const cambios = c.saldo_declarado === null ? identidad : cuenta;

        const { data, error } =
          modo === "negocio"
            ? destino
              ? await supabase
                  .from("eos_empresa_cajas_v120")
                  .update(cambios)
                  .eq("id", destino)
                  .eq("empresa_id", empresaId as string)
                  .select("id")
                  .single()
              : await supabase
                  .from("eos_empresa_cajas_v120")
                  .insert({ ...cuenta, empresa_id: empresaId as string })
                  .select("id")
                  .single()
            : destino
              ? await supabase
                  .from("eos_finanzas_cuentas")
                  .update(cambios)
                  .eq("id", destino)
                  .eq("usuario_id", user.id)
                  .select("id")
                  .single()
              : await supabase
                  .from("eos_finanzas_cuentas")
                  .insert({ ...cuenta, usuario_id: user.id, ambito: "personal", activa: true })
                  .select("id")
                  .single();
        if (error) throw error;
        cuentasIds.push(String(data.id));
      }
    }

    const vencimientosIds: string[] = [];

    if (vencimientos.length > 0) {
      const { data: guardados, error: lecturaError } = await supabase
        .from("eos_finanzas_fijos")
        .select("id,descripcion")
        .eq("usuario_id", user.id)
        .eq("ambito", modo)
        .eq("tipo", "gasto")
        .eq("activo", true)
        .order("id");
      if (lecturaError) throw lecturaError;

      const destinos = emparejar(
        vencimientos,
        ((guardados ?? []) as { id: string; descripcion: string }[]).map((g) => ({ id: g.id, clave: g.descripcion })),
        (v) => v.descripcion,
      );

      for (const [i, { descripcion, monto, dia_del_mes }] of vencimientos.entries()) {
        const vencimiento = { descripcion, monto, dia_del_mes };
        const destino = destinos[i];
        const { data, error } = destino
          ? await supabase
              .from("eos_finanzas_fijos")
              .update({ ...vencimiento, updated_at: new Date().toISOString() })
              .eq("id", destino)
              .eq("usuario_id", user.id)
              .select("id")
              .single()
          : await supabase
              .from("eos_finanzas_fijos")
              .insert({ ...vencimiento, usuario_id: user.id, tipo: "gasto", ambito: modo })
              .select("id")
              .single();
        if (error) throw error;
        vencimientosIds.push(String(data.id));
      }
    }

    return responder({ ok: true, cuentas: cuentasIds, vencimientos: vencimientosIds });
  } catch (error) {
    console.error("Onboarding: no se pudo guardar lo cargado:", error);
    return responder({ error: "No pudimos guardar tus datos. Probá de nuevo." }, 503);
  }
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
