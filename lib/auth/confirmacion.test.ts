import assert from "node:assert/strict";
import { test } from "node:test";

import { errorDeCallback, tipoConfirmacion, tokenHashValido } from "./confirmacion.ts";

const FALTA_VERIFICADOR = {
  name: "AuthPKCECodeVerifierMissingError",
  code: "pkce_code_verifier_not_found",
};

test("sin verificador en una confirmación de registro avisa que ya puede entrar", () => {
  assert.equal(errorDeCallback(FALTA_VERIFICADOR, "/eos/onboarding"), "registro_otro_navegador");
});

test("sin verificador en otro flujo (Google) pide volver a intentarlo", () => {
  assert.equal(errorDeCallback(FALTA_VERIFICADOR, "/eos/chat"), "otro_navegador");
});

test("se reconoce solo por el código, aunque cambie el nombre de la clase", () => {
  assert.equal(
    errorDeCallback({ code: "pkce_code_verifier_not_found" }, "/planes"),
    "otro_navegador",
  );
});

test("cualquier otro error sigue siendo enlace vencido o usado", () => {
  assert.equal(
    errorDeCallback({ name: "AuthApiError", code: "flow_state_expired" }, "/eos/onboarding"),
    "sesion_no_valida",
  );
  assert.equal(errorDeCallback(null, "/eos/chat"), "sesion_no_valida");
});

test("solo acepta los tipos de confirmación de correo", () => {
  assert.equal(tipoConfirmacion("email"), "email");
  assert.equal(tipoConfirmacion("signup"), "signup");
  assert.equal(tipoConfirmacion("recovery"), null);
  assert.equal(tipoConfirmacion("magiclink"), null);
  assert.equal(tipoConfirmacion(null), null);
});

test("token_hash: acepta el formato de Supabase y rechaza basura", () => {
  assert.equal(tokenHashValido("a3f1c9e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c6e8"), true);
  assert.equal(tokenHashValido("pkce_a3f1c9e0b2d4f6a8c0e2b4d6"), true);
  assert.equal(tokenHashValido(""), false);
  assert.equal(tokenHashValido("corto"), false);
  assert.equal(tokenHashValido("<script>alert(1)</script>xxxxxxx"), false);
  assert.equal(tokenHashValido(null), false);
});
