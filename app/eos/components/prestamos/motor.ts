import { decimalesDe } from "@/lib/finanzas/monedas";

/**
 * PROVISORIO: la cuenta de un préstamo, para poder dibujar las pantallas.
 *
 * El motor de verdad lo hace Principal en `lib/`, con sus pruebas. Los tipos
 * son los del plan (pestaña "Datos y API"), así que al llegar se borra este
 * archivo y se cambia el import.
 */
export type EntradaPrestamo = {
  moneda: string;
  capital: number;
  tasa: { valor: number; tipo: "TNA" | "TEA" };
  plazo_meses: number;
  sistema: "frances" | "aleman";
  cargos: { nombre: string; tipo: "fijo" | "porcentaje_capital"; valor: number; momento: "al_desembolso" | "cada_cuota" }[];
  iva_interes_pct: number | null;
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

export type ResultadoPrestamo = {
  recibe: number;
  primera_cuota: number;
  ultima_cuota: number;
  total_intereses: number;
  total_cargos: number;
  total_a_pagar: number;
  tea: number;
  costo_total_anual: number;
  cuotas: FilaCuota[];
  avisos: ("supera_tope_bcp" | "tope_desactualizado" | "faltan_cargos")[];
};

/** El mismo día, `meses` después; el último del mes si ese día no existe. */
export function sumarMeses(iso: string, meses: number): string {
  const [anio, mes, dia] = iso.split("-").map(Number);
  const ultimo = new Date(Date.UTC(anio, mes + meses, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes - 1 + meses, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

/** La tasa por mes que iguala lo recibido con lo pagado. */
function tasaMensual(recibe: number, pagos: number[]): number {
  const valorHoy = (r: number) => pagos.reduceRight((suma, pago) => (suma + pago) / (1 + r), 0);
  let baja = 0;
  let alta = 1;
  while (valorHoy(alta) > recibe && alta < 1e6) alta *= 2;
  for (let i = 0; i < 80; i++) {
    const medio = (baja + alta) / 2;
    if (valorHoy(medio) > recibe) baja = medio;
    else alta = medio;
  }
  return (baja + alta) / 2;
}

export function calcularPrestamo(e: EntradaPrestamo): ResultadoPrestamo {
  const escala = 10 ** decimalesDe(e.moneda);
  const redondear = (n: number) => Math.round(n * escala) / escala;
  const n = e.plazo_meses;
  const i = e.tasa.tipo === "TNA" ? e.tasa.valor / 1200 : (1 + e.tasa.valor / 100) ** (1 / 12) - 1;

  const sumarCargos = (momento: EntradaPrestamo["cargos"][number]["momento"]) =>
    redondear(
      e.cargos
        .filter((c) => c.momento === momento)
        .reduce((t, c) => t + (c.tipo === "fijo" ? c.valor : (e.capital * c.valor) / 100), 0),
    );
  const alRecibir = sumarCargos("al_desembolso");
  const porCuota = sumarCargos("cada_cuota");
  const pareja = redondear(i === 0 ? e.capital / n : (e.capital * i) / (1 - (1 + i) ** -n));

  const cuotas: FilaCuota[] = [];
  let saldo = e.capital;
  for (let numero = 1; numero <= n; numero++) {
    const interes = redondear(saldo * i);
    // La última absorbe el redondeo, para que el saldo cierre en cero.
    const capital = numero === n ? saldo : e.sistema === "frances" ? redondear(pareja - interes) : redondear(e.capital / n);
    const iva = redondear((interes * (e.iva_interes_pct ?? 0)) / 100);
    saldo = redondear(saldo - capital);
    cuotas.push({
      numero,
      fecha: sumarMeses(e.primera_cuota, numero - 1),
      capital,
      interes,
      cargos: porCuota,
      iva,
      total: redondear(capital + interes + porCuota + iva),
      saldo,
    });
  }

  const sumar = (campo: "interes" | "total") => redondear(cuotas.reduce((t, c) => t + c[campo], 0));
  const recibe = redondear(e.capital - alRecibir);
  return {
    recibe,
    primera_cuota: cuotas[0].total,
    ultima_cuota: cuotas[n - 1].total,
    total_intereses: sumar("interes"),
    total_cargos: redondear(alRecibir + porCuota * n),
    total_a_pagar: sumar("total"),
    tea: ((1 + i) ** 12 - 1) * 100,
    costo_total_anual: ((1 + tasaMensual(recibe, cuotas.map((c) => c.total))) ** 12 - 1) * 100,
    cuotas,
    avisos: e.cargos.length === 0 ? ["faltan_cargos"] : [],
  };
}
