import { FORMATOS, MODELO_CONTENIDO, PROHIBIDO_CONTENIDO, SISTEMA_CONTENIDO, pedidoContenido, type Formato } from "../../agentes/contenido/prompt.ts";
import { temaDeLaSemana, TEMAS } from "../../agentes/contenido/temas.ts";
import type { Uso } from "./costo.ts";
import type { Contexto, Llamar } from "./runtime.ts";

/**
 * El agente de Contenido (paso 8 del plan, v277). Nace y queda APAGADO.
 *
 * Todos los días:
 *   · si la semana no tiene lote, le pide a Claude Opus 5.5 por Batches tres
 *     borradores (post, guion, artículo) sobre el tema de la semana;
 *   · si el lote está andando y terminó, guarda los borradores y se los manda
 *     al dueño por correo (`enviarAlDueno`, una vez por semana).
 * Nada se publica. No lee datos de ninguna persona.
 */

export type PedidoLote = { custom_id: Formato; sistema: string; pedido: string; modelo: string };
export type ResultadoLote = { formato: string; texto: string | null; uso: Uso | null; modelo: string };

/** Lo que el agente necesita de la API de Batches. En las pruebas, un doble. */
export type Lotes = {
  crear: (pedidos: PedidoLote[]) => Promise<string>;
  terminado: (batchId: string) => Promise<boolean>;
  resultados: (batchId: string) => Promise<ResultadoLote[]>;
};

type Lote = { semana: string; tema: string; batch_id: string; estado: "enviado" | "listo" | "fallado" } | null;

/** El lunes de la semana de `hoy` (AAAA-MM-DD). */
export function lunesDe(hoy: string): string {
  const d = new Date(`${hoy}T00:00:00Z`);
  const atras = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - atras * 86_400_000).toISOString().slice(0, 10);
}

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const NOMBRE: Record<string, string> = { post: "Post", guion: "Guion de video", articulo: "Artículo" };

export function redactarLote(semana: string, tema: string, borradores: { formato: string; texto: string; revisar: boolean }[]) {
  const asunto = `EOS · borradores de contenido de la semana del ${semana}`;
  const intro = `Tema: ${tema}. Son borradores: nada se publicó. ${borradores.some((b) => b.revisar) ? "Los marcados con ⚠ dicen algo de la lista prohibida (cifras, \"ilimitado\"...): revisalos con más cuidado." : ""}`.trim();
  const texto = [intro, "", ...borradores.flatMap((b) => [`=== ${NOMBRE[b.formato] ?? b.formato}${b.revisar ? " ⚠" : ""} ===`, b.texto, ""]), "Lo armó el agente de Contenido."].join("\n");
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.55;color:#0f172a;max-width:680px">
<p style="margin:0 0 16px">${escapar(intro)}</p>
${borradores
  .map(
    (b) => `<h3 style="margin:22px 0 8px;font-size:15px">${escapar(NOMBRE[b.formato] ?? b.formato)}${b.revisar ? ' <span style="color:#b45309">⚠ revisar</span>' : ""}</h3>
<div style="white-space:pre-wrap;padding:14px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0">${escapar(b.texto)}</div>`,
  )
  .join("\n")}
<p style="margin:18px 0 0;font-size:12px;color:#64748b">Lo armó el agente de Contenido.</p>
</div>`;
  return { asunto, texto, html };
}

export async function trabajoDeContenido(
  ctx: Pick<Contexto, "enviarAlDueno" | "escalar" | "anotarUso" | "puedeGastar">,
  opciones: {
    llamar: Llamar;
    /** El lunes de esta semana en Paraguay, AAAA-MM-DD. */
    semana: string;
    lotes: Lotes | null;
    destinos: string[];
    mandarCorreo: (correo: { para: string[]; asunto: string; texto: string; html: string }) => Promise<{ id?: string | null }>;
  },
) {
  if (!opciones.lotes) return { accion: "sin_modelo" };
  const lote = (await opciones.llamar("contenido_lote", [opciones.semana])) as Lote;

  if (!lote) {
    if (!(await ctx.puedeGastar())) {
      await ctx.escalar({ motivo: "Contenido llegó a su tope de gasto del mes", prioridad: "normal" });
      return { accion: "sin_presupuesto" };
    }
    const tema = temaDeLaSemana(opciones.semana);
    const batchId = await opciones.lotes.crear(
      FORMATOS.map((f) => ({ custom_id: f, sistema: SISTEMA_CONTENIDO, pedido: pedidoContenido(tema, f), modelo: MODELO_CONTENIDO })),
    );
    const nuevo = await opciones.llamar("contenido_registrar_lote", [opciones.semana, tema.id, batchId]);
    return { accion: nuevo ? "lote_creado" : "lote_ya_existia", tema: tema.id };
  }

  if (lote.estado !== "enviado") return { accion: "nada", estado: lote.estado };
  if (!(await opciones.lotes.terminado(lote.batch_id))) return { accion: "esperando" };

  const resultados = await opciones.lotes.resultados(lote.batch_id);
  for (const r of resultados) if (r.uso) ctx.anotarUso(r.modelo, r.uso, { lote: true });

  const borradores = resultados
    .filter((r): r is ResultadoLote & { texto: string } => (FORMATOS as readonly string[]).includes(r.formato) && !!r.texto?.trim())
    .map((r) => ({ formato: r.formato, texto: r.texto.trim().slice(0, 20000), revisar: PROHIBIDO_CONTENIDO.test(r.texto) }));

  if (borradores.length === 0) {
    await opciones.llamar("contenido_fallo", [opciones.semana, "ningún borrador salió bien del lote"]);
    await ctx.escalar({ motivo: "El lote de Contenido de la semana falló", prioridad: "normal", contexto: { semana: opciones.semana } });
    return { accion: "fallado" };
  }

  await opciones.llamar("contenido_guardar", [opciones.semana, borradores]);
  if (opciones.destinos.length === 0) throw new Error("Falta ADMIN_EMAILS: no hay a quién mandarle los borradores.");

  const tema = TEMAS.find((t) => t.id === lote.tema)?.titulo ?? lote.tema;
  const correo = redactarLote(opciones.semana, tema, borradores);
  const envio = await ctx.enviarAlDueno({
    canal: "email",
    plantilla: `contenido/semana@${opciones.semana}`,
    mandar: async () => {
      const r = await opciones.mandarCorreo({ para: opciones.destinos, ...correo });
      return { ok: true, proveedorId: r.id ?? null };
    },
  });
  return { accion: "borradores_listos", borradores: borradores.length, a_revisar: borradores.filter((b) => b.revisar).length, envio };
}

/** Los lotes con la API de Batches de Anthropic. */
export async function lotesAnthropic(apiKey: string): Promise<Lotes> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const cliente = new Anthropic({ apiKey, maxRetries: 2, timeout: 30_000 });
  return {
    async crear(pedidos) {
      const lote = await cliente.messages.batches.create({
        requests: pedidos.map((p) => ({
          custom_id: p.custom_id,
          params: {
            model: p.modelo,
            max_tokens: 8000,
            output_config: { effort: "medium" },
            system: p.sistema,
            messages: [{ role: "user", content: p.pedido }],
          },
        })),
      });
      return lote.id;
    },
    async terminado(batchId) {
      return (await cliente.messages.batches.retrieve(batchId)).processing_status === "ended";
    },
    async resultados(batchId) {
      const salida: ResultadoLote[] = [];
      for await (const r of await cliente.messages.batches.results(batchId)) {
        if (r.result.type === "succeeded") {
          const m = r.result.message;
          salida.push({
            formato: r.custom_id,
            texto: m.stop_reason === "refusal" ? null : m.content.map((b) => (b.type === "text" ? b.text : "")).join(""),
            modelo: m.model,
            uso: {
              input_tokens: m.usage.input_tokens,
              output_tokens: m.usage.output_tokens,
              cache_read_input_tokens: m.usage.cache_read_input_tokens,
              cache_creation_input_tokens: m.usage.cache_creation_input_tokens,
            },
          });
        } else {
          salida.push({ formato: r.custom_id, texto: null, uso: null, modelo: MODELO_CONTENIDO });
        }
      }
      return salida;
    },
  };
}
