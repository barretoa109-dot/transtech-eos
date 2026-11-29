import {
  HALLAZGOS,
  PIE_RETENCION,
  PROHIBIDO_RETENCION,
  SISTEMA_RETENCION,
  hallazgoFijo,
  textoUsoEnBaja,
} from "../../agentes/retencion/plantillas.ts";
import { envolverEmailDeMarca, escaparHtml } from "../email/marca.ts";
import type { Uso } from "./costo.ts";
import type { Contexto, EstadoEnvio, Llamar } from "./runtime.ts";

/**
 * El agente de Retención (paso 7 del plan, v276). Nace y queda APAGADO.
 *
 * Una vez por semana: a quien usaba EOS y lleva 14 a 21 días sin registrar
 * nada, un correo con lo que EOS ya tiene de su cuenta y una cosa concreta
 * que puede pedirle. La oración del "hallazgo" la escribe Claude Haiku 5.5 a
 * partir de contadores (nunca montos ni contenido); si el modelo no está, falla
 * o escribe algo fuera de las reglas, se usa la oración fija.
 */

export type Quieto = { usuario_id: string; nombre: string | null; email: string; dias_sin_uso: number; conteos: Record<string, number> };

export type EscritorHallazgo = (datos: { conteos: Record<string, number>; opciones: string[] }) => Promise<{ texto: string; modelo: string; uso: Uso } | null>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function leerQuietos(data: unknown): Quieto[] {
  if (!Array.isArray(data)) return [];
  return data.filter((q): q is Quieto => {
    if (!q || typeof q !== "object") return false;
    const x = q as Record<string, unknown>;
    return (
      typeof x.usuario_id === "string" &&
      UUID.test(x.usuario_id) &&
      typeof x.email === "string" &&
      x.email.includes("@") &&
      !!x.conteos &&
      typeof x.conteos === "object" &&
      Object.values(x.conteos as Record<string, unknown>).every((n) => typeof n === "number")
    );
  });
}

/** El hallazgo del modelo, si respeta las reglas; si no, null. */
export function validarHallazgo(texto: string, conteos: Record<string, number>): string | null {
  const t = texto.trim().replace(/\s+/g, " ");
  if (t.length < 20 || t.length > 220) return null;
  if (PROHIBIDO_RETENCION.test(t)) return null;
  const permitidos = new Set(Object.values(conteos).map(String));
  const numeros = t.match(/\d+/g) ?? [];
  if (!numeros.every((n) => permitidos.has(n))) return null;
  return t;
}

function nombreSeguro(nombre: string | null): string | null {
  const limpio = (nombre ?? "").replace(/[^\p{L}\p{M}'\- ]/gu, "").trim().slice(0, 40);
  return limpio || null;
}

export function redactarUsoEnBaja(q: Quieto, hallazgo: string, urls: { app: string; baja: string }) {
  const t = textoUsoEnBaja({ nombre: nombreSeguro(q.nombre), conteos: q.conteos, hallazgo });
  const html = envolverEmailDeMarca({
    titulo: t.asunto,
    parrafos: t.parrafos.map(escaparHtml),
    ctaTexto: "Abrir EOS",
    ctaUrl: urls.app,
    pieHtml: `<p style="margin:24px 0 0;color:#94a3b8;line-height:1.6;font-size:12px;">${escaparHtml(PIE_RETENCION)} <a href="${urls.baja}" style="color:#94a3b8;">Darte de baja</a>.</p>`,
  });
  const texto = [...t.parrafos.flatMap((x) => [x, ""]), `Abrir EOS: ${urls.app}`, "", PIE_RETENCION, `Darte de baja: ${urls.baja}`].join("\n");
  return { asunto: t.asunto, html, texto };
}

export type CorreoRetencion = { para: string; asunto: string; html: string; texto: string; urlBaja: string };

export async function trabajoDeRetencion(
  ctx: Pick<Contexto, "enviar" | "anotarUso" | "puedeGastar">,
  opciones: {
    llamar: Llamar;
    ahora: Date;
    version: string;
    appUrl: string;
    urlBaja: (usuarioId: string) => string;
    escritor: EscritorHallazgo | null;
    mandarCorreo: (correo: CorreoRetencion) => Promise<{ id?: string | null }>;
  },
) {
  const quietos = leerQuietos(await opciones.llamar("retencion_pendientes", [opciones.ahora.toISOString()]));
  const cuenta: Record<EstadoEnvio, number> & { hallazgo_del_modelo: number } = { enviado: 0, no_autorizado: 0, fallado: 0, hallazgo_del_modelo: 0 };

  for (const q of quietos) {
    let hallazgo = hallazgoFijo(q.conteos);
    if (opciones.escritor && (await ctx.puedeGastar())) {
      try {
        const r = await opciones.escritor({ conteos: q.conteos, opciones: Object.values(HALLAZGOS) });
        if (r) {
          ctx.anotarUso(r.modelo, r.uso);
          const valido = validarHallazgo(r.texto, q.conteos);
          if (valido) {
            hallazgo = valido;
            cuenta.hallazgo_del_modelo += 1;
          }
        }
      } catch {
        // Queda la oración fija.
      }
    }

    const urlBaja = opciones.urlBaja(q.usuario_id);
    const correo = redactarUsoEnBaja(q, hallazgo, { app: `${opciones.appUrl}/eos/chat`, baja: urlBaja });
    const estado = await ctx.enviar({
      usuarioId: q.usuario_id,
      canal: "email",
      plantilla: `retencion/uso_en_baja@${opciones.version}`,
      mandar: async () => {
        const r = await opciones.mandarCorreo({ para: q.email, urlBaja, ...correo });
        return { ok: true, proveedorId: r.id ?? null };
      },
    });
    cuenta[estado] += 1;
  }

  return { quietos: quietos.length, ...cuenta };
}

/** El escritor con Claude Haiku 5.5. Solo recibe contadores y la lista de opciones. */
export async function escritorHaiku(apiKey: string): Promise<EscritorHallazgo> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const { MODELO_RETENCION } = await import("../../agentes/retencion/plantillas.ts");
  const cliente = new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000 });
  return async ({ conteos, opciones }) => {
    const r = await cliente.messages.create({
      model: MODELO_RETENCION,
      max_tokens: 1000,
      output_config: { effort: "low" },
      system: SISTEMA_RETENCION,
      messages: [
        {
          role: "user",
          content: `Registros del último mes: ${JSON.stringify(conteos)}\n\nCosas que EOS puede hacer hoy:\n${opciones.map((o) => `- ${o}`).join("\n")}`,
        },
      ],
    });
    if (r.stop_reason === "refusal") return null;
    const texto = r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return {
      texto,
      modelo: r.model,
      uso: {
        input_tokens: r.usage.input_tokens,
        output_tokens: r.usage.output_tokens,
        cache_read_input_tokens: r.usage.cache_read_input_tokens,
        cache_creation_input_tokens: r.usage.cache_creation_input_tokens,
      },
    };
  };
}
