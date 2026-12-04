import test, { describe } from "node:test";
import assert from "node:assert/strict";

import { decidirAjaPersonal } from "./primer-aja-personal.ts";

const gasto = (monto: number, moneda = "PYG") => ({ tipo: "gasto", monto, moneda });
const ingreso = (monto: number, moneda = "PYG") => ({ tipo: "ingreso", monto, moneda });

describe("primer ajá: Personal", () => {
  test("ingreso y gasto: entró, salió y diferencia", () => {
    const t = decidirAjaPersonal([ingreso(3000000), gasto(46000)]);
    assert.equal(t?.tipo, "venta");
    if (t?.tipo !== "venta") return;
    assert.deepEqual(t.filas.map((f) => f.etiqueta), ["Entró este mes", "Salió este mes", "Diferencia del mes"]);
  });

  test("solo gastos: no inventa diferencia y pide los ingresos", () => {
    const t = decidirAjaPersonal([gasto(46000)]);
    if (t?.tipo !== "venta") return assert.fail("debía haber tarjeta");
    assert.deepEqual(t.filas.map((f) => f.etiqueta), ["Salió este mes"]);
    assert.match(t.cierre, /cobrás/);
  });

  test("salió más de lo que entró: se avisa, no se muestra negativo", () => {
    const t = decidirAjaPersonal([ingreso(100000), gasto(250000)]);
    if (t?.tipo !== "venta") return assert.fail("debía haber tarjeta");
    const ultima = t.filas[t.filas.length - 1];
    assert.equal(ultima.tono, "alerta");
    assert.ok(!ultima.valor.includes("-"));
  });

  test("otra moneda en el mes: nada, nunca se suman monedas", () => {
    assert.equal(decidirAjaPersonal([gasto(46000), gasto(20, "USD")]), null);
  });

  test("un tipo poco claro (compromiso, devolución): nada", () => {
    assert.equal(decidirAjaPersonal([{ tipo: "devolucion", monto: 5000, moneda: "PYG" }]), null);
    assert.equal(decidirAjaPersonal([{ tipo: "compromiso", monto: 5000, moneda: "PYG" }]), null);
  });

  test("los anulados (monto 0) no cuentan", () => {
    const t = decidirAjaPersonal([gasto(0), gasto(46000)]);
    if (t?.tipo !== "venta") return assert.fail("debía haber tarjeta");
    assert.equal(t.filas.length, 1);
  });

  test("sin movimientos vivos → nada", () => {
    assert.equal(decidirAjaPersonal([]), null);
    assert.equal(decidirAjaPersonal([gasto(0)]), null);
  });

  test("ya no es el comienzo (más de 5) → nada", () => {
    assert.equal(decidirAjaPersonal(Array.from({ length: 6 }, () => gasto(1000))), null);
  });
});
