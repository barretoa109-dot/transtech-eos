import assert from "node:assert/strict";
import { test } from "node:test";

import { barraPara, pantallaOscura } from "./barra-de-estado.ts";

/* En `@capacitor/status-bar`, LIGHT es "Dark text for light backgrounds" y DARK, al revés. */
test("tema claro: LIGHT, que es texto oscuro sobre fondo claro", () => {
  assert.deepEqual(barraPara(false), { estilo: "LIGHT", fondo: "#F9F9F7" });
});

test("tema oscuro: DARK, que es texto claro sobre fondo oscuro", () => {
  assert.deepEqual(barraPara(true), { estilo: "DARK", fondo: "#0B0D10" });
});

test("el tema de la página le gana al del teléfono", () => {
  assert.equal(pantallaOscura("light", true), false);
  assert.equal(pantallaOscura("dark", false), true);
});

test("sin tema en la página, manda el del teléfono", () => {
  assert.equal(pantallaOscura(null, true), true);
  assert.equal(pantallaOscura(null, false), false);
});
