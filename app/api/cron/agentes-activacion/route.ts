import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

import { trabajoDeActivacion } from "@/lib/agentes/activacion";
import { variableDeConexion } from "@/lib/agentes/agentes";
import { conexionDe } from "@/lib/agentes/conexion";
import { correrAgente } from "@/lib/agentes/runtime";
import { VERSIONES } from "@/lib/agentes/versiones.generado";
import { urlDeBaja } from "@/lib/email/motivacionales";
import { RESPONDER_A } from "@/lib/email/primeros-dias";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/*
 * El agente de Activación. Lo llama pg_cron todos los días a las 11:00 de
 * Asunción (v274) con el CRON_SECRET. Entra a la base con SU rol
 * (`AGENTE_ACTIVACION_DB_URL`); sin esa variable contesta 200 sin hacer nada.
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

function baseUrlApp() {
  return (process.env.EOS_APP_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://www.transtech.com.py").replace(/\/$/, "");
}

export async function GET(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ ok: false }, { status: 401 });

  if (!process.env[variableDeConexion("activacion")]?.trim()) {
    return NextResponse.json({ ok: true, estado: "sin_conexion" });
  }

  const clave = process.env.RESEND_API_KEY;
  const secreto = process.env.CRON_SECRET as string;
  const appUrl = baseUrlApp();
  const llamar = conexionDe("activacion");

  const resultado = await correrAgente(
    { agente: "activacion", llamar, version: VERSIONES.activacion, disparador: "cron" },
    (ctx) =>
      trabajoDeActivacion(ctx, {
        llamar,
        ahora: new Date(),
        version: VERSIONES.activacion,
        appUrl,
        urlBaja: (usuarioId) => urlDeBaja(appUrl, usuarioId, secreto),
        mandarCorreo: async (correo) => {
          if (!clave) throw new Error("Falta RESEND_API_KEY.");
          const { Resend } = await import("resend");
          const { data, error } = await new Resend(clave).emails.send({
            from: process.env.EOS_BRIEFING_FROM || "EOS <no-reply@transtech.com.py>",
            to: correo.para,
            replyTo: RESPONDER_A,
            subject: correo.asunto,
            text: correo.texto,
            html: correo.html,
            headers: {
              "List-Unsubscribe": `<${correo.urlBaja}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          });
          if (error) throw new Error(`Resend: ${error.message}`);
          return { id: data?.id ?? null };
        },
      }),
  );

  return NextResponse.json({ ok: resultado.estado !== "error", ...resultado }, { status: resultado.estado === "error" ? 500 : 200 });
}
