import { NextResponse } from "next/server";

import { empresaDe, saldosDeCaja } from "@/lib/empresa/acceso";
import { DIAS_DEL_TRAMO, saldoLibreDelNegocio, type FijoNegocio } from "@/lib/empresa/saldoLibre";
import { leerCartera } from "@/lib/erp/cartera-leer";
import { hoyEnParaguay, sumarDias } from "@/lib/fecha";
import type { Deuda } from "@/lib/finanzas/deudas";
import { leerTarjetas } from "@/lib/finanzas/leerTarjetas";
import { monedaConocida } from "@/lib/finanzas/monedas";
import { exigirModulo } from "@/lib/modulos/acceso";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/**
 * El Saldo Libre Real del negocio, una entrada por moneda.
 *
 * La cuenta vive en `lib/empresa/saldoLibre.ts`. Si falla la lectura de algo
 * que se resta, responde 503: devolver el número sin esos pagos diría que hay
 * más plata libre de la que hay.
 */
export async function GET() {
  const puerta = await exigirModulo("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const hoy = hoyEnParaguay();
  const admin = adminSinTipos();
  const empresaId = await empresaDe(admin, puerta.usuarioId);

  if (empresaId === null) {
    return NextResponse.json(
      { error: "Todavía no tenés una empresa activa." },
      { status: 409, headers: noStore() },
    );
  }

  try {
    const [caja, compras, fijosRes, deudasRes, { obligaciones }] = await Promise.all([
      saldosDeCaja(admin, empresaId, hoy),
      leerCartera(admin, puerta.usuarioId, "pagar"),
      // service_role no pasa por RLS: los filtros de dueño y ámbito van a mano.
      admin
        .from("eos_finanzas_fijos")
        .select("descripcion,monto,moneda,dia_del_mes,pagado_hasta")
        .eq("usuario_id", puerta.usuarioId)
        .eq("ambito", "negocio")
        .eq("tipo", "gasto")
        .eq("activo", true),
      admin
        .from("eos_finanzas_deudas")
        .select(
          "acreedor,tipo,moneda,saldo_declarado,saldo_declarado_el,cuota_monto,cuota_dia,cuotas_totales,cuotas_pagadas,vence_el,estado,preocupa",
        )
        .eq("usuario_id", puerta.usuarioId)
        .eq("ambito", "negocio")
        .neq("estado", "saldada"),
      leerTarjetas(admin, puerta.usuarioId, { desde: hoy, hasta: sumarDias(hoy, DIAS_DEL_TRAMO), ambito: "negocio" }),
    ]);

    if (fijosRes.error) throw fijosRes.error;
    if (deudasRes.error) throw deudasRes.error;

    const fijos: FijoNegocio[] = (fijosRes.data ?? []).map((f: Record<string, unknown>) => ({
      descripcion: String(f.descripcion ?? ""),
      monto: Number(f.monto ?? 0),
      moneda: monedaConocida(f.moneda as string | null),
      dia_del_mes: Number(f.dia_del_mes),
      pagado_hasta: (f.pagado_hasta as string | null) ?? null,
    }));

    const deudas = ((deudasRes.data ?? []) as Deuda[]).map((d) => ({
      ...d,
      moneda: monedaConocida(d.moneda),
      saldo_declarado: Number(d.saldo_declarado),
      cuota_monto: d.cuota_monto === null ? null : Number(d.cuota_monto),
    }));

    const monedas = saldoLibreDelNegocio({ hoy, caja, compras: compras.documentos, fijos, deudas, tarjetas: obligaciones });

    return NextResponse.json({ hoy, monedas }, { headers: noStore() });
  } catch (error) {
    console.error("Saldo libre del negocio: no se pudo calcular:", error);
    return NextResponse.json(
      { error: "No pudimos calcular tu saldo libre." },
      { status: 503, headers: noStore() },
    );
  }
}

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}
