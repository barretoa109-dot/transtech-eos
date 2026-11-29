import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { HALLAZGOS, HALLAZGO_GENERAL, hallazgoFijo, resumenDeConteos, textoUsoEnBaja } from "../../agentes/retencion/plantillas.ts";
import { trabajoDeRetencion, validarHallazgo, type EscritorHallazgo } from "./retencion.ts";

const ANA = "11111111-1111-4111-8111-111111111111";

describe("Retención: los textos", () => {
  test("resumen de conteos y hallazgo fijo del tipo que más usó", () => {
    assert.equal(resumenDeConteos({ REGISTRAR_VENTA: 12, REGISTRAR_COMPRA: 4, CREAR_PRODUCTO: 1 }), "12 ventas, 4 compras y 1 producto");
    assert.equal(hallazgoFijo({ REGISTRAR_COMPRA: 2, REGISTRAR_VENTA: 9 }), HALLAZGOS.REGISTRAR_VENTA);
    assert.equal(hallazgoFijo({ UN_VERBO_RARO: 7 }), HALLAZGO_GENERAL);
  });

  test("sin culpa, rachas ni urgencia, y dice que no insiste", () => {
    const t = textoUsoEnBaja({ nombre: "Ana", conteos: { REGISTRAR_VENTA: 3 }, hallazgo: HALLAZGOS.REGISTRAR_VENTA });
    const todo = `${t.asunto} ${t.parrafos.join(" ")}`.toLowerCase();
    assert.doesNotMatch(todo, /extrañ|racha|urgente|última|perder|ilimitad/);
    assert.match(todo, /no te vamos a escribir de nuevo/);
  });

  test("el hallazgo del modelo se descarta si inventa números o presiona", () => {
    const conteos = { REGISTRAR_VENTA: 12 };
    assert.ok(validarHallazgo("Con tus 12 ventas, preguntale «¿cuánto vendí el mes pasado?» y te lo dice.", conteos));
    assert.equal(validarHallazgo("Con tus 40 ventas podés crecer un 30% este mes.", conteos), null);
    assert.equal(validarHallazgo("Te extrañamos, ¡no te lo pierdas! Preguntale cuánto vendiste.", conteos), null);
    assert.equal(validarHallazgo("Hola", conteos), null);
  });
});

describe("Retención: la corrida", () => {
  const quieto = { usuario_id: ANA, nombre: "Ana", email: "ana@x.com", dias_sin_uso: 15, conteos: { REGISTRAR_VENTA: 12 } };

  async function correr(escritor: EscritorHallazgo | null) {
    const textos: string[] = [];
    const usos: string[] = [];
    let pedido: Record<string, unknown> | null = null;
    const r = await trabajoDeRetencion(
      {
        async enviar(p) {
          await p.mandar();
          return "enviado";
        },
        anotarUso: (m) => usos.push(m),
        puedeGastar: async () => true,
      },
      {
        llamar: async () => [quieto],
        ahora: new Date(),
        version: "v1",
        appUrl: "https://eos",
        urlBaja: () => "https://eos/baja",
        escritor: escritor
          ? async (d) => {
              pedido = d as unknown as Record<string, unknown>;
              return escritor(d);
            }
          : null,
        mandarCorreo: async (c) => {
          textos.push(c.texto);
          return { id: "re" };
        },
      },
    );
    return { r, textos, usos, pedido };
  }

  test("al modelo solo le van contadores y la lista de opciones", async () => {
    const x = await correr(async () => ({ texto: "Con tus 12 ventas, preguntale «¿cuánto vendí el mes pasado?».", modelo: "claude-haiku-5-5", uso: {} }));
    assert.deepEqual(Object.keys(x.pedido ?? {}).sort(), ["conteos", "opciones"]);
    assert.doesNotMatch(JSON.stringify(x.pedido), /ana|Ana|@/);
    assert.equal(x.r.hallazgo_del_modelo, 1);
    assert.deepEqual(x.usos, ["claude-haiku-5-5"]);
  });

  test("sin modelo, o si el modelo se pasa de las reglas, sale la oración fija", async () => {
    for (const escritor of [null, async () => ({ texto: "Te extrañamos mucho, volvé ya.", modelo: "m", uso: {} })] as (EscritorHallazgo | null)[]) {
      const x = await correr(escritor);
      assert.match(x.textos[0], /¿cuánto vendí el mes pasado\?/);
      assert.equal(x.r.hallazgo_del_modelo, 0);
    }
  });
});
