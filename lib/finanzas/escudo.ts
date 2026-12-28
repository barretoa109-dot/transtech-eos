import { sumarDias } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { monedaConocida } from "./monedas.ts";
import { detectarSeries, normalizarDescripcion } from "./recurrencia.ts";

/**
 * Escudo Anti-Comisiones: los cobros que conviene mirar dos veces.
 *
 * Cuatro cosas, sobre los gastos que EOS ya tiene:
 *
 *   debito_duplicado  el mismo cobro, por el mismo monto, dos veces en un día
 *   cobro_repetido    algo que se cobra una vez por mes y este mes vino dos
 *   suscripcion       se cobra todos los meses y no está entre lo declarado
 *   comision          un cargo del banco que es nuevo o subió
 *
 * EOS no ve el banco: ve lo que se anotó, se leyó de un extracto o llegó por
 * correo. Un "duplicado" puede ser un gasto anotado dos veces, así que esto
 * señala y la persona decide. Nunca borra ni corrige un movimiento.
 */

export type Ambito = "personal" | "negocio";
export type TipoHallazgo = "debito_duplicado" | "cobro_repetido" | "suscripcion" | "comision";

export type GastoEscudo = {
  id: string;
  /** Negativo: una devolución (v141). */
  monto: number;
  moneda: string;
  fecha: string;
  descripcion: string | null;
  categoria: string | null;
  recurrente: boolean;
  /** Si es el pago de un gasto fijo declarado. */
  fijo_id: string | null;
};

export type Hallazgo = {
  /** Estable: descartarlo una vez lo calla para siempre. */
  clave: string;
  tipo: TipoHallazgo;
  descripcion: string;
  moneda: string;
  /** Lo que está en juego: el cobro de más, la cuota mensual o el cargo. */
  monto: number;
  /** Solo en `suscripcion`: lo que se va en doce meses a este ritmo. */
  por_anio: number | null;
  /** Solo en `comision`: lo que se cobraba antes. `null` si es la primera vez. */
  habitual: number | null;
  /** La fecha del último cobro. */
  fecha: string;
  movimientos: string[];
  /** La fecha de cada uno de esos movimientos, en el mismo orden. */
  fechas: string[];
};

/** Un cobro que el Escudo hubiera señalado y que ya se devolvió. */
export type Vuelta = {
  descripcion: string;
  tipo: TipoHallazgo;
  moneda: string;
  monto: number;
  fecha: string;
  volvio_el: string;
};

export type Escudo = {
  hallazgos: Hallazgo[];
  /** Todo lo pagado en cargos del banco en los últimos 90 días, por moneda. */
  comisiones_90_dias: { moneda: string; total: number; cantidad: number }[];
  /** La plata que volvió de cobros así, en el historial que se mira. No dice por qué volvió. */
  volvio: { totales: { moneda: string; total: number }[]; cobros: Vuelta[] };
};

/** Más viejo que esto, un cobro de más ya no se señala. */
const VENTANA_HALLAZGOS = 60;
/** Cuánto historial hace falta para saber qué es lo habitual. */
export const HISTORIAL_DIAS = 210;
/** Un cargo es inusual cuando sube al menos esto contra lo habitual. */
const SUBA_COMISION = 1.3;

/**
 * Cargos que cobra un banco, una tarjeta o una billetera. `normalizarDescripcion`
 * ya sacó acentos, números y mayúsculas.
 */
const CARGO =
  /\b(comision(es)?|mantenimiento (de )?(la )?(cuenta|tarjeta|caja)|cargos? (por|bancarios?|administrativos?|financieros?)|gastos? (administrativos?|bancarios?)|costo (de )?(transferencia|mantenimiento|emision)|interes(es)? (moratorios?|punitorios?|por mora|por atraso)|(cargo|recargo|multa) por (mora|atraso)|emision de (extracto|tarjeta|chequera)|renovacion (de )?tarjeta|seguro (de )?(vida )?(cancelacion|saldo)( de)?( deuda)?)\b/;
/** Una comisión que se le paga a una persona no es un cargo del banco. */
const NO_ES_CARGO = /\b(vendedor(a|es|as)?|ventas?|emplead[oa]s?|cobrador(a|es)?|agentes?|referid[oa]s?|inmobiliaria)\b/;

/** Nombres que no dicen de quién es el cobro: dos iguales pueden ser cosas distintas. */
const GENERICO =
  /^(gastos?|pagos?|compras?|varios|otros?|transferencias?|retiros?|extraccion(es)?|debitos?|efectivo|movimientos?|transferencia enviada|pago qr|qr|pos|compra pos)$/;

/** Cómo llama un banco o un comercio a la plata que devuelve. */
const DEVUELVE = /\b(devoluci(on|ones)|revers(o|a|ion)|extorno|reembolso|reintegro|anulacion)\b/;
/** Lo que acompaña a esas palabras sin decir de qué cobro se trata. */
const RELLENO = /\b(de|del|la|el|por|a|en|compras?|cobros?|debitos?|pagos?|operacion|transaccion|cuenta|tarjeta)\b/g;
/** Una devolución que no nombra el cobro solo se une a uno de estos días para atrás. */
const DIAS_SIN_NOMBRE = 60;

export function esDevolucion(descripcion: string | null): boolean {
  return DEVUELVE.test(normalizarDescripcion(descripcion));
}

export function esCargoDelBanco(g: Pick<GastoEscudo, "descripcion" | "categoria">): boolean {
  const texto = `${normalizarDescripcion(g.descripcion)} ${normalizarDescripcion(g.categoria)}`;
  return CARGO.test(texto) && !NO_ES_CARGO.test(texto);
}

/** Pura. `declarados`: nombres de fijos, deudas y tarjetas que la persona ya cargó. */
export function detectarEscudo(datos: { hoy: string; gastos: GastoEscudo[]; declarados: string[] }): Escudo {
  const { hoy } = datos;
  const desde = sumarDias(hoy, -VENTANA_HALLAZGOS);
  const { vivos: gastos, pares } = separarDevueltos(datos.gastos.filter((g) => g.fecha <= hoy));
  const hallazgos = buscarCobrosDeMas(gastos, desde);
  const cargos = gastos.filter(esCargoDelBanco);
  const idsCargos = new Set(cargos.map((c) => c.id));

  hallazgos.push(
    ...buscarSuscripciones(
      gastos.filter((g) => !idsCargos.has(g.id)),
      datos.declarados,
      hoy,
    ),
  );

  return {
    hallazgos: hallazgos.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.clave.localeCompare(b.clave)),
    comisiones_90_dias: sumarCargos(cargos, sumarDias(hoy, -90)),
    volvio: sumarVueltas(gastos, pares),
  };
}

/** Los cobros dobles, los repetidos y los cargos inusuales. */
function buscarCobrosDeMas(gastos: GastoEscudo[], desde: string): Hallazgo[] {
  const hallazgos: Hallazgo[] = [];
  const idsCargos = new Set(gastos.filter(esCargoDelBanco).map((c) => c.id));

  for (const items of agrupar(gastos).values()) {
    const nombre = normalizarDescripcion(items[0].descripcion);
    const duplicados = nombre.length < 3 || GENERICO.test(nombre) ? [] : buscarDuplicados(items, desde);
    hallazgos.push(...duplicados);

    if (nombre.length >= 3 && !GENERICO.test(nombre)) {
      // Lo que ya salió como duplicado no se vuelve a contar como repetido.
      const contados = new Set(duplicados.map((d) => d.movimientos[1]));
      const limpios = items.filter((i) => !contados.has(i.id));
      const repetido = buscarRepetido(limpios, desde);
      if (repetido) hallazgos.push(repetido);
    }

    if (idsCargos.has(items[0].id)) {
      const cargo = buscarCargoInusual(items.filter((i) => idsCargos.has(i.id)), desde);
      if (cargo) hallazgos.push(cargo);
    }
  }

  return hallazgos;
}

type Par = { cobro: GastoEscudo; volvioEl: string };

/** Un cobro que ya se devolvió no es un problema: se sacan los dos. */
function separarDevueltos(gastos: GastoEscudo[]): { vivos: GastoEscudo[]; pares: Par[] } {
  const orden = (a: GastoEscudo, b: GastoEscudo) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id);
  const vivos = gastos.filter((g) => g.monto > 0).sort(orden);
  const pares: Par[] = [];

  for (const d of gastos.filter((g) => g.monto < 0).sort(orden)) {
    const nombre = normalizarDescripcion(d.descripcion);
    const iguales = vivos.filter((c) => c.monto === -d.monto && c.moneda === d.moneda && c.fecha <= d.fecha);
    let cobro = iguales.findLast((c) => seNombranIgual(normalizarDescripcion(c.descripcion), nombre));

    // "Reverso de compra" no dice cuál: solo vale si no hay dos cobros distintos que puedan ser.
    if (!cobro && DEVUELVE.test(nombre) && !nombre.replace(DEVUELVE, "").replace(RELLENO, "").trim()) {
      const cerca = iguales.filter((c) => diasEntre(c.fecha, d.fecha) <= DIAS_SIN_NOMBRE);
      if (new Set(cerca.map((c) => normalizarDescripcion(c.descripcion))).size === 1) cobro = cerca[cerca.length - 1];
    }

    if (!cobro) continue;
    vivos.splice(vivos.indexOf(cobro), 1);
    pares.push({ cobro, volvioEl: d.fecha });
  }

  return { vivos, pares };
}

/**
 * Lo que volvió de un cobro que el Escudo hubiera señalado el día de la
 * devolución. Devolver una camisa no cuenta: ese cobro no estaba de más.
 */
function sumarVueltas(vivos: GastoEscudo[], pares: Par[]): Escudo["volvio"] {
  const cobros: Vuelta[] = [];
  const totales = new Map<string, number>();

  pares.forEach(({ cobro, volvioEl }, i) => {
    // Como estaba ese día: lo que se devolvió antes ya no está, lo que se devolvió después sí.
    const entonces = [...vivos, ...pares.slice(i).map((p) => p.cobro)]
      .filter((g) => g.fecha <= volvioEl)
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
    const h = buscarCobrosDeMas(entonces, sumarDias(volvioEl, -VENTANA_HALLAZGOS)).find((x) =>
      x.movimientos.includes(cobro.id),
    );
    if (!h) return;
    const { moneda, monto, fecha } = cobro;
    cobros.push({ descripcion: cobro.descripcion ?? "", tipo: h.tipo, moneda, monto, fecha, volvio_el: volvioEl });
    totales.set(moneda, Math.round(((totales.get(moneda) ?? 0) + monto) * 100) / 100);
  });

  return { totales: [...totales].map(([moneda, total]) => ({ moneda, total })), cobros: cobros.reverse() };
}

function agrupar(gastos: GastoEscudo[]): Map<string, GastoEscudo[]> {
  const grupos = new Map<string, GastoEscudo[]>();
  for (const g of gastos) {
    const clave = `${g.moneda}:${normalizarDescripcion(g.descripcion)}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), g]);
  }
  return grupos;
}

function buscarDuplicados(items: GastoEscudo[], desde: string): Hallazgo[] {
  const salida: Hallazgo[] = [];

  for (let i = 1; i < items.length; i += 1) {
    const [antes, despues] = [items[i - 1], items[i]];
    if (despues.fecha < desde || despues.monto !== antes.monto) continue;
    if (despues.fecha !== antes.fecha) continue;

    /*
     * Dos pasajes o dos cafés en un día no son un duplicado. Si ese mismo cobro
     * aparece en tres días o más alrededor de esa fecha, es una costumbre.
     */
    const cerca = items.filter((x) => Math.abs(diasEntre(x.fecha, despues.fecha)) <= 30);
    if (new Set(cerca.map((x) => x.fecha)).size >= 3) continue;

    salida.push({
      ...base(despues),
      clave: `duplicado:${antes.id}:${despues.id}`,
      tipo: "debito_duplicado",
      monto: despues.monto,
      movimientos: [antes.id, despues.id],
      fechas: [antes.fecha, despues.fecha],
    });
  }

  return salida;
}

/** Venía una vez por mes, al menos dos meses seguidos, y en el último vino más de una. */
function buscarRepetido(items: GastoEscudo[], desde: string): Hallazgo | null {
  const porMes = new Map<string, GastoEscudo[]>();
  for (const g of items) {
    const mes = g.fecha.slice(0, 7);
    porMes.set(mes, [...(porMes.get(mes) ?? []), g]);
  }

  const meses = [...porMes.keys()].sort();
  const ultimo = porMes.get(meses[meses.length - 1]) ?? [];
  const previos = meses.slice(0, -1);
  const extra = ultimo[ultimo.length - 1];

  if (previos.length < 2 || ultimo.length < 2 || extra.fecha < desde) return null;
  if (previos.some((m) => porMes.get(m)!.length !== 1)) return null;

  const habitual = mediana(previos.map((m) => porMes.get(m)![0].monto));
  const parecidos = ultimo.filter((g) => Math.abs(g.monto - habitual) <= habitual * 0.15);
  if (parecidos.length < 2) return null;

  /*
   * El débito del 31 que un mes cae el 1 deja dos en el mismo mes calendario sin
   * que nadie haya cobrado de más: entre los dos pasó un mes, o casi.
   */
  const [primero, segundo] = parecidos.slice(-2);
  if (diasEntre(primero.fecha, segundo.fecha) >= 25) return null;

  return {
    ...base(segundo),
    clave: `repetido:${segundo.moneda}:${normalizarDescripcion(segundo.descripcion)}:${segundo.fecha.slice(0, 7)}`,
    tipo: "cobro_repetido",
    monto: segundo.monto,
    movimientos: parecidos.map((g) => g.id),
    fechas: parecidos.map((g) => g.fecha),
  };
}

/** Un cargo del banco que aparece por primera vez, o que subió contra lo habitual. */
function buscarCargoInusual(items: GastoEscudo[], desde: string): Hallazgo | null {
  const ultimo = items[items.length - 1];
  if (!ultimo || ultimo.fecha < desde) return null;

  const previos = items.slice(0, -1).filter((i) => i.fecha < ultimo.fecha);
  const habitual = previos.length > 0 ? mediana(previos.map((p) => p.monto)) : null;
  if (habitual !== null && ultimo.monto < habitual * SUBA_COMISION) return null;

  return {
    ...base(ultimo),
    clave: `comision:${ultimo.id}`,
    tipo: "comision",
    monto: ultimo.monto,
    habitual,
    movimientos: [ultimo.id],
    fechas: [ultimo.fecha],
  };
}

/**
 * Lo que se cobra todos los meses y la persona no declaró.
 *
 * EOS no puede saber si alguien se olvidó de una suscripción. Sabe que se cobra
 * todos los meses y que no está entre sus gastos fijos, sus deudas ni sus
 * tarjetas: eso es lo que muestra. Pide tres cobros, porque dos son casualidad.
 */
function buscarSuscripciones(gastos: GastoEscudo[], declarados: string[], hoy: string): Hallazgo[] {
  const conocidos = declarados.map(normalizarDescripcion).filter((n) => n.length >= 3);
  const salida: Hallazgo[] = [];

  for (const moneda of new Set(gastos.map((g) => g.moneda))) {
    const candidatos = gastos.filter((g) => g.moneda === moneda && !g.recurrente && !g.fijo_id);
    const series = detectarSeries(candidatos.map((g) => ({ ...g, tipo: "gasto" as const })));

    for (const s of series) {
      if (s.periodicidad !== "mensual" || s.ocurrencias < 3) continue;
      // Más de un mes de atraso: ya se dio de baja.
      if (diasEntre(s.ultima_fecha, hoy) > 45) continue;

      const nombre = s.clave.slice("gasto::".length);
      if (GENERICO.test(nombre) || conocidos.some((c) => seNombranIgual(c, nombre))) continue;

      const items = candidatos.filter((g) => normalizarDescripcion(g.descripcion) === nombre);
      const ultimo = items[items.length - 1];
      salida.push({
        ...base(ultimo),
        clave: `suscripcion:${moneda}:${nombre}`,
        tipo: "suscripcion",
        monto: ultimo.monto,
        por_anio: ultimo.monto * 12,
        movimientos: items.map((i) => i.id),
        fechas: items.map((i) => i.fecha),
      });
    }
  }

  return salida;
}

function sumarCargos(cargos: GastoEscudo[], desde: string): Escudo["comisiones_90_dias"] {
  const porMoneda = new Map<string, { moneda: string; total: number; cantidad: number }>();
  for (const c of cargos) {
    if (c.fecha < desde) continue;
    const t = porMoneda.get(c.moneda) ?? { moneda: c.moneda, total: 0, cantidad: 0 };
    porMoneda.set(c.moneda, { ...t, total: Math.round((t.total + c.monto) * 100) / 100, cantidad: t.cantidad + 1 });
  }
  return [...porMoneda.values()];
}

function base(g: GastoEscudo) {
  return {
    descripcion: g.descripcion ?? "",
    moneda: g.moneda,
    fecha: g.fecha,
    por_anio: null as number | null,
    habitual: null as number | null,
  };
}

/** Uno contiene al otro como palabras enteras: "netflix" y "netflix com". */
function seNombranIgual(a: string, b: string): boolean {
  if (!a || !b) return false;
  return ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `);
}

function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

function mediana(valores: number[]): number {
  const orden = [...valores].sort((a, b) => a - b);
  const m = Math.floor(orden.length / 2);
  return orden.length % 2 ? orden[m] : (orden[m - 1] + orden[m]) / 2;
}

const POR_PAGINA = 1000;
/** Lo mismo que `DEVUELVE`, más ancho: la base no saca acentos. `esDevolucion` decide después. */
const DEVUELVE_EN_LA_BASE = ["devoluci", "revers", "extorno", "reembolso", "reintegro", "anulaci"]
  .map((p) => `descripcion.ilike.*${p}*`)
  .join(",");

/** Con la sesión de la persona. Tira si algo no se pudo leer. */
export async function leerEscudo(
  cliente: ClienteSinTipos,
  usuarioId: string,
  ambito: Ambito,
  hoy: string,
): Promise<Escudo> {
  const gastos: GastoEscudo[] = [];
  for (let desde = 0; ; desde += POR_PAGINA) {
    const { data, error } = await cliente
      .from("eos_movimientos_financieros")
      .select("id,tipo,monto,moneda,fecha,descripcion,categoria,recurrente,fijo_id")
      .eq("usuario_id", usuarioId)
      .eq("ambito", ambito)
      .or(`tipo.eq.gasto,and(tipo.eq.ingreso,or(${DEVUELVE_EN_LA_BASE}))`)
      .gte("fecha", sumarDias(hoy, -HISTORIAL_DIAS))
      .lte("fecha", hoy)
      .order("fecha")
      .order("id")
      .range(desde, desde + POR_PAGINA - 1);
    if (error) throw error;

    const filas = (data ?? []) as (GastoEscudo & { tipo: string; monto: number | string })[];
    for (const { tipo, ...f } of filas) {
      // El extracto trae la devolución como un crédito: acá es un gasto que se resta.
      if (tipo === "ingreso" && !esDevolucion(f.descripcion)) continue;
      gastos.push({ ...f, monto: tipo === "ingreso" ? -Number(f.monto) : Number(f.monto), moneda: monedaConocida(f.moneda), fecha: f.fecha.slice(0, 10) });
    }
    if (filas.length < POR_PAGINA) break;
  }

  const [fijos, deudas, tarjetas, descartes] = await Promise.all([
    cliente
      .from("eos_finanzas_fijos")
      .select("descripcion")
      .eq("usuario_id", usuarioId)
      .eq("ambito", ambito)
      .eq("activo", true),
    cliente.from("eos_finanzas_deudas").select("acreedor").eq("usuario_id", usuarioId).eq("ambito", ambito),
    cliente
      .from("eos_finanzas_tarjetas")
      .select("emisor,nombre")
      .eq("usuario_id", usuarioId)
      .eq("ambito", ambito)
      .eq("activa", true),
    cliente.from("eos_escudo_descartes_v281").select("clave").eq("usuario_id", usuarioId).eq("ambito", ambito),
  ]);
  for (const r of [fijos, deudas, tarjetas, descartes]) if (r.error) throw r.error;

  const escudo = detectarEscudo({
    hoy,
    gastos,
    declarados: [
      ...((fijos.data ?? []) as { descripcion: string }[]).map((f) => f.descripcion),
      ...((deudas.data ?? []) as { acreedor: string }[]).map((d) => d.acreedor),
      ...((tarjetas.data ?? []) as { emisor: string; nombre: string | null }[]).flatMap((t) => [t.emisor, t.nombre ?? ""]),
    ],
  });

  const callados = new Set(((descartes.data ?? []) as { clave: string }[]).map((d) => d.clave));
  return { ...escudo, hallazgos: escudo.hallazgos.filter((h) => !callados.has(h.clave)) };
}
