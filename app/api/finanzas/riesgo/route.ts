import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { hoyEnParaguay, sumarDias } from "@/lib/fecha";
import { leerTarjetas } from "@/lib/finanzas/leerTarjetas";
import { armarPanorama } from "@/lib/finanzas/panorama";
import { codigoMoneda } from "@/lib/finanzas/monedas";
import { detectarRiesgo, redactarAviso } from "@/lib/finanzas/riesgo";
import {
  detectarRiesgosNegocio,
  redactarRiesgoNegocio,
  type GastoHistorico,
  type ProductoStock,
  type VentaACobrar,
} from "@/lib/erp/riesgos-negocio";
import { formatearMonto } from "@/lib/finanzas/formato";
import { trazarBanda } from "@/lib/finanzas/trayectoria";
import { compararTrayectorias, ocurrenciasMensuales, ocurrenciaUnica, type Gemelo } from "@/lib/finanzas/gemelo";
import type { Deuda } from "@/lib/finanzas/deudas";
import type { Fijo } from "@/lib/finanzas/fijos";
import type { Panorama } from "@/lib/finanzas/panorama";
import { exigirModulo } from "@/lib/modulos/acceso";
import { leerTodas } from "@/lib/avisos-paginas";

export const dynamic = "force-dynamic";

/** Ventana de aviso: más lejos que esto todavía no es un problema. */
const HORIZONTE_DIAS = 45;

/**
 * Todo lo que hace falta para la curva de saldo, leído una vez.
 *
 * El GET y el POST (el "gemelo digital", ítem 16 del documento EOS 2030)
 * parten del MISMO panorama: si cada uno lo armara por su lado, la
 * simulación podría comparar contra un disponible distinto del que la
 * pantalla acaba de mostrar — el mismo motivo por el que `pulso/route.ts`
 * comparte `armarPulso` entre sus dos métodos.
 */
async function armarPanoramaPersonal(): Promise<
  | { respuesta: NextResponse }
  | {
      hoy: string;
      hasta: string;
      moneda: string;
      panorama: Panorama;
      usuarioId: string;
      fijosData: FilaFijo[];
    }
> {
  const puerta = await exigirModulo("dashboard");
  if (puerta.respuesta) return { respuesta: puerta.respuesta };

  const supabase = await createClient();
  const user = { id: puerta.usuarioId };

  const hoy = hoyEnParaguay();
  const hasta = sumarDias(hoy, HORIZONTE_DIAS);

  const [politicaRes, movimientosRes, conciliacionesRes, fijosRes, deudasRes] = await Promise.all([
    supabase
      .from("eos_finanzas_politica")
      .select("moneda,saldo_inicial,saldo_inicial_fecha,reserva_minima")
      .eq("usuario_id", user.id)
      .maybeSingle(),
    leerTodas((a, b) =>
      supabase
        .from("eos_movimientos_financieros")
        .select("tipo,monto,moneda,fecha,descripcion")
        .eq("usuario_id", user.id)
        .eq("ambito", "personal")
        .order("fecha", { ascending: true })
        .order("id")
        .range(a, b),
    ),
    supabase
      .from("eos_finanzas_conciliaciones")
      .select("fecha,saldo_declarado")
      .eq("usuario_id", user.id)
      .order("fecha", { ascending: true }),
    supabase
      .from("eos_finanzas_fijos")
      .select("tipo,descripcion,monto,moneda,dia_del_mes,pagado_hasta")
      .eq("usuario_id", user.id)
      .eq("ambito", "personal")
      .eq("activo", true),
    supabase
      .from("eos_finanzas_deudas")
      .select(
        "acreedor,tipo,moneda,saldo_declarado,saldo_declarado_el,cuota_monto,cuota_dia,cuotas_totales,cuotas_pagadas,vence_el,estado,preocupa",
      )
      .eq("ambito", "personal")
      .eq("usuario_id", user.id)
      .neq("estado", "saldada"),
  ]);

  const politica = politicaRes.data as {
    moneda: string;
    saldo_inicial: number | string;
    saldo_inicial_fecha: string;
    reserva_minima: number | string;
  } | null;

  // Sin Constitución Financiera no hay punto de partida. EOS no inventa un
  // saldo para poder alarmar: informa que todavía no está configurado.
  if (!politica) {
    return { respuesta: NextResponse.json({ configurado: false, riesgo: null }, { headers: noStore() }) };
  }

  /*
   * El aviso mira SOLO la moneda principal.
   *
   * Antes miraba todo junto: los dólares del ahorro entraban al mismo saldo
   * que los guaraníes del día a día, y el aviso podía decir "te alcanza"
   * porque el faltante en guaraníes quedaba tapado por dólares que no se van a
   * vender. Es el mismo error que tenía el panel y por el que el panel y la
   * alerta daban números distintos sobre la misma plata.
   *
   * Que sea solo la principal y no una alerta por moneda es una decisión de
   * alcance: el aprieto que EOS avisa es el de la plata con la que se vive.
   * Una alerta por cada moneda necesita además su propia deduplicación, y sin
   * eso serían tres sustos por el mismo mes.
   */
  const principal = codigoMoneda(politica.moneda, "PYG");
  const deLaPrincipal = <T extends { moneda?: string | null }>(filas: T[]) =>
    filas.filter((f) => codigoMoneda(f.moneda, principal) === principal);

  /*
   * Las tarjetas, en la misma línea de tiempo que todo lo demás.
   *
   * El pago del resumen es lo que SALE del bolsillo; las compras en cuotas ya
   * están adentro de ese pago y no se proyectan aparte. leerTarjetas lo
   * resuelve en un solo lugar para las cinco pantallas, y armarPanorama las
   * pasa por el mismo filtro de duplicados que las cuotas de deuda.
   */
  const { obligaciones: deTarjetas } = await leerTarjetas(supabase, user.id, {
    desde: hoy,
    hasta,
  });
  const panorama = armarPanorama({
    hoy,
    hasta,
    obligacionesTarjeta: deTarjetas,
    saldoInicial: num(politica.saldo_inicial),
    saldoInicialFecha: politica.saldo_inicial_fecha,
    reservaMinima: num(politica.reserva_minima),
    movimientos: deLaPrincipal((movimientosRes.data ?? []) as Fila[]).map((m) => ({
      tipo: m.tipo as "ingreso" | "gasto" | "compromiso",
      monto: num(m.monto),
      fecha: m.fecha,
      descripcion: m.descripcion,
    })),
    conciliaciones: ((conciliacionesRes.data ?? []) as { fecha: string; saldo_declarado: number | string }[]).map(
      (c) => ({ fecha: c.fecha, saldo_declarado: num(c.saldo_declarado) }),
    ),
    fijos: deLaPrincipal((fijosRes.data ?? []) as FilaFijo[]).map<Fijo>((f) => ({
      tipo: f.tipo === "ingreso" ? "ingreso" : "gasto",
      descripcion: f.descripcion,
      monto: num(f.monto),
      dia_del_mes: f.dia_del_mes,
      pagado_hasta: (f.pagado_hasta as string | null | undefined) ?? null,
    })),
    deudas: deLaPrincipal((deudasRes.data ?? []) as unknown as Deuda[]).map((d) => ({
      ...d,
      saldo_declarado: num(d.saldo_declarado),
      cuota_monto: d.cuota_monto === null ? null : num(d.cuota_monto),
    })),
  });

  return {
    hoy,
    hasta,
    moneda: principal,
    panorama,
    usuarioId: user.id,
    fijosData: (fijosRes.data ?? []) as FilaFijo[],
  };
}

/**
 * ¿Se viene un aprieto?
 *
 * Devuelve `{ riesgo: null }` la mayoría de los días, y eso es el éxito, no la
 * falta de resultado: la fase 3 de la hoja de ruta pide que EOS avise antes de
 * que el problema exista, no que encuentre problemas.
 */
export async function GET() {
  // La curva del saldo es parte del panel, no del aviso: quien contrató el
  // panel tiene que poder ver cómo viene su mes. Lo que se contrata aparte es
  // que EOS AVISE sin que entres, y eso vive en el cron (`avisarRiesgos`).
  const armado = await armarPanoramaPersonal();
  if ("respuesta" in armado) return armado.respuesta;

  const { hoy, hasta, moneda: principal, panorama, usuarioId, fijosData } = armado;
  const supabase = await createClient();
  const user = { id: usuarioId };

  const riesgo = detectarRiesgo({
    hoy,
    saldoActual: panorama.saldoActual,
    reservaMinima: panorama.reservaMinima,
    egresos: panorama.egresos,
    ingresos: panorama.ingresos,
  });

  /*
   * La curva, con un rango.
   *
   * `esperado` es la MISMA línea de siempre —la que usa `detectarRiesgo` de
   * arriba, para que la pantalla y el aviso nunca se contradigan—. `piso` y
   * `techo` son nuevos (punto 17 del documento EOS 2030, "Predictive Cash
   * Flow"): qué tan mal y qué tan bien puede salir, usando la confianza que
   * cada movimiento proyectado YA trae. Ver el comentario largo en
   * `trazarBanda`.
   */
  const banda = trazarBanda({
    hoy,
    hasta,
    saldoActual: panorama.saldoActual,
    reservaMinima: panorama.reservaMinima,
    egresos: panorama.egresos,
    ingresos: panorama.ingresos,
  });
  const trayectoria = banda.esperado;

  /*
   * Los riesgos del negocio salen por la MISMA ruta que los de la caja.
   *
   * Si la pantalla y el correo se calcularan por caminos distintos, el usuario
   * recibiría un aviso que no coincide con lo que ve al entrar — y entonces no
   * le cree a ninguno de los dos. Es la misma lección que ya está escrita en
   * `lib/finanzas/avisarRiesgos` sobre la moneda principal.
   *
   * Se leen con la sesión del usuario, así que la RLS los filtra sola: acá no
   * hace falta el cliente de servicio.
   */
  const [productos, ventasACobrar, gastos] = await Promise.all([
    supabase
      .from("eos_erp_productos")
      .select("id,nombre,stock_actual,stock_minimo,controla_stock,activo")
      .eq("usuario_id", user.id)
      .eq("activo", true)
      .eq("controla_stock", true),
    supabase
      .from("eos_erp_ventas")
      .select("id,fecha,total,moneda")
      .eq("usuario_id", user.id)
      .is("movimiento_id", null)
      .not("estado", "in", '("anulada","cobrada")'),
    /*
     * El historial de egresos, para saber qué es normal en cada categoría.
     *
     * Trece meses y no tres: la condición que apaga el aviso del seguro anual
     * es haber visto el pago del año pasado, y con una ventana corta ese
     * precedente no existe nunca. Ver `lib/erp/gasto-anormal.ts`.
     */
    leerTodas((a, b) =>
      supabase
        .from("eos_movimientos_financieros")
        .select("id,fecha,monto,moneda,categoria,descripcion,recurrente")
        .eq("usuario_id", user.id)
        .eq("ambito", "personal")
        .eq("tipo", "gasto")
        .gte("fecha", sumarDias(hoy, -400))
        .order("fecha", { ascending: true })
        .order("id")
        .range(a, b),
    ),
  ]);

  const riesgosNegocio = detectarRiesgosNegocio({
    hoy,
    productos: ((productos.data ?? []) as ProductoStock[]).map((p) => ({
      ...p,
      stock_actual: Number(p.stock_actual ?? 0),
      stock_minimo: Number(p.stock_minimo ?? 0),
    })),
    ventasACobrar: ((ventasACobrar.data ?? []) as VentaACobrar[]).map((v) => ({
      ...v,
      total: Number(v.total ?? 0),
    })),
    gastos: ((gastos.data ?? []) as GastoHistorico[]).map((g) => ({
      ...g,
      monto: Number(g.monto ?? 0),
    })),
    /*
     * Lo que el usuario ya declaró que se repite no puede sorprenderlo.
     *
     * Sin filtrar por moneda, al revés que el resto del cálculo: un gasto fijo
     * declarado en dólares igual demuestra que la persona lo tenía anotado, y
     * eso es lo único que se le está preguntando a esta lista.
     *
     * `eos_finanzas_fijos` no tiene categoría, solo descripción; el detector
     * acepta cualquiera de las dos.
     */
    fijos: fijosData.map((f) => ({
      categoria: null,
      descripcion: f.descripcion ?? null,
    })),
  });

  return NextResponse.json(
    {
      configurado: true,
      moneda: principal,
      riesgo,
      aviso: riesgo ? redactarAviso(riesgo, principal) : null,
      // Vacío la mayoría de los días, igual que `riesgo`. Eso es el éxito.
      negocio: riesgosNegocio.map((r) => ({
        ...r,
        aviso: redactarRiesgoNegocio(r, formatearMonto),
      })),
      trayectoria,
      // Solo el piso y el techo: el `esperado` ya viaja como `trayectoria` y
      // mandarlo dos veces duplicaría el payload sin decir nada nuevo.
      banda: { piso: banda.piso, techo: banda.techo },
      // Sirve para que la interfaz pueda decir "miré los próximos 45 días" en
      // vez de dejar al usuario adivinando qué tan lejos alcanza la promesa.
      horizonte: { desde: hoy, hasta },
    },
    { headers: noStore() },
  );
}

/**
 * El gemelo digital: "¿cómo se ve mi plata si tomo esta cuota?"
 *
 * Nivel 2 de autonomía ("preparar y recomendar"): es una simulación pura
 * sobre una copia del panorama, igual que `escenarios.ts`. No escribe nada,
 * no registra ningún compromiso — preguntarlo no puede dejar un gasto fijo
 * que nadie cargó.
 */
export async function POST(request: Request) {
  const armado = await armarPanoramaPersonal();
  if ("respuesta" in armado) return armado.respuesta;

  const { hoy, hasta, moneda, panorama } = armado;

  let body: {
    tipo?: unknown;
    descripcion?: unknown;
    monto?: unknown;
    dia_del_mes?: unknown;
    frecuencia?: unknown;
    fecha?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400, headers: noStore() });
  }

  const tipo = body.tipo === "ingreso" ? "ingreso" : "gasto";
  const monto = Number(body.monto);
  if (!Number.isFinite(monto) || monto <= 0) {
    return NextResponse.json({ error: "Decime cuánto es." }, { status: 400, headers: noStore() });
  }

  const descripcion =
    typeof body.descripcion === "string" && body.descripcion.trim() !== ""
      ? body.descripcion.trim().slice(0, 120)
      : "Lo que estás pensando agregar";

  // Dos formas de caer: todos los meses (una cuota) o una sola vez (una
  // compra grande, un ingreso puntual). Ver el comentario de cabecera de
  // `ocurrenciaUnica` en gemelo.ts sobre por qué hacía falta la segunda.
  const esUnica = body.frecuencia === "unica";

  let ocurrencias: ReturnType<typeof ocurrenciasMensuales>;
  if (esUnica) {
    const fecha = typeof body.fecha === "string" ? body.fecha : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      return NextResponse.json({ error: "Decime en qué fecha caería." }, { status: 400, headers: noStore() });
    }
    ocurrencias = ocurrenciaUnica({ tipo, descripcion, monto, fecha, desde: hoy, hasta });
    if (ocurrencias.length === 0) {
      return NextResponse.json(
        { error: `Esa fecha tiene que estar entre ${hoy} y ${hasta}.` },
        { status: 400, headers: noStore() },
      );
    }
  } else {
    const diaCrudo = Number(body.dia_del_mes);
    const diaDelMes = Number.isFinite(diaCrudo) ? Math.min(31, Math.max(1, Math.round(diaCrudo))) : 10;
    ocurrencias = ocurrenciasMensuales({ tipo, descripcion, monto, diaDelMes, desde: hoy, hasta });
  }

  const gemelo: Gemelo = compararTrayectorias({
    hoy,
    hasta,
    saldoActual: panorama.saldoActual,
    reservaMinima: panorama.reservaMinima,
    egresos: panorama.egresos,
    ingresos: panorama.ingresos,
    egresosHipotetica: tipo === "gasto" ? [...panorama.egresos, ...ocurrencias] : panorama.egresos,
    ingresosHipotetica: tipo === "ingreso" ? [...panorama.ingresos, ...ocurrencias] : panorama.ingresos,
  });

  return NextResponse.json({ moneda, gemelo, horizonte: { desde: hoy, hasta } }, { headers: noStore() });
}

type Fila = {
  tipo: string;
  monto: number | string;
  moneda: string | null;
  fecha: string;
  descripcion: string | null;
};
type FilaFijo = {
  tipo: string;
  descripcion: string;
  monto: number | string;
  moneda: string | null;
  dia_del_mes: number;
  pagado_hasta?: string | null;
};

function num(valor: number | string | null | undefined): number {
  const n = typeof valor === "string" ? Number(valor) : (valor ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}
