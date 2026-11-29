import { PASOS_COBRANZA, PIE_COBRANZA, textoCobranza, type PasoCobranza } from "../../agentes/cobranza/plantillas.ts";
import type { Contexto, EstadoEnvio, Llamar } from "./runtime.ts";

/**
 * El agente de Cobranza (paso 4 del plan, v273).
 *
 * Una vez por día lee `agentes.cobranza_pendientes()`: a quién le toca qué
 * aviso hoy, con lo mínimo (nombre de pila, correo, paso, fecha). Manda cada
 * uno por correo a través de `ctx.enviar`, que pide permiso a la base (tope
 * semanal, interruptor, versión aprobada). No usa modelo, no cobra, no toca
 * el plan. Después escala al dueño los reembolsos y reversiones recientes.
 *
 * Solo correo: en el iPhone no se manda nada de cobro por push (App Store
 * 3.1.1), y WhatsApp necesita plantillas aprobadas por Meta.
 */

export type Pendiente = {
  usuario_id: string;
  nombre: string | null;
  email: string;
  paso: PasoCobranza;
  /** AAAA-MM-DD en Paraguay. */
  vence: string;
};

export type Reembolso = { usuario_id: string | null; referencia: string | null; estado: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Lo que devuelve la base, validado: una fila rara se descarta, no se manda. */
export function leerPendientes(data: unknown): Pendiente[] {
  if (!Array.isArray(data)) return [];
  return data.filter((f): f is Pendiente => {
    if (!f || typeof f !== "object") return false;
    const p = f as Record<string, unknown>;
    return (
      typeof p.usuario_id === "string" &&
      UUID.test(p.usuario_id) &&
      typeof p.email === "string" &&
      p.email.includes("@") &&
      typeof p.vence === "string" &&
      FECHA.test(p.vence) &&
      (PASOS_COBRANZA as readonly unknown[]).includes(p.paso) &&
      (p.nombre === null || typeof p.nombre === "string")
    );
  });
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** "2026-12-05" → "5 de diciembre". */
export function fechaLarga(iso: string): string {
  const [, mes, dia] = iso.split("-").map(Number);
  return `${dia} de ${MESES[mes - 1]}`;
}

/** El nombre tal como lo escribió la persona, sin nada que rompa el correo. */
function nombreSeguro(nombre: string | null): string | null {
  const limpio = (nombre ?? "").replace(/[^\p{L}\p{M}'\- ]/gu, "").trim().slice(0, 40);
  return limpio || null;
}

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function redactarCobranza(p: Pick<Pendiente, "nombre" | "paso" | "vence">) {
  const { asunto, parrafos } = textoCobranza(p.paso, { nombre: nombreSeguro(p.nombre), fecha: fechaLarga(p.vence) });
  const texto = [...parrafos, "", "EOS", "", PIE_COBRANZA].join("\n\n").replace(/\n{3,}/g, "\n\n");
  const enlazar = (t: string) =>
    escapar(t).replace(/https:\/\/www\.transtech\.com\.py\/planes/g, (u) => `<a href="${u}" style="color:#0f766e">${u}</a>`);
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#0f172a;max-width:560px">
${parrafos.map((t) => `<p style="margin:0 0 14px">${enlazar(t)}</p>`).join("\n")}
<p style="margin:0 0 14px">EOS</p>
<p style="margin:18px 0 0;font-size:12px;color:#64748b">${escapar(PIE_COBRANZA)}</p>
</div>`;
  return { asunto, texto, html };
}

export type Correo = { para: string; asunto: string; texto: string; html: string };

export async function trabajoDeCobranza(
  ctx: Pick<Contexto, "enviar" | "escalar">,
  opciones: {
    llamar: Llamar;
    ahora: Date;
    version: string;
    mandarCorreo: (correo: Correo) => Promise<{ id?: string | null }>;
  },
) {
  const pendientes = leerPendientes(await opciones.llamar("cobranza_pendientes", [opciones.ahora.toISOString()]));

  const cuenta: Record<EstadoEnvio, number> = { enviado: 0, no_autorizado: 0, fallado: 0 };
  const porPaso: Record<PasoCobranza, number> = { aviso: 0, dia0: 0, dia3: 0, dia7: 0 };

  for (const p of pendientes) {
    const correo = redactarCobranza(p);
    const estado = await ctx.enviar({
      usuarioId: p.usuario_id,
      canal: "email",
      // La base usa "cobranza/<paso>:<vence>@" para no mandar dos veces el mismo paso.
      plantilla: `cobranza/${p.paso}:${p.vence}@${opciones.version}`,
      mandar: async () => {
        const r = await opciones.mandarCorreo({ para: p.email, ...correo });
        return { ok: true, proveedorId: r.id ?? null };
      },
    });
    cuenta[estado] += 1;
    if (estado === "enviado") porPaso[p.paso] += 1;
  }

  const reembolsos = (await opciones.llamar("cobranza_reembolsos", [opciones.ahora.toISOString()])) as Reembolso[] | null;
  let escalados = 0;
  for (const r of Array.isArray(reembolsos) ? reembolsos : []) {
    await ctx.escalar({
      usuarioId: r.usuario_id,
      motivo: r.estado === "reversado" ? "Un pago fue reversado (posible contracargo)" : "Un pago fue reembolsado",
      prioridad: "urgente",
      contexto: { referencia: r.referencia, estado: r.estado },
    });
    escalados += 1;
  }

  return { pendientes: pendientes.length, ...cuenta, por_paso: porPaso, reembolsos_escalados: escalados };
}
