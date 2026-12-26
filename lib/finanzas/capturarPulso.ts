import { filaDesdeResultado, type FilaHistoria } from "../kpi/historia.ts";
import { armarPanorama, tramoHastaElProximoIngreso } from "./panorama.ts";
import { codigoMoneda, soloDe } from "./monedas.ts";
import { indicadoresPersonales } from "./pulso.ts";
import { leerTarjetas } from "./leerTarjetas.ts";
import { sumarDias } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { motivo } from "../kpi/capturar.ts";
import type { Deuda } from "./deudas.ts";
import type { Fijo } from "./fijos.ts";
import { leerTodas } from "../avisos-paginas.ts";

/**
 * La foto diaria del pulso personal.
 *
 * ============================================================
 * POR QUÉ HACE FALTA GUARDARLA
 * ============================================================
 *
 * "¿Qué cambió?" no se puede contestar recalculando: el disponible real de
 * hace un mes no se puede reconstruir hoy, porque depende de compromisos que
 * ya vencieron y de un saldo que ya se movió. Sin una foto del día, la única
 * comparación posible es contra un cálculo inventado.
 *
 * Por eso esto guarda cada indicador con SU estado y SU confianza de ese día,
 * en la misma tabla que ya usa el negocio (`eos_kpi_historia_v105`). Los ids
 * llevan el prefijo `pers_`, así que no se pueden confundir con los del
 * catálogo del negocio ni aparecer en su tablero.
 *
 * ============================================================
 * CUELGA DEL CRON QUE YA EXISTE
 * ============================================================
 *
 * El plan de Vercel permite dos cron jobs y los dos están usados. Esto se
 * engancha al del briefing, igual que `capturarIndicadores`, `avisarRiesgos` y
 * el resto. La consecuencia es que la foto se saca a la hora del briefing; da
 * igual mientras sea siempre la misma hora.
 *
 * ============================================================
 * A QUIÉN
 * ============================================================
 *
 * A quien tenga Constitución Financiera. Sin ella no hay panel personal que
 * mirar, y sacarle una foto a alguien que todavía no configuró nada sería una
 * fila de ceros que después se lee como un mes malo.
 */

/** El techo por corrida, igual que el del briefing. */
const MAX_POR_EJECUCION = 200;

/** Meses completos que se miran para saber cuánto gasta normalmente. */
const MESES_DE_HISTORIA = 6;

/** Horizonte del panorama, el mismo que usa el panel. */
const HORIZONTE_DIAS = 90;

export type ResumenPulso = { usuarios: number; filas: number; fallidos: number; errores: string[] };

export async function capturarPulsoPersonal(
  admin: ClienteSinTipos,
  /** Acota la foto a una sola cuenta. Ver el mismo parámetro en `capturarIndicadores`. */
  opciones: { hoy: string; usuarioId?: string },
): Promise<ResumenPulso> {
  const resumen: ResumenPulso = { usuarios: 0, filas: 0, fallidos: 0, errores: [] };
  const { hoy } = opciones;

  let consulta = admin
    .from("eos_finanzas_politica")
    .select("usuario_id,moneda,saldo_inicial,saldo_inicial_fecha,reserva_minima,porcentaje_ahorro");
  if (opciones.usuarioId) consulta = consulta.eq("usuario_id", opciones.usuarioId);

  const { data: politicasDeclaradas, error } = await consulta;

  if (error) {
    console.error("Pulso: no se pudo listar a quién capturar:", error);
    resumen.errores.push(`No se pudo leer la Constitución Financiera: ${motivo(error)}`);
    return resumen;
  }

  /*
   * Y quien no definió su Constitución pero SÍ cargó el saldo de sus cuentas.
   *
   * Antes quedaba afuera, y con eso sin score personal aunque el briefing ya
   * usara sus cuentas, tarjetas y deudas para darle prioridades: una cuenta
   * real tenía "Gs. 5.000.000 intocables" y una tarjeta con vencimiento en el
   * briefing, y un 0 en el score todos los días.
   *
   * No se inventa nada. El saldo es el que declaró en cada cuenta, y lo que
   * solo la Constitución dice —la reserva mínima, el porcentaje de ahorro— va
   * en 0 porque no lo declaró: el disponible real es entonces lo que tiene
   * menos lo que ya está comprometido. Sin saldo declarado no se fotografía:
   * sin él, el disponible sería "menos todo lo comprometido", una alarma falsa.
   */
  const conPolitica = new Set(((politicasDeclaradas ?? []) as Record<string, unknown>[]).map((p) => p.usuario_id as string));

  let consultaCuentas = admin
    .from("eos_finanzas_cuentas")
    .select("usuario_id,moneda,saldo_declarado,saldo_declarado_el")
    .eq("ambito", "personal")
    .eq("activa", true);
  if (opciones.usuarioId) consultaCuentas = consultaCuentas.eq("usuario_id", opciones.usuarioId);

  const { data: cuentas, error: errorCuentas } = await consultaCuentas;
  if (errorCuentas) {
    console.error("Pulso: no se pudo leer las cuentas personales:", errorCuentas);
    resumen.errores.push(`No se pudo leer tus cuentas personales: ${motivo(errorCuentas)}`);
  }

  const politicas = [
    ...((politicasDeclaradas ?? []) as Record<string, unknown>[]),
    ...politicasDesdeCuentas((cuentas ?? []) as Record<string, unknown>[], hoy).filter(
      (p) => !conPolitica.has(p.usuario_id as string),
    ),
  ];

  const inicioDelMes = `${hoy.slice(0, 7)}-01`;
  const [anio, mes] = hoy.split("-").map(Number);
  const desdeHistoria = `${new Date(Date.UTC(anio, mes - 1 - MESES_DE_HISTORIA, 1)).toISOString().slice(0, 7)}-01`;
  const hasta = sumarDias(hoy, HORIZONTE_DIAS);

  for (const politica of ((politicas ?? []) as Record<string, unknown>[]).slice(0, MAX_POR_EJECUCION)) {
    const usuarioId = politica.usuario_id as string;

    try {
      const filasGuardar = await fotoDe(admin, usuarioId, politica, {
        hoy,
        hasta,
        inicioDelMes,
        desdeHistoria,
      });

      if (filasGuardar.length === 0) continue;

      // `upsert` y no `insert`: correr dos veces el mismo día tiene que dejar
      // el mismo resultado, y la segunda corrida CORRIGE a la primera si entre
      // medio la persona cargó lo que faltaba.
      const { error: errorGuardar } = await admin
        .from("eos_kpi_historia_v105")
        .upsert(filasGuardar, { onConflict: "usuario_id,indicador,moneda,fecha" });

      if (errorGuardar) {
        console.error(`Pulso: no se pudo guardar la foto de ${usuarioId}:`, errorGuardar);
        resumen.fallidos++;
        resumen.errores.push(`No se pudo guardar la foto: ${motivo(errorGuardar)}`);
        continue;
      }

      resumen.usuarios++;
      resumen.filas += filasGuardar.length;
    } catch (e) {
      // Un usuario que falla no frena a los demás: perder la foto de hoy de
      // una persona es un hueco en su serie; abortar el recorrido es un hueco
      // en la de todos.
      console.error(`Pulso: falló la captura de ${usuarioId}:`, e);
      resumen.fallidos++;
      resumen.errores.push(`Falló el cálculo de tu situación personal: ${motivo(e)}`);
    }
  }

  return resumen;
}

async function fotoDe(
  admin: ClienteSinTipos,
  usuarioId: string,
  politica: Record<string, unknown>,
  fechas: { hoy: string; hasta: string; inicioDelMes: string; desdeHistoria: string },
): Promise<FilaHistoria[]> {
  const { hoy, hasta, inicioDelMes, desdeHistoria } = fechas;
  const moneda = codigoMoneda(politica.moneda as string | null, "PYG");

  const [movimientosRes, conciliacionesRes, fijosRes, deudasRes, objetivosRes, lectura] =
    await Promise.all([
      // Todos, no los últimos seis meses: el saldo parte de una fecha que puede
      // ser anterior, y lo que faltara daría otro número que el del Inicio.
      leerTodas((a, b) =>
        admin
          .from("eos_movimientos_financieros")
          .select("tipo,monto,moneda,fecha,descripcion")
          .eq("ambito", "personal")
          .eq("usuario_id", usuarioId)
          .order("fecha", { ascending: true })
          .order("id")
          .range(a, b),
      ),
      admin
        .from("eos_finanzas_conciliaciones")
        .select("fecha,saldo_declarado")
        .eq("usuario_id", usuarioId),
      admin
        .from("eos_finanzas_fijos")
        .select("tipo,descripcion,monto,moneda,dia_del_mes,pagado_hasta")
        .eq("ambito", "personal")
        .eq("usuario_id", usuarioId)
        .eq("activo", true),
      admin
        .from("eos_finanzas_deudas")
        .select("acreedor,tipo,moneda,saldo_declarado,cuota_monto,cuota_dia,cuotas_totales,cuotas_pagadas,vence_el,estado")
        .eq("ambito", "personal")
        .eq("usuario_id", usuarioId)
        .neq("estado", "saldada"),
      admin
        .from("eos_goals")
        .select("valor_actual,meses_cobertura,clase,estado,tipo_medicion")
        .eq("ambito", "personal")
        .eq("usuario_id", usuarioId)
        .eq("estado", "activo"),
      leerTarjetas(admin, usuarioId, { desde: hoy, hasta }),
    ]);

  const movimientos = soloDe(filas(movimientosRes.data), moneda).map((m) => ({
    tipo: m.tipo as "ingreso" | "gasto" | "compromiso",
    monto: num(m.monto),
    fecha: m.fecha as string,
    descripcion: (m.descripcion as string | null) ?? null,
  }));

  // Sin un solo movimiento no hay pulso que fotografiar: sería una fila de
  // ceros que después se lee como un mes malo. Con el saldo de sus cuentas
  // declarado sí lo hay: el disponible real sale de ese saldo.
  if (movimientos.length === 0 && !politica.desde_cuentas) return [];

  const deudas = soloDe(filas(deudasRes.data) as unknown as Deuda[], moneda).map((d) => ({
    ...d,
    saldo_declarado: num(d.saldo_declarado),
    cuota_monto: d.cuota_monto === null ? null : num(d.cuota_monto),
  }));

  const panorama = armarPanorama({
    hoy,
    hasta,
    saldoInicial: num(politica.saldo_inicial),
    saldoInicialFecha: politica.saldo_inicial_fecha as string,
    reservaMinima: num(politica.reserva_minima),
    movimientos,
    conciliaciones: filas(conciliacionesRes.data).map((c) => ({
      fecha: c.fecha as string,
      saldo_declarado: num(c.saldo_declarado),
    })),
    fijos: soloDe(filas(fijosRes.data), moneda).map<Fijo>((f) => ({
      tipo: f.tipo === "ingreso" ? "ingreso" : "gasto",
      descripcion: f.descripcion as string,
      monto: num(f.monto),
      dia_del_mes: f.dia_del_mes as number,
      pagado_hasta: (f.pagado_hasta as string | null | undefined) ?? null,
    })),
    deudas,
    obligacionesTarjeta: soloDe(lectura.obligaciones, moneda),
  });

  // El mismo tramo que el panel y el pulso. Si la foto usara otra regla, la
  // historia contaría una mejora que fue de dónde se miró y no de la plata.
  const { total: comprometido } = tramoHastaElProximoIngreso(panorama, hoy);

  const ingresoDelMes = movimientos
    .filter((m) => m.tipo === "ingreso" && m.fecha >= inicioDelMes && m.fecha <= hoy)
    .reduce((t, m) => t + m.monto, 0);

  const gastoDelMes = movimientos
    .filter((m) => m.tipo === "gasto" && m.fecha >= inicioDelMes && m.fecha <= hoy)
    .reduce((t, m) => t + m.monto, 0);

  const porcentajeAhorro = num(politica.porcentaje_ahorro);
  const reserva = num(politica.reserva_minima);
  const disponibleReal =
    panorama.saldoActual - comprometido - reserva - (panorama.aplicado.ingresos * porcentajeAhorro) / 100;

  const gastoHabitual = medianaDeMeses(movimientos, desdeHistoria, inicioDelMes);

  const objetivos = filas(objetivosRes.data);
  const fondo = objetivos.find((g) => g.clase === "fondo_emergencia");

  const mesesCubiertos =
    fondo && gastoHabitual !== null && gastoHabitual > 0
      ? Math.round((num(fondo.valor_actual) / gastoHabitual) * 100) / 100
      : null;

  const resultados = indicadoresPersonales({
    hoy,
    moneda,
    periodo: { desde: inicioDelMes, hasta: hoy },
    disponibleReal: redondear(disponibleReal),
    gastoHabitualMensual: gastoHabitual,
    gastoDelMes: redondear(gastoDelMes),
    ingresoDelMes: redondear(ingresoDelMes),
    deudaTotal: redondear(deudas.reduce((t, d) => t + d.saldo_declarado, 0)),
    cuotasMensuales: redondear(
      deudas.reduce((t, d) => t + (d.cuota_monto ?? 0), 0) +
        soloDe(lectura.tarjetas, moneda).reduce((t, x) => t + (x.a_pagar ?? 0), 0),
    ),
    porcentajeAhorroDeclarado: porcentajeAhorro,
    mesesCubiertos,
    mesesElegidos: fondo?.meses_cobertura === undefined ? null : Number(fondo.meses_cobertura),
    utilizacionMaxima:
      lectura.tarjetas.length === 0
        ? null
        : Math.max(...lectura.tarjetas.map((x) => x.utilizacion ?? 0)) || null,
  });

  return resultados.map((r) => filaDesdeResultado(usuarioId, hoy, r));
}

/**
 * Una política mínima armada desde las cuentas personales con saldo declarado,
 * para quien no definió su Constitución Financiera.
 *
 * La moneda es la de más cuentas; el saldo, la suma de las de esa moneda; la
 * fecha, la declaración más reciente —los movimientos anteriores a ella ya
 * están en el saldo, y contarlos de nuevo inflaría o vaciaría el disponible—.
 * Reserva y ahorro en 0: no los declaró, y ponerles otro número sería elegir
 * por la persona.
 */
export function politicasDesdeCuentas(cuentas: Record<string, unknown>[], hoy: string): Record<string, unknown>[] {
  const porUsuario = new Map<string, Record<string, unknown>[]>();
  for (const c of cuentas) {
    if (c.saldo_declarado === null || c.saldo_declarado === undefined) continue;
    const lista = porUsuario.get(c.usuario_id as string) ?? [];
    lista.push(c);
    porUsuario.set(c.usuario_id as string, lista);
  }

  return [...porUsuario].map(([usuarioId, suyas]) => {
    const cuenta = new Map<string, number>();
    for (const c of suyas) {
      const m = codigoMoneda(c.moneda as string | null, "PYG");
      cuenta.set(m, (cuenta.get(m) ?? 0) + 1);
    }
    const moneda = [...cuenta].sort((a, b) => b[1] - a[1])[0][0];
    const deEsa = suyas.filter((c) => codigoMoneda(c.moneda as string | null, "PYG") === moneda);
    const fechas = deEsa.map((c) => String(c.saldo_declarado_el ?? "").slice(0, 10)).filter(Boolean).sort();

    return {
      usuario_id: usuarioId,
      moneda,
      saldo_inicial: deEsa.reduce((t, c) => t + num(c.saldo_declarado), 0),
      saldo_inicial_fecha: fechas[fechas.length - 1] ?? hoy,
      reserva_minima: 0,
      porcentaje_ahorro: 0,
      desde_cuentas: true,
    };
  });
}

/** La mediana de gasto de los meses anteriores completos. */
function medianaDeMeses(
  movimientos: { tipo: string; monto: number; fecha: string }[],
  desdeHistoria: string,
  inicioDelMes: string,
): number | null {
  const porMes = new Map<string, number>();

  for (const m of movimientos) {
    if (m.tipo !== "gasto" || m.fecha < desdeHistoria || m.fecha >= inicioDelMes) continue;
    const clave = m.fecha.slice(0, 7);
    porMes.set(clave, (porMes.get(clave) ?? 0) + m.monto);
  }

  const valores = [...porMes.values()].sort((a, b) => a - b);
  if (valores.length === 0) return null;

  const medio = Math.floor(valores.length / 2);
  return valores.length % 2 === 1
    ? valores[medio]
    : redondear((valores[medio - 1] + valores[medio]) / 2);
}

function filas(data: unknown): Record<string, unknown>[] {
  return (data ?? []) as Record<string, unknown>[];
}

function num(valor: unknown): number {
  const n = typeof valor === "string" ? Number(valor) : Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function redondear(valor: number): number {
  return Number.isFinite(valor) ? Math.round(valor * 100) / 100 : 0;
}
