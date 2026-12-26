import assert from "node:assert/strict";
import test from "node:test";

import { buscarMoneda, separar } from "./tipoDeCambio.ts";

const lista = [
  ...["USD", "BRL", "ARS", "EUR"].map((moneda) => ({ moneda, guaranies: 1, principal: true })),
  ...["AED", "CLP", "JPY", "BOB"].map((moneda) => ({ moneda, guaranies: 1, principal: false })),
];

test("las principales en el orden en que llegan, y el resto por nombre", () => {
  const { principales, otras } = separar(lista, "es");
  assert.deepEqual(principales.map((c) => c.moneda), ["USD", "BRL", "ARS", "EUR"]);
  assert.deepEqual(otras.map((c) => c.moneda), ["BOB", "AED", "CLP", "JPY"]);
});

test("busca por nombre o código, sin tildes ni mayúsculas", () => {
  const { principales, otras } = separar(lista, "es");
  const todas = [...principales, ...otras];
  assert.deepEqual(buscarMoneda(todas, " DOLAR").map((c) => c.moneda), ["USD"]);
  assert.deepEqual(buscarMoneda(todas, "clp").map((c) => c.moneda), ["CLP"]);
  assert.deepEqual(buscarMoneda(todas, "xyz"), []);
});
