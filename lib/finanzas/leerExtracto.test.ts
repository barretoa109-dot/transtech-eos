import assert from "node:assert/strict";
import { test } from "node:test";

import { interpretarExtracto, leerExtracto } from "./leerExtracto.ts";

const HOY = "2026-12-23";
const base = {
  es_extracto: true,
  es_tarjeta: false,
  saldo: 3_500_000,
  moneda: "PYG",
  fecha: "2026-11-30",
  entidad: "Banco Itaú",
  tipo_entidad: "banco",
};
const leer = (extra: Record<string, unknown> = {}) => interpretarExtracto(JSON.stringify({ ...base, ...extra }), HOY);

test("lee saldo, moneda, fecha y entidad", () => {
  assert.deepEqual(leer(), {
    saldo: 3_500_000,
    moneda: "PYG",
    fecha: "2026-11-30",
    entidad: "Banco Itaú",
    tipo: "banco",
    es_tarjeta: false,
  });
  assert.equal(leer({ saldo: 0 })?.saldo, 0, "cero es un saldo");
});

test("un saldo dudoso no se adivina: se pregunta", () => {
  assert.equal(leer({ saldo: null })?.saldo, null);
  assert.equal(leer({ saldo: "1.500.000" })?.saldo, null, "un texto se puede leer de dos maneras");
  assert.equal(leer({ saldo: -200_000 })?.saldo, null);
  assert.equal(leer({ moneda: "BRL" })?.saldo, null);
  assert.equal(leer({ moneda: null })?.saldo, null);
});

test("lo que se debe en la tarjeta no es plata que se tiene", () => {
  const tarjeta = leer({ es_tarjeta: true });
  assert.equal(tarjeta?.saldo, null);
  assert.equal(tarjeta?.es_tarjeta, true);
});

test("una fecha futura o que no existe se descarta, el saldo no", () => {
  for (const fecha of ["2027-01-01", "2026-02-31", "30/11/2026", null]) {
    assert.equal(leer({ fecha })?.fecha, null);
    assert.equal(leer({ fecha })?.saldo, 3_500_000);
  }
});

test("lo que no es un extracto, o no es JSON, no devuelve nada", () => {
  assert.equal(leer({ es_extracto: false }), null);
  assert.equal(interpretarExtracto("no pude leerlo", HOY), null);
});

const env = { OPENAI_API_KEY: "clave" };
const responde = (cuerpo: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(cuerpo), { status })) as unknown as typeof fetch;

test("distingue el archivo equivocado de la lectura que falló", async () => {
  const foto = { mime: "image/jpeg", base64: "aaaa" };
  const leido = await leerExtracto(foto, { hoy: HOY, env, fetcher: responde({ output_text: JSON.stringify(base) }) });
  assert.equal(leido.estado, "leido");
  const otro = await leerExtracto(foto, { hoy: HOY, env, fetcher: responde({ output_text: '{"es_extracto":false}' }) });
  assert.equal(otro.estado, "no_es_extracto");
  assert.equal((await leerExtracto(foto, { hoy: HOY, env, fetcher: responde({}, 500) })).estado, "sin_lectura");
  assert.equal((await leerExtracto(foto, { hoy: HOY, env: {} })).estado, "sin_lectura");
  assert.equal((await leerExtracto({ mime: "image/heic", base64: "a" }, { hoy: HOY, env })).estado, "sin_lectura");
});

test("el PDF viaja como archivo y se pide que no lo guarden", async () => {
  let pedido: { store?: boolean; input: { content: { type: string }[] }[] } | null = null;
  const fetcher = (async (_url: string, init: RequestInit) => {
    pedido = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ output_text: JSON.stringify(base) }));
  }) as unknown as typeof fetch;
  await leerExtracto({ mime: "application/pdf", base64: "aaaa" }, { hoy: HOY, env, fetcher });
  assert.equal(pedido!.store, false);
  assert.equal(pedido!.input[0].content[1].type, "input_file");
});
