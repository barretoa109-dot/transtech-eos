import assert from "node:assert/strict";
import { test } from "node:test";

import { quedaPorMes, type MovimientoDelMes } from "./quedaPorMes.ts";

const HOY = "2026-12-28";
const ALQUILER = { nombre: "Alquiler", monto: 1_500_000, dia: 5 };

const mov = (tipo: "ingreso" | "gasto", fecha: string, monto: number, descripcion: string | null = null): MovimientoDelMes => ({
  tipo, fecha, monto, descripcion,
});

const mes = (m: string, super_ = 2_000_000) => [
  mov("ingreso", `2026-${m}-01`, 6_000_000, "Transferencia recibida"),
  mov("gasto", `2026-${m}-05`, 1_500_000, `Alquiler ${m}/2026`),
  mov("gasto", `2026-${m}-12`, super_, "Supermercado"),
];

const calcular = (cambios: Partial<Parameters<typeof quedaPorMes>[0]> = {}) =>
  quedaPorMes({
    hoy: HOY,
    movimientos: [...mes("09"), ...mes("10"), ...mes("11")],
    ingresosFijos: [6_000_000],
    compromisos: [ALQUILER],
    ...cambios,
  });

test("ni el sueldo ni el alquiler se cuentan dos veces", () => {
  assert.deepEqual(calcular(), {
    monto: 2_500_000, entra: 6_000_000, comprometido: 1_500_000, otros_gastos: 2_000_000, meses: 3,
  });
});

test("da lo mismo a principio que a fin de mes, y el mes en curso no cuenta", () => {
  const movimientos = [...mes("09"), ...mes("10"), ...mes("11"), mov("gasto", "2026-12-02", 9_000_000)];
  for (const hoy of ["2026-12-02", "2026-12-31"]) assert.equal(calcular({ hoy, movimientos })?.monto, 2_500_000);
});

test("una deuda nueva baja lo que queda aunque nunca se haya pagado", () => {
  const compromisos = [ALQUILER, { nombre: "Banco Itaú", monto: 700_000, dia: 20 }];
  assert.equal(calcular({ compromisos })?.monto, 1_800_000);
});

test("un pago sin nombre se reconoce por importe y día; si no coincide, cuenta aparte", () => {
  const con = (fecha: string) =>
    calcular({ movimientos: [mov("gasto", "2026-11-01", 100_000), mov("gasto", fecha, 1_480_000, "TRF 8891")] });
  assert.equal(con("2026-11-07")?.otros_gastos, 100_000);
  assert.equal(con("2026-11-25")?.otros_gastos, 1_580_000);
});

test("lo pagado de más sobre lo declarado cuenta: resumen de tarjeta mayor que las cuotas", () => {
  const r = calcular({
    movimientos: [mov("gasto", "2026-11-03", 900_000, "Pago de tarjeta — Visa")],
    compromisos: [{ nombre: "Visa", monto: 300_000, dia: 3 }],
  });
  assert.equal(r?.comprometido, 300_000);
  assert.equal(r?.otros_gastos, 600_000);
});

test("un mes con una compra grande no mueve el mes típico, y una devolución resta", () => {
  const movimientos = [...mes("09"), ...mes("10", 20_000_000), ...mes("11"), mov("gasto", "2026-11-20", -300_000)];
  assert.equal(calcular({ movimientos })?.otros_gastos, 2_000_000);
  assert.equal(calcular({ movimientos: [...mes("11"), mov("gasto", "2026-11-20", -300_000)] })?.otros_gastos, 1_700_000);
});

test("sin un mes completo o sin saber cuánto entra no hay número", () => {
  assert.equal(calcular({ movimientos: [] }), null);
  assert.equal(calcular({ movimientos: [mov("gasto", "2026-12-03", 50_000)] }), null);
  assert.equal(calcular({ movimientos: [mov("gasto", "2026-11-25", 50_000)] }), null, "empezó el 25");
  assert.equal(calcular({ movimientos: [mov("gasto", "2026-11-02", 50_000)], ingresosFijos: [] }), null);
});

test("puede dar negativo: hoy ya no alcanza", () => {
  assert.equal(calcular({ compromisos: [ALQUILER, { nombre: "Auto", monto: 4_000_000, dia: 10 }] })?.monto, -1_500_000);
});
