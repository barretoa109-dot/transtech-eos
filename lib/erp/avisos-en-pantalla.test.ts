import assert from "node:assert/strict";
import { test } from "node:test";

import type { LecturaComprobante } from "../pagos/comprobante-ia.ts";
import { claveDeAdvertencia } from "./advertencias-comprobante.ts";
import { leerAvisosDeCierre } from "./avisos-cierre.ts";
import { conciliarComprobante } from "./conciliar-cobro.ts";
import { armarLibro } from "./libro-contador.ts";

test("la pantalla reconoce todas las advertencias de un comprobante", () => {
  const lectura: LecturaComprobante = {
    es_comprobante: true,
    banco_destino: null,
    cuenta_destino: null,
    titular_destino: null,
    documento_destino: null,
    entidad_origen: null,
    tipo_entidad_origen: null,
    senales_de_edicion: ["dos letras distintas"],
    monto: null,
    moneda: "PYG",
    fecha: "2027-01-02",
    numero_operacion: null,
    estado_operacion: "pendiente",
  };
  const claves = (l: LecturaComprobante) => conciliarComprobante(l, [], "2026-12-26").advertencias.map(claveDeAdvertencia);
  assert.deepEqual(claves(lectura), ["pendiente", "editada", "sin_numero", "futura", "sin_monto"]);
  assert.deepEqual(claves({ ...lectura, estado_operacion: "rechazada" }), ["rechazada"]);
  assert.equal(claveDeAdvertencia("Una nueva."), null);
});

test("la pantalla reconoce los avisos del libro y no repite los pendientes", () => {
  const base = { condicion: "contado", contacto: null, items: [{ iva: 10, total: 110_000 }], total: 110_000 };
  const libro = armarLibro({
    desde: "2026-11-01",
    hasta: "2026-11-30",
    ventas: [
      { ...base, id: "v1", fecha: "2026-11-02", moneda: "PYG", estado: "anulada" },
      { ...base, id: "v2", fecha: "2026-11-03", moneda: "USD", estado: "cobrada" },
    ],
    compras: [{ ...base, id: "c1", fecha: "2026-11-04", moneda: "PYG", estado: "pagada", numero_comprobante: null }],
    movimientos: [],
    otros: [{ id: "o1", fecha: "2026-11-05", tipo: "gasto", monto: 5000, moneda: "PYG", descripcion: "Taxi", categoria: null }],
  });
  assert.equal(libro.avisos.length, 4);
  assert.deepEqual(leerAvisosDeCierre(libro.avisos), [
    { tipo: "anuladas", de: "ventas", cantidad: 1 },
    { tipo: "otra_moneda", de: "ventas", cantidad: 1, monedas: "USD" },
  ]);

  const vacio = armarLibro({ desde: "2026-11-01", hasta: "2026-11-30", ventas: [], compras: [], movimientos: [] });
  assert.deepEqual(leerAvisosDeCierre(vacio.avisos), [{ tipo: "vacio" }]);
  assert.deepEqual(leerAvisosDeCierre(["Algo nuevo."]), [{ tipo: "otro", texto: "Algo nuevo." }]);
});
