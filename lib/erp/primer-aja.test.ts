import test, { describe } from "node:test";
import assert from "node:assert/strict";

import { enEspanol } from "../regional/frases.ts";
import { decidirAja, esAccionDeAja, type ProductoAja, type VentaAja } from "./primer-aja.ts";

const ahora = new Date("2026-12-04T15:00:00Z");
const haceUnMinuto = new Date(ahora.getTime() - 60_000).toISOString();

function venta(extra: Partial<VentaAja> = {}): VentaAja {
  return {
    id: "v1",
    fecha: "2026-12-04",
    moneda: "PYG",
    total: 150000,
    condicion: "contado",
    estado: "emitida",
    movimiento_id: "m1",
    creado_en: haceUnMinuto,
    items: [{ producto_id: "p1", descripcion: "Remera", cantidad: 3 }],
    ...extra,
  };
}

const remera: ProductoAja = { id: "p1", nombre: "Remera", stock_actual: 44, controla_stock: true };

describe("primer ajá: venta", () => {
  test("contado con stock: muestra caja y lo que queda", () => {
    const t = decidirAja({ accion: "REGISTRAR_VENTA", ventas: [venta()], productos: [remera], ahora });
    assert.equal(t?.tipo, "venta");
    if (t?.tipo !== "venta") return;
    const etiquetas = t.filas.map((f) => enEspanol(f.etiqueta));
    assert.deepEqual(etiquetas, ["Esta venta", "Entró a tu caja", "Stock de Remera"]);
    assert.equal(enEspanol(t.filas[2].valor), "quedan 44");
  });

  test("a crédito: dice Te deben y nunca Entró a tu caja", () => {
    const t = decidirAja({
      accion: "REGISTRAR_VENTA",
      ventas: [venta({ condicion: "credito", movimiento_id: null })],
      productos: [remera],
      ahora,
    });
    assert.ok(t?.tipo === "venta");
    if (t?.tipo !== "venta") return;
    assert.ok(t.filas.some((f) => enEspanol(f.etiqueta) === "Te deben"));
    assert.ok(!t.filas.some((f) => enEspanol(f.etiqueta) === "Entró a tu caja"));
  });

  test("contado sin movimiento: no afirma que entró plata", () => {
    const t = decidirAja({
      accion: "REGISTRAR_VENTA",
      ventas: [venta({ movimiento_id: null })],
      productos: [],
      ahora,
    });
    assert.ok(t?.tipo === "venta");
    if (t?.tipo !== "venta") return;
    assert.deepEqual(t.filas.map((f) => enEspanol(f.etiqueta)), ["Esta venta"]);
  });

  test("producto sin control de stock: sin línea de stock", () => {
    const t = decidirAja({
      accion: "REGISTRAR_VENTA",
      ventas: [venta()],
      productos: [{ ...remera, controla_stock: false }],
      ahora,
    });
    assert.ok(t?.tipo === "venta");
    if (t?.tipo !== "venta") return;
    assert.ok(!t.filas.some((f) => enEspanol(f.etiqueta).startsWith("Stock")));
  });

  test("stock negativo: se avisa, no se muestra como 'quedan -3'", () => {
    const t = decidirAja({
      accion: "REGISTRAR_VENTA",
      ventas: [venta()],
      productos: [{ ...remera, stock_actual: -3 }],
      ahora,
    });
    if (t?.tipo !== "venta") return assert.fail("debía haber tarjeta");
    const fila = t.filas[t.filas.length - 1];
    assert.equal(fila.tono, "alerta");
    assert.ok(!enEspanol(fila.valor).includes("quedan"));
  });

  test("no es la primera: más de una venta vigente → nada", () => {
    assert.equal(
      decidirAja({ accion: "REGISTRAR_VENTA", ventas: [venta(), venta({ id: "v2" })], productos: [remera], ahora }),
      null,
    );
  });

  test("las anuladas no cuentan", () => {
    const t = decidirAja({
      accion: "REGISTRAR_VENTA",
      ventas: [venta(), venta({ id: "v0", estado: "anulada" })],
      productos: [remera],
      ahora,
    });
    assert.equal(t?.tipo, "venta");
  });

  test("venta vieja (no es la que se acaba de anotar) → nada", () => {
    const vieja = new Date(ahora.getTime() - 60 * 60_000).toISOString();
    assert.equal(
      decidirAja({ accion: "REGISTRAR_VENTA", ventas: [venta({ creado_en: vieja })], productos: [remera], ahora }),
      null,
    );
  });

  test("sin fecha de creación → nada (no se adivina)", () => {
    assert.equal(
      decidirAja({ accion: "REGISTRAR_VENTA", ventas: [venta({ creado_en: null })], productos: [remera], ahora }),
      null,
    );
  });

  test("la acción dice venta pero no hay ninguna → nada", () => {
    assert.equal(decidirAja({ accion: "REGISTRAR_VENTA", ventas: [], productos: [], ahora }), null);
  });
});

describe("primer ajá: versión corta", () => {
  test("producto creado y todavía sin ventas → tarjeta corta", () => {
    const t = decidirAja({ accion: "CREAR_PRODUCTO", ventas: [], productos: [remera], ahora });
    assert.equal(t?.tipo, "corto");
  });

  test("si ya vendió, no se repite el empujón", () => {
    assert.equal(decidirAja({ accion: "CREAR_PRODUCTO", ventas: [venta()], productos: [remera], ahora }), null);
  });

  test("acciones ajenas no disparan nada", () => {
    assert.equal(esAccionDeAja("RESPONDER"), false);
    assert.equal(esAccionDeAja(undefined), false);
    assert.equal(esAccionDeAja("REGISTRAR_GASTO_FIJO"), false);
    assert.equal(decidirAja({ accion: "RESPONDER", ventas: [], productos: [], ahora }), null);
  });
});
