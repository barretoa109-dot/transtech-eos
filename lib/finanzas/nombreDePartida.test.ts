import assert from "node:assert/strict";
import { test } from "node:test";

import es from "../../mensajes/es/common.json" with { type: "json" };
import { DESTINOS } from "./destinos.ts";
import { claveDeNombre } from "./nombreDePartida.ts";
import { proponerPartidas, type Clase } from "./presupuestosMensuales.ts";

const clave = (nombre: string, categoria: string | null, clase: Clase = "gasto") => claveDeNombre({ clase, nombre, categoria });

test("un nombre de EOS se reconoce en cualquier idioma, y el de la persona no se toca", () => {
  assert.equal(clave("Comida fuera", "comida"), "comida");
  assert.equal(clave("Eating out", "comida"), "comida");
  assert.equal(clave("Moradia", "vivienda"), "vivienda");
  assert.equal(clave("Alquiler", "vivienda"), null);
  assert.equal(clave("Granja", "granja"), null);
  assert.equal(clave("Mercado", null), null);
  assert.equal(clave("toString", "toString"), null);
  assert.equal(clave("Otros gastos", "otros"), "otros_gastos");
  assert.equal(clave("Otros ingresos", "otros", "ingreso"), "otros_ingresos");
});

test("todo lo que propone EOS por su cuenta se puede traducir", () => {
  const movimientos = ["2026-10", "2026-11"].flatMap((m) =>
    [
      ["gasto", "Alquiler", null], ["gasto", "ANDE", null], ["gasto", "Colegio", null], ["gasto", "Farmacia", null],
      ["gasto", "Superseis", null], ["gasto", "Nafta", null], ["gasto", "Almuerzo", null], ["gasto", "Netflix", null],
      ["gasto", "Cuota", null], ["gasto", "Patente", null], ["gasto", "Regalo", null], ["gasto", "Compra", "compras"],
      ["ingreso", "Venta", "ventas"], ["ingreso", null, null],
    ].map(([tipo, descripcion, categoria]) => ({ tipo: tipo as Clase, monto: 100, fecha: `${m}-01`, descripcion, categoria })),
  );
  const partidas = proponerPartidas({ hoy: "2026-12-25", movimientos, reglas: [], moneda: "PYG" })!;
  assert.equal(partidas.length, DESTINOS.length + 3);
  for (const p of partidas) assert.ok(claveDeNombre(p), p.nombre);
});

test("los destinos de EOS se llaman igual en la lógica y en los textos", () => {
  for (const d of DESTINOS) assert.equal((es.categorias as Record<string, string>)[d.clave], d.etiqueta);
});
