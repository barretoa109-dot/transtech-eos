import { clasificar, destinoDe, limpiarCategoria, normalizar, type ReglaCategoria } from "./destinos.ts";
import { redondearMonto } from "./monedas.ts";
import { inicioDeLaHistoria, mediana, mesesCompletos } from "./quedaPorMes.ts";
import { normalizarDescripcion } from "./recurrencia.ts";

/**
 * Presupuestos por mes: lo previsto por categoría contra lo real.
 *
 * No confundir con `presupuesto.ts`, que deduce solo cuánto queda del mes y
 * alimenta "Cuánto me queda". Acá EOS propone los montos y la persona los
 * corrige.
 *
 * Todo es puro y supone una sola moneda: quien llama separa antes.
 */

export type Clase = "ingreso" | "gasto";

export type Presupuesto = {
  id: string;
  ambito: "personal" | "negocio";
  empresa_id: string | null;
  nombre: string;
  moneda: string;
  tipo: "mensual" | "proyecto";
  desde: string;
  hasta: string;
  estado: "borrador" | "activo" | "cerrado";
  version: number;
};

export type Partida = {
  id: string;
  /** Siempre null hasta que exista el presupuesto detallado, con subpartidas. */
  padre_id: string | null;
  orden: number;
  clase: Clase;
  nombre: string;
  /**
   * Si el nombre lo puso EOS, su clave en `common.categorias`, para mostrarlo en
   * el idioma de la persona. `null` si lo escribió ella: va como está.
   */
  clave_nombre: string | null;
  /** Clave de DESTINOS o propia. `null`: los movimientos se reconocen por el nombre. */
  categoria: string | null;
  cantidad: number;
  costo_unitario: number;
  origen: "propuesto" | "persona";
  aviso_pct: number;
};

export type FilaComparada = {
  partida_id: string;
  previsto: number;
  real: number;
  /** Real menos previsto. */
  desvio: number;
  /** `null` si no se previó nada. */
  consumido_pct: number | null;
  /** Un ingreso siempre está "bien": que entre de más no es pasarse. */
  estado: "bien" | "cerca" | "pasado";
};

export type MovimientoReal = {
  tipo: Clase;
  /** Una devolución es un gasto negativo. */
  monto: number;
  fecha: string;
  descripcion: string | null;
  categoria: string | null;
};

export type PartidaNueva = Pick<Partida, "clase" | "nombre" | "categoria" | "cantidad" | "costo_unitario" | "origen" | "aviso_pct">;

export const AVISO_PCT = 80;
/** La categoría de lo que nadie clasificó. Una partida con esta clave lo junta. */
const SIN_CLASIFICAR = "otros";

type ParaRepartir = Pick<Partida, "clase" | "nombre" | "categoria">;

/**
 * A qué partida va cada movimiento. Una sola, para no contarlo dos veces:
 *
 *   1. la de la categoría que eligió la persona (o que puso el ERP);
 *   2. si no, una partida sin categoría cuyo nombre está en la descripción,
 *      la de nombre más largo primero;
 *   3. si no, la de la categoría que EOS deduce del texto.
 *
 * `null` es "sin presupuestar".
 */
export function repartidor<P extends ParaRepartir>(
  partidas: P[],
  reglas: ReglaCategoria[],
): (m: Pick<MovimientoReal, "tipo" | "descripcion" | "categoria">) => P | null {
  const porClave = new Map(partidas.map((p) => [`${p.clase}:${p.categoria ?? normalizar(p.nombre.trim())}`, p]));
  const porNombre = partidas
    .filter((p) => p.categoria === null)
    .map((p) => ({ p, nombre: normalizarDescripcion(p.nombre) }))
    .filter(({ nombre }) => nombre.length >= 3)
    .sort((a, b) => b.nombre.length - a.nombre.length);

  return (m) => {
    const elegida = clasificar(null, m.categoria);
    const suya = elegida === SIN_CLASIFICAR ? undefined : porClave.get(`${m.tipo}:${elegida}`);
    if (suya) return suya;

    const texto = ` ${normalizarDescripcion(m.descripcion)} `;
    const nombrada = porNombre.find(({ p, nombre }) => p.clase === m.tipo && texto.includes(` ${nombre} `));
    if (nombrada) return nombrada.p;

    // Las reglas del texto son de gastos: "supermercado" no dice nada de un ingreso.
    const deducida = m.tipo === "gasto" ? clasificar(m.descripcion, m.categoria, reglas) : elegida;
    return porClave.get(`${m.tipo}:${deducida}`) ?? null;
  };
}

/** Lo previsto contra lo real. Todos los movimientos tienen que ser del período. */
export function comparar(
  partidas: Partida[],
  movimientos: MovimientoReal[],
  reglas: ReglaCategoria[],
  moneda: string,
): { comparado: FilaComparada[]; sin_presupuestar: Record<Clase, number> } {
  const partidaDe = repartidor(partidas, reglas);
  const reales = new Map<string, number>();
  const afuera = { gasto: 0, ingreso: 0 };

  for (const m of movimientos) {
    const partida = partidaDe(m);
    if (partida) reales.set(partida.id, (reales.get(partida.id) ?? 0) + m.monto);
    else afuera[m.tipo] += m.monto;
  }

  return {
    comparado: partidas.map((p) => {
      const previsto = redondearMonto(p.cantidad * p.costo_unitario, moneda);
      const real = redondearMonto(reales.get(p.id) ?? 0, moneda);
      return {
        partida_id: p.id,
        previsto,
        real,
        desvio: redondearMonto(real - previsto, moneda),
        consumido_pct: previsto > 0 ? Math.round((real / previsto) * 1000) / 10 : null,
        estado: estadoDe(p, previsto, real),
      };
    }),
    sin_presupuestar: {
      gasto: redondearMonto(afuera.gasto, moneda),
      ingreso: redondearMonto(afuera.ingreso, moneda),
    },
  };
}

function estadoDe(p: Partida, previsto: number, real: number): FilaComparada["estado"] {
  if (p.clase === "ingreso") return "bien";
  if (real > previsto) return "pasado";
  return real > 0 && real * 100 >= previsto * p.aviso_pct ? "cerca" : "bien";
}

const MAX_INGRESOS = 6;

/**
 * Los montos que propone EOS: la mediana de cada categoría en los últimos
 * meses completos. Lo que no pasa en un mes típico no se propone.
 *
 * `null` si no hay ni un mes completo, o si ningún monto se repite lo
 * suficiente como para proponerlo.
 */
export function proponerPartidas(datos: {
  hoy: string;
  movimientos: MovimientoReal[];
  reglas: ReglaCategoria[];
  moneda: string;
}): PartidaNueva[] | null {
  const { hoy, movimientos, reglas, moneda } = datos;
  const desde = inicioDeLaHistoria(hoy);
  const hasta = `${hoy.slice(0, 7)}-01`;
  const historia = movimientos.filter((m) => m.fecha >= desde && m.fecha < hasta);
  const meses = mesesCompletos(historia, desde, hasta);
  if (meses.length === 0) return null;
  const enMeses = historia.filter((m) => meses.includes(m.fecha.slice(0, 7)));

  /** Cada candidata con lo de su mes típico, de mayor a menor. */
  const conMonto = (candidatas: ParaRepartir[]) => {
    const partidaDe = repartidor(candidatas, reglas);
    const porMes = new Map(candidatas.map((c) => [c, new Map<string, number>()]));
    for (const m of enMeses) {
      const totales = porMes.get(partidaDe(m) as ParaRepartir);
      const mes = m.fecha.slice(0, 7);
      totales?.set(mes, (totales.get(mes) ?? 0) + m.monto);
    }
    return candidatas
      .map((c) => ({
        ...c,
        monto: redondearMonto(mediana(meses.map((mes) => porMes.get(c)?.get(mes) ?? 0)), moneda),
      }))
      .filter((c) => c.monto > 0)
      .sort((a, b) => b.monto - a.monto);
  };

  const candidatas = new Map<string, ParaRepartir>();
  const sumar = (c: ParaRepartir) => {
    const clave = `${c.clase}:${c.nombre.toLowerCase()}`;
    if (!candidatas.has(clave)) candidatas.set(clave, c);
  };
  // Primero, para que una categoría propia que se llame igual no les saque el lugar.
  const otrosIngresos: ParaRepartir = { clase: "ingreso", nombre: "Otros ingresos", categoria: SIN_CLASIFICAR };
  sumar(otrosIngresos);
  sumar({ clase: "gasto", nombre: "Otros gastos", categoria: SIN_CLASIFICAR });
  for (const m of enMeses) {
    const candidata = m.tipo === "gasto" ? rubroDe(m, reglas) : origenDe(m);
    if (candidata) sumar(candidata);
  }

  const tipicas = conMonto([...candidatas.values()]);
  const ingresos = tipicas
    .filter((c) => c.clase === "ingreso" && c.categoria !== SIN_CLASIFICAR)
    .slice(0, MAX_INGRESOS);
  const elegidas = conMonto([
    ...ingresos,
    // De nuevo, con lo que quedó afuera de los principales.
    otrosIngresos,
    ...tipicas.filter((c) => c.clase === "gasto"),
  ]);
  if (elegidas.length === 0) return null;

  return elegidas.map(({ clase, nombre, categoria, monto }) => ({
    clase,
    nombre,
    categoria,
    cantidad: 1,
    costo_unitario: monto,
    origen: "propuesto",
    aviso_pct: AVISO_PCT,
  }));
}

function rubroDe(m: MovimientoReal, reglas: ReglaCategoria[]): ParaRepartir | null {
  const { clave, etiqueta } = destinoDe(m, reglas);
  return clave === SIN_CLASIFICAR ? null : { clase: "gasto", nombre: capitalizar(etiqueta), categoria: clave };
}

/** De dónde viene un ingreso: su categoría o, si no tiene, el núcleo de la descripción. */
function origenDe(m: MovimientoReal): ParaRepartir | null {
  const categoria = clasificar(null, m.categoria);
  if (categoria !== SIN_CLASIFICAR) {
    return { clase: "ingreso", nombre: capitalizar(limpiarCategoria(m.categoria)), categoria };
  }
  const nucleo = normalizarDescripcion(m.descripcion);
  if (nucleo.length < 3 || nucleo.length > 60) return null;
  return { clase: "ingreso", nombre: capitalizar(nucleo), categoria: null };
}

function capitalizar(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/* ---------- lo que llega de la pantalla ---------- */

export type ErrorDePartida = { codigo: string; error: string };

const MAX_LOTE = 100;
const MAX_MONTO = 1e13;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function esUuid(valor: unknown): valor is string {
  return typeof valor === "string" && UUID.test(valor);
}

/**
 * Un lote de partidas, listo para la base. En "sumar" hace falta todo lo que
 * define la partida; en "cambiar", el id y lo que cambia; en "quitar", el id.
 */
export function validarPartidas(
  valor: unknown,
  accion: "sumar" | "cambiar" | "quitar",
  moneda: string,
): { partidas: Record<string, unknown>[] } | ErrorDePartida {
  if (!Array.isArray(valor) || valor.length === 0 || valor.length > MAX_LOTE) {
    return { codigo: "partidas_invalidas", error: `Mandá entre 1 y ${MAX_LOTE} partidas.` };
  }

  const partidas: Record<string, unknown>[] = [];
  for (const cruda of valor) {
    const limpia = validarPartida(cruda, accion, moneda);
    if ("error" in limpia) return limpia as ErrorDePartida;
    partidas.push(limpia);
  }
  return { partidas };
}

function validarPartida(
  cruda: unknown,
  accion: "sumar" | "cambiar" | "quitar",
  moneda: string,
): Record<string, unknown> | ErrorDePartida {
  if (!cruda || typeof cruda !== "object") return { codigo: "partidas_invalidas", error: "Partida inválida." };
  const p = cruda as Record<string, unknown>;
  const nueva = accion === "sumar";
  const salida: Record<string, unknown> = {};

  if (!nueva) {
    if (!esUuid(p.id)) return { codigo: "id_invalido", error: "Partida inválida." };
    salida.id = p.id;
    if (accion === "quitar") return salida;
  }

  if (nueva || p.clase !== undefined) {
    if (p.clase !== "ingreso" && p.clase !== "gasto") {
      return { codigo: "clase_invalida", error: "Elegí si es un ingreso o un gasto." };
    }
    salida.clase = p.clase;
  }

  if (nueva || p.nombre !== undefined) {
    const nombre = typeof p.nombre === "string" ? p.nombre.replace(/\s+/g, " ").trim() : "";
    if (nombre.length < 1 || nombre.length > 60) {
      return { codigo: "nombre_invalido", error: "Poné un nombre de hasta 60 letras." };
    }
    salida.nombre = nombre;
  }

  if (p.categoria !== undefined) {
    if (p.categoria !== null && typeof p.categoria !== "string") {
      return { codigo: "categoria_invalida", error: "Categoría inválida." };
    }
    // La misma clave que usan los movimientos: si no, no se encontrarían nunca.
    salida.categoria = p.categoria?.trim() ? clasificar(null, p.categoria) : null;
  }

  if (nueva || p.costo_unitario !== undefined) {
    if (!esNumero(p.costo_unitario) || p.costo_unitario < 0) {
      return { codigo: "monto_invalido", error: "Escribí un monto válido." };
    }
    salida.costo_unitario = redondearMonto(p.costo_unitario, moneda);
  }

  if (p.cantidad !== undefined) {
    if (!esNumero(p.cantidad) || p.cantidad < 0.001 || p.cantidad > 1e9) {
      return { codigo: "cantidad_invalida", error: "La cantidad tiene que ser mayor que cero." };
    }
    salida.cantidad = p.cantidad;
  }

  if (p.aviso_pct !== undefined) {
    if (!Number.isInteger(p.aviso_pct) || (p.aviso_pct as number) < 1 || (p.aviso_pct as number) > 100) {
      return { codigo: "aviso_invalido", error: "El aviso va de 1 a 100 %." };
    }
    salida.aviso_pct = p.aviso_pct;
  }

  if (p.orden !== undefined) {
    if (!Number.isInteger(p.orden) || Math.abs(p.orden as number) > 1e6) {
      return { codigo: "orden_invalido", error: "Orden inválido." };
    }
    salida.orden = p.orden;
  }

  return salida;
}

function esNumero(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && Math.abs(valor) <= MAX_MONTO;
}

/** ¿Es este mes, o uno de los próximos doce? */
export function mesPresupuestable(mes: unknown, hoy: string): mes is string {
  if (typeof mes !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return false;
  const actual = hoy.slice(0, 7);
  return mes >= actual && mes <= `${Number(actual.slice(0, 4)) + 1}${actual.slice(4)}`;
}
