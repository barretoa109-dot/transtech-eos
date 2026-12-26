import assert from "node:assert/strict";
import { test } from "node:test";

import type { DocumentoCartera } from "../erp/cartera.ts";
import type { Deuda } from "../finanzas/deudas.ts";
import { saldoDeHoy } from "./caja.ts";
import { saldoLibreDelNegocio, type FijoNegocio } from "./saldoLibre.ts";

const HOY = "2026-12-23";

const cajaDe = (saldo: number | null, moneda = "PYG", el = HOY) =>
  saldoDeHoy(
    [
      {
        id: moneda,
        nombre: "Caja",
        tipo: "efectivo",
        moneda,
        saldo_declarado: saldo,
        saldo_declarado_el: saldo === null ? null : el,
        activa: true,
      },
    ],
    [],
    HOY,
  );

const compra = (extra: Partial<DocumentoCartera>): DocumentoCartera => ({
  id: "c",
  fecha: "2026-12-01",
  vence_el: "2027-01-05",
  moneda: "PYG",
  total: 1_000_000,
  cobrado: 0,
  contacto_id: null,
  contacto_nombre: null,
  ...extra,
});

const fijo = (extra: Partial<FijoNegocio> = {}): FijoNegocio => ({
  descripcion: "Alquiler del local",
  monto: 2_000_000,
  moneda: "PYG",
  dia_del_mes: 5,
  pagado_hasta: null,
  ...extra,
});

const deuda = (extra: Partial<Deuda> = {}): Deuda => ({
  acreedor: "Banco",
  tipo: "prestamo",
  moneda: "PYG",
  saldo_declarado: 6_000_000,
  saldo_declarado_el: "2026-12-01",
  cuota_monto: 500_000,
  cuota_dia: 28,
  cuotas_totales: 12,
  cuotas_pagadas: 0,
  vence_el: null,
  estado: "al_dia",
  preocupa: false,
  ...extra,
});

const calcular = (datos: Partial<Parameters<typeof saldoLibreDelNegocio>[0]>) =>
  saldoLibreDelNegocio({ hoy: HOY, caja: cajaDe(10_000_000), compras: [], fijos: [], deudas: [], ...datos });

test("a la caja se le restan compras, fijos y cuotas, y el detalle suma el total", () => {
  const [s] = calcular({
    compras: [compra({ contacto_nombre: "Distribuidora", cobrado: 400_000 })],
    fijos: [fijo()],
    deudas: [deuda()],
  });
  assert.equal(s.pagos.total, 3_100_000);
  assert.equal(s.monto, 6_900_000);
  assert.equal(
    s.detalle.reduce((t, p) => t + p.monto, 0),
    s.pagos.total,
  );
  assert.deepEqual(
    s.detalle.map((p) => p.origen).sort(),
    ["compra", "cuota", "fijo"],
  );
  assert.equal(s.proximo_pago?.fecha, "2026-12-28");
  assert.deepEqual(s.faltantes, []);
});

test("una compra vencida se resta, y no es el próximo pago", () => {
  const [s] = calcular({ compras: [compra({ vence_el: "2026-12-10" }), compra({ id: "d" })] });
  assert.equal(s.monto, 8_000_000);
  assert.equal(s.pagos.vencido, 1_000_000);
  assert.equal(s.proximo_pago?.fecha, "2027-01-05");
});

test("lo que vence hoy entra; lo que vence a los treinta días justos, no", () => {
  const [s] = calcular({
    compras: [compra({ vence_el: HOY }), compra({ id: "d", vence_el: "2027-01-22" })],
  });
  assert.equal(s.hasta, "2027-01-22");
  assert.equal(s.pagos.cantidad, 1);
  assert.equal(s.pagos.vencido, 0);
});

test("una compra sin vencimiento no se resta, pero se dice", () => {
  const [s] = calcular({ compras: [compra({ vence_el: null })] });
  assert.equal(s.monto, 10_000_000);
  assert.deepEqual(s.sin_fecha, { total: 1_000_000, cantidad: 1 });
  assert.match(s.faltantes.join(" "), /1 compra sin pagar/);
});

test("sin saldo de caja el monto es null y no cero, y los pagos se informan igual", () => {
  for (const caja of [[], cajaDe(null)]) {
    const [s] = calcular({ caja, compras: [compra({})] });
    assert.equal(s.monto, null);
    assert.equal(s.caja, null);
    assert.equal(s.pagos.total, 1_000_000);
    assert.match(s.faltantes[0], /Falta cargar/);
  }
});

test("una caja en cero sí es un número, y el faltante sale en negativo", () => {
  const [s] = calcular({ caja: cajaDe(0), compras: [compra({})] });
  assert.equal(s.monto, -1_000_000);
});

test("un fijo ya pagado este mes no se vuelve a restar hasta el siguiente", () => {
  const [s] = calcular({ fijos: [fijo({ dia_del_mes: 28, pagado_hasta: "2026-12-01" })] });
  assert.equal(s.pagos.total, 0);
});

test("un fijo que cae dos veces en el tramo se resta dos veces", () => {
  const [s] = saldoLibreDelNegocio({
    hoy: "2027-02-01",
    caja: cajaDe(10_000_000),
    compras: [],
    fijos: [fijo({ dia_del_mes: 1 })],
    deudas: [],
  });
  assert.deepEqual(
    s.detalle.map((p) => p.fecha),
    ["2027-02-01", "2027-03-01"],
  );
});

test("la cuota cargada también como gasto fijo se resta una sola vez", () => {
  const [s] = calcular({
    fijos: [fijo({ descripcion: "Préstamo", monto: 500_000, dia_del_mes: 28 })],
    deudas: [deuda()],
  });
  assert.equal(s.pagos.total, 500_000);
});

test("las monedas no se mezclan", () => {
  const r = calcular({
    caja: [...cajaDe(10_000_000), ...cajaDe(500, "USD")],
    compras: [compra({ moneda: "USD", total: 200 })],
  });
  assert.deepEqual(
    r.map((s) => [s.moneda, s.monto]),
    [["PYG", 10_000_000], ["USD", 300]],
  );
});

test("la tarjeta del negocio y la deuda de un solo pago también se restan", () => {
  const [r] = saldoLibreDelNegocio({
    hoy: HOY,
    caja: cajaDe(5_000_000),
    compras: [],
    fijos: [],
    deudas: [deuda({ cuota_monto: null, cuota_dia: null, cuotas_totales: null, saldo_declarado: 1_000_000, vence_el: "2027-01-10" })],
    tarjetas: [
      { tipo: "gasto", descripcion: "Tarjeta — Visa", monto: 700_000, fecha: "2027-01-05", periodicidad: "mensual", confianza: 1, moneda: "PYG" },
    ],
  });

  assert.equal(r.monto, 3_300_000);
  assert.deepEqual(r.faltantes, []);
});
