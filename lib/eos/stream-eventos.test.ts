import assert from "node:assert/strict";
import { test } from "node:test";

import { codificarEvento, crearLectorDeEventos } from "./stream-eventos.ts";

test("ida y vuelta de todos los eventos, aunque lleguen en pedazos", () => {
  const eventos = [
    { tipo: "paso", texto: "Leyendo tu mensaje" },
    { tipo: "texto", delta: 'línea 1\nlínea 2 "con comillas" ñ 🙂' },
    { tipo: "reiniciar" },
    { tipo: "final", status: 200, body: { respuesta: "Listo.\n\nOtra línea", acciones: [] } },
  ] as const;
  const cable = eventos.map((e) => codificarEvento(e)).join("");

  for (const n of [1, 3, 8, 1000]) {
    const leer = crearLectorDeEventos();
    const salida = [];
    for (let i = 0; i < cable.length; i += n) salida.push(...leer(cable.slice(i, i + n)));
    assert.deepEqual(salida, eventos, `n=${n}`);
  }
});

test("un salto de línea dentro del texto no parte el evento", () => {
  assert.ok(!codificarEvento({ tipo: "texto", delta: "a\n\nb" }).slice(0, -2).includes("\n\n"));
});

test("ignora comentarios, tipos desconocidos y datos rotos", () => {
  const leer = crearLectorDeEventos();
  const salida = leer(": ping\n\nevent: raro\ndata: {}\n\nevent: texto\ndata: {roto\n\nevent: paso\ndata: {\"texto\":\"ok\"}\n\n");
  assert.deepEqual(salida, [{ tipo: "paso", texto: "ok" }]);
});

test("un final sin estado numérico se descarta", () => {
  assert.deepEqual(crearLectorDeEventos()('event: final\ndata: {"body":{}}\n\n'), []);
});
