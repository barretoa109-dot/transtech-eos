import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

import { variableDeConexion } from "@/lib/agentes/agentes";
import { conexionDe } from "@/lib/agentes/conexion";
import { trabajoDeReportes } from "@/lib/agentes/reportes";
import { correrAgente } from "@/lib/agentes/runtime";
import { VERSIONES } from "@/lib/agentes/versiones.generado";
import { hoyEnParaguay } from "@/lib/fecha";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/*
 * El agente de Reportes. Lo llama pg_cron los lunes a las 08:00 de Asunción
 * (v271) con el CRON_SECRET.
 *
 * Entra a la base con SU rol (`AGENTE_REPORTES_DB_URL`), nunca con la service
 * role. Si esa variable no está cargada todavía, contesta 200 sin hacer nada:
 * el agente no existe hasta que el dueño le da clave y lo aprueba, y mientras
 * tanto el tablero de los viernes sigue saliendo como siempre.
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

  if (!process.env[variableDeConexion("reportes")]?.trim()) {
    return NextResponse.json({ ok: true, estado: "sin_conexion" });
  }

  const clave = process.env.RESEND_API_KEY;
  const destinos = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);

  const llamar = conexionDe("reportes");
  const ahora = new Date();
  const lunes = hoyEnParaguay(ahora);

  const resultado = await correrAgente(
    { agente: "reportes", llamar, version: VERSIONES.reportes, disparador: "cron", entrada: { lunes } },
    (ctx) =>
      trabajoDeReportes(ctx, {
        llamar,
        ahora,
        lunes,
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
