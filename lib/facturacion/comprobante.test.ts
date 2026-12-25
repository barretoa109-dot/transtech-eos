import assert from "node:assert/strict";
import { test } from "node:test";

import { armarComprobante } from "./comprobante.ts";

const comprobante = (total: number, moneda = "USD", precio = 13.75) =>
  JSON.stringify(
    armarComprobante({
      config: {},
      venta: { moneda, total, items: [{ descripcion: "Cable", cantidad: 1, precio_unitario: precio, iva: 10, orden: 0 }] },
      cdc: "1",
      numero: "001-001-0000001",
      fechaEmision: "2026-12-25",
      esBorrador: true,
    }).bloques[0],
  );

test("una venta en dólares sale con sus centavos", () => {
  assert.match(comprobante(13.75), /"13,75"/);
});

test("una venta guardada al entero, antes de la v288, sale con lo que se cobró", () => {
  assert.match(comprobante(14), /"14,00"/);
});

test("en guaraníes no hay decimales", () => {
  assert.match(comprobante(55000, "PYG", 55000), /"55\.000"/);
});
