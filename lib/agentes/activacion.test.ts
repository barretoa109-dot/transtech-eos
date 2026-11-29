import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { MOTIVO_SIN_REGISTRO, textoPrimerRegistro } from "../../agentes/activacion/plantillas.ts";
import { leerActivacion, redactarPrimerRegistro, trabajoDeActivacion } from "./activacion.ts";
import type { PedidoEnvio } from "./runtime.ts";

const ANA = "11111111-1111-4111-8111-111111111111";
const BETO = "22222222-2222-4222-8222-222222222222";

const VERBOS = [
  "REGISTRAR_VENTA", "REGISTRAR_COMPRA", "REGISTRAR_COMPRA_TARJETA", "REGISTRAR_MOVIMIENTO_PERSONAL", "CREAR_PRODUCTO",
  "REGISTRAR_COBRO", "CREAR_CONTACTO", "CREAR_TAREA", "REGISTRAR_GASTO_FIJO", "REGISTRAR_DEUDA", "REGISTRAR_TARJETA",
  "DECLARAR_SALDO", "UN_VERBO_NUEVO",
];

describe("Activación: los textos", () => {
  test("ninguno usa rachas, presión ni promesas de 'ilimitado'", () => {
    for (const accion of VERBOS) {
      for (const whatsapp of [true, false]) {
        const t = textoPrimerRegistro({ nombre: "Ana", accion, whatsapp });
        const todo = `${t.asunto} ${t.parrafos.join(" ")}`.toLowerCase();
        assert.doesNotMatch(todo, /racha|días seguidos|no lo dejes|no te olvides|urgente|ilimitad|sin tope|sin límite|perder/, accion);
        assert.doesNotMatch(todo, /contraseña|clave|código|tarjeta de crédito número|cvv/, accion);
      }
    }
  });

  test("solo ofrece WhatsApp a quien no lo tiene", () => {
    assert.match(textoPrimerRegistro({ nombre: null, accion: "REGISTRAR_VENTA", whatsapp: false }).parrafos.join(" "), /WhatsApp/);
    assert.doesNotMatch(textoPrimerRegistro({ nombre: null, accion: "REGISTRAR_VENTA", whatsapp: true }).parrafos.join(" "), /WhatsApp/);
  });

  test("un verbo que no conoce usa el texto general", () => {
    assert.equal(textoPrimerRegistro({ nombre: null, accion: "UN_VERBO_NUEVO", whatsapp: true }).asunto, "Listo: EOS ya anotó tu primer registro");
  });

  test("el correo lleva la baja y no deja pasar HTML del nombre", () => {
    const c = redactarPrimerRegistro(
      { usuario_id: ANA, nombre: "<script>Ana", email: "a@x.com", accion: "REGISTRAR_VENTA", whatsapp: true },
      { app: "https://eos/app", baja: "https://eos/baja" },
    );
    assert.doesNotMatch(c.html, /<script>/);
    assert.match(c.html, /https:\/\/eos\/baja/);
    assert.match(c.texto, /Darte de baja: https:\/\/eos\/baja/);
  });
});

describe("Activación: la corrida", () => {
  test("descarta filas raras", () => {
    const r = leerActivacion({
      primeros: [
        { usuario_id: ANA, nombre: null, email: "a@x.com", accion: "REGISTRAR_VENTA", whatsapp: false },
        { usuario_id: ANA, nombre: null, email: "a@x.com", accion: "drop table", whatsapp: false },
      ],
      sin_registro: [{ usuario_id: "x", horas: 80 }],
    });
    assert.equal(r.primeros.length, 1);
    assert.equal(r.sinRegistro.length, 0);
  });

  test("manda por ctx.enviar y escala, sin escribirle a la cuenta sin registros", async () => {
    const pedidos: PedidoEnvio[] = [];
    const para: string[] = [];
    const escalados: { usuarioId?: string | null; motivo: string; prioridad: string }[] = [];
    const r = await trabajoDeActivacion(
      {
        async enviar(p) {
          pedidos.push(p);
          await p.mandar();
          return "enviado";
        },
        async escalar(c) {
          escalados.push(c);
          return "e";
        },
      },
      {
        llamar: async () => ({
          primeros: [{ usuario_id: ANA, nombre: "Ana", email: "ana@x.com", accion: "CREAR_PRODUCTO", whatsapp: false }],
          sin_registro: [{ usuario_id: BETO, horas: 80, whatsapp: false }],
        }),
        ahora: new Date(),
        version: "v1",
        appUrl: "https://eos",
        urlBaja: (id) => `https://eos/baja?u=${id}`,
        mandarCorreo: async (c) => {
          para.push(c.para);
          return { id: "re_1" };
        },
      },
    );
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].plantilla, "activacion/primer_registro@v1");
    assert.deepEqual(para, ["ana@x.com"]);
    assert.deepEqual(escalados.map((e) => [e.usuarioId, e.motivo, e.prioridad]), [[BETO, MOTIVO_SIN_REGISTRO, "normal"]]);
    assert.equal(r.enviado, 1);
  });
});
