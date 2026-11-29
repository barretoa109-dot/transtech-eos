import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { PASOS_COBRANZA, textoCobranza } from "../../agentes/cobranza/plantillas.ts";
import { fechaLarga, leerPendientes, redactarCobranza, trabajoDeCobranza } from "./cobranza.ts";
import type { PedidoEnvio } from "./runtime.ts";

const ANA = "11111111-1111-4111-8111-111111111111";

describe("Cobranza: los textos", () => {
  test("ninguno usa urgencia falsa, culpa ni promete lo que no existe", () => {
    for (const paso of PASOS_COBRANZA) {
      const { asunto, parrafos } = textoCobranza(paso, { nombre: "Ana", fecha: "10 de diciembre" });
      const todo = `${asunto} ${parrafos.join(" ")}`.toLowerCase();
      assert.doesNotMatch(todo, /urgente|última oportunidad|ultima oportunidad|apurate|ya mismo|perder(á|as)? todo|ilimitad|sin tope|sin límite/, paso);
      assert.doesNotMatch(todo, /contraseña|clave|código|tarjeta|cvv|número de cuenta/, paso);
      assert.match(todo, /si ya pagaste/, paso);
    }
  });

  test("después del vencimiento siempre dice que los datos están a salvo", () => {
    for (const paso of ["dia0", "dia3", "dia7"] as const) {
      const todo = textoCobranza(paso, { nombre: null, fecha: "x" }).parrafos.join(" ");
      assert.match(todo, /datos/, paso);
    }
  });

  test("no nombra montos ni 'Plan X'", () => {
    for (const paso of PASOS_COBRANZA) {
      const { asunto, parrafos } = textoCobranza(paso, { nombre: "Ana", fecha: "10 de diciembre" });
      assert.doesNotMatch(`${asunto} ${parrafos.join(" ")}`, /Gs\.|\d{2}\.\d{3}|Plan [A-Z]/, paso);
    }
  });

  test("fecha larga y nombre limpio en el correo", () => {
    assert.equal(fechaLarga("2026-12-05"), "5 de diciembre");
    const c = redactarCobranza({ nombre: "<b>Ana</b>", paso: "dia3", vence: "2026-12-10" });
    assert.match(c.texto, /^Hola, bAnab:/);
    assert.doesNotMatch(c.html, /<b>/);
    assert.match(c.html, /href="https:\/\/www\.transtech\.com\.py\/planes"/);
  });
});

describe("Cobranza: la corrida", () => {
  test("descarta filas raras de la base", () => {
    const filas = leerPendientes([
      { usuario_id: ANA, nombre: "Ana", email: "ana@x.com", paso: "dia0", vence: "2026-12-10" },
      { usuario_id: "no-uuid", nombre: null, email: "b@x.com", paso: "dia0", vence: "2026-12-10" },
      { usuario_id: ANA, nombre: null, email: "sin-arroba", paso: "dia0", vence: "2026-12-10" },
      { usuario_id: ANA, nombre: null, email: "c@x.com", paso: "dia99", vence: "2026-12-10" },
    ]);
    assert.equal(filas.length, 1);
  });

  test("todo pasa por ctx.enviar con la plantilla que la base usa para no repetir", async () => {
    const pedidos: PedidoEnvio[] = [];
    const correos: string[] = [];
    const escalados: string[] = [];
    const resultado = await trabajoDeCobranza(
      {
        async enviar(p) {
          pedidos.push(p);
          await p.mandar();
          return "enviado";
        },
        async escalar(c) {
          escalados.push(`${c.prioridad}:${c.motivo}`);
          return "e1";
        },
      },
      {
        llamar: async (fn) =>
          fn === "cobranza_pendientes"
            ? [{ usuario_id: ANA, nombre: "Ana", email: "ana@x.com", paso: "dia3", vence: "2026-12-10" }]
            : [{ usuario_id: ANA, referencia: "EOSTR9", estado: "reversado" }],
        ahora: new Date("2026-12-13T12:00:00Z"),
        version: "v1",
        mandarCorreo: async (c) => {
          correos.push(c.para);
          return { id: "re_1" };
        },
      },
    );
    assert.equal(pedidos[0].plantilla, "cobranza/dia3:2026-12-10@v1");
    assert.equal(pedidos[0].canal, "email");
    assert.equal(pedidos[0].fueraDelTope, undefined);
    assert.deepEqual(correos, ["ana@x.com"]);
    assert.deepEqual(escalados, ["urgente:Un pago fue reversado (posible contracargo)"]);
    assert.equal(resultado.enviado, 1);
  });

  test("si la base no autoriza, no se manda el correo", async () => {
    let mandados = 0;
    const r = await trabajoDeCobranza(
      { enviar: async () => "no_autorizado", escalar: async () => null },
      {
        llamar: async (fn) =>
          fn === "cobranza_pendientes" ? [{ usuario_id: ANA, nombre: null, email: "a@x.com", paso: "dia0", vence: "2026-12-10" }] : [],
        ahora: new Date(),
        version: "v1",
        mandarCorreo: async () => {
          mandados += 1;
          return {};
        },
      },
    );
    assert.equal(mandados, 0);
    assert.equal(r.no_autorizado, 1);
  });
});
