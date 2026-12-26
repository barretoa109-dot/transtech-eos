import assert from "node:assert/strict";
import { test } from "node:test";

import { codigoDeEnlace } from "./codigo.ts";

test("el código del enlace se lee con o sin EOS adelante", () => {
  for (const c of ["augusto", "Augusto", "eos-augusto", "eosaugusto"]) assert.equal(codigoDeEnlace(c), "augusto", c);
});

test("lo que no puede ser un código no se muestra", () => {
  for (const c of [undefined, "", "ab", "a b c", "<script>", "a".repeat(31), "%zz"]) assert.equal(codigoDeEnlace(c), null, String(c));
});

test("el correo de alta lleva el código y el enlace, y avisa lo del iPhone", async () => {
  const { redactarBienvenidaVendedor } = await import("./correo.ts");
  const { texto } = redactarBienvenidaVendedor({ nombre: "Lucía Ortiz", correo: "l@v.com", codigo: "lucia" });
  for (const parte of ["Hola, Lucía:", "EOS lucia", "/codigo/lucia", "app de iPhone"]) assert.ok(texto.includes(parte), parte);
});
