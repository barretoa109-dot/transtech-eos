import { leerTodas } from "../avisos-paginas.ts";
import { leerMovimientosDeCaja, usuariosDeLaCaja } from "../empresa/acceso.ts";
import { sumarDias } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { cuotasPendientes, sinDuplicar, type Deuda } from "./deudas.ts";
import { proximaFechaDelMes } from "./fijos.ts";
import { leerPoliticaPersonal } from "./leerPolitica.ts";
import { leerTarjetas } from "./leerTarjetas.ts";
import { CATEGORIA_DEVOLUCION } from "./meDeben.ts";
import { codigoMoneda, monedaConocida } from "./monedas.ts";
import {
  inicioDeLaHistoria,
  quedaPorMes,
  type Compromiso,
  type MovimientoDelMes,
  type QuedaPorMes,
} from "./quedaPorMes.ts";
import type { MovimientoProyectado } from "./recurrencia.ts";
import type { EstadoTarjeta } from "./tarjetas.ts";

/**
 * Lee lo que hace falta para `quedaPorMes`. Si falla una lectura, tira: sin una
 * parte de los pagos, el número diría que queda más de lo que queda. La única
 * excepción son las tarjetas (`leerTarjetas` no avisa si falla): lo que ya se
 * pagó de ellas igual está en los movimientos.
 */

export type QuedaEnMoneda = QuedaPorMes & { moneda: string };

type Fila = Record<string, unknown>;

/** Con el cliente de la sesión. En la moneda que la persona eligió como principal. */
export async function leerQuedaPersonal(
  supabase: ClienteSinTipos,
  usuarioId: string,
  hoy: string,
): Promise<QuedaEnMoneda | null> {
  const [politica, movimientos, declarado] = await Promise.all([
    leerPoliticaPersonal(supabase, usuarioId, hoy),
    leerTodas<Fila, unknown>((a, b) =>
      supabase
        .from("eos_movimientos_financieros")
        .select("tipo,monto,moneda,fecha,descripcion,categoria")
        .eq("usuario_id", usuarioId)
        .eq("ambito", "personal")
        .in("tipo", ["ingreso", "gasto"])
        .gte("fecha", inicioDeLaHistoria(hoy))
        .lte("fecha", hoy)
        .order("fecha", { ascending: true })
        .order("id")
        .range(a, b),
    ),
    leerDeclarado(supabase, [usuarioId], "personal", hoy),
  ]);
  if (movimientos.error) throw movimientos.error;

  const moneda = politica?.moneda ?? "PYG";
  const queda = quedaPorMes({
    hoy,
    movimientos: (movimientos.data ?? [])
      .filter((m) => codigoMoneda(m.moneda, moneda) === moneda)
      // Plata prestada que volvió no es lo que entra en un mes normal.
      .filter((m) => m.categoria !== CATEGORIA_DEVOLUCION)
      .map((m) => ({
        tipo: m.tipo as MovimientoDelMes["tipo"],
        monto: Number(m.monto),
        fecha: String(m.fecha),
        descripcion: (m.descripcion as string | null) ?? null,
      })),
    ...enMoneda(declarado, moneda, hoy),
  });
  return queda && { moneda, ...queda };
}

/**
 * Con service_role: quien llama ya comprobó que la persona puede ver los
 * préstamos de esa empresa. En guaraníes, o en la moneda en la que más meses
 * trabajó si no alcanza para calcularlo en guaraníes.
 */
export async function leerQuedaDelNegocio(
  admin: ClienteSinTipos,
  empresaId: string,
  hoy: string,
): Promise<QuedaEnMoneda | null> {
  const usuarios = await usuariosDeLaCaja(admin, empresaId);
  const [caja, declarado] = await Promise.all([
    leerMovimientosDeCaja(admin, empresaId, sumarDias(inicioDeLaHistoria(hoy), -1)),
    leerDeclarado(admin, usuarios, "negocio", hoy),
  ]);

  const calculadas = [...new Set(caja.map((m) => m.moneda))].flatMap((moneda) => {
    const queda = quedaPorMes({
      hoy,
      movimientos: caja
        .filter((m) => m.moneda === moneda)
        .map((m) => ({
          tipo: m.monto >= 0 ? "ingreso" : "gasto",
          monto: Math.abs(m.monto),
          fecha: m.fecha.slice(0, 10),
          descripcion: m.descripcion ?? null,
        })),
      ...enMoneda(declarado, moneda, hoy),
    });
    return queda ? [{ moneda, ...queda }] : [];
  });

  return calculadas.find((q) => q.moneda === "PYG") ?? calculadas.sort((a, b) => b.meses - a.meses)[0] ?? null;
}

type Declarado = {
  fijos: { tipo: string; descripcion: string; monto: number; moneda: string; dia: number }[];
  deudas: Deuda[];
  tarjetas: EstadoTarjeta[];
};

async function leerDeclarado(
  cliente: ClienteSinTipos,
  usuarios: string[],
  ambito: "personal" | "negocio",
  hoy: string,
): Promise<Declarado> {
  const [fijos, deudas, tarjetas] = await Promise.all([
    cliente
      .from("eos_finanzas_fijos")
      .select("tipo,descripcion,monto,moneda,dia_del_mes")
      .in("usuario_id", usuarios)
      .eq("ambito", ambito)
      .eq("activo", true),
    cliente
      .from("eos_finanzas_deudas")
      .select(
        "acreedor,tipo,moneda,saldo_declarado,saldo_declarado_el,cuota_monto,cuota_dia,cuotas_totales,cuotas_pagadas,vence_el,estado,preocupa",
      )
      .in("usuario_id", usuarios)
      .eq("ambito", ambito)
      .neq("estado", "saldada"),
    Promise.all(usuarios.map((id) => leerTarjetas(cliente, id, { desde: hoy, hasta: hoy, ambito }))),
  ]);
  if (fijos.error) throw fijos.error;
  if (deudas.error) throw deudas.error;

  return {
    fijos: ((fijos.data ?? []) as Fila[]).map((f) => ({
      tipo: String(f.tipo),
      descripcion: String(f.descripcion ?? ""),
      monto: Number(f.monto),
      moneda: monedaConocida(f.moneda),
      dia: Number(f.dia_del_mes),
    })),
    deudas: ((deudas.data ?? []) as Deuda[]).map((d) => ({
      ...d,
      moneda: monedaConocida(d.moneda),
      saldo_declarado: Number(d.saldo_declarado),
      cuota_monto: d.cuota_monto === null ? null : Number(d.cuota_monto),
    })),
    tarjetas: tarjetas.flatMap((t) => t.tarjetas),
  };
}

/**
 * Los fijos, las cuotas y las tarjetas de una moneda, sin contar dos veces lo
 * que está cargado de dos formas (la cuota del banco como fijo y como deuda).
 */
export function enMoneda(
  { fijos, deudas, tarjetas }: Declarado,
  moneda: string,
  hoy: string,
): { ingresosFijos: number[]; compromisos: Compromiso[] } {
  const propios = fijos.filter((f) => f.moneda === moneda);
  const pago = (descripcion: string, monto: number, fecha: string): MovimientoProyectado => ({
    tipo: "gasto", descripcion, monto, fecha, periodicidad: "mensual", confianza: 1,
  });

  const deFijos = propios
    .filter((f) => f.tipo !== "ingreso")
    .map((f) => pago(f.descripcion, f.monto, proximaFechaDelMes(f.dia, hoy)));

  // La primera cuota que viene de cada deuda viva: una que ya terminó no pesa.
  const deDeudas = deudas
    .filter((d) => d.moneda === moneda)
    .flatMap((d) =>
      cuotasPendientes([d], { desde: hoy, hasta: sumarDias(hoy, 31) })
        .slice(0, 1)
        .map((c) => pago(d.acreedor, c.monto, c.fecha)),
    );

  const deTarjetas = tarjetas
    .filter((t) => t.moneda === moneda && t.cuotas_por_mes > 0)
    .map((t) => pago(t.nombre ?? t.emisor, t.cuotas_por_mes, t.proximo_vencimiento ?? hoy));

  const cuotas = sinDuplicar(deDeudas, deFijos);
  const todos = [...deFijos, ...cuotas, ...sinDuplicar(deTarjetas, [...deFijos, ...cuotas])];

  return {
    ingresosFijos: propios.filter((f) => f.tipo === "ingreso").map((f) => f.monto),
    compromisos: todos.map((p) => ({
      nombre: p.descripcion,
      monto: p.monto,
      dia: Number(p.fecha.slice(8, 10)),
    })),
  };
}
