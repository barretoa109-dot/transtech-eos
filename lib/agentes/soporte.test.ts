import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { KB } from "../../agentes/soporte/kb.ts";
import type { PedidoEnvio } from "./runtime.ts";
import {
  MOTIVO_SIN_COBERTURA,
  filtrar,
  redactarRespuesta,
  taparDatos,
  trabajoDeSoporte,
  validarSalida,
  type ModeloSoporte,
} from "./soporte.ts";

const ANA = "11111111-1111-4111-8111-111111111111";
const EVENTO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const AHORA = new Date("2026-12-10T15:00:00Z");

describe("Soporte: lo que no llega al modelo", () => {
  test("seguridad, plata cobrada y reclamos van directo a una persona", () => {
    const casos: [string, string][] = [
      ["Olvidé mi contraseña y no puedo entrar", "urgente"],
      ["Me cobraron dos veces el plan", "urgente"],
      ["Quiero un reembolso", "urgente"],
      ["Pagué y no me activaron nada", "urgente"],
      ["Voy a hacer una denuncia en defensa del consumidor", "urgente"],
      ["Quiero cambiar mi correo de la cuenta", "normal"],
    ];
    for (const [mensaje, prioridad] of casos) assert.equal(filtrar(mensaje)?.prioridad, prioridad, mensaje);
  });

  test("una consulta común pasa al modelo", () => {
    for (const m of ["¿Cuánto cuesta el plan Full?", "¿Cómo conecto mi WhatsApp?", "¿Cómo descargo mis datos?"]) {
      assert.equal(filtrar(m), null, m);
    }
  });

  test("correos, teléfonos y números largos se tapan antes de salir", () => {
    const t = taparDatos("Soy ana.lopez@gmail.com, mi cel 0981 123 456, cédula 4.567.890 y tarjeta 4111 1111 1111 1111");
    assert.doesNotMatch(t, /ana\.lopez|0981|4\.567|4111/);
    assert.match(t, /\[correo\].*\[número\]/);
  });
});

describe("Soporte: lo que puede salir", () => {
  const buena = { responde: true, respuesta: "El plan Full cuesta Gs. 130.000 por mes y se elige en la página de planes.", fuentes: ["planes"], escalar: false, motivo: "" };

  test("una respuesta con fuentes de la base pasa", () => {
    assert.equal(validarSalida(buena).ok, true);
  });

  test("sin fuentes, con fuentes inventadas, escalada o con palabras prohibidas, no", () => {
    assert.equal(validarSalida({ ...buena, fuentes: [] }).ok, false);
    assert.equal(validarSalida({ ...buena, fuentes: ["inventada"] }).ok, false);
    assert.equal(validarSalida({ ...buena, escalar: true }).ok, false);
    assert.equal(validarSalida({ ...buena, responde: false }).ok, false);
    assert.equal(validarSalida({ ...buena, respuesta: "El plan Full es ilimitado, usalo todo lo que quieras." }).ok, false);
    assert.equal(validarSalida({ ...buena, respuesta: "Pasame tu número de tarjeta y lo reviso." }).ok, false);
    assert.equal(validarSalida(null).ok, false);
    assert.equal(validarSalida("texto").ok, false);
  });

  test("la base nunca dice ilimitado ni sin tope", () => {
    for (const e of KB) assert.doesNotMatch(e.texto, /(?<!Ningún plan se describe como )ilimitad|sin tope|sin l(í|i)mite/i, e.id);
  });

  test("el correo cita la consulta y no deja pasar HTML", () => {
    const c = redactarRespuesta({ nombre: "Ana", respuesta: "Respuesta <b>larga</b> de prueba.", pregunta: "<script>x</script>" });
    assert.doesNotMatch(c.html, /<script>|<b>/);
    assert.match(c.texto, /Tu consulta:/);
  });
});

describe("Soporte: la corrida", () => {
  function consulta(mensaje: string, creado = "2026-12-10T14:50:00Z") {
    return { id: EVENTO, usuario_id: ANA, mensaje, pantalla: "chat", creado_en: creado, nombre: "Ana", email: "ana@x.com" };
  }

  async function correr(mensaje: string, modelo: ModeloSoporte | null, creado?: string) {
    const enviados: PedidoEnvio[] = [];
    const escalados: string[] = [];
    const cerrados: [string, string | null][] = [];
    const usos: string[] = [];
    const correos: string[] = [];
    const r = await trabajoDeSoporte(
      {
        async enviar(p) {
          enviados.push(p);
          await p.mandar();
          return "enviado";
        },
        async escalar(c) {
          escalados.push(`${c.prioridad}:${c.motivo}`);
          return "e";
        },
        anotarUso: (m) => usos.push(m),
        puedeGastar: async () => true,
      },
      {
        llamar: async (fn, args) => {
          if (fn === "soporte_tomar") return [consulta(mensaje, creado)];
          if (fn === "cerrar_evento") cerrados.push([args[0] as string, (args[1] as string | null) ?? null]);
          return null;
        },
        ahora: AHORA,
        version: "v1",
        modelo,
        mandarCorreo: async (c) => {
          correos.push(c.para);
          return { id: "re_1" };
        },
      },
    );
    return { r, enviados, escalados, cerrados, usos, correos };
  }

  const responde: ModeloSoporte = async () => ({
    salida: { responde: true, respuesta: "Se conecta desde tu Perfil, tocando tu nombre al pie de la barra lateral. Lleva un minuto.", fuentes: ["whatsapp"], escalar: false, motivo: "" },
    modelo: "claude-sonnet-5-5",
    uso: { input_tokens: 100, output_tokens: 50 },
  });

  test("contesta fuera del tope, anota el costo y cierra el evento", async () => {
    const x = await correr("¿Cómo conecto mi WhatsApp?", responde);
    assert.equal(x.enviados.length, 1);
    assert.equal(x.enviados[0].fueraDelTope, true);
    assert.equal(x.enviados[0].plantilla, "soporte/respuesta@v1");
    assert.deepEqual(x.correos, ["ana@x.com"]);
    assert.deepEqual(x.usos, ["claude-sonnet-5-5"]);
    assert.deepEqual(x.cerrados, [[EVENTO, null]]);
  });

  test("lo que filtra no llama al modelo", async () => {
    let llamado = false;
    const x = await correr("Quiero un reembolso ya", async () => {
      llamado = true;
      return { salida: null, modelo: "m", uso: {} };
    });
    assert.equal(llamado, false);
    assert.deepEqual(x.escalados, ["urgente:Pedido de reembolso, cobro mal hecho o disputa"]);
    assert.equal(x.enviados.length, 0);
  });

  test("si el modelo escala o rechaza, va a una persona", async () => {
    const escala: ModeloSoporte = async () => ({ salida: { responde: false, respuesta: "", fuentes: [], escalar: true, motivo: "no está en la base" }, modelo: "m", uso: {} });
    const rechaza: ModeloSoporte = async () => ({ salida: null, modelo: "m", uso: {}, rechazo: true });
    for (const m of [escala, rechaza]) {
      const x = await correr("¿Puedo exportar a mi sistema contable?", m);
      assert.deepEqual(x.escalados, [`normal:${MOTIVO_SIN_COBERTURA}`]);
      assert.equal(x.enviados.length, 0);
    }
  });

  test("una consulta vieja o sin modelo no se contesta en automático", async () => {
    const vieja = await correr("¿Cómo conecto mi WhatsApp?", responde, "2026-12-10T10:00:00Z");
    assert.equal(vieja.r.viejas, 1);
    assert.equal(vieja.enviados.length, 0);
    const sin = await correr("¿Cómo conecto mi WhatsApp?", null);
    assert.equal(sin.r.sin_modelo, 1);
    assert.equal(sin.enviados.length, 0);
  });

  test("si el modelo falla, el evento se suelta para reintentar", async () => {
    const x = await correr("¿Cómo conecto mi WhatsApp?", async () => {
      throw new Error("529 overloaded");
    });
    assert.deepEqual(x.cerrados, [[EVENTO, "529 overloaded"]]);
    assert.equal(x.r.reintentar, 1);
  });
});
