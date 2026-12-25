import { conFrase, frase, type Nombrado } from "../regional/frases.ts";
import { sumarDias } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { cuotasPendientes, estaViva, type Deuda } from "./deudas.ts";
import { proximoVencimientoSinPagar } from "./estado-fijo.ts";
import { leerTarjetas } from "./leerTarjetas.ts";
import { monedaConocida } from "./monedas.ts";

/**
 * Lo que vence en los próximos siete días.
 *
 * Una sola lectura para el aviso de cada mañana (`avisarVencimientos.ts`) y
 * para la pantalla (`/api/finanzas/vencimientos`): si cada uno armara la suya,
 * el aviso nombraría algo que la persona no encuentra al entrar.
 *
 * Usa las mismas fechas que el Saldo Libre Real: gastos fijos sin pagar, cuotas
 * de deudas, deudas de un solo pago y tarjetas. Las compras a proveedores no
 * están: ya tienen su aviso en `lib/erp/avisar-negocio.ts`.
 */

export type Ambito = "personal" | "negocio";

/** Cuándo se avisa. Al faltar 7 días, al faltar 72 horas y el mismo día. */
export type Etapa = "7_dias" | "72_horas" | "hoy";

export type Vencimiento = Nombrado & {
  /** Distinta para cada mes: pagar el de enero no calla el de febrero. */
  clave: string;
  origen: "fijo" | "cuota" | "deuda" | "tarjeta";
  ambito: Ambito;
  /** `null`: una tarjeta con día de vencimiento pero sin saber cuánto hay que pagar. */
  monto: number | null;
  /** El total puede ser mayor: de la tarjeta solo se conocen las cuotas. */
  monto_es_piso: boolean;
  moneda: string;
  vence_el: string;
  dias: number;
  etapa: Etapa;
};

export const VENTANA_DIAS = 7;

/**
 * La etapa por tramo y no por día exacto: quien carga hoy algo que vence en 5
 * días se entera ya, y si una mañana el aviso no corre, sale a la siguiente.
 */
export function etapaDe(dias: number): Etapa | null {
  if (dias < 0 || dias > VENTANA_DIAS) return null;
  if (dias === 0) return "hoy";
  return dias <= 3 ? "72_horas" : "7_dias";
}

export type FijoFila = {
  id: string;
  descripcion: string;
  monto: number | string;
  moneda: string | null;
  dia_del_mes: number;
  pagado_hasta: string | null;
};

export type TarjetaPorVencer = Nombrado & {
  id: string;
  monto: number | null;
  es_piso: boolean;
  moneda: string;
  fecha: string;
};

/** Pura. */
export function armarVencimientos(datos: {
  hoy: string;
  ambito: Ambito;
  fijos: FijoFila[];
  deudas: (Deuda & { id: string })[];
  tarjetas: TarjetaPorVencer[];
}): Vencimiento[] {
  const { hoy, ambito } = datos;
  const hasta = sumarDias(hoy, VENTANA_DIAS);
  const salida: Vencimiento[] = [];

  const agregar = (v: Omit<Vencimiento, "ambito" | "dias" | "etapa" | "monto_es_piso">, monto_es_piso = false) => {
    const dias = Math.round((Date.parse(v.vence_el) - Date.parse(hoy)) / 86_400_000);
    const etapa = etapaDe(dias);
    if (etapa && (v.monto === null || v.monto > 0)) salida.push({ ...v, monto_es_piso, ambito, dias, etapa });
  };

  for (const d of datos.deudas) {
    if (d.estado === "saldada") continue;
    const comun = { moneda: monedaConocida(d.moneda) };
    if (estaViva(d)) {
      for (const c of cuotasPendientes([d], { desde: hoy, hasta })) {
        agregar({
          ...comun,
          clave: `cuota:${d.id}:${c.fecha}`,
          origen: "cuota",
          descripcion: c.descripcion,
          frase: c.frase,
          monto: c.monto,
          vence_el: c.fecha,
        });
      }
    } else if (d.vence_el && d.cuota_monto === null) {
      agregar({
        ...comun,
        clave: `deuda:${d.id}:${d.vence_el.slice(0, 10)}`,
        origen: "deuda",
        descripcion: d.acreedor,
        monto: Number(d.saldo_declarado),
        vence_el: d.vence_el.slice(0, 10),
      });
    }
  }

  for (const t of datos.tarjetas) {
    agregar({
      clave: `tarjeta:${t.id}:${t.fecha}`,
      origen: "tarjeta",
      descripcion: t.descripcion,
      frase: t.frase,
      monto: t.monto,
      moneda: monedaConocida(t.moneda),
      vence_el: t.fecha,
    }, t.es_piso);
  }

  for (const f of datos.fijos) {
    const monto = Number(f.monto);
    const vence_el = proximoVencimientoSinPagar({ dia_del_mes: f.dia_del_mes, pagado_hasta: f.pagado_hasta, hoy });
    const moneda = monedaConocida(f.moneda);
    // La misma cuota cargada como gasto fijo y como deuda es un solo pago.
    const repetido = salida.some(
      (v) =>
        v.moneda === moneda &&
        v.monto !== null &&
        Math.abs(v.monto - monto) <= v.monto * 0.1 &&
        Math.abs(Date.parse(v.vence_el) - Date.parse(vence_el)) <= 3 * 86_400_000 &&
        seParecen(v.descripcion, f.descripcion),
    );
    if (!repetido) agregar({ clave: `fijo:${f.id}:${vence_el}`, origen: "fijo", descripcion: f.descripcion, monto, moneda, vence_el });
  }

  return salida.sort((a, b) => a.vence_el.localeCompare(b.vence_el) || a.descripcion.localeCompare(b.descripcion));
}

/**
 * Comparten una palabra que dice de qué son. Sin esto, el alquiler y una cuota
 * del mismo monto y la misma semana se tomarían por uno, y uno quedaría sin aviso.
 */
function seParecen(a: string, b: string): boolean {
  const palabras = (s: string) =>
    new Set(
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((p) => p.length >= 4 && !["cuota", "tarjeta", "banco", "pago", "prestamo"].includes(p)),
    );
  const deB = palabras(b);
  return [...palabras(a)].some((p) => deB.has(p));
}

/** Tira si no pudo leer los fijos o las deudas: media lista pasaría por la lista completa. */
export async function leerVencimientos(
  cliente: ClienteSinTipos,
  usuarioId: string,
  ambito: Ambito,
  hoy: string,
): Promise<Vencimiento[]> {
  const [fijos, deudas, { tarjetas }] = await Promise.all([
    cliente
      .from("eos_finanzas_fijos")
      .select("id,descripcion,monto,moneda,dia_del_mes,pagado_hasta")
      .eq("usuario_id", usuarioId)
      .eq("ambito", ambito)
      .eq("tipo", "gasto")
      .eq("activo", true),
    cliente
      .from("eos_finanzas_deudas")
      .select(
        "id,acreedor,tipo,moneda,saldo_declarado,saldo_declarado_el,cuota_monto,cuota_dia,cuotas_totales,cuotas_pagadas,vence_el,estado,preocupa",
      )
      .eq("usuario_id", usuarioId)
      .eq("ambito", ambito)
      .neq("estado", "saldada"),
    leerTarjetas(cliente, usuarioId, { desde: hoy, hasta: sumarDias(hoy, VENTANA_DIAS), ambito }),
  ]);
  if (fijos.error) throw fijos.error;
  if (deudas.error) throw deudas.error;

  return armarVencimientos({
    hoy,
    ambito,
    fijos: (fijos.data ?? []) as FijoFila[],
    deudas: ((deudas.data ?? []) as (Deuda & { id: string })[]).map((d) => ({
      ...d,
      saldo_declarado: Number(d.saldo_declarado),
      cuota_monto: d.cuota_monto === null ? null : Number(d.cuota_monto),
    })),
    tarjetas: tarjetas.flatMap((t) =>
      t.proximo_vencimiento
        ? [{ id: t.id, ...conFrase(frase("pagos.tarjeta", { nombre: t.nombre ?? t.emisor })), monto: t.a_pagar, es_piso: t.a_pagar_es_piso, moneda: t.moneda, fecha: t.proximo_vencimiento }]
        : [],
    ),
  });
}
