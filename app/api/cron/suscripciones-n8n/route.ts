import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

import { depsEnvioN8n } from "@/lib/suscripciones/conexiones";
import { enviarAvisosPendientes } from "@/lib/suscripciones/n8n";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/*
 * Reintenta los avisos de suscripción que n8n no recibió. Lo llama pg_cron
 * cada cinco minutos (`eos-suscripciones-n8n-v269`) con el CRON_SECRET, igual
 * que el agente de pagos.
 */

function autorizado(request: Request) {
  const esperado = process.env.CRON_SECRET;
  if (!esperado) return { ok: false, sinConfigurar: true };
  const header = request.headers.get("authorization") || "";
  const recibido = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!recibido) return { ok: false, sinConfigurar: false };
  const a = Buffer.from(recibido);
  const b = Buffer.from(esperado);
  if (a.length !== b.length) return { ok: false, sinConfigurar: false };
  return { ok: timingSafeEqual(a, b), sinConfigurar: false };
}

export async function GET(request: Request) {
  const permiso = autorizado(request);
  if (permiso.sinConfigurar) return NextResponse.json({ error: "Cron no configurado." }, { status: 503 });
  if (!permiso.ok) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  const resumen = await enviarAvisosPendientes(depsEnvioN8n(), 50);
  return NextResponse.json({ ok: true, ...resumen });
}
