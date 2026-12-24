import assert from "node:assert/strict";
import { test } from "node:test";

import { codigoValido } from "./invitacion.ts";

test("el código se acepta en minúsculas y con espacios; cualquier otra cosa, no", () => {
  assert.equal(codigoValido(" ab12cd34 "), "AB12CD34");
  for (const malo of ["", "AB12", "AB12CD3Z", "AB12CD34; path=/", null, 5]) assert.equal(codigoValido(malo), null);
});
