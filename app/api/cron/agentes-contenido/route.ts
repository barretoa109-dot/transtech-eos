import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

import { variableDeConexion } from "@/lib/agentes/agentes";
import { conexionDe } from "@/lib/agentes/conexion";
import { lotesAnthropic, lunesDe, trabajoDeContenido } from "@/lib/agentes/contenido";
import { correrAgente } from "@/lib/agentes/runtime";
import { VERSIONES } from "@/lib/agentes/versiones.generado";
import { hoyEnParaguay } from "@/lib/fecha";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/*
 * El agente de Contenido. Lo llama pg_cron todos los días a las 09:00 de
 * Asunción (v277). Entra con SU rol (`AGENTE_CONTENIDO_DB_URL`); sin esa
 * variable contesta 200 sin hacer nada. Sin `ANTHROPIC_API_KEY` no hace nada.
 */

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

  if (!process.env[variableDeConexion("contenido")]?.trim()) {
    return NextResponse.json({ ok: true, estado: "sin_conexion" });
  }

  const clave = process.env.RESEND_API_KEY;
  const claveClaude = process.env.ANTHROPIC_API_KEY?.trim();
  const destinos = (process.env.ADMIN_EMAILS || "").split(",").map((c) => c.trim()).filter(Boolean);
  const llamar = conexionDe("contenido");
  const semana = lunesDe(hoyEnParaguay(new Date()));
  const lotes = claveClaude ? await lotesAnthropic(claveClaude) : null;

  const resultado = await correrAgente(
    { agente: "contenido", llamar, version: VERSIONES.contenido, disparador: "cron", entrada: { semana } },
    (ctx) =>
      trabajoDeContenido(ctx, {
        llamar,
        semana,
        lotes,
        destinos,
        mandarCorreo: async (correo) => {
          if (!clave) throw new Error("Falta RESEND_API_KEY.");
          const { Resend } = await import("resend");
          const { data, error } = await new Resend(clave).emails.send({
            from: process.env.EOS_BRIEFING_FROM || "EOS <no-reply@transtech.com.py>",
            to: correo.para,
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
