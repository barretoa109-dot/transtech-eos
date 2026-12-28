import assert from "node:assert/strict";
import test from "node:test";

import { cercania, diaDelMes, diaDeSemana, diaYMes, mesYAnio } from "./fecha-corta.ts";

test("el día solo alcanza cuando es de este mes", () => {
  assert.equal(diaDelMes("2026-12-31", "2026-12-23"), "31");
  assert.equal(diaDelMes("2027-01-05", "2026-12-23"), "5 de enero");
  assert.equal(diaDelMes("2026-12-31", "2026-12-23", "en"), "December 31");
});

test("hoy y ayer se dicen con palabras, también al cambiar de mes", () => {
  assert.equal(cercania("2026-12-23", "2026-12-23"), "hoy");
  assert.equal(cercania("2026-11-30T10:00:00Z", "2026-12-01"), "ayer");
  assert.equal(cercania("2026-12-01", "2026-12-23"), "otro");
});

test("los días y los meses van en el idioma elegido, sin correrse de fecha", () => {
  assert.equal(diaYMes("2026-09-01"), "1 de setiembre");
  assert.equal(diaYMes("2026-12-01T23:00:00Z", "pt"), "1 de dezembro");
  assert.equal(diaYMes("2026-02-31"), "2026-02-31");
  // 23/12/2026 es miércoles.
  assert.equal(diaDeSemana("2026-12-23", "es", "short"), "mié");
  assert.equal(diaDeSemana("2026-12-23", "es", "long"), "miércoles");
  assert.equal(diaDeSemana("2026-12-23", "en", "long"), "Wednesday");
  assert.equal(diaDeSemana("2026-12-23", "pt", "short"), "qua");
});

test("el mes en que termina una deuda se escribe con el año", () => {
  assert.equal(mesYAnio("2027-09"), "setiembre de 2027");
  assert.equal(mesYAnio("2028-03", "en"), "March 2028");
  assert.equal(mesYAnio("2028-03", "pt"), "março de 2028");
  assert.equal(mesYAnio("nada"), "nada");
});
