import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { SISTEMA_CONTENIDO } from "../../agentes/contenido/prompt.ts";
import { TEMAS, temaDeLaSemana } from "../../agentes/contenido/temas.ts";
import { lunesDe, trabajoDeContenido, type Lotes, type PedidoLote } from "./contenido.ts";

type Estado = { semana: string; tema: string; batch_id: string; estado: string } | null;

function doble(lote: Estado, opciones: { terminado?: boolean; textos?: Record<string, string | null> } = {}) {
  const llamadas: [string, unknown[]][] = [];
  const pedidos: PedidoLote[] = [];
  const correos: string[] = [];
  const escalados: string[] = [];
  const lotes: Lotes = {
    crear: async (p) => {
      pedidos.push(...p);
      return "msgbatch_1";
    },
    terminado: async () => opciones.terminado ?? false,
    resultados: async () =>
      Object.entries(opciones.textos ?? {}).map(([formato, texto]) => ({ formato, texto, modelo: "claude-opus-5-5", uso: texto ? { input_tokens: 10, output_tokens: 10 } : null })),
  };
  const ctx = {
    async enviarAlDueno(p: { mandar: () => Promise<unknown> }) {
      await p.mandar();
      return "enviado" as const;
    },
    async escalar(c: { motivo: string }) {
      escalados.push(c.motivo);
      return "e";
    },
    anotarUso: () => {},
    puedeGastar: async () => true,
  };
  const opcionesTrabajo = {
    llamar: async (fn: string, args: unknown[]) => {
      llamadas.push([fn, args]);
      if (fn === "contenido_lote") return lote;
      if (fn === "contenido_registrar_lote") return true;
      return null;
    },
    semana: "2026-11-30",
    lotes,
    destinos: ["duenio@x.com"],
    mandarCorreo: async (c: { asunto: string }) => {
      correos.push(c.asunto);
      return { id: "re" };
    },
  };
  return { ctx, opcionesTrabajo, llamadas, pedidos, correos, escalados };
}

describe("Contenido", () => {
  test("el lunes de la semana", () => {
    assert.equal(lunesDe("2026-12-03"), "2026-11-30");
    assert.equal(lunesDe("2026-11-30"), "2026-11-30");
    assert.equal(lunesDe("2026-12-06"), "2026-11-30");
  });

  test("los temas rotan por semana y cada uno dice qué hace EOS", () => {
    assert.notEqual(temaDeLaSemana("2026-11-30").id, temaDeLaSemana("2026-12-07").id);
    for (const t of TEMAS) {
      assert.ok(t.loQueHaceEos.length > 30, t.id);
      assert.doesNotMatch(`${t.idea} ${t.loQueHaceEos}`, /ilimitad|sin tope|sin l(í|i)mite|\d+\s?%/i, t.id);
    }
    assert.match(SISTEMA_CONTENIDO, /no publicás nada/);
  });

  test("sin lote, crea uno con los tres formatos del tema de la semana", async () => {
    const d = doble(null);
    const r = await trabajoDeContenido(d.ctx, d.opcionesTrabajo);
    assert.equal(r.accion, "lote_creado");
    assert.deepEqual(d.pedidos.map((p) => p.custom_id), ["post", "guion", "articulo"]);
    assert.ok(d.pedidos.every((p) => p.modelo === "claude-opus-5-5"));
    assert.equal(d.correos.length, 0);
  });

  test("con el lote andando, espera; terminado, guarda, marca lo dudoso y avisa al dueño", async () => {
    const lote = { semana: "2026-11-30", tema: "cobrar", batch_id: "msgbatch_1", estado: "enviado" };
    const esperando = doble(lote, { terminado: false });
    assert.equal((await trabajoDeContenido(esperando.ctx, esperando.opcionesTrabajo)).accion, "esperando");

    const listo = doble(lote, { terminado: true, textos: { post: "Cobrá lo que te deben.", guion: "Escena 1...", articulo: "Vendé un 30% más." } });
    const r = await trabajoDeContenido(listo.ctx, listo.opcionesTrabajo);
    assert.equal(r.accion, "borradores_listos");
    const guardar = listo.llamadas.find(([fn]) => fn === "contenido_guardar");
    const borradores = guardar?.[1][1] as { formato: string; revisar: boolean }[];
    assert.deepEqual(borradores.map((b) => [b.formato, b.revisar]), [["post", false], ["guion", false], ["articulo", true]]);
    assert.equal(listo.correos.length, 1);
  });

  test("si el lote no trae nada, se marca fallado y se escala", async () => {
    const d = doble({ semana: "2026-11-30", tema: "cobrar", batch_id: "b", estado: "enviado" }, { terminado: true, textos: { post: null } });
    assert.equal((await trabajoDeContenido(d.ctx, d.opcionesTrabajo)).accion, "fallado");
    assert.deepEqual(d.escalados, ["El lote de Contenido de la semana falló"]);
  });

  test("un lote listo no hace nada más", async () => {
    const d = doble({ semana: "2026-11-30", tema: "cobrar", batch_id: "b", estado: "listo" });
    assert.equal((await trabajoDeContenido(d.ctx, d.opcionesTrabajo)).accion, "nada");
  });
});
