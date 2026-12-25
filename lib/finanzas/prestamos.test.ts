import assert from "node:assert/strict";
import { test } from "node:test";

import {
  calcularPrestamo,
  validarEntradaPrestamo,
  type EntradaPrestamo,
  type TopeTasa,
} from "./prestamos.ts";

const BASE: EntradaPrestamo = {
  moneda: "PYG",
  capital: 10_000_000,
  tasa: { valor: 24, tipo: "TNA" },
  plazo_meses: 12,
  sistema: "frances",
  cargos: [],
  iva_interes_pct: null,
  primera_cuota: "2027-01-31",
};

const suma = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

test("francés: coincide con el caso del plan", () => {
  const r = calcularPrestamo(BASE);
  assert.equal(r.primera_cuota, 945_596);
  assert.ok(r.cuotas.slice(0, -1).every((c) => c.total === 945_596));
  assert.ok(Math.abs(r.ultima_cuota - 945_596) <= 12);
  assert.ok(Math.abs(r.total_intereses - 1_347_152) <= 12);
  assert.equal(r.tea, 26.82);
  assert.equal(r.costo_total_anual, 26.82);
  assert.equal(r.recibe, 10_000_000);
});

test("alemán: coincide con el caso del plan", () => {
  const r = calcularPrestamo({ ...BASE, sistema: "aleman" });
  assert.equal(r.primera_cuota, 1_033_333);
  assert.ok(Math.abs(r.ultima_cuota - 850_000) <= 12);
  assert.ok(Math.abs(r.total_intereses - 1_300_000) <= 12);
  assert.equal(r.costo_total_anual, 26.82);
});

test("una comisión descontada al desembolso sube el costo total, no la TEA", () => {
  const r = calcularPrestamo({
    ...BASE,
    cargos: [{ nombre: "Comisión", tipo: "porcentaje_capital", valor: 2, momento: "al_desembolso" }],
  });
  assert.equal(r.recibe, 9_800_000);
  assert.equal(r.total_cargos, 200_000);
  assert.equal(r.tea, 26.82);
  assert.equal(r.costo_total_anual, 31.84);
});

test("seguro por cuota e IVA entran en la cuota y los totales cierran", () => {
  const r = calcularPrestamo({
    ...BASE,
    iva_interes_pct: 10,
    cargos: [{ nombre: "Seguro", tipo: "fijo", valor: 15_000, momento: "cada_cuota" }],
  });
  assert.equal(r.cuotas[0].interes, 200_000);
  assert.equal(r.cuotas[0].iva, 20_000);
  assert.equal(r.primera_cuota, 945_596 + 15_000 + 20_000);
  assert.equal(r.total_a_pagar, 10_000_000 + r.total_intereses + r.total_cargos + r.total_iva);
  assert.ok(r.costo_total_anual > r.tea);
});

test("gastos que se llevan todo el préstamo no cuelgan la cuenta", () => {
  const r = calcularPrestamo({
    ...BASE,
    cargos: [{ nombre: "Comisión", tipo: "fijo", valor: 11_000_000, momento: "al_desembolso" }],
  });
  assert.equal(r.recibe, -1_000_000);
  assert.equal(r.costo_total_anual, Infinity);
});

test("la misma oferta en TNA o en su TEA da la misma cuota", () => {
  const tea = ((1 + 0.24 / 12) ** 12 - 1) * 100;
  assert.equal(calcularPrestamo({ ...BASE, tasa: { valor: tea, tipo: "TEA" } }).primera_cuota, 945_596);
});

test("sin interés solo se devuelve el capital", () => {
  for (const sistema of ["frances", "aleman"] as const) {
    const r = calcularPrestamo({ ...BASE, sistema, tasa: { valor: 0, tipo: "TNA" } });
    assert.equal(r.total_a_pagar, 10_000_000);
    assert.equal(r.costo_total_anual, 0);
  }
});

test("el saldo siempre cierra en cero y ninguna fila queda negativa", () => {
  for (const sistema of ["frances", "aleman"] as const)
    for (const moneda of ["PYG", "USD"])
      for (const capital of [100, 5_000, 1_234_567, 500_000_000])
        for (const valor of [0, 0.5, 24, 120, 500])
          for (const plazo_meses of [1, 2, 13, 60, 360]) {
            const caso = `${sistema} ${moneda} ${capital} ${valor}% ${plazo_meses}m`;
            const r = calcularPrestamo({ ...BASE, sistema, moneda, capital, plazo_meses, tasa: { valor, tipo: "TNA" } });
            assert.equal(r.cuotas.length, plazo_meses, caso);
            assert.equal(r.cuotas.at(-1)!.saldo, 0, caso);
            assert.ok(r.cuotas.every((c) => c.capital >= 0 && c.interes >= 0 && c.saldo >= 0), caso);
            assert.ok(Math.abs(suma(r.cuotas.map((c) => c.capital)) - capital) < 0.005, caso);
            assert.ok(Number.isFinite(r.costo_total_anual), caso);
          }
});

test("en plazos largos el redondeo no se junta en la última cuota", () => {
  const r = calcularPrestamo({ ...BASE, plazo_meses: 360, tasa: { valor: 60, tipo: "TNA" } });
  assert.ok(Math.abs(r.ultima_cuota - r.primera_cuota) < r.primera_cuota * 0.05);
});

test("un vencimiento 31 cae el último día de los meses cortos y vuelve al 31", () => {
  const fechas = calcularPrestamo(BASE).cuotas.map((c) => c.fecha);
  assert.deepEqual(fechas.slice(0, 4), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.equal(fechas[11], "2027-12-31");
});

test("tope del BCP: compara la TEA, y no usa un dato de otro mes", () => {
  const tope: TopeTasa = {
    moneda: "PYG", plazo_desde: 1, plazo_hasta: 360, tope_anual: 25, mes: "2026-12", fuente: "BCP",
  };
  const avisos = (topes: TopeTasa[], mes_actual = "2026-12") =>
    calcularPrestamo(BASE, { topes, mes_actual }).avisos;

  // TNA 24 está por debajo de 25, pero su TEA es 26,82.
  assert.deepEqual(avisos([tope]), ["supera_tope_bcp", "faltan_cargos"]);
  assert.deepEqual(avisos([{ ...tope, tope_anual: 27.22 }]), ["faltan_cargos"]);
  assert.deepEqual(avisos([tope], "2027-01"), ["tope_desactualizado", "faltan_cargos"]);
  assert.deepEqual(avisos([{ ...tope, moneda: "USD" }]), ["faltan_cargos"]);
  assert.deepEqual(avisos([{ ...tope, plazo_desde: 13 }]), ["faltan_cargos"]);
});

test("validación: acepta la oferta completa y nombra lo que está mal", () => {
  assert.deepEqual(validarEntradaPrestamo({ ...BASE }), { valor: BASE });

  const comision = { nombre: "Comisión", tipo: "porcentaje_capital", valor: 100, momento: "al_desembolso" };
  const casos: [Record<string, unknown>, string][] = [
    [{ moneda: "XYZ" }, "moneda_invalida"],
    [{ moneda: "toString" }, "moneda_invalida"],
    [{ capital: "1.500" }, "capital_invalido"],
    [{ capital: 0.4 }, "capital_invalido"],
    [{ tasa: { valor: -1, tipo: "TNA" } }, "tasa_invalida"],
    [{ tasa: null }, "tasa_invalida"],
    [{ plazo_meses: 12.5 }, "plazo_invalido"],
    [{ plazo_meses: 361 }, "plazo_invalido"],
    [{ sistema: "americano" }, "sistema_invalido"],
    [{ cargos: [null] }, "cargos_invalidos"],
    [{ cargos: [comision] }, "cargos_superan_capital"],
    [{ iva_interes_pct: 101 }, "iva_invalido"],
    [{ primera_cuota: "2027-02-31" }, "fecha_invalida"],
  ];
  for (const [cambio, codigo] of casos) {
    const r = validarEntradaPrestamo({ ...BASE, ...cambio });
    assert.equal("codigo" in r ? r.codigo : null, codigo, JSON.stringify(cambio));
  }
});
