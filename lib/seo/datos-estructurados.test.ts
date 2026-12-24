import assert from "node:assert/strict";
import { test } from "node:test";

import { ENLACE_APP_STORE } from "./app-store.ts";
import { comoScript, datosEstructurados } from "./datos-estructurados.ts";

test("Google recibe la empresa, el sitio y la app, con el enlace a la tienda", () => {
  const nodos = datosEstructurados("Tu plata libre.")["@graph"];
  assert.deepEqual(nodos.map((n) => n["@type"]), ["Organization", "WebSite", "MobileApplication"]);
  assert.equal(nodos[2].installUrl, ENLACE_APP_STORE);
});

test("el enlace a la tienda no fija país: con uno fijo, otra cuenta ve 'App no disponible'", () => {
  assert.match(ENLACE_APP_STORE, /^https:\/\/apps\.apple\.com\/app\/id\d+$/);
});

test("un texto no puede cerrar el script", () => {
  assert.ok(!comoScript(datosEstructurados("</script>")).includes("<"));
});
