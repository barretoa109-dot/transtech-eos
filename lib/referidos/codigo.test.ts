import assert from "node:assert/strict";
import { test } from "node:test";

import { codigoDeEnlace } from "./codigo.ts";

test("el código del enlace se lee con o sin EOS adelante", () => {
  for (const c of ["augusto", "Augusto", "eos-augusto", "eosaugusto"]) assert.equal(codigoDeEnlace(c), "augusto", c);
});

test("lo que no puede ser un código no se muestra", () => {
  for (const c of [undefined, "", "ab", "a b c", "<script>", "a".repeat(31), "%zz"]) assert.equal(codigoDeEnlace(c), null, String(c));
});
