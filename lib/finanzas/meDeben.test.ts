import assert from "node:assert/strict";
import { test } from "node:test";

import { juntarRespuestas } from "../eos/quien-me-debe.ts";
import { armarMeDeben, redactarMeDeben, totalesMeDeben, validarMeDeben, type FilaMeDeben } from "./meDeben.ts";

const HOY = "2026-12-26";
const fila = (p: Partial<FilaMeDeben> = {}): FilaMeDeben => ({
  id: "a", nombre: "Juan Pérez", telefono: "0981 123 456", moneda: "PYG", monto: 500_000,
  fecha: "2026-12-01", vence_el: "2026-12-20", nota: null, recordado_en: null, ...p,
});
const pago = (monto: number, deuda_id = "a") => ({ id: `p${monto}`, deuda_id, monto, fecha: "2026-12-10", movimiento_id: null });

test("con un pago parcial, el recordatorio pide solo lo que falta", () => {
  const [d] = armarMeDeben([fila()], [pago(200_000)], HOY);
  assert.equal(d.saldo, 300_000);
  assert.equal(d.situacion, "vencido");
  assert.equal(d.dias, 6);
  assert.match(d.recordatorio!.mensaje, /^Hola Juan, .*300\.000 que quedan de lo que te presté el 01\/12.*20\/12/);
  assert.ok(d.recordatorio!.enlace!.startsWith("https://wa.me/595981123456?text="));
  assert.equal(d.recordatorio!.conviene, true);
});

test("lo cobrado no se recuerda ni se suma, y va al final", () => {
  const lista = armarMeDeben([fila(), fila({ id: "b", nombre: "Ana", vence_el: null, moneda: "USD", monto: 20.5 })], [pago(500_000)], HOY);
  assert.deepEqual(lista.map((d) => [d.id, d.situacion]), [["b", "sin_fecha"], ["a", "cobrado"]]);
  assert.equal(lista[1].recordatorio, null);
  assert.deepEqual(totalesMeDeben(lista), [{ moneda: "USD", total: 20.5 }]);
});

test("no se insiste antes de una semana, ni se apura lo que falta para vencer", () => {
  const conviene = (p: Partial<FilaMeDeben>) => armarMeDeben([fila(p)], [], HOY)[0].recordatorio!.conviene;
  assert.equal(conviene({ recordado_en: "2026-12-22T15:00:00Z" }), false);
  assert.equal(conviene({ recordado_en: "2026-12-18T15:00:00Z" }), true);
  assert.equal(conviene({ vence_el: "2027-01-10" }), false);
  assert.equal(conviene({ vence_el: "2026-12-29" }), true);
  assert.equal(conviene({ vence_el: null }), false);
  assert.equal(conviene({ vence_el: null, fecha: "2026-11-20" }), true);
});

test("un teléfono que no es un celular paraguayo deja el mensaje sin enlace", () => {
  const [d] = armarMeDeben([fila({ telefono: "123" })], [], HOY);
  assert.equal(d.recordatorio!.enlace, null);
  assert.ok(d.recordatorio!.mensaje);
});

test("¿quién me debe? junta Negocio y Personal, y avisa si no pudo leer una parte", () => {
  const personal = redactarMeDeben(armarMeDeben([fila()], [], HOY));
  assert.ok(juntarRespuestas([], personal, HOY).startsWith("De lo que prestaste en Personal, te deben"));
  assert.match(juntarRespuestas([], "", HOY), /nadie te debe nada/);
  assert.match(juntarRespuestas([], null, HOY), /No pude revisar/);
  const cliente = { nombre: "Rosa", moneda: "PYG", saldo: 100_000, desde: "2026-12-01", vencidoHace: 2, venceEl: null };
  const ambos = juntarRespuestas([cliente], personal, HOY);
  assert.ok(ambos.includes("Rosa") && ambos.includes("Juan Pérez"));
});

test("valida antes de guardar", () => {
  const codigo = (b: Record<string, unknown>) => {
    const r = validarMeDeben({ nombre: "Juan", monto: 1000, ...b }, HOY);
    return "codigo" in r ? r.codigo : "ok";
  };
  assert.equal(codigo({}), "ok");
  assert.equal(codigo({ nombre: " " }), "nombre_invalido");
  assert.equal(codigo({ monto: "1.500" }), "monto_invalido");
  assert.equal(codigo({ monto: 0.4 }), "monto_invalido");
  assert.equal(codigo({ fecha: "2026-12-27" }), "fecha_invalida");
  assert.equal(codigo({ vence_el: "2026-12-01" }), "vencimiento_invalido");
  assert.equal(codigo({ moneda: "XXX" }), "moneda_invalida");
});
