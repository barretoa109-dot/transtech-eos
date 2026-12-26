import { cuotasRestantes, type Deuda } from "./deudas.ts";
import { redondearMonto } from "./monedas.ts";
import { elegirDestino } from "./planPago.ts";
import { aAnual, sumarMeses, tasaQueIguala } from "./prestamos.ts";
import { normalizar, tarjetasRepetidasEnDeudas, type EstadoTarjeta } from "./tarjetas.ts";

/**
 * Salir de deudas: tarjetas y préstamos juntos, mes a mes y con intereses.
 *
 * Compara dos caminos con los mismos datos: pagar solo lo que piden (la cuota
 * o el mínimo) o sumarle todo lo que queda por mes, en el orden del plan.
 *
 * Es una estimación, y ante la duda el ahorro da de menos:
 *
 *   · La tasa se toma como efectiva anual, que da menos interés que leerla
 *     como nominal. No se suman el IVA, los seguros ni los gastos.
 *   · El mínimo de la tarjeta queda fijo en el de hoy. En la vida real baja con
 *     el saldo, y pagando el mínimo se tarda más todavía.
 *   · Las compras en cuotas de la tarjeta que aún no vencen no pagan interés.
 *   · No hay compras nuevas en las tarjetas.
 *   · Una deuda sin tasa cuenta sin interés, y se avisa: el plazo es un piso.
 *
 * EOS no paga nada: esto es una cuenta. Puro, sin I/O.
 */

export type DeudaDelPlan = Deuda & {
  /** Una tarjeta: el interés corre sobre lo que queda sin pagar. */
  es_tarjeta?: boolean;
  /** `tasa_anual` salió de la cuota y el saldo, no de lo que dijo la persona. */
  tasa_estimada?: boolean;
  /** Lo que todavía se debe sin interés después de cada pago mensual. */
  sin_interes?: number[];
};

export type DatoQueFalta = { acreedor: string; dato: "saldo" | "cuota" | "tasa" };

export type Camino = {
  meses: number;
  /** `YYYY-MM`. */
  termina: string;
  intereses: number;
};

export type Simulacion = {
  /** `null` si pagando solo lo que piden nunca se termina, o hay una deuda sin cuota. */
  minimo: Camino | null;
  /** Pagando solo lo que piden, el interés crece más rápido que lo que se paga. */
  minimo_no_termina: boolean;
  plan: Camino & { orden: { acreedor: string; termina: string }[] };
  /** Interés que se deja de pagar. `null` si no se puede decir. */
  ahorro: number | null;
  /** Hay deudas sin tasa: el plazo real puede ser más largo. */
  es_piso: boolean;
};

const MAX_MESES = 600;
const TASA_MAXIMA = 500;
/** Más que esto, lo más probable es que el saldo o las cuotas estén desactualizados. */
const TASA_ESTIMADA_MAXIMA = 150;
const CUOTAS_PARA_ESTIMAR = 3;

const tasaDe = (valor: number | null | undefined): number | null => {
  const n = valor === null || valor === undefined ? NaN : Number(valor);
  return Number.isFinite(n) && n >= 0 && n <= TASA_MAXIMA ? n : null;
};

/**
 * Las deudas y las tarjetas en una sola lista, sin contar dos veces la tarjeta
 * que también está cargada como deuda. Todas en la misma moneda.
 */
export function juntarDeudas(
  deudas: Deuda[],
  tarjetas: EstadoTarjeta[],
  tasas: Map<string, number | null>,
): { deudas: DeudaDelPlan[]; faltan: DatoQueFalta[]; repetidas: { tarjeta: string; acreedor: string }[] } {
  const faltan: DatoQueFalta[] = [];
  const repetidas: { tarjeta: string; acreedor: string }[] = [];
  const quedan = new Set(deudas);
  const salida: DeudaDelPlan[] = [];

  // Una deuda que se llama solo "Tarjeta" no dice de cuál es: no se descarta.
  const conNombre = deudas.filter((d) => normalizar(d.acreedor).length >= 3);

  for (const t of tarjetas) {
    const [repetida] = tarjetasRepetidasEnDeudas([t], conNombre);
    const doble = repetida ? conNombre.find((d) => d.tipo === "tarjeta" && d.acreedor === repetida.acreedor) : undefined;
    const acreedor = t.nombre && t.nombre !== t.emisor ? `${t.emisor} ${t.nombre}` : t.emisor;
    const saldo = t.saldo_utilizado ?? t.pago_total;

    if (saldo === null) {
      // Si está cargada como deuda, esa sí tiene saldo.
      if (!doble) faltan.push({ acreedor, dato: "saldo" });
      continue;
    }
    if (doble) {
      quedan.delete(doble);
      repetidas.push(repetida);
    }
    if (saldo <= 0) continue;

    const mesesConCuotas = Math.max(0, ...t.compras.map((c) => c.cuotas_restantes));
    salida.push({
      acreedor,
      tipo: "tarjeta",
      moneda: t.moneda,
      saldo_declarado: saldo,
      saldo_declarado_el: t.saldo_al ?? t.resumen_al ?? "",
      cuota_monto: t.pago_minimo || (t.a_pagar_origen === "resumen" ? t.a_pagar : null) || doble?.cuota_monto || null,
      cuota_dia: t.dia_vencimiento ?? doble?.cuota_dia ?? null,
      cuotas_totales: null,
      cuotas_pagadas: 0,
      tasa_anual: tasaDe(tasas.get(t.id)) ?? tasaDe(doble?.tasa_anual),
      vence_el: null,
      estado: doble?.estado ?? "al_dia",
      preocupa: doble?.preocupa ?? false,
      es_tarjeta: true,
      sin_interes: Array.from({ length: mesesConCuotas }, (_, mes) =>
        t.compras
          .filter((c) => c.moneda === t.moneda)
          .reduce((total, c) => total + c.monto_cuota * Math.max(0, c.cuotas_restantes - mes - 1), 0),
      ),
    });
  }

  const todas = [...deudas.filter((d) => quedan.has(d) && d.estado !== "saldada" && d.saldo_declarado > 0).map(conTasa), ...salida];
  for (const d of todas) {
    if (d.cuota_monto === null) faltan.push({ acreedor: d.acreedor, dato: "cuota" });
    if (d.tasa_anual === null) faltan.push({ acreedor: d.acreedor, dato: "tasa" });
  }

  return { deudas: todas, faltan, repetidas };
}

/** La tasa declarada; si falta, la que explica esa cuota para ese saldo. */
function conTasa(d: Deuda): DeudaDelPlan {
  const declarada = tasaDe(d.tasa_anual);
  if (declarada !== null) return { ...d, tasa_anual: declarada };
  // A la familia se le devuelve lo que prestó, salvo que la persona diga otra cosa.
  if (d.tipo === "familiar") return { ...d, tasa_anual: 0 };

  const restantes = cuotasRestantes(d);
  if (d.cuota_monto && restantes !== null && restantes >= CUOTAS_PARA_ESTIMAR && !esSumaDeCuotas(d)) {
    const anual = aAnual(tasaQueIguala(d.saldo_declarado, Array<number>(restantes).fill(d.cuota_monto)));
    if (anual > 0 && anual <= TASA_ESTIMADA_MAXIMA) return { ...d, tasa_anual: anual, tasa_estimada: true };
  }
  return { ...d, tasa_anual: null };
}

/**
 * El saldo que anotó la persona es cuota × cuotas que faltan: ya trae los
 * intereses adentro. No es lo que pagaría si cancela hoy.
 */
function esSumaDeCuotas(d: Deuda): boolean {
  const restantes = cuotasRestantes(d);
  if (!d.cuota_monto || !restantes) return false;
  return d.saldo_declarado >= d.cuota_monto * restantes * 0.99;
}

type Viva = { deuda: DeudaDelPlan; saldo: number; mensual: number; intereses: number; termina: number | null };

function arrancar(d: DeudaDelPlan): Viva {
  const mensual = (1 + (d.tasa_anual ?? 0) / 100) ** (1 / 12) - 1;
  const restantes = cuotasRestantes(d);
  const saldo =
    !d.es_tarjeta && mensual > 0 && restantes && d.cuota_monto && esSumaDeCuotas(d)
      ? (d.cuota_monto * (1 - (1 + mensual) ** -restantes)) / mensual
      : d.saldo_declarado;
  return { deuda: d, saldo, mensual, intereses: 0, termina: null };
}

/** Paga mes a mes. Con `presupuesto` nulo, solo lo que piden. `false` si no se termina. */
function recorrer(vivas: Viva[], presupuesto: number | null): boolean {
  for (let mes = 0; mes < MAX_MESES; mes += 1) {
    if (vivas.every((v) => v.termina !== null)) return true;
    let queda = presupuesto ?? 0;

    const pagar = (v: Viva, monto: number) => {
      v.saldo -= monto;
      queda -= monto;
      if (v.saldo < 0.005) {
        v.saldo = 0;
        v.termina = mes + 1;
      }
    };
    const sumarInteres = (v: Viva, base: number) => {
      const interes = Math.max(0, base) * v.mensual;
      v.saldo += interes;
      v.intereses += interes;
    };

    const abiertas = vivas.filter((v) => v.termina === null);
    for (const v of abiertas) {
      // En un préstamo la cuota ya incluye el interés del mes.
      if (!v.deuda.es_tarjeta) sumarInteres(v, v.saldo);
      if (v.deuda.cuota_monto) pagar(v, Math.min(v.saldo, v.deuda.cuota_monto));
    }

    while (queda > 0.005) {
      const abierta = vivas.filter((v) => v.termina === null);
      const destino = elegirDestino(abierta.map((v) => ({ ...v.deuda, saldo_declarado: v.saldo })));
      if (!destino) break;
      const v = abierta[destino.indice];
      pagar(v, Math.min(v.saldo, queda));
    }

    // En una tarjeta corre sobre lo que quedó sin pagar.
    for (const v of vivas) {
      if (v.termina === null && v.deuda.es_tarjeta) sumarInteres(v, v.saldo - (v.deuda.sin_interes?.[mes] ?? 0));
    }
  }
  return vivas.every((v) => v.termina !== null);
}

/**
 * `capacidadMensual` es lo que queda por mes para deudas. `null` si no alcanza
 * para lo que piden (ahí lo que toca es negociar) o si ni así se termina.
 */
export function simularSalida(deudas: DeudaDelPlan[], capacidadMensual: number, hoy: string): Simulacion | null {
  const cuotas = deudas.reduce((t, d) => t + Math.min(d.cuota_monto ?? 0, d.saldo_declarado), 0);
  if (deudas.length === 0 || capacidadMensual <= 0 || cuotas > capacidadMensual) return null;

  const { moneda } = deudas[0];
  const conPlan = deudas.map(arrancar);
  if (!recorrer(conPlan, capacidadMensual)) return null;

  const minimas = deudas.filter((d) => d.cuota_monto).map(arrancar);
  const termina = recorrer(minimas, null);
  const todasConCuota = minimas.length === deudas.length;

  const mesDe = (meses: number) => sumarMeses(hoy, meses).slice(0, 7);
  const camino = (vivas: Viva[]): Camino => {
    const meses = Math.max(...vivas.map((v) => v.termina as number));
    return { meses, termina: mesDe(meses), intereses: redondearMonto(vivas.reduce((t, v) => t + v.intereses, 0), moneda) };
  };

  // Se comparan las mismas deudas: la que no tiene cuota no tiene un "pagar solo lo que piden".
  const sumar = (vivas: Viva[]) => vivas.filter((v) => v.deuda.cuota_monto).reduce((t, v) => t + v.intereses, 0);
  const cobranInteres = minimas.some((v) => v.mensual > 0);

  return {
    minimo: termina && todasConCuota ? camino(minimas) : null,
    minimo_no_termina: !termina,
    plan: {
      ...camino(conPlan),
      orden: conPlan
        .map((v) => ({ acreedor: v.deuda.acreedor, meses: v.termina as number }))
        .sort((a, b) => a.meses - b.meses)
        .map((v) => ({ acreedor: v.acreedor, termina: mesDe(v.meses) })),
    },
    ahorro: termina && cobranInteres ? redondearMonto(Math.max(0, sumar(minimas) - sumar(conPlan)), moneda) : null,
    es_piso: deudas.some((d) => d.tasa_anual === null || d.tasa_anual === undefined),
  };
}

/**
 * Los gastos del mes sin las cuotas que el plan va a repartir.
 *
 * Si el débito del préstamo llega todos los meses, EOS ya lo detecta como un
 * gasto fijo. Contarlo ahí y además como cuota achica dos veces lo que queda.
 * Mismo criterio que `sinDuplicar`: monto a un 10 % y fecha a tres días. Cada
 * cuota saca un solo gasto.
 */
export function sinLasCuotas<T extends { monto: number; fecha: string }>(
  gastos: T[],
  cuotas: { monto: number; fecha: string }[],
): T[] {
  const quedan = [...gastos];
  for (const c of cuotas) {
    const i = quedan.findIndex(
      (g) =>
        Math.abs(g.monto - c.monto) <= c.monto * 0.1 && Math.abs(Date.parse(g.fecha) - Date.parse(c.fecha)) <= 3 * 86_400_000,
    );
    if (i >= 0) quedan.splice(i, 1);
  }
  return quedan;
}
