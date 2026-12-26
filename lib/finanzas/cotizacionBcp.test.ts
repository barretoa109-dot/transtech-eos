import assert from "node:assert/strict";
import { test } from "node:test";

import { actualizarCotizacionBcp, armarCotizacionesDelDia, convertir, leerPlanillaBcp } from "./cotizacionBcp.ts";

// Los valores que publicó el BCP el 24/12/2026.
const FILAS = [
  ["DÓLAR ESTADOUNIDENSE", "USD", "1,0000", "6.189,21"],
  ["LIBRA ESTERLINA *", "GBP", "1,2801", "7.922,81"],
  ["REAL BRASILEÑO", "BRL", "5,6473", "1.095,96"],
  ["PESO ARGENTINO", "ARS", "1.629,2581", "3,80"],
  ["YEN JAPONÉS", "JPY", "161,8800", "38,23"],
  ["ORO *", "XAU", "4.500,0000", "27.851.445,00"],
  ["EURO *", "EUR", "1,0707", "6.626,79"],
];

function pagina(filas = FILAS, titulo = "PLANILLA DE COTIZACIONES AL JUEVES 24 DE DICIEMBRE DEL 2026") {
  const cuerpo = filas
    .map((f) => `<tr class="x">\n${f.map((c) => `<td><span>${c}</span>&nbsp;</td>`).join("\n")}</tr>`)
    .join("");
  return `<h2>${titulo}</h2><table><tr><th>MONEDA</th></tr>${cuerpo}</table>`;
}

const cambiar = (codigo: string, columna: number, valor: string) =>
  FILAS.map((f) => (f[1] === codigo ? f.map((c, i) => (i === columna ? valor : c)) : f));

test("lee la fecha y todas las monedas, sin el oro", () => {
  assert.deepEqual(leerPlanillaBcp(pagina(), "2026-12-26"), {
    fecha: "2026-12-24",
    cotizaciones: [
      { moneda: "USD", guaranies: 6189.21 },
      { moneda: "GBP", guaranies: 7922.81 },
      { moneda: "BRL", guaranies: 1095.96 },
      { moneda: "ARS", guaranies: 3.8 },
      { moneda: "JPY", guaranies: 38.23 },
      { moneda: "EUR", guaranies: 6626.79 },
    ],
  });
});

test("entiende setiembre y miércoles con acento", () => {
  const leida = leerPlanillaBcp(pagina(FILAS, "PLANILLA DE COTIZACIONES AL MIÉRCOLES 2 DE SETIEMBRE DEL 2026"), "2026-12-26");
  assert.equal(leida?.fecha, "2026-09-02");
});

test("si la página no cierra, no se guarda nada", () => {
  const malas = {
    vacia: "",
    "sin fecha": pagina(FILAS, "COTIZACIONES"),
    "fecha futura": pagina(FILAS, "PLANILLA DE COTIZACIONES AL LUNES 28 DE DICIEMBRE DEL 2026"),
    "falta una principal": pagina(FILAS.filter((f) => f[1] !== "BRL")),
    "número en otro formato": pagina(cambiar("USD", 3, "6,189.21")),
    "columnas cambiadas": pagina(FILAS.map(([n, c, a, b]) => [n, c, b, a])),
    "un valor que no coincide con el dólar": pagina(cambiar("EUR", 3, "662,67")),
  };
  for (const [caso, html] of Object.entries(malas)) {
    assert.equal(leerPlanillaBcp(html, "2026-12-26"), null, caso);
  }
});

test("una moneda secundaria que no se entiende se omite sola", () => {
  const leida = leerPlanillaBcp(pagina(cambiar("JPY", 3, "s/c")), "2026-12-26");
  assert.deepEqual(leida?.cotizaciones.map((c) => c.moneda), ["USD", "GBP", "BRL", "ARS", "EUR"]);
});

test("arma el día con su fuente, su fecha y las principales primero", () => {
  const fila = (fecha: string, moneda: string, guaranies: string) => ({ fecha, moneda, guaranies, obtenida_en: `${fecha}T16:20:00Z` });
  const filas = [fila("2026-12-24", "JPY", "38.2300"), fila("2026-12-24", "GBP", "7922.8100"), fila("2026-12-24", "ARS", "3.8000"), fila("2026-12-24", "USD", "6189.2100")];

  const sabado = armarCotizacionesDelDia(filas, "2026-12-26");
  assert.ok(sabado.disponible);
  assert.equal(sabado.fecha, "2026-12-24");
  assert.equal(sabado.fuente.codigo, "bcp");
  assert.equal(sabado.es_de_hoy, false);
  assert.equal(sabado.atrasada, false);
  assert.deepEqual(sabado.cotizaciones, [
    { moneda: "USD", guaranies: 6189.21, principal: true },
    { moneda: "ARS", guaranies: 3.8, principal: true },
    { moneda: "GBP", guaranies: 7922.81, principal: false },
    { moneda: "JPY", guaranies: 38.23, principal: false },
  ]);

  const hoy = armarCotizacionesDelDia(filas, "2026-12-24");
  assert.ok(hoy.disponible && hoy.es_de_hoy);
  const tarde = armarCotizacionesDelDia(filas, "2026-12-30");
  assert.ok(tarde.disponible && tarde.atrasada);
  assert.deepEqual(armarCotizacionesDelDia([], "2026-12-24"), { disponible: false });
});

test("si el BCP no responde, avisa y no escribe", async () => {
  const original = globalThis.fetch;
  const admin = { from: () => assert.fail("no tenía que escribir") };
  try {
    globalThis.fetch = (async () => new Response("", { status: 503 })) as typeof fetch;
    assert.equal((await actualizarCotizacionBcp(admin)).ok, false);
    globalThis.fetch = (async () => new Response("<html>mantenimiento</html>")) as typeof fetch;
    assert.equal((await actualizarCotizacionBcp(admin)).ok, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("convierte contra guaraníes y entre dos monedas, y no inventa la que falta", () => {
  const cotizaciones = [{ moneda: "USD", guaranies: 6000 }, { moneda: "BRL", guaranies: 1200 }];
  assert.equal(convertir(cotizaciones, "USD", "PYG"), 6000);
  assert.equal(convertir(cotizaciones, "PYG", "USD"), 1 / 6000);
  assert.equal(convertir(cotizaciones, "USD", "BRL"), 5);
  assert.equal(convertir(cotizaciones, "EUR", "PYG"), null);
});
