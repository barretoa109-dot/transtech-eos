import Anthropic from "@anthropic-ai/sdk";

import { ESQUEMA_RESPUESTA, MODELO_SOPORTE } from "../../agentes/soporte/prompt.ts";
import type { ModeloSoporte } from "./soporte.ts";

/**
 * La llamada a Claude de Soporte.
 *
 * - Salida estructurada (JSON con el esquema de `agentes/soporte/prompt.ts`):
 *   el código valida cada campo antes de mandar nada.
 * - La base de conocimiento va en el system con caché: cambia solo cuando el
 *   dueño aprueba otra versión.
 * - Si el modelo rechaza la consulta, el servidor la reintenta con otro modelo
 *   (`fallbacks: "default"`); si igual rechaza, se escala.
 * - Esfuerzo bajo: es una consulta corta contra una base chica.
 */
export function modeloClaude(apiKey: string): ModeloSoporte {
  const cliente = new Anthropic({ apiKey, maxRetries: 2, timeout: 40_000 });

  return async ({ sistema, base, consulta }) => {
    const r = await cliente.beta.messages.create({
      model: MODELO_SOPORTE,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: ESQUEMA_RESPUESTA as unknown as Record<string, unknown> },
      },
      system: [
        { type: "text", text: sistema },
        { type: "text", text: `<base>\n${base}\n</base>`, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: `<consulta>\n${consulta}\n</consulta>` }],
    });

    const uso = {
      input_tokens: r.usage.input_tokens,
      output_tokens: r.usage.output_tokens,
      cache_read_input_tokens: r.usage.cache_read_input_tokens,
      cache_creation_input_tokens: r.usage.cache_creation_input_tokens,
    };

    if (r.stop_reason === "refusal") return { salida: null, modelo: r.model, uso, rechazo: true };

    const texto = r.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    let salida: unknown = null;
    try {
      salida = JSON.parse(texto);
    } catch {
      salida = null;
    }
    return { salida, modelo: r.model, uso };
  };
}
