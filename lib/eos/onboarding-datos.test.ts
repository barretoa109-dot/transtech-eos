import assert from "node:assert/strict";
import { test } from "node:test";

import { aTextoEditable, cuentasParaGuardar, fijosParaGuardar, leerMontoEscrito } from "./onboarding-datos.ts";

const cuenta = { nombre: "Ueno", tipo: "banco", saldo: "", moneda: "PYG" as const };

test("los montos se leen como se escriben acá", () => {
  assert.equal(leerMontoEscrito("1.500.000", "x"), 1_500_000);
  assert.equal(leerMontoEscrito("₲ 350000", "x"), 350_000);
  assert.equal(leerMontoEscrito("Gs. 1.500.000", "x"), 1_500_000);
  assert.equal(leerMontoEscrito("0", "x"), 0);
  assert.equal(leerMontoEscrito("  ", "x"), null);
  assert.throws(() => leerMontoEscrito("mucho", "Ueno"), /Ueno/);
});

test("un monto guardado vuelve a leerse igual, con decimales también", () => {
  assert.equal(aTextoEditable(1_500_000), "1.500.000");
  for (const n of [0, 1_500_000, 1500.5, 20.25]) assert.equal(leerMontoEscrito(aTextoEditable(n), "x"), n);
});

test("el saldo viaja con la cuenta, y cero es un saldo", () => {
  assert.equal(cuentasParaGuardar([{ ...cuenta, saldo: "2.000.000" }])[0].saldo_declarado, 2_000_000);
  assert.equal(cuentasParaGuardar([{ ...cuenta, saldo: "0" }])[0].saldo_declarado, 0);
  assert.equal(cuentasParaGuardar([cuenta])[0].saldo_declarado, null);
});

test("un saldo sin nombre se guarda igual; un renglón vacío, no", () => {
  assert.equal(cuentasParaGuardar([{ ...cuenta, nombre: "", saldo: "500.000" }])[0].nombre, "Mi banco");
  assert.deepEqual(cuentasParaGuardar([{ ...cuenta, nombre: "" }]), []);
});

test("la moneda, la fecha del extracto y el id viajan con la cuenta", () => {
  const [c] = cuentasParaGuardar([{ ...cuenta, id: "a", moneda: "USD", saldo: "100", saldo_el: "2026-11-30" }]);
  assert.equal(c.id, "a");
  assert.equal(c.moneda, "USD");
  assert.equal(c.saldo_declarado_el, "2026-11-30");
  assert.equal(cuentasParaGuardar([{ ...cuenta, saldo_el: "2026-11-30" }])[0].saldo_declarado_el, null);
});

test("un vencimiento a medio llenar avisa qué falta en vez de perderse", () => {
  const fijo = { tipo: "gasto" as const, descripcion: "Alquiler", monto: "1.500.000", dia_del_mes: "5" };
  assert.deepEqual(fijosParaGuardar([{ ...fijo, id: "a" }]), [
    { id: "a", tipo: "gasto", descripcion: "Alquiler", monto: 1_500_000, dia_del_mes: 5 },
  ]);
  assert.throws(() => fijosParaGuardar([{ ...fijo, dia_del_mes: "" }]), /día/);
  assert.throws(() => fijosParaGuardar([{ ...fijo, monto: "" }]), /monto/);
  assert.deepEqual(fijosParaGuardar([{ ...fijo, descripcion: "", monto: "", dia_del_mes: "" }]), []);
});
