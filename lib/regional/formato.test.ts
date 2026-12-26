import assert from "node:assert/strict";
import { test } from "node:test";

import { formatearMonto } from "../finanzas/formato.ts";
import { crearFormato, leerCasilla, MontoIlegible } from "./formato.ts";
import { FORMATOS } from "./idiomas.ts";

const py = crearFormato("es-PY");
const us = crearFormato("en-US");

test("en es-PY todo se escribe igual que siempre", () => {
  assert.equal(formatearMonto(1500000, "PYG"), "₲ 1.500.000");
  assert.equal(formatearMonto(1234.5, "USD"), "US$ 1.234,50");
  assert.equal(formatearMonto(-1500.4, ""), "₲ -1.500");
  assert.equal(formatearMonto(1234.5, "USD", "en-US"), "US$ 1,234.50");
  assert.equal(py.porcentaje(70.44), "70,4%");
});

test("“1.500” es mil quinientos en Paraguay y no se entiende en Estados Unidos", () => {
  assert.equal(py.leerDinero("1.500", "USD"), 1500);
  assert.equal(us.leerDinero("1.500", "USD"), null);
  assert.equal(us.leerDinero("1.50", "USD"), 1.5);
  assert.equal(py.leerDinero("1.50", "USD"), null);
  assert.equal(us.leerDinero("1,500.50", "USD"), 1500.5);
  assert.equal(py.leerDinero("1,500.50", "USD"), null);
});

test("lee lo que se escribe en Paraguay", () => {
  for (const [texto, valor] of [
    ["800.000", 800000],
    ["1.500.000", 1500000],
    ["1500000", 1500000],
    ["Gs. 1.500.000", 1500000],
    ["₲1.500", 1500],
    ["1.500.000 gs", 1500000],
    ["1.500.000,00", 1500000],
    ["0", 0],
  ] as const) {
    assert.equal(py.leerDinero(texto, "PYG"), valor, texto);
  }
});

test("ante la duda, null", () => {
  for (const texto of ["", " ", "abc", "1,5", "1.5", "0.500", "007", "1.50.000", "1..500", "-5", "1 500", "US$ 100", "1.500.", ",5", "99999999999999999999"]) {
    assert.equal(py.leerDinero(texto, "PYG"), null, texto);
  }
  assert.equal(py.leerDinero("1,234", "USD"), null, "tres decimales en dólares");
});

test("los números de ancho completo del teclado chino", () => {
  assert.equal(crearFormato("zh-CN").leerDinero("１，５００", "PYG"), 1500);
});

test("lo que se escribe se vuelve a leer igual, en todos los formatos", () => {
  for (const formato of FORMATOS) {
    const f = crearFormato(formato);
    for (const [moneda, valores] of Object.entries({
      PYG: [0, 7, 999, 1500, 800000, 1234567890],
      USD: [0, 0.05, 1.5, 999.99, 1500, 1234567.89],
      EUR: [1500.5],
      BRL: [1500.5],
      ARS: [1500.5],
    })) {
      for (const valor of valores) {
        assert.equal(f.leerDinero(f.dinero(valor, moneda), moneda), valor, `${formato} ${moneda} ${valor}`);
        assert.equal(f.leerDinero(f.paraEditar(valor, moneda), moneda), valor, `${formato} ${moneda} ${valor}`);
      }
    }
  }
});

test("precargar una casilla acepta lo que mande la base", () => {
  assert.equal(py.paraEditar("1500.5", "USD"), "1.500,5");
  assert.equal(py.paraEditar(null, "PYG"), "");
  assert.equal(py.paraEditar("", "PYG"), "");
});

test("una casilla vacía no es cero, y una ilegible avisa", () => {
  assert.equal(leerCasilla(py, "  ", "PYG"), null);
  assert.equal(leerCasilla(py, "800.000", "PYG"), 800000);
  assert.throws(() => leerCasilla(py, "8oo", "PYG"), (e) => e instanceof MontoIlegible && /1\.500\.000/.test(e.message));
});

test("las fechas no se corren de día y los meses van en el idioma elegido", () => {
  assert.equal(py.fecha("2026-12-01"), "01/12/2026");
  assert.equal(us.fecha("2026-12-01"), "12/01/2026");
  assert.equal(py.fecha("2026-12-01", "larga"), "1 de diciembre de 2026");
  assert.equal(crearFormato("es-PY", "en").fecha("2026-12-01", "larga"), "December 1, 2026");
  assert.equal(crearFormato("es-PY", "en").fecha("2026-12-01"), "01/12/2026");
  assert.equal(py.fecha("2026-02-31"), "2026-02-31");
});

test("una cotización va siempre con dos decimales", () => {
  assert.equal(crearFormato("es-PY").cotizacion(6189.2), "₲ 6.189,20");
  assert.equal(crearFormato("es-PY").cotizacion(3.8), "₲ 3,80");
});
