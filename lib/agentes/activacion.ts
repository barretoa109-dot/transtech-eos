import { MOTIVO_SIN_REGISTRO, PIE_ACTIVACION, textoPrimerRegistro } from "../../agentes/activacion/plantillas.ts";
import { envolverEmailDeMarca, escaparHtml } from "../email/marca.ts";
import type { Contexto, EstadoEnvio, Llamar } from "./runtime.ts";

/**
 * El agente de Activación (paso 5 del plan, v274).
 *
 * Una vez por día lee `agentes.activacion_pendientes()` con su rol:
 *   · a quien hizo su primer registro en los últimos 3 días, un correo que lo
 *     confirma y le da un paso siguiente útil (por `ctx.enviar`, bajo el tope);
 *   · a quien lleva 72 horas sin registrar nada, lo escala al dueño, para que
 *     lo contacte una persona. A esa cuenta no se le manda nada desde acá.
 *
 * Los correos de la primera semana (días 1, 3 y 7) siguen en
 * `lib/email/primeros-dias.ts`; este agente no los repite. No usa modelo.
 */

export type PrimerRegistro = { usuario_id: string; nombre: string | null; email: string; accion: string; whatsapp: boolean };
export type SinRegistro = { usuario_id: string; horas: number; whatsapp: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function lista(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((f) => f && typeof f === "object") as Record<string, unknown>[]) : [];
}

/** Lo que devuelve la base, validado: una fila rara se descarta, no se manda. */
export function leerActivacion(data: unknown): { primeros: PrimerRegistro[]; sinRegistro: SinRegistro[] } {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const primeros = lista(d.primeros).filter(
    (p) =>
      typeof p.usuario_id === "string" &&
      UUID.test(p.usuario_id) &&
      typeof p.email === "string" &&
      p.email.includes("@") &&
      typeof p.accion === "string" &&
      /^[A-Z_]+$/.test(p.accion) &&
      (p.nombre === null || typeof p.nombre === "string") &&
      typeof p.whatsapp === "boolean",
  ) as unknown as PrimerRegistro[];
  const sinRegistro = lista(d.sin_registro).filter(
    (p) => typeof p.usuario_id === "string" && UUID.test(p.usuario_id) && typeof p.horas === "number",
  ) as unknown as SinRegistro[];
  return { primeros, sinRegistro };
}

function nombreSeguro(nombre: string | null): string | null {
  const limpio = (nombre ?? "").replace(/[^\p{L}\p{M}'\- ]/gu, "").trim().slice(0, 40);
  return limpio || null;
}

export function redactarPrimerRegistro(p: PrimerRegistro, urls: { app: string; baja: string }) {
  const t = textoPrimerRegistro({ nombre: nombreSeguro(p.nombre), accion: p.accion, whatsapp: p.whatsapp });
  const html = envolverEmailDeMarca({
    titulo: t.titulo,
    parrafos: t.parrafos.map(escaparHtml),
    ctaTexto: t.cta,
    ctaUrl: urls.app,
    pieHtml: `<p style="margin:24px 0 0;color:#94a3b8;line-height:1.6;font-size:12px;">${escaparHtml(PIE_ACTIVACION)} <a href="${urls.baja}" style="color:#94a3b8;">Darte de baja</a>.</p>`,
  });
  const texto = [...t.parrafos.flatMap((x) => [x, ""]), `${t.cta}: ${urls.app}`, "", PIE_ACTIVACION, `Darte de baja: ${urls.baja}`].join("\n");
  return { asunto: t.asunto, html, texto };
}

export type CorreoActivacion = { para: string; asunto: string; html: string; texto: string; urlBaja: string };

export async function trabajoDeActivacion(
  ctx: Pick<Contexto, "enviar" | "escalar">,
  opciones: {
    llamar: Llamar;
    ahora: Date;
    version: string;
    appUrl: string;
    urlBaja: (usuarioId: string) => string;
    mandarCorreo: (correo: CorreoActivacion) => Promise<{ id?: string | null }>;
  },
) {
  const { primeros, sinRegistro } = leerActivacion(await opciones.llamar("activacion_pendientes", [opciones.ahora.toISOString()]));

  const cuenta: Record<EstadoEnvio, number> = { enviado: 0, no_autorizado: 0, fallado: 0 };
  for (const p of primeros) {
    const urlBaja = opciones.urlBaja(p.usuario_id);
    const correo = redactarPrimerRegistro(p, { app: `${opciones.appUrl}/eos/chat`, baja: urlBaja });
    const estado = await ctx.enviar({
      usuarioId: p.usuario_id,
      canal: "email",
      // La base usa "activacion/primer_registro@" para no mandarlo dos veces.
      plantilla: `activacion/primer_registro@${opciones.version}`,
      mandar: async () => {
        const r = await opciones.mandarCorreo({ para: p.email, urlBaja, ...correo });
        return { ok: true, proveedorId: r.id ?? null };
      },
    });
    cuenta[estado] += 1;
  }

  for (const s of sinRegistro) {
    await ctx.escalar({
      usuarioId: s.usuario_id,
      motivo: MOTIVO_SIN_REGISTRO,
      prioridad: "normal",
      contexto: { horas_desde_el_alta: s.horas, whatsapp_conectado: s.whatsapp },
    });
  }

  return { primeros: primeros.length, ...cuenta, escalados_sin_registro: sinRegistro.length };
}
