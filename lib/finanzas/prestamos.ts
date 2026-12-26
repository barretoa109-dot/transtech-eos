import { esFechaISOValida } from "../fecha.ts";
import { decimalesDe, MONEDAS } from "./monedas.ts";

/**
 * Cuánto cuesta de verdad un préstamo.
 *
 * Es una estimación con los datos de la oferta que la persona carga: EOS no
 * presta, no manda la solicitud a nadie y no dice si la van a aprobar. Las
 * condiciones las define la entidad.
 *
 * Es puro y sirve igual en el servidor y en la pantalla, para que la
 * calculadora en vivo y las ofertas guardadas den siempre el mismo número.
 *
 * Los períodos son meses enteros, y la primera cuota vence un mes después de
 * recibir la plata. Con meses de gracia el costo real es distinto.
 */

export type Cargo = {
  nombre: string;
  tipo: "fijo" | "porcentaje_capital";
  valor: number;
  momento: "al_desembolso" | "cada_cuota";
};

export type EntradaPrestamo = {
  moneda: string;
  capital: number;
  /** En %, sobre 12 meses. TNA = nominal; TEA = efectiva. */
  tasa: { valor: number; tipo: "TNA" | "TEA" };
  plazo_meses: number;
  sistema: "frances" | "aleman";
  cargos: Cargo[];
  /** IVA sobre el interés, si la oferta lo suma aparte. */
  iva_interes_pct: number | null;
  /** Vencimiento de la primera cuota, `YYYY-MM-DD`. */
  primera_cuota: string;
};

export type FilaCuota = {
  numero: number;
  fecha: string;
  capital: number;
  interes: number;
  cargos: number;
  iva: number;
  total: number;
  saldo: number;
};

export type AvisoPrestamo = "supera_tope_bcp" | "tope_desactualizado" | "faltan_cargos";

export type ResultadoPrestamo = {
  /** Capital menos los cargos que se descuentan al desembolso. */
  recibe: number;
  /** Lo que se paga en la primera y en la última, con cargos e IVA. */
  primera_cuota: number;
  ultima_cuota: number;
  total_intereses: number;
  /** Los descontados al desembolso y los de cada cuota. */
  total_cargos: number;
  total_iva: number;
  /** La suma de todas las cuotas. */
  total_a_pagar: number;
  /** Tasa efectiva anual, en %. Solo el interés. */
  tea: number;
  /** En %: la tasa anual que iguala lo recibido con lo pagado. `Infinity` si no se recibe nada. */
  costo_total_anual: number;
  cuotas: FilaCuota[];
  avisos: AvisoPrestamo[];
};

/** El tope de tasa que publica el BCP para un mes, una moneda y un rango de plazos. */
export type TopeTasa = {
  moneda: string;
  plazo_desde: number;
  plazo_hasta: number;
  /** En %, efectiva anual. */
  tope_anual: number;
  /** `YYYY-MM`. */
  mes: string;
  fuente: string;
};

export const PLAZO_MAXIMO = 360;
export const TASA_MAXIMA = 500;
const CAPITAL_MAXIMO = 999_999_999_999;
const CARGOS_MAXIMOS = 10;

/** Cuánto puede alejarse la cuota fija de la exacta antes de volver a fijarla. */
const TOLERANCIA_CUOTA = 0.01;

/**
 * Supone una entrada ya validada con `validarEntradaPrestamo`.
 *
 * Con `topes` y `mes_actual` avisa si la tasa supera el tope del BCP. Un tope
 * de un mes viejo no se compara: solo se avisa que está desactualizado.
 */
export function calcularPrestamo(
  entrada: EntradaPrestamo,
  opciones: { topes?: TopeTasa[]; mes_actual?: string } = {},
): ResultadoPrestamo {
  const redondear = redondeoDe(entrada.moneda);
  const { capital, plazo_meses: plazo } = entrada;
  const mensual = tasaMensual(entrada.tasa);

  const cargosAlDesembolso = sumarCargos(entrada, "al_desembolso");
  const cargosPorCuota = sumarCargos(entrada, "cada_cuota");

  const cuotas: FilaCuota[] = [];
  let saldo = capital;
  let cuotaFija = redondear(cuotaFrancesa(capital, mensual, plazo));
  const capitalFijo = redondear(capital / plazo);

  for (let numero = 1; numero <= plazo; numero += 1) {
    const faltan = plazo - numero + 1;
    const interes = redondear(saldo * mensual);
    let amortiza: number;

    if (faltan === 1) {
      // La última absorbe el redondeo, para que el saldo cierre en cero.
      amortiza = saldo;
    } else if (entrada.sistema === "aleman") {
      amortiza = capitalFijo;
    } else {
      // En plazos muy largos, el redondeo de la cuota se acumula con interés y
      // la última terminaría pagando una diferencia enorme. Si la cuota fija se
      // alejó de la exacta, se vuelve a fijar.
      const exacta = cuotaFrancesa(saldo, mensual, faltan);
      if (Math.abs(exacta - cuotaFija) > exacta * TOLERANCIA_CUOTA) cuotaFija = redondear(exacta);
      amortiza = redondear(cuotaFija - interes);
    }
    amortiza = Math.min(saldo, Math.max(0, amortiza));

    saldo = redondear(saldo - amortiza);
    const iva = redondear((interes * (entrada.iva_interes_pct ?? 0)) / 100);

    cuotas.push({
      numero,
      fecha: sumarMeses(entrada.primera_cuota, numero - 1),
      capital: amortiza,
      interes,
      cargos: cargosPorCuota,
      iva,
      total: redondear(amortiza + interes + cargosPorCuota + iva),
      saldo,
    });
  }

  const sumar = (campo: "interes" | "cargos" | "iva" | "total") =>
    redondear(cuotas.reduce((total, c) => total + c[campo], 0));

  const recibe = redondear(capital - cargosAlDesembolso);
  const tea = aAnual(mensual);

  return {
    recibe,
    primera_cuota: cuotas[0].total,
    ultima_cuota: cuotas[cuotas.length - 1].total,
    total_intereses: sumar("interes"),
    total_cargos: redondear(cargosAlDesembolso + sumar("cargos")),
    total_iva: sumar("iva"),
    total_a_pagar: sumar("total"),
    tea,
    costo_total_anual: aAnual(tasaQueIguala(recibe, cuotas.map((c) => c.total))),
    cuotas,
    avisos: avisosDe(entrada, tea, opciones),
  };
}

/** El tope que corresponde a esa moneda y ese plazo, el más nuevo que haya hasta ese mes. */
export function topePara(
  topes: TopeTasa[],
  entrada: Pick<EntradaPrestamo, "moneda" | "plazo_meses">,
  mesActual: string,
): TopeTasa | null {
  return (
    topes
      .filter(
        (t) =>
          t.moneda === entrada.moneda &&
          t.plazo_desde <= entrada.plazo_meses &&
          entrada.plazo_meses <= t.plazo_hasta &&
          t.mes <= mesActual,
      )
      .sort((a, b) => b.mes.localeCompare(a.mes))[0] ?? null
  );
}

function avisosDe(
  entrada: EntradaPrestamo,
  tea: number,
  { topes, mes_actual }: { topes?: TopeTasa[]; mes_actual?: string },
): AvisoPrestamo[] {
  const avisos: AvisoPrestamo[] = [];

  if (topes && mes_actual) {
    const tope = topePara(topes, entrada, mes_actual);
    if (tope && tope.mes < mes_actual) avisos.push("tope_desactualizado");
    // El tope sale de un promedio de tasas efectivas: se compara contra la TEA,
    // aunque la oferta venga en nominal.
    else if (tope && tea > tope.tope_anual) avisos.push("supera_tope_bcp");
  }

  if (entrada.cargos.length === 0) avisos.push("faltan_cargos");
  return avisos;
}

function redondeoDe(moneda: string): (n: number) => number {
  const factor = 10 ** decimalesDe(moneda);
  return (n) => Math.round((n + Number.EPSILON) * factor) / factor;
}

function sumarCargos(entrada: EntradaPrestamo, momento: Cargo["momento"]): number {
  const redondear = redondeoDe(entrada.moneda);
  return redondear(
    entrada.cargos
      .filter((c) => c.momento === momento)
      .reduce(
        (total, c) =>
          total + redondear(c.tipo === "fijo" ? c.valor : (entrada.capital * c.valor) / 100),
        0,
      ),
  );
}

function tasaMensual(tasa: EntradaPrestamo["tasa"]): number {
  return tasa.tipo === "TNA" ? tasa.valor / 1200 : (1 + tasa.valor / 100) ** (1 / 12) - 1;
}

/** De tasa mensual (0,02) a efectiva anual en % con dos decimales (26,82). */
export function aAnual(mensual: number): number {
  return Math.round(((1 + mensual) ** 12 - 1) * 10_000) / 100;
}

function cuotaFrancesa(capital: number, mensual: number, plazo: number): number {
  if (mensual === 0) return capital / plazo;
  return (capital * mensual) / (1 - (1 + mensual) ** -plazo);
}

/**
 * La tasa mensual con la que los pagos valen hoy lo mismo que lo recibido.
 *
 * Por bisección: el valor de los pagos baja siempre que la tasa sube, así que
 * hay una sola respuesta. Nunca es negativa, porque se paga al menos el capital.
 */
export function tasaQueIguala(recibido: number, pagos: number[]): number {
  const valorHoy = (tasa: number) => pagos.reduceRight((acumulado, p) => (acumulado + p) / (1 + tasa), 0);
  // La pantalla puede calcular antes de validar: si los gastos se llevan todo el
  // préstamo no hay tasa que lo iguale, y buscarla no terminaría nunca.
  if (recibido <= 0) return Infinity;
  if (valorHoy(0) <= recibido) return 0;

  let bajo = 0;
  let alto = 1;
  while (valorHoy(alto) > recibido) alto *= 2;

  for (let i = 0; i < 80; i += 1) {
    const medio = (bajo + alto) / 2;
    if (valorHoy(medio) > recibido) bajo = medio;
    else alto = medio;
  }
  return (bajo + alto) / 2;
}

/** El mismo día, `meses` después; el último del mes si ese día no existe. */
export function sumarMeses(iso: string, meses: number): string {
  const [anio, mes, dia] = iso.split("-").map(Number);
  const ultimo = new Date(Date.UTC(anio, mes + meses, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes - 1 + meses, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

/* =========================================================
   VALIDACIÓN DE ENTRADA
========================================================= */

export type CodigoErrorPrestamo =
  | "moneda_invalida"
  | "capital_invalido"
  | "tasa_invalida"
  | "plazo_invalido"
  | "sistema_invalido"
  | "cargos_invalidos"
  | "cargos_superan_capital"
  | "iva_invalido"
  | "fecha_invalida";

export type ErrorPrestamo = { codigo: CodigoErrorPrestamo; error: string };

/**
 * Los números tienen que llegar como número. Un texto como "1.500" no se
 * convierte: `Number` lo leería como uno y medio. Leer lo que escribe la
 * persona es de la pantalla, según el formato que ella eligió.
 */
export function validarEntradaPrestamo(
  body: Record<string, unknown>,
): { valor: EntradaPrestamo } | ErrorPrestamo {
  const moneda = body.moneda;
  if (typeof moneda !== "string" || !Object.hasOwn(MONEDAS, moneda)) {
    return { codigo: "moneda_invalida", error: "Esa moneda no está disponible." };
  }
  const redondear = redondeoDe(moneda);

  if (!entre(body.capital, 0, CAPITAL_MAXIMO) || redondear(body.capital) <= 0) {
    return { codigo: "capital_invalido", error: "El monto del préstamo no es válido." };
  }

  const tasa = (body.tasa ?? {}) as Record<string, unknown>;
  if (!entre(tasa.valor, 0, TASA_MAXIMA) || (tasa.tipo !== "TNA" && tasa.tipo !== "TEA")) {
    return { codigo: "tasa_invalida", error: "La tasa no es válida." };
  }

  if (!entre(body.plazo_meses, 1, PLAZO_MAXIMO) || !Number.isInteger(body.plazo_meses)) {
    return { codigo: "plazo_invalido", error: `El plazo tiene que ser de 1 a ${PLAZO_MAXIMO} meses.` };
  }

  if (body.sistema !== "frances" && body.sistema !== "aleman") {
    return { codigo: "sistema_invalido", error: "Elegí cuota fija o capital fijo." };
  }

  const cargos = leerCargos(body.cargos ?? []);
  if (!cargos) return { codigo: "cargos_invalidos", error: "Revisá los gastos de la oferta." };

  const iva = body.iva_interes_pct ?? null;
  if (iva !== null && !entre(iva, 0, 100)) {
    return { codigo: "iva_invalido", error: "El IVA sobre el interés no es válido." };
  }

  if (!esFechaISOValida(body.primera_cuota) || !/^(19|20)/.test(body.primera_cuota)) {
    return { codigo: "fecha_invalida", error: "La fecha de la primera cuota no es válida." };
  }

  const valor: EntradaPrestamo = {
    moneda,
    capital: redondear(body.capital),
    tasa: { valor: tasa.valor, tipo: tasa.tipo },
    plazo_meses: body.plazo_meses,
    sistema: body.sistema,
    cargos,
    iva_interes_pct: iva,
    primera_cuota: body.primera_cuota,
  };

  if (sumarCargos(valor, "al_desembolso") >= valor.capital) {
    return {
      codigo: "cargos_superan_capital",
      error: "Los gastos que te descuentan son iguales o mayores que el préstamo.",
    };
  }

  return { valor };
}

function leerCargos(valor: unknown): Cargo[] | null {
  if (!Array.isArray(valor) || valor.length > CARGOS_MAXIMOS) return null;

  const cargos: Cargo[] = [];
  for (const item of valor) {
    const c = (item ?? {}) as Record<string, unknown>;
    const nombre = typeof c.nombre === "string" ? c.nombre.trim() : "";
    if (nombre.length < 1 || nombre.length > 60) return null;
    if (c.tipo !== "fijo" && c.tipo !== "porcentaje_capital") return null;
    if (c.momento !== "al_desembolso" && c.momento !== "cada_cuota") return null;
    if (!entre(c.valor, 0, c.tipo === "fijo" ? CAPITAL_MAXIMO : 100)) return null;
    cargos.push({ nombre, tipo: c.tipo, valor: c.valor, momento: c.momento });
  }
  return cargos;
}

function entre(valor: unknown, minimo: number, maximo: number): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= minimo && valor <= maximo;
}
