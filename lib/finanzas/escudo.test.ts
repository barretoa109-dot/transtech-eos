import assert from "node:assert/strict";
import { test } from "node:test";

import { detectarEscudo, esCargoDelBanco, leerEscudo, type GastoEscudo } from "./escudo.ts";

const HOY = "2026-12-28";
let n = 0;
const g = (fecha: string, descripcion: string, monto: number, extra: Partial<GastoEscudo> = {}): GastoEscudo => ({
  id: `m${(n += 1)}`,
  fecha,
  descripcion,
  monto,
  moneda: "PYG",
  categoria: null,
  recurrente: false,
  fijo_id: null,
  ...extra,
});
const ver = (gastos: GastoEscudo[], declarados: string[] = []) => detectarEscudo({ hoy: HOY, gastos, declarados });
const tipos = (gastos: GastoEscudo[], declarados?: string[]) => ver(gastos, declarados).hallazgos.map((h) => h.tipo);

test("el mismo cobro dos veces en un día se señala", () => {
  const dos = [g("2026-12-20", "Farmacia Catedral 0012", 85_000), g("2026-12-20", "FARMACIA CATEDRAL 0013", 85_000)];
  const [h] = ver(dos).hallazgos;
  assert.equal(h.tipo, "debito_duplicado");
  assert.equal(h.monto, 85_000);
  assert.deepEqual(h.movimientos, dos.map((x) => x.id));
});

test("no es duplicado: otro monto, otra moneda, un nombre que no dice nada, algo viejo o ya devuelto", () => {
  const a = g("2026-12-20", "Farmacia", 85_000);
  assert.deepEqual(tipos([a, g("2026-12-20", "Farmacia", 90_000)]), []);
  assert.deepEqual(tipos([a, g("2026-12-20", "Farmacia", 85_000, { moneda: "USD" })]), []);
  assert.deepEqual(tipos([g("2026-12-20", "Transferencia 1", 85_000), g("2026-12-20", "Transferencia 2", 85_000)]), []);
  assert.deepEqual(tipos([g("2026-09-01", "Farmacia", 85_000), g("2026-09-01", "Farmacia", 85_000)]), []);
  assert.deepEqual(tipos([a, g("2026-12-20", "Farmacia", 85_000), g("2026-12-22", "Farmacia", -85_000)]), []);
});

test("dos pasajes por día son una costumbre, no un duplicado", () => {
  const dias = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"];
  assert.deepEqual(tipos(dias.flatMap((d) => [g(d, "Colectivo", 3_400), g(d, "Colectivo", 3_400)])), []);
  assert.deepEqual(tipos([g("2026-12-14", "Almuerzo", 25_000), g("2026-12-15", "Almuerzo", 25_000)]), [], "dos días seguidos");
});

test("lo que viene una vez por mes y este mes vino dos veces", () => {
  const meses = [g("2026-10-05", "Tigo Hogar", 150_000), g("2026-11-05", "Tigo Hogar", 150_000), g("2026-12-05", "Tigo Hogar", 150_000)];
  const h = ver([...meses, g("2026-12-15", "Tigo Hogar", 150_000)], ["Tigo"]).hallazgos;
  assert.deepEqual(h.map((x) => x.tipo), ["cobro_repetido"]);
  assert.deepEqual(tipos(meses, ["Tigo"]), []);
});

test("un débito de fin de mes que cae el 1 y el 31 no es un cobro repetido", () => {
  const v = [g("2026-09-30", "Gimnasio", 200_000), g("2026-10-31", "Gimnasio", 200_000), g("2026-12-01", "Gimnasio", 200_000), g("2026-12-28", "Gimnasio", 200_000)];
  assert.ok(!tipos(v).includes("cobro_repetido"));
});

test("una suscripción que no está declarada, con lo que cuesta al año", () => {
  const s = ["2026-10-12", "2026-11-12", "2026-12-12"].map((f) => g(f, "NETFLIX.COM", 55_000));
  const [h] = ver(s).hallazgos;
  assert.equal(h.tipo, "suscripcion");
  assert.equal(h.por_anio, 660_000);
  assert.deepEqual(tipos(s, ["Netflix"]), [], "ya la declaró");
  assert.deepEqual(tipos(s.slice(1)), [], "dos cobros todavía no alcanzan");
  assert.deepEqual(tipos(s.map((x) => ({ ...x, fijo_id: "f1" }))), [], "es el pago de un fijo");
  assert.deepEqual(tipos(["2026-08-12", "2026-09-12", "2026-10-12"].map((f) => g(f, "Netflix", 55_000))), [], "ya se dio de baja");
});

test("un cargo del banco: nuevo o más caro se señala, el de siempre solo se suma", () => {
  const siempre = ["2026-10-01", "2026-11-01", "2026-12-01"].map((f) => g(f, "Mantenimiento de cuenta", 20_000));
  const r = ver(siempre);
  assert.deepEqual(r.hallazgos, []);
  assert.deepEqual(r.comisiones_90_dias, [{ moneda: "PYG", total: 60_000, cantidad: 3 }]);

  const [subio] = ver([...siempre.slice(0, 2), g("2026-12-01", "Mantenimiento de cuenta", 35_000)]).hallazgos;
  assert.deepEqual([subio.tipo, subio.monto, subio.habitual], ["comision", 35_000, 20_000]);

  const [nueva] = ver([g("2026-12-10", "Comisión por transferencia", 5_500)]).hallazgos;
  assert.deepEqual([nueva.tipo, nueva.habitual], ["comision", null]);
});

test("qué es un cargo del banco y qué no", () => {
  const es = (descripcion: string) => esCargoDelBanco({ descripcion, categoria: null });
  for (const si of ["COMISIÓN TRANSF. SIPAP", "Intereses moratorios", "Cargo por mora", "Gastos administrativos", "Costo de transferencia"]) assert.ok(es(si), si);
  for (const no of ["Comisión vendedor Juan", "Mantenimiento del auto", "Jugo de mora", "Seguro del auto", "Supermercado"]) assert.ok(!es(no), no);
});

test("plata que volvió: cuenta el cobro doble devuelto, también si entró como crédito sin decir cuál", () => {
  const dos = () => [g("2026-12-20", "Farmacia", 85_000), g("2026-12-20", "Farmacia", 85_000)];
  for (const nombre of ["Farmacia", "REVERSO FARMACIA", "Reverso de compra"]) {
    const r = ver([...dos(), g("2026-12-23", nombre, -85_000)]);
    assert.deepEqual(r.hallazgos, [], nombre);
    assert.deepEqual(r.volvio.totales, [{ moneda: "PYG", total: 85_000 }], nombre);
    assert.deepEqual([r.volvio.cobros[0].tipo, r.volvio.cobros[0].volvio_el], ["debito_duplicado", "2026-12-23"]);
  }

  // Volvieron los dos: el segundo era el que estaba de más.
  const ambos = ver([...dos(), g("2026-12-23", "Farmacia", -85_000), g("2026-12-24", "Farmacia", -85_000)]);
  assert.deepEqual(ambos.volvio.totales, [{ moneda: "PYG", total: 85_000 }]);

  const cargo = ver([g("2026-12-10", "Comisión por transferencia", 5_500), g("2026-12-12", "Extorno comisión por transferencia", -5_500)]);
  assert.deepEqual([cargo.volvio.cobros[0].tipo, cargo.comisiones_90_dias], ["comision", []]);
});

test("plata que volvió: no cuenta una compra devuelta, ni adivina entre dos cobros", () => {
  assert.deepEqual(ver([g("2026-12-10", "Zapatería", 200_000), g("2026-12-15", "Devolución Zapatería", -200_000)]).volvio, { totales: [], cobros: [] });

  const r = ver([
    g("2026-12-20", "Farmacia", 85_000),
    g("2026-12-20", "Farmacia", 85_000),
    g("2026-12-21", "Librería", 85_000),
    g("2026-12-23", "Reverso de compra", -85_000),
  ]);
  assert.deepEqual([r.hallazgos.length, r.volvio.cobros.length], [1, 0]);
});

test("la lectura trae las devoluciones que entraron como ingreso y descarta las que no lo son", async () => {
  const filas = [
    { tipo: "gasto", monto: "85000", descripcion: "Farmacia", fecha: "2026-12-20" },
    { tipo: "gasto", monto: "85000", descripcion: "Farmacia", fecha: "2026-12-20" },
    { tipo: "ingreso", monto: "85000", descripcion: "Reverso Farmacia", fecha: "2026-12-23" },
    { tipo: "ingreso", monto: "85000", descripcion: "Universidad Farmacia", fecha: "2026-12-24" },
  ].map((f, i) => ({ id: `f${i}`, moneda: "PYG", categoria: null, recurrente: false, fijo_id: null, ...f }));
  const cliente = {
    from(tabla: string) {
      const q: Record<string, unknown> = {
        then: (ok: (r: unknown) => unknown) => ok({ data: tabla === "eos_movimientos_financieros" ? filas : [], error: null }),
      };
      for (const m of ["select", "eq", "or", "gte", "lte", "order", "range"]) q[m] = () => q;
      return q;
    },
  };
  const e = await leerEscudo(cliente as never, "u", "personal", HOY);
  assert.deepEqual([e.hallazgos.length, e.volvio.totales], [0, [{ moneda: "PYG", total: 85_000 }]]);
});
