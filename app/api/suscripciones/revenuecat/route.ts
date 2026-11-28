import { NextResponse } from "next/server";

import { depsWebhook } from "@/lib/suscripciones/conexiones";
import { procesarWebhook } from "@/lib/suscripciones/procesar";
import { webhookAutorizado, type WebhookRevenueCat } from "@/lib/suscripciones/revenuecat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/*
 * El webhook de RevenueCat (compras dentro de la app de iPhone, y de Google
 * Play cuando se sume).
 *
 * URL para cargar en RevenueCat → Integrations → Webhooks:
 *   https://www.transtech.com.py/api/suscripciones/revenuecat
 * con el header de autorización = REVENUECAT_WEBHOOK_AUTH.
 *
 * El acceso NO lo da este archivo: guarda el evento, pide el estado actual a
 * RevenueCat y lo aplica en la base (`eos_aplicar_suscripcion_tienda_v269`).
 * El recorrido y qué se contesta en cada caso están en `lib/suscripciones/procesar.ts`.
 */

export async function POST(request: Request) {
  if (!process.env.REVENUECAT_WEBHOOK_AUTH) {
    console.error("[suscripciones] webhook de RevenueCat sin REVENUECAT_WEBHOOK_AUTH: se rechaza todo");
    return NextResponse.json({ error: "Webhook no configurado." }, { status: 503 });
  }

  if (!webhookAutorizado(request.headers.get("authorization"), process.env.REVENUECAT_WEBHOOK_AUTH)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  let cuerpo: WebhookRevenueCat;
  try {
    cuerpo = (await request.json()) as WebhookRevenueCat;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const r = await procesarWebhook(cuerpo, depsWebhook());
  return NextResponse.json(
    { ok: !r.reintentar, resultado: r.resultado, detalle: r.detalle ?? null },
    { status: r.reintentar ? 500 : 200 },
  );
}
