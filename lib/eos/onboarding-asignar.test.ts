import assert from "node:assert/strict";
import { test } from "node:test";

import { emparejar, limpiarCuentas, limpiarVencimientos } from "./onboarding-asignar.ts";

const HOY = "2026-12-23";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("el saldo de un extracto conserva su fecha; el escrito a mano es de hoy", () => {
  const cuenta = { nombre: "Itaú", tipo: "banco", saldo_declarado: 100 };
  assert.equal(limpiarCuentas([{ ...cuenta, saldo_declarado_el: "2026-11-30" }], HOY)[0].saldo_declarado_el, "2026-11-30");
  assert.equal(limpiarCuentas([cuenta], HOY)[0].saldo_declarado_el, HOY);
  assert.equal(limpiarCuentas([{ ...cuenta, saldo_declarado_el: "2027-01-01" }], HOY)[0].saldo_declarado_el, HOY);
});

test("una cuenta sin saldo no lleva fecha, y lo inválido no entra", () => {
  const [c] = limpiarCuentas([{ nombre: "Itaú", tipo: "banco", saldo_declarado: null }], HOY);
  assert.equal(c.saldo_declarado, null);
  assert.equal(c.saldo_declarado_el, null);
  assert.deepEqual(limpiarCuentas([{ nombre: "", tipo: "banco" }, { nombre: "Visa", tipo: "tarjeta_credito" }, null, 3], HOY), []);
  assert.deepEqual(limpiarCuentas("x", HOY), []);
});

test("un vencimiento necesita de qué es, cuánto y qué día", () => {
  const v = { descripcion: "Alquiler", monto: 1_200_000, dia_del_mes: 5 };
  assert.equal(limpiarVencimientos([v]).length, 1);
  assert.equal(limpiarVencimientos([{ ...v, monto: 0 }, { ...v, dia_del_mes: 32 }, { ...v, descripcion: "" }]).length, 0);
});

test("reintentar no duplica", () => {
  const nuevo = { id: null, nombre: "banco itau" };
  assert.deepEqual(emparejar([nuevo], [{ id: A, clave: "Banco Itaú" }], (n) => n.nombre), [A]);
  assert.deepEqual(emparejar([nuevo], [], (n) => n.nombre), [null]);
});

test("dos cuentas del mismo banco siguen siendo dos", () => {
  const dos = [{ id: null, nombre: "Itaú" }, { id: null, nombre: "Itaú" }];
  assert.deepEqual(emparejar(dos, [{ id: A, clave: "Itaú" }], (n) => n.nombre), [A, null]);
  assert.deepEqual(emparejar(dos, [{ id: A, clave: "Itaú" }, { id: B, clave: "Itaú" }], (n) => n.nombre), [A, B]);
});

test("el id manda sobre el nombre, y uno ajeno no se acepta", () => {
  const guardados = [{ id: A, clave: "Itaú" }, { id: B, clave: "Ueno" }];
  assert.deepEqual(
    emparejar([{ id: null, nombre: "Ueno" }, { id: B, nombre: "Ueno sueldo" }], guardados, (n) => n.nombre),
    [null, B],
  );
  assert.deepEqual(emparejar([{ id: "33333333-3333-4333-8333-333333333333", nombre: "X" }], guardados, (n) => n.nombre), [null]);
});
