import assert from "node:assert/strict";
import { test } from "node:test";

import type { Deuda } from "./deudas.ts";
import { tasaAGuardar } from "./leerTasas.ts";
import { calcularPrestamo } from "./prestamos.ts";
import { juntarDeudas, simularSalida, sinLasCuotas, type DeudaDelPlan } from "./salirDeDeudas.ts";
import { estadoDeTarjeta, type CompraEnCuotas, type Tarjeta } from "./tarjetas.ts";

const HOY = "2026-12-26";

const deuda = (p: Partial<DeudaDelPlan> = {}): DeudaDelPlan => ({
  acreedor: "Banco",
  tipo: "prestamo",
  moneda: "PYG",
  saldo_declarado: 10_000_000,
  saldo_declarado_el: HOY,
  cuota_monto: 1_000_000,
  cuota_dia: 5,
  cuotas_totales: null,
  cuotas_pagadas: 0,
  tasa_anual: null,
  vence_el: null,
  estado: "al_dia",
  preocupa: false,
  ...p,
});

const tarjeta = (p: Partial<Tarjeta> = {}, compras: CompraEnCuotas[] = []) =>
  estadoDeTarjeta(
    {
      id: "t1",
      emisor: "Ueno",
      nombre: null,
      moneda: "PYG",
      linea_total: 10_000_000,
      saldo_utilizado: 5_000_000,
      saldo_al: HOY,
      dia_cierre: 20,
      dia_vencimiento: 5,
      pago_minimo: 500_000,
      pago_total: 5_000_000,
      resumen_al: HOY,
      ...p,
    },
    compras,
    HOY,
  );

test("dos tarjetas y un préstamo: cuál primero, cuánto ahorra y cuándo termina", () => {
  const { deudas, faltan } = juntarDeudas(
    [deuda({ acreedor: "Préstamo", tasa_anual: 20 })],
    [tarjeta(), tarjeta({ id: "t2", emisor: "Itaú", saldo_utilizado: 3_000_000, pago_total: 3_000_000 })],
    new Map([["t1", 18], ["t2", 40]]),
  );
  assert.deepEqual(faltan, []);

  const s = simularSalida(deudas, 3_000_000, HOY)!;
  assert.equal(s.plan.orden[0].acreedor, "Itaú");
  assert.ok(s.minimo && s.plan.meses < s.minimo.meses);
  assert.ok(s.ahorro! > 0);
  assert.ok(Math.abs(s.ahorro! - (s.minimo!.intereses - s.plan.intereses)) <= 1);
  assert.equal(s.es_piso, false);
  assert.match(s.plan.termina, /^2027-\d{2}$/);
});

test("un préstamo sin plata extra termina en sus cuotas y paga el interés de su tabla", () => {
  const tabla = calcularPrestamo({
    moneda: "PYG", capital: 10_000_000, tasa: { valor: 30, tipo: "TEA" }, plazo_meses: 12,
    sistema: "frances", cargos: [], iva_interes_pct: null, primera_cuota: "2027-01-05",
  });
  const cuota = tabla.primera_cuota;
  const s = simularSalida([deuda({ cuota_monto: cuota + 1, tasa_anual: 30 })], cuota + 1, HOY)!;
  assert.equal(s.plan.meses, 12);
  assert.ok(Math.abs(s.plan.intereses - tabla.total_intereses) < 50);
  assert.equal(s.ahorro, 0);
});

test("sin la tasa, la estima con el saldo, la cuota y las cuotas que faltan", () => {
  const { deudas } = juntarDeudas([deuda({ cuota_monto: 961_000, cuotas_totales: 12 })], [], new Map());
  assert.equal(deudas[0].tasa_estimada, true);
  assert.ok(deudas[0].tasa_anual! > 25 && deudas[0].tasa_anual! < 40, String(deudas[0].tasa_anual));
});

test("un saldo que es cuota por cuotas no sirve para estimar: la tasa falta y no hay ahorro", () => {
  const { deudas, faltan } = juntarDeudas([deuda({ saldo_declarado: 12_000_000, cuotas_totales: 12 })], [], new Map());
  assert.deepEqual(faltan, [{ acreedor: "Banco", dato: "tasa" }]);
  const s = simularSalida(deudas, 2_000_000, HOY)!;
  assert.equal(s.ahorro, null);
  assert.equal(s.es_piso, true);
  assert.equal(s.plan.meses, 6);
});

test("con la tasa declarada, ese saldo se lleva a lo que se debe hoy", () => {
  const s = simularSalida([deuda({ saldo_declarado: 12_000_000, cuotas_totales: 12, tasa_anual: 30 })], 1_000_000, HOY)!;
  assert.equal(s.plan.meses, 12);
  assert.ok(s.plan.intereses > 1_000_000 && s.plan.intereses < 2_000_000);
});

test("pagar el mínimo que no cubre el interés no termina nunca, y se dice", () => {
  const { deudas } = juntarDeudas([], [tarjeta({ pago_minimo: 50_000 })], new Map([["t1", 60]]));
  const s = simularSalida(deudas, 1_000_000, HOY)!;
  assert.equal(s.minimo, null);
  assert.equal(s.minimo_no_termina, true);
  assert.equal(s.ahorro, null);
  assert.ok(s.plan.meses <= 7);
});

test("la tarjeta cargada también como deuda se cuenta una vez y hereda lo que solo estaba ahí", () => {
  const vieja = deuda({ acreedor: "Tarjeta Ueno", tipo: "tarjeta", tasa_anual: 35, preocupa: true }) as Deuda;
  const r = juntarDeudas([vieja], [tarjeta()], new Map());
  assert.equal(r.deudas.length, 1);
  assert.equal(r.deudas[0].saldo_declarado, 5_000_000);
  assert.equal(r.deudas[0].tasa_anual, 35);
  assert.equal(r.deudas[0].preocupa, true);
  assert.equal(r.repetidas.length, 1);
});

test("si la tarjeta no tiene saldo queda la deuda; y una deuda que se llama solo Tarjeta no se descarta", () => {
  const vieja = deuda({ acreedor: "Tarjeta Ueno", tipo: "tarjeta" }) as Deuda;
  const sinSaldo = tarjeta({ saldo_utilizado: null, saldo_al: null, pago_total: null, pago_minimo: null, resumen_al: null });
  assert.deepEqual(juntarDeudas([vieja], [sinSaldo], new Map()).deudas.map((d) => d.acreedor), ["Tarjeta Ueno"]);
  assert.deepEqual(juntarDeudas([], [sinSaldo], new Map()).faltan, [{ acreedor: "Ueno", dato: "saldo" }]);
  assert.equal(juntarDeudas([deuda({ acreedor: "Tarjeta", tipo: "tarjeta" })], [tarjeta()], new Map()).deudas.length, 2);
});

test("las cuotas de la tarjeta que no vencieron no pagan interés", () => {
  const compra: CompraEnCuotas = {
    id: "c", tarjeta_id: "t1", descripcion: "Heladera", moneda: "PYG", monto_total: null,
    monto_cuota: 500_000, cuotas_totales: 10, cuotas_pagadas: 0, primera_cuota: "2027-01-05",
  };
  const { deudas } = juntarDeudas([], [tarjeta({}, [compra])], new Map([["t1", 40]]));
  const s = simularSalida(deudas, 500_000, HOY)!;
  assert.equal(s.plan.meses, 10);
  assert.equal(s.plan.intereses, 0);
});

test("si no alcanza para lo que piden, no hay simulación", () => {
  assert.equal(simularSalida([deuda()], 900_000, HOY), null);
  assert.equal(simularSalida([], 900_000, HOY), null);
});

test("una deuda sin cuota entra al plan, pero no hay con qué comparar el plazo", () => {
  const s = simularSalida(
    [deuda({ tasa_anual: 30 }), deuda({ acreedor: "Hermano", tipo: "familiar", cuota_monto: null, tasa_anual: 0, saldo_declarado: 1_000_000 })],
    2_000_000,
    HOY,
  )!;
  assert.equal(s.minimo, null);
  assert.equal(s.minimo_no_termina, false);
  assert.ok(s.ahorro! > 0);
  assert.equal(s.plan.orden.length, 2);
});

test("el débito de la cuota que ya se detectó como gasto no se cuenta dos veces", () => {
  const gastos = [
    { monto: 1_000_000, fecha: "2027-01-05" },
    { monto: 1_000_000, fecha: "2027-01-06" },
    { monto: 300_000, fecha: "2027-01-05" },
  ];
  assert.equal(sinLasCuotas(gastos, [{ monto: 1_020_000, fecha: "2027-01-07" }]).length, 2);
});

test("guardar desde una pantalla que no conoce la tasa no la borra", () => {
  const previas = [{ id: "1", emisor: "Ueno", nombre: "la azul", moneda: "PYG", tasa_anual: 42 }];
  assert.equal(tasaAGuardar({ emisor: " ueno ", nombre: "la azul" }, previas), 42);
  assert.equal(tasaAGuardar({ emisor: "Ueno", nombre: "la azul", tasa_anual: null }, previas), null);
  assert.equal(tasaAGuardar({ emisor: "Ueno", tasa_anual: 45.5 }, previas), 45.5);
  assert.equal(tasaAGuardar({ emisor: "Ueno", tasa_anual: "45,5" }, previas), null);
  assert.equal(tasaAGuardar({ emisor: "Itaú" }, previas), null);
});
