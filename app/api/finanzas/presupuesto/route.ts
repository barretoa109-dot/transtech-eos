import { leerPoliticaPersonal } from "@/lib/finanzas/leerPolitica";
import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { hoyEnParaguay, sumarDias } from "@/lib/fecha";
import { leerTarjetas } from "@/lib/finanzas/leerTarjetas";
import { armarPanorama } from "@/lib/finanzas/panorama";
import { armarPresupuesto, diasDelMes, type Obligacion } from "@/lib/finanzas/presupuesto";
import { codigoMoneda, soloDe } from "@/lib/finanzas/monedas";
import { reconocerObligaciones } from "@/lib/finanzas/ritmo";
import { exigirModulo } from "@/lib/modulos/acceso";
import type { Deuda } from "@/lib/finanzas/deudas";
import type { Fijo } from "@/lib/finanzas/fijos";
import { leerTodas } from "@/lib/avisos-paginas";

export const dynamic = "force-dynamic";

/**
 * El presupuesto del mes, armado por EOS con lo que ya sabe.
 *
 * ============================================================
 * DE DÓNDE SALE CADA LÍNEA
 * ============================================================
 *
 *   · Ingreso esperado: lo que `armarPanorama` proyecta que entra este mes —
 *     los fijos de tipo ingreso y las series de ingreso que EOS detectó.
 *   · Obligaciones: los fijos de gasto y las cuotas de deuda que vencen antes
 *     de fin de mes, del mismo panorama.
 *   · Ahorro: el porcentaje que la persona declaró en su Constitución.
 *   · Hábito: la mediana de lo gastado en los meses anteriores completos.
 *
 * Ninguna de las cuatro se la pedimos al usuario en un formulario. Ésa es toda
 * la idea.
 *
 * ============================================================
 * SEIS MESES HACIA ATRÁS
 * ============================================================
 *
 * Suficiente para que la mediana describa un mes típico y corto como para que
 * un cambio real de vida —una mudanza, un sueldo nuevo— se refleje en un par
 * de meses en vez de quedar diluido en un año de historia vieja.
 */

/** Meses completos hacia atrás que se miran para saber cuánto gasta. */
const MESES_DE_HISTORIA = 6;

export async function GET() {
  const puerta = await exigirModulo("dashboard");
  if (puerta.respuesta) return puerta.respuesta;

  const supabase = await createClient();
  const usuarioId = puerta.usuarioId;

  const hoy = hoyEnParaguay();
  const { restantes } = diasDelMes(hoy);
  const finDeMes = sumarDias(hoy, restantes);
  const [anio, mes] = hoy.split("-").map(Number);
  const inicioDelMes = `${hoy.slice(0, 7)}-01`;
  const desdeHistoria = `${new Date(Date.UTC(anio, mes - 1 - MESES_DE_HISTORIA, 1)).toISOString().slice(0, 7)}-01`;

  const [politica, movimientosRes, conciliacionesRes, fijosRes, deudasRes] = await Promise.all([
    leerPoliticaPersonal(supabase, usuarioId, hoy),
    leerTodas((a, b) =>
      supabase
        .from("eos_movimientos_financieros")
        .select("tipo,monto,moneda,fecha,descripcion,fijo_id")
        .eq("usuario_id", usuarioId)
        .eq("ambito", "personal")
        .order("fecha", { ascending: true })
        .order("id")
        .range(a, b),
    ),
    supabase
      .from("eos_finanzas_conciliaciones")
      .select("fecha,saldo_declarado")
      .eq("usuario_id", usuarioId),
    supabase
      .from("eos_finanzas_fijos")
      .select("tipo,descripcion,monto,moneda,dia_del_mes,pagado_hasta")
      .eq("usuario_id", usuarioId)
      .eq("ambito", "personal")
      .eq("activo", true),
    supabase
      .from("eos_finanzas_deudas")
      .select("acreedor,tipo,moneda,saldo_declarado,cuota_monto,cuota_dia,cuotas_totales,cuotas_pagadas,vence_el,estado")
      .eq("ambito", "personal")
      .eq("usuario_id", usuarioId)
      .neq("estado", "saldada"),
  ]);

  if (!politica) {
    return NextResponse.json({ configurado: false }, { headers: noStore() });
  }

  const principal = codigoMoneda(politica.moneda, "PYG");

  const movimientos = soloDe((movimientosRes.data ?? []) as Record<string, unknown>[], principal).map((m) => ({
    tipo: m.tipo as "ingreso" | "gasto" | "compromiso",
    monto: num(m.monto),
    fecha: m.fecha as string,
    descripcion: (m.descripcion as string | null) ?? null,
    esPagoDeFijo: Boolean(m.fijo_id),
  }));

  const fijos = soloDe((fijosRes.data ?? []) as Record<string, unknown>[], principal).map<Fijo>((f) => ({
    tipo: f.tipo === "ingreso" ? "ingreso" : "gasto",
    descripcion: f.descripcion as string,
    monto: num(f.monto),
    dia_del_mes: f.dia_del_mes as number,
    pagado_hasta: (f.pagado_hasta as string | null | undefined) ?? null,
  }));

  const deudas = soloDe((deudasRes.data ?? []) as unknown as Deuda[], principal).map((d) => ({
    ...d,
    saldo_declarado: num(d.saldo_declarado),
    cuota_monto: d.cuota_monto === null ? null : num(d.cuota_monto),
  }));

  /*
   * Las tarjetas, en la misma línea de tiempo que todo lo demás.
   *
   * El pago del resumen es lo que SALE del bolsillo; las compras en cuotas ya
   * están adentro de ese pago y no se proyectan aparte. `leerTarjetas` lo
   * resuelve en un solo lugar para las cinco pantallas, y `armarPanorama` las
   * pasa por el mismo filtro de duplicados que las cuotas de deuda.
   */
  const { obligaciones: deTarjetas, tarjetas } = await leerTarjetas(supabase, usuarioId, {
    desde: hoy,
    hasta: finDeMes,
  });

  const panorama = armarPanorama({
    hoy,
    hasta: finDeMes,
    obligacionesTarjeta: soloDe(deTarjetas, principal),
    saldoInicial: num(politica.saldo_inicial),
    saldoInicialFecha: politica.saldo_inicial_fecha,
    reservaMinima: num(politica.reserva_minima),
    movimientos,
    conciliaciones: ((conciliacionesRes.data ?? []) as Record<string, unknown>[]).map((c) => ({
      fecha: c.fecha as string,
      saldo_declarado: num(c.saldo_declarado),
    })),
    fijos,
    deudas,
  });

  /*
   * El ingreso del mes: lo ya cobrado más lo que falta cobrar.
   *
   * El panorama solo proyecta hacia adelante, así que el sueldo que entró el 5
   * no está en `panorama.ingresos` el día 15. Sumar solo la proyección diría
   * que esa persona cobra cero justo después de haber cobrado.
   */
  const yaCobrado = movimientos
    .filter((m) => m.tipo === "ingreso" && m.fecha >= inicioDelMes && m.fecha <= hoy)
    .reduce((t, m) => t + m.monto, 0);

  const porCobrar = panorama.ingresos.reduce((t, i) => t + i.monto, 0);

  /*
   * Las obligaciones del mes: las que ya se pagaron y las que faltan.
   *
   * Con solo las que faltan, el alquiler desaparecía de acá el día que se
   * pagaba y pasaba a contar como gasto diario: el ritmo lo proyectaba de nuevo
   * todos los días y el cierre salía muy por encima del real.
   */
  const reconocer = reconocerObligaciones({
    previstos: [
      ...panorama.series.filter((s) => s.tipo !== "ingreso").map((s) => s.descripcion),
      ...fijos.filter((f) => f.tipo === "gasto").map((f) => f.descripcion),
    ],
    acreedores: [...deudas.map((d) => d.acreedor), ...tarjetas.map((t) => t.nombre ?? t.emisor)],
  });
  const esObligacion = (m: (typeof movimientos)[number]) => m.esPagoDeFijo || reconocer(m);

  const gastos = movimientos.filter((m) => m.tipo === "gasto" && m.fecha >= inicioDelMes && m.fecha <= hoy);
  const pagadas = gastos.filter(esObligacion);
  const pendientes = panorama.egresos;

  const obligaciones: Obligacion[] = [...pagadas, ...pendientes].map((o) => ({
    descripcion: o.descripcion ?? "Pago",
    monto: o.monto,
  }));
  const presupuesto = armarPresupuesto({
    hoy,
    ingresoEsperado: yaCobrado + porCobrar,
    obligaciones,
    porcentajeAhorro: num(politica.porcentaje_ahorro),
    gastosDelMes: gastos.map((m) => m.monto),
    obligacionesPagadas: pagadas.reduce((t, m) => t + m.monto, 0),
    obligacionesPendientes: pendientes.reduce((t, e) => t + e.monto, 0),
    // Sin las obligaciones: el margen se compara contra lo que queda DESPUÉS de
    // ellas, y contarlas en los dos lados las restaba dos veces.
    totalesPorMes: totalesDeMesesCompletos(
      movimientos.filter((m) => m.fecha >= desdeHistoria && !esObligacion(m)),
      inicioDelMes,
    ),
  });

  return NextResponse.json(
    { configurado: true, moneda: principal, mes: hoy.slice(0, 7), presupuesto },
    { headers: noStore() },
  );
}

/**
 * Lo gastado en cada mes anterior COMPLETO.
 *
 * El mes en curso queda afuera a propósito: si entrara, un día 3 con poco
 * gastado bajaría el hábito y haría creer que esa persona gasta menos de lo
 * que gasta, justo cuando se lo compara contra su presupuesto.
 */
function totalesDeMesesCompletos(
  movimientos: { tipo: string; monto: number; fecha: string }[],
  inicioDelMes: string,
): number[] {
  const porMes = new Map<string, number>();

  for (const m of movimientos) {
    if (m.tipo !== "gasto" || m.fecha >= inicioDelMes) continue;
    const clave = m.fecha.slice(0, 7);
    porMes.set(clave, (porMes.get(clave) ?? 0) + m.monto);
  }

  return [...porMes.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, total]) => total);
}

function num(valor: unknown): number {
  const n = typeof valor === "string" ? Number(valor) : Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}
