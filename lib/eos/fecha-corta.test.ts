import assert from "node:assert/strict";
import test from "node:test";

import { diaDelMes, relativo } from "./fecha-corta.ts";

test("el día solo alcanza cuando es de este mes", () => {
  assert.equal(diaDelMes("2026-12-31", "2026-12-23"), "31");
  assert.equal(diaDelMes("2027-01-05", "2026-12-23"), "5 de enero");
});

test("hoy y ayer se dicen con palabras, también al cambiar de mes", () => {
  assert.equal(relativo("2026-12-23", "2026-12-23"), "Hoy");
  assert.equal(relativo("2026-11-30T10:00:00Z", "2026-12-01"), "Ayer");
  assert.equal(relativo("2026-12-01", "2026-12-23"), "1 de diciembre");
});
