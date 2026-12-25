import assert from "node:assert/strict";
import { test } from "node:test";

import { motivoDeEntrada } from "./errores.ts";

test("cada error conocido de Supabase tiene su explicación", () => {
  assert.equal(motivoDeEntrada({ code: "invalid_credentials", message: "Invalid login credentials" }), "credenciales");
  assert.equal(motivoDeEntrada({ code: "over_email_send_rate_limit" }), "muchos_intentos");
  assert.equal(motivoDeEntrada({ name: "AuthRetryableFetchError", status: 0 }), "sin_conexion");
  assert.equal(motivoDeEntrada({ message: "Invalid login credentials" }), "credenciales");
  assert.equal(motivoDeEntrada({ message: "Email not confirmed" }), "sin_confirmar");
  assert.equal(motivoDeEntrada({ name: "AuthSessionMissingError" }), "enlace_vencido");
});

test("uno desconocido no se muestra en inglés: lo explica la pantalla", () => {
  assert.equal(motivoDeEntrada({ code: "unexpected_failure", message: "Database error" }), null);
  assert.equal(motivoDeEntrada({ code: "toString" }), null);
  assert.equal(motivoDeEntrada({ name: "AuthRetryableFetchError", status: 500 }), null);
  assert.equal(motivoDeEntrada(null), null);
});
