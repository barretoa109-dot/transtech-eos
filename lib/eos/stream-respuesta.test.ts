import assert from "node:assert/strict";
import { test } from "node:test";

import { crearExtractorDeRespuesta, leerStreamDeOpenAI } from "./stream-respuesta.ts";

/** Pasa un JSON por el extractor partido en pedazos de `n` caracteres. */
function extraer(json: string, n: number): string {
  const e = crearExtractorDeRespuesta();
  let salida = "";
  for (let i = 0; i < json.length; i += n) salida += e.alimentar(json.slice(i, i + n));
  return salida;
}

const JSON_BASE = JSON.stringify({ respuesta: 'Listo, "Augusto".\nSon Gs. 135.000 — ñandú 🙂', acciones: [{ tipo: "X", datos: {} }] });

test("devuelve solo el texto de respuesta, sin el JSON que lo envuelve", () => {
  assert.equal(extraer(JSON_BASE, 1000), 'Listo, "Augusto".\nSon Gs. 135.000 — ñandú 🙂');
});

test("da lo mismo partido en pedazos de cualquier tamaño (escapes y unicode cortados a la mitad)", () => {
  for (const n of [1, 2, 3, 5, 7, 11]) {
    assert.equal(extraer(JSON_BASE, n), 'Listo, "Augusto".\nSon Gs. 135.000 — ñandú 🙂', `n=${n}`);
  }
});

test("decodifica \\uXXXX y las barras invertidas", () => {
  const json = '{"respuesta":"a\\u00f1o \\\\ b\\/c","acciones":[]}';
  for (const n of [1, 4, 100]) assert.equal(extraer(json, n), "año \\ b/c");
});

test("deja de leer en la comilla de cierre: no mezcla las acciones", () => {
  const e = crearExtractorDeRespuesta();
  e.alimentar('{"respuesta":"hola"');
  assert.equal(e.terminado, true);
  assert.equal(e.alimentar(',"acciones":[{"tipo":"X"}]}'), "");
});

test("tolera espacios y saltos de línea alrededor de la clave", () => {
  assert.equal(extraer('{\n  "respuesta" :   "hola",\n "acciones": []}', 3), "hola");
});

test("un bloque de código antes del JSON no rompe nada", () => {
  assert.equal(extraer('```json\n{"respuesta":"hola","acciones":[]}\n```', 4), "hola");
});

test("si el modelo contesta texto suelto, no muestra nada", () => {
  assert.equal(extraer("Hola, esto no es un JSON " + "x".repeat(3000), 50), "");
});

test("un valor vacío no emite nada y termina", () => {
  const e = crearExtractorDeRespuesta();
  assert.equal(e.alimentar('{"respuesta":""}'), "");
  assert.equal(e.terminado, true);
});

// ---------------------------------------------------------------------------

function flujo(texto: string, n = 17): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(texto);
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i >= bytes.length) return c.close();
      c.enqueue(bytes.slice(i, i + n));
      i += n;
    },
  });
}

const ev = (o: object) => `event: x\ndata: ${JSON.stringify(o)}\n\n`;

test("leerStreamDeOpenAI: junta el texto y devuelve el response completo", async () => {
  const response = { id: "r1", output: [{ content: [{ text: JSON_BASE }] }], usage: { input_tokens: 3 } };
  const mitad = Math.floor(JSON_BASE.length / 2);
  const sse =
    ev({ type: "response.created" }) +
    ev({ type: "response.output_text.delta", delta: JSON_BASE.slice(0, mitad) }) +
    ev({ type: "response.output_text.delta", delta: JSON_BASE.slice(mitad) }) +
    ev({ type: "response.completed", response });

  const recibido: string[] = [];
  const r = await leerStreamDeOpenAI(flujo(sse), (d) => recibido.push(d));
  assert.equal(r.ok, true);
  assert.deepEqual((r as { ai: unknown }).ai, response);
  assert.equal(recibido.join(""), 'Listo, "Augusto".\nSon Gs. 135.000 — ñandú 🙂');
});

test("leerStreamDeOpenAI: un response.failed o un corte antes del final es un fallo", async () => {
  const falla = await leerStreamDeOpenAI(flujo(ev({ type: "response.failed", response: {} })), () => {});
  assert.equal(falla.ok, false);

  const cortado = await leerStreamDeOpenAI(
    flujo(ev({ type: "response.output_text.delta", delta: '{"respuesta":"ho' })),
    () => {},
  );
  assert.equal(cortado.ok, false);
});

test("leerStreamDeOpenAI: ignora basura y líneas con \\r\\n", async () => {
  const response = { id: "r2" };
  const sse = ": ping\r\n\r\ndata: no-es-json\r\n\r\n" + ev({ type: "response.completed", response }).replace(/\n/g, "\r\n");
  const r = await leerStreamDeOpenAI(flujo(sse, 5), () => {});
  assert.equal(r.ok, true);
});
