import { sumarDias } from "../fecha.ts";
import { normalizarDescripcion } from "./recurrencia.ts";

/**
 * Cuánto queda en un mes normal, con todo pagado.
 *
 * Contesta "¿entra esta cuota en mi mes?". `presupuesto.ts` no sirve para eso:
 * mira lo que falta hasta fin de mes, y el día 28 diría que sobra casi todo.
 *
 * Un número de más acá termina en un préstamo que no se puede pagar, así que
 * ante la duda la cuenta da de menos:
 *
 *   · Lo que entra: lo mayor entre lo declarado como fijo y lo que entró en el
 *     mes típico. Nunca las dos cosas juntas, porque suelen ser el mismo sueldo.
 *   · Lo que sale: lo comprometido, más lo demás que se gasta en el mes típico.
 *     Un gasto que no se reconoce como pago de un compromiso cuenta aparte.
 *   · Sin un mes completo de movimientos, o sin saber cuánto entra, no hay
 *     número: con solo los fijos diría que nadie come.
 *
 * El mes típico es la mediana de los últimos meses completos, para que una
 * compra grande no lo mueva.
 */

export const MESES_QUE_MIRA = 6;

/** Hasta qué día puede empezar la historia para que su primer mes cuente como completo. */
const DIA_LIMITE_PRIMER_MES = 7;
const TOLERANCIA_MONTO = 0.1;
const TOLERANCIA_DIAS = 7;

export type MovimientoDelMes = {
  tipo: "ingreso" | "gasto";
  /** Una devolución es un gasto negativo. */
  monto: number;
  fecha: string;
  descripcion: string | null;
};

/** Algo que se paga todos los meses: un fijo, la cuota de una deuda, las de una tarjeta. */
export type Compromiso = {
  /** Como aparecería en la descripción del pago: "Alquiler", "Banco Itaú". */
  nombre: string;
  monto: number;
  dia: number | null;
};

export type QuedaPorMes = {
  monto: number;
  entra: number;
  comprometido: number;
  /** Lo demás que se gasta en un mes típico. */
  otros_gastos: number;
  /** Sobre cuántos meses completos se calculó. */
  meses: number;
};

/** Desde qué fecha hay que leer movimientos para esta cuenta. */
export function inicioDeLaHistoria(hoy: string): string {
  return primerDia(hoy, -MESES_QUE_MIRA);
}

/** Supone que todo está en la misma moneda. */
export function quedaPorMes(datos: {
  hoy: string;
  movimientos: MovimientoDelMes[];
  /** Los ingresos fijos declarados. */
  ingresosFijos: number[];
  compromisos: Compromiso[];
}): QuedaPorMes | null {
  const desde = inicioDeLaHistoria(datos.hoy);
  const hasta = primerDia(datos.hoy, 0);
  const historia = datos.movimientos.filter((m) => m.fecha >= desde && m.fecha < hasta);

  const meses = mesesCompletos(historia, desde, hasta);
  if (meses.length === 0) return null;

  const delMes = (mes: string, tipo: MovimientoDelMes["tipo"]) =>
    historia.filter((m) => m.tipo === tipo && m.fecha.startsWith(mes));

  const entra = Math.max(
    sumar(datos.ingresosFijos),
    mediana(meses.map((mes) => sumar(delMes(mes, "ingreso").map((m) => m.monto)))),
  );
  if (entra <= 0) return null;

  const comprometido = sumar(datos.compromisos.map((c) => c.monto));
  const otros = Math.max(0, mediana(meses.map((mes) => gastosAparte(delMes(mes, "gasto"), datos.compromisos))));

  return {
    monto: redondear(entra - comprometido - otros),
    entra: redondear(entra),
    comprometido: redondear(comprometido),
    otros_gastos: redondear(otros),
    meses: meses.length,
  };
}

/**
 * Lo gastado en un mes sin contar los pagos de compromisos.
 *
 * Un pago se reconoce por el nombre. Si ninguno lo lleva, por un importe
 * parecido cerca de su día, y uno solo. Lo que se pagó de más sobre lo
 * declarado queda adentro: el alquiler pudo haber subido, y el resumen de la
 * tarjeta trae más que las cuotas.
 */
function gastosAparte(gastos: MovimientoDelMes[], compromisos: Compromiso[]): number {
  let libres = gastos;
  let deMas = 0;

  for (const c of compromisos) {
    const nombre = normalizarDescripcion(c.nombre);
    let pagos =
      nombre.length >= 3
        ? libres.filter((g) => ` ${normalizarDescripcion(g.descripcion)} `.includes(` ${nombre} `))
        : [];

    if (pagos.length === 0) {
      const parecido = libres.find(
        (g) =>
          Math.abs(g.monto - c.monto) <= c.monto * TOLERANCIA_MONTO &&
          (c.dia === null || Math.abs(Number(g.fecha.slice(8, 10)) - c.dia) <= TOLERANCIA_DIAS),
      );
      pagos = parecido ? [parecido] : [];
    }

    deMas += Math.max(0, sumar(pagos.map((p) => p.monto)) - c.monto);
    libres = libres.filter((g) => !pagos.includes(g));
  }

  return sumar(libres.map((g) => g.monto)) + deMas;
}

/**
 * Los meses `AAAA-MM` que cuentan, de la primera anotación en adelante.
 *
 * Quien empezó a usar EOS el 25 no tiene ese mes completo. Un mes sin nada
 * anotado tampoco cuenta: no es que no gastó, es que no lo cargó.
 */
export function mesesCompletos(historia: Pick<MovimientoDelMes, "tipo" | "fecha">[], desde: string, hasta: string): string[] {
  const primero = historia.reduce((min, m) => (m.fecha < min ? m.fecha : min), hasta);
  const meses: string[] = [];

  for (let mes = desde; mes < hasta; mes = primerDia(mes, 1)) {
    const clave = mes.slice(0, 7);
    if (primero.startsWith(clave) && Number(primero.slice(8, 10)) > DIA_LIMITE_PRIMER_MES) continue;
    if (historia.some((m) => m.tipo === "gasto" && m.fecha.startsWith(clave))) meses.push(clave);
  }
  return meses;
}

/** El primer día del mes que está `meses` después (o antes) del de esa fecha. */
function primerDia(iso: string, meses: number): string {
  const [anio, mes] = iso.split("-").map(Number);
  return sumarDias(new Date(Date.UTC(anio, mes - 1 + meses, 1)).toISOString(), 0);
}

function sumar(valores: number[]): number {
  return valores.reduce((total, v) => total + v, 0);
}

export function mediana(valores: number[]): number {
  const orden = [...valores].sort((a, b) => a - b);
  const medio = Math.floor(orden.length / 2);
  return orden.length % 2 === 1 ? orden[medio] : (orden[medio - 1] + orden[medio]) / 2;
}

function redondear(valor: number): number {
  return Math.round(valor * 100) / 100;
}
