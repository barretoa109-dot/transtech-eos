import assert from "node:assert/strict";
import test from "node:test";

import { buscarMoneda, separar } from "./tipoDeCambio.ts";

const lista = ["CLP", "EUR", "JPY", "USD", "AED", "BRL", "ARS"].map((moneda) => ({ moneda, valor: 1, anterior: null }));

test("primero las cuatro principales en su orden, y el resto por nombre", () => {
  const { principales, otras } = separar(lista, "es");
  assert.deepEqual(principales.map((c) => c.moneda), ["USD", "BRL", "ARS", "EUR"]);
  assert.deepEqual(otras.map((c) => c.moneda), ["AED", "CLP", "JPY"]);
});

test("si falta una principal, no se inventa", () => {
  const { principales } = separar(lista.filter((c) => c.moneda !== "ARS"), "es");
  assert.deepEqual(principales.map((c) => c.moneda), ["USD", "BRL", "EUR"]);
});

test("busca por nombre o código, sin tildes ni mayúsculas", () => {
  const { principales, otras } = separar(lista, "es");
  const todas = [...principales, ...otras];
  assert.deepEqual(buscarMoneda(todas, " DOLAR").map((c) => c.moneda), ["USD"]);
  assert.deepEqual(buscarMoneda(todas, "clp").map((c) => c.moneda), ["CLP"]);
  assert.deepEqual(buscarMoneda(todas, "xyz"), []);
});
