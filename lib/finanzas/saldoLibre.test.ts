import assert from "node:assert/strict";
import { test } from "node:test";

import { leerMonto } from "./gastoRapido.ts";
import { armarPanorama, tramoHastaElProximoIngreso } from "./panorama.ts";
import { armarSaldoLibre } from "./saldoLibre.ts";

const HOY = "2026-08-24";

function calcular(saldo: number, conSueldo = true) {
  const panorama = armarPanorama({
    hoy: HOY,
    hasta: "2026-11-22",
    saldoInicial: saldo,
    saldoInicialFecha: "2026-08-01",
    reservaMinima: 0,
    movimientos: [
      { tipo: "compromiso" as const, monto: 300_000, fecha: "2026-08-30", descripcion: "Colegio" },
      ...(conSueldo
        ? [{ tipo: "ingreso" as const, monto: 4_000_000, fecha: "2026-09-03", descripcion: "Sueldo" }]
        : []),
    ],
    conciliaciones: [],
    fijos: [],
    deudas: [
      {
        acreedor: "Banco",
        tipo: "prestamo",
        moneda: "PYG",
        saldo_declarado: 6_000_000,
        saldo_declarado_el: "2026-08-01",
        cuota_monto: 500_000,
        cuota_dia: 28,
        cuotas_totales: 12,
        cuotas_pagadas: 0,
        vence_el: null,
        estado: "al_dia",
        preocupa: false,
      },
    ],
  });
  const tramo = tramoHastaElProximoIngreso(panorama, HOY);
  return armarSaldoLibre({ hoy: HOY, disponibleReal: panorama.saldoActual - tramo.total, tramo });
}

test("los pagos del tramo incluyen la cuota del préstamo", () => {
  const s = calcular(1_800_000);
  assert.deepEqual(s.pagos, { total: 800_000, cantidad: 2 });
  assert.equal(s.monto, 1_000_000);
});

test("el próximo pago es el primero por fecha, venga de donde venga", () => {
  const p = calcular(1_800_000).proximo_pago;
  assert.equal(p?.fecha, "2026-08-28");
  assert.equal(p?.monto, 500_000);
});

test("por día se reparte hasta el próximo ingreso", () => {
  const s = calcular(1_800_000);
  assert.equal(s.hasta, "2026-09-03");
  assert.equal(s.hasta_un_ingreso, true);
  assert.equal(s.dias, 10);
  assert.equal(s.por_dia, 100_000);
});

test("sin plata libre, por día es cero y el monto sigue diciendo cuánto falta", () => {
  const s = calcular(500_000);
  assert.equal(s.monto, -300_000);
  assert.equal(s.por_dia, 0);
});

test("sin ingreso a la vista usa el mes por defecto y lo dice", () => {
  const s = calcular(1_800_000, false);
  assert.equal(s.hasta_un_ingreso, false);
  assert.equal(s.dias, 30);
});

test("'¿Puedo comprar algo?' entiende el monto como se escribe acá", () => {
  for (const [escrito, esperado] of [
    ["1.500.000", 1_500_000],
    ["50.000", 50_000],
    ["1500000", 1_500_000],
    ["₲ 350.000", 350_000],
    ["300 mil", 300_000],
  ] as const) {
    assert.equal(leerMonto(escrito)?.monto, esperado, escrito);
  }
});
