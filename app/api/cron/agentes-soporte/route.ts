import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

import { variableDeConexion } from "@/lib/agentes/agentes";
import { modeloClaude } from "@/lib/agentes/claude";
import { conexionDe } from "@/lib/agentes/conexion";
import { correrAgente } from "@/lib/agentes/runtime";
import { trabajoDeSoporte } from "@/lib/agentes/soporte";
import { VERSIONES } from "@/lib/agentes/versiones.generado";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/*
 * El agente de Soporte. Lo llama pg_cron cada 10 minutos (v275) con el
 * CRON_SECRET. Entra a la base con SU rol (`AGENTE_SOPORTE_DB_URL`); sin esa
 * variable contesta 200 sin hacer nada. Sin `ANTHROPIC_API_KEY` no contesta
 * nada en automático, pero igual escala lo que el filtro manda a una persona.
 */

const SOPORTE = "soporte@transtech.com.py";

function autorizado(request: Request) {
  const esperado = process.env.CRON_SECRET;
  if (!esperado) return false;
  const header = request.headers.get("authorization") || "";
  const recibido = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ ok: false }, { status: 401 });

  if (!process.env[variableDeConexion("soporte")]?.trim()) {
    return NextResponse.json({ ok: true, estado: "sin_conexion" });
  }

  const clave = process.env.RESEND_API_KEY;
  const claveClaude = process.env.ANTHROPIC_API_KEY?.trim();
  const llamar = conexionDe("soporte");

  const resultado = await correrAgente(
    { agente: "soporte", llamar, version: VERSIONES.soporte, disparador: "cron" },
    (ctx) =>
      trabajoDeSoporte(ctx, {
        llamar,
        ahora: new Date(),
        version: VERSIONES.soporte,
        modelo: claveClaude ? modeloClaude(claveClaude) : null,
        mandarCorreo: async (correo) => {
          if (!clave) throw new Error("Falta RESEND_API_KEY.");
          const { Resend } = await import("resend");
          const { data, error } = await new Resend(clave).emails.send({
            from: process.env.SOPORTE_FROM_EMAIL || "EOS <no-reply@transtech.com.py>",
            to: correo.para,
            // Copia a soporte@: una persona ve cada respuesta automática.
            bcc: [SOPORTE],
            replyTo: SOPORTE,
            subject: correo.asunto,
            text: correo.texto,
            html: correo.html,
          });
          if (error) throw new Error(`Resend: ${error.message}`);
          return { id: data?.id ?? null };
        },
      }),
  );

  return NextResponse.json({ ok: resultado.estado !== "error", ...resultado }, { status: resultado.estado === "error" ? 500 : 200 });
}
