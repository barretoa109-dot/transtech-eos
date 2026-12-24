import test from "node:test";
import assert from "node:assert/strict";

import { esPromesaSinContenido, pideInforme } from "./pedido-de-informe.ts";

test("reconoce los pedidos de informe y análisis", () => {
  for (const m of [
    "Analizá el flujo de caja del mes",
    "haceme un informe de mi negocio",
    "quiero un reporte de ventas",
    "¿Cómo va mi negocio?",
    "dame un análisis de gastos",
    "un resumen del mes por favor",
    "balance de la semana",
  ]) {
    assert.equal(pideInforme(m), true, m);
  }
});

test("no confunde el resumen de la tarjeta ni una venta con un informe", () => {
  for (const m of ["pagué el resumen de la Visa", "vendí 3 bolsas a Rossana", "¿cuánto tengo en Ueno?"]) {
    assert.equal(pideInforme(m), false, m);
  }
});

test("una promesa sin cifras es una respuesta vacía", () => {
  assert.equal(
    esPromesaSinContenido(
      "Voy a revisar los cobros y pagos del negocio de este mes para ver cuánto efectivo entró, cuánto salió y qué compromisos quedan pendientes. Con el saldo disponible solo no alcanza para medir el flujo.",
    ),
    true,
  );
  assert.equal(esPromesaSinContenido("Dale, dejame analizar tus ventas."), true);
  assert.equal(esPromesaSinContenido("Perfecto, ahora reviso cómo viene el mes."), true);
  assert.equal(esPromesaSinContenido("Voy a revisar los cobros de los últimos 30 días."), true);
  assert.equal(esPromesaSinContenido("Voy a analizar diciembre de 2026."), true);
});

test("una respuesta con cifras, una búsqueda o un texto largo no es una promesa", () => {
  assert.equal(esPromesaSinContenido("Voy a revisar: este mes entraron Gs. 4.500.000 y salieron Gs. 3.200.000."), false);
  assert.equal(esPromesaSinContenido("Voy a revisar: gastaste 450 mil más que en noviembre."), false);
  assert.equal(esPromesaSinContenido("Voy a buscar el precio actual del maíz."), false);
  assert.equal(esPromesaSinContenido("Este mes entraron Gs. 4.500.000."), false);
  assert.equal(esPromesaSinContenido(`Voy a revisar ${"y ".repeat(300)}`), false);
  assert.equal(esPromesaSinContenido(""), false);
});
