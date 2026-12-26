import assert from "node:assert/strict";
import { test } from "node:test";

import {
  comparar,
  mesPresupuestable,
  proponerPartidas,
  validarPartidas,
  type Clase,
  type MovimientoReal,
  type Partida,
} from "./presupuestosMensuales.ts";

const mov = (tipo: Clase, monto: number, fecha: string, descripcion: string | null, categoria: string | null = null): MovimientoReal =>
  ({ tipo, monto, fecha, descripcion, categoria });
const partida = (id: string, nombre: string, categoria: string | null, costo_unitario: number, cambios: Partial<Partida> = {}): Partida =>
  ({ id, padre_id: null, clave_nombre: null, orden: 1, clase: "gasto", nombre, categoria, cantidad: 1, costo_unitario, origen: "persona", aviso_pct: 80, ...cambios });

test("cada movimiento cuenta en una sola partida, y lo que no cae en ninguna queda afuera", () => {
  const r = comparar(
    [
      partida("mercado", "Mercado", "mercado", 1_000_000),
      partida("subs", "Suscripciones", "suscripciones", 100_000),
      partida("netflix", "Netflix", null, 50_000),
      partida("granja", "Granja", null, 200_000),
      partida("sueldo", "Sueldo", null, 5_000_000, { clase: "ingreso" }),
    ],
    [
      mov("gasto", 900_000, "2026-12-02", "Superseis"),
      mov("gasto", -100_000, "2026-12-03", "Devolución Superseis"),
      mov("gasto", 55_000, "2026-12-04", "NETFLIX 12/2026"), // la nombrada le gana a la deducida
      mov("gasto", 30_000, "2026-12-04", "Spotify"),
      mov("gasto", 70_000, "2026-12-05", "Alambre", "Granja"),
      mov("gasto", 20_000, "2026-12-05", "Netflix de la abuela", "Mercado"), // manda lo que eligió la persona
      mov("gasto", 40_000, "2026-12-06", "Regalo"),
      mov("ingreso", 6_000_000, "2026-12-01", "Sueldo diciembre"),
      mov("ingreso", 300_000, "2026-12-07", "Superseis reintegro"),
    ],
    [],
    "PYG",
  );
  assert.deepEqual(
    r.comparado.map((f) => [f.partida_id, f.real, f.consumido_pct, f.estado]),
    [
      ["mercado", 820_000, 82, "cerca"],
      ["subs", 30_000, 30, "bien"],
      ["netflix", 55_000, 110, "pasado"],
      ["granja", 70_000, 35, "bien"],
      ["sueldo", 6_000_000, 120, "bien"],
    ],
  );
  assert.equal(r.comparado[2].desvio, 5_000);
  assert.deepEqual(r.sin_presupuestar, { gasto: 40_000, ingreso: 300_000 });
});

test("los bordes de cerca y pasado, y lo previsto en cero", () => {
  const estado = (previsto: number, real: number) =>
    comparar([partida("a", "Mercado", "mercado", previsto)], real ? [mov("gasto", real, "2026-12-01", "stock")] : [], [], "PYG").comparado[0];
  assert.equal(estado(100, 79).estado, "bien");
  assert.equal(estado(100, 80).estado, "cerca");
  assert.equal(estado(100, 100).estado, "cerca");
  assert.equal(estado(100, 101).estado, "pasado");
  assert.deepEqual([estado(0, 0).estado, estado(0, 0).consumido_pct], ["bien", null]);
  assert.deepEqual([estado(0, 5).estado, estado(0, 5).consumido_pct], ["pasado", null]);
});

test("los centavos se conservan en dólares y no en guaraníes", () => {
  const p = [partida("a", "Mercado", "mercado", 10.55, { cantidad: 3 })];
  assert.equal(comparar(p, [], [], "USD").comparado[0].previsto, 31.65);
  assert.equal(comparar(p, [], [], "PYG").comparado[0].previsto, 32);
});

test("la propuesta es la mediana de los meses completos", () => {
  const mes = (m: string, super_: number, sueldo = 5_000_000) => [
    mov("ingreso", sueldo, `${m}-01`, `Sueldo ${m}`),
    mov("ingreso", 200_000, `${m}-15`, `Changa ${m === "2026-10" ? "Pedro" : m === "2026-11" ? "Ana" : "Luis"}`),
    mov("gasto", super_, `${m}-05`, "Superseis"),
    mov("gasto", 50_000, `${m}-08`, "Regalo"),
  ];
  const partidas = proponerPartidas({
    hoy: "2026-12-25",
    movimientos: [
      ...mes("2026-09", 800_000), ...mes("2026-10", 900_000), ...mes("2026-11", 2_000_000),
      mov("gasto", 3_000_000, "2026-10-20", "Sanatorio"), // una sola vez: no es típico
      mov("gasto", 9_000_000, "2026-12-10", "Superseis"), // el mes en curso no cuenta
    ],
    reglas: [],
    moneda: "PYG",
  });
  assert.deepEqual(
    partidas?.map((p) => [p.clase, p.nombre, p.categoria, p.costo_unitario]),
    [
      ["ingreso", "Sueldo", null, 5_000_000],
      ["gasto", "Mercado", "mercado", 900_000],
      ["ingreso", "Otros ingresos", "otros", 200_000],
      ["gasto", "Otros gastos", "otros", 50_000],
    ],
  );
  assert.ok(partidas?.every((p) => p.origen === "propuesto" && p.aviso_pct === 80));
});

test("ningún nombre propuesto se repite, aunque la persona use los de EOS", () => {
  const movimientos = ["2026-10", "2026-11"].flatMap((m) => [
    mov("gasto", 100, `${m}-01`, "algo", "Otros gastos"),
    mov("gasto", 100, `${m}-01`, "regalo"),
    mov("ingreso", 100, `${m}-01`, "Otros ingresos"),
    mov("ingreso", 100, `${m}-01`, null),
    mov("gasto", 100, `${m}-01`, "x", "Súper"),
    mov("gasto", 100, `${m}-01`, "x", "super"),
  ]);
  const partidas = proponerPartidas({ hoy: "2026-12-25", movimientos, reglas: [], moneda: "PYG" })!;
  const unicos = (campo: "nombre" | "categoria") => new Set(partidas.map((p) => `${p.clase}${String(p[campo]).toLowerCase()}`)).size;
  assert.equal(unicos("nombre"), partidas.length);
  assert.equal(unicos("categoria"), partidas.length);
});

test("sin un mes completo no hay propuesta", () => {
  const proponer = (movimientos: MovimientoReal[]) => proponerPartidas({ hoy: "2026-12-25", movimientos, reglas: [], moneda: "PYG" });
  assert.equal(proponer([]), null);
  assert.equal(proponer([mov("gasto", 100, "2026-11-20", "Superseis"), mov("gasto", 100, "2026-12-02", "Superseis")]), null);
});

test("el lote se valida entero", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const buena = { clase: "gasto", nombre: "  Mercado  ", categoria: "Mercado", cantidad: 1, costo_unitario: 1500.4, aviso_pct: 80 };
  assert.deepEqual(validarPartidas([buena], "sumar", "PYG"), {
    partidas: [{ clase: "gasto", nombre: "Mercado", categoria: "mercado", cantidad: 1, costo_unitario: 1500, aviso_pct: 80 }],
  });
  assert.deepEqual(validarPartidas([{ id, costo_unitario: 0 }], "cambiar", "PYG"), { partidas: [{ id, costo_unitario: 0 }] });
  assert.deepEqual(validarPartidas([{ id, nombre: "x" }], "quitar", "PYG"), { partidas: [{ id }] });

  const codigo = (valor: unknown, accion: "sumar" | "cambiar" | "quitar" = "sumar") => {
    const r = validarPartidas(valor, accion, "PYG");
    return "codigo" in r ? r.codigo : null;
  };
  assert.equal(codigo([]), "partidas_invalidas");
  assert.equal(codigo([buena, null]), "partidas_invalidas");
  assert.equal(codigo([{ ...buena, costo_unitario: "1500" }]), "monto_invalido");
  assert.equal(codigo([{ ...buena, costo_unitario: undefined }]), "monto_invalido");
  assert.equal(codigo([{ ...buena, cantidad: 0 }]), "cantidad_invalida");
  assert.equal(codigo([{ ...buena, aviso_pct: 101 }]), "aviso_invalido");
  assert.equal(codigo([{ ...buena, nombre: " " }]), "nombre_invalido");
  assert.equal(codigo([{ costo_unitario: 1 }], "cambiar"), "id_invalido");
});

test("se presupuesta este mes o los próximos doce", () => {
  const hoy = "2026-12-25";
  assert.ok(mesPresupuestable("2026-12", hoy) && mesPresupuestable("2027-01", hoy) && mesPresupuestable("2027-12", hoy));
  for (const mal of ["2026-11", "2028-01", "2027-13", "2027-1", null]) assert.equal(mesPresupuestable(mal, hoy), false);
});
