import { NextResponse } from "next/server";

import { depsWebhookPolar } from "@/lib/suscripciones/conexiones-polar";
import { firmaValida, type WebhookPolar } from "@/lib/suscripciones/polar";
import { configPolar } from "@/lib/suscripciones/polar-api";
import { procesarWebhookPolar } from "@/lib/suscripciones/procesar-polar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/*
 * El webhook de Polar (suscripciones de la web).
 *
 * URL para cargar en Polar → Settings → Webhooks:
 *   https://www.transtech.com.py/api/suscripciones/polar
 * formato "Raw", con los eventos subscription.* y order.*. El secreto que
 * muestra Polar va en POLAR_WEBHOOK_SECRET.
 *
 * El acceso NO lo da este archivo: verifica la firma, guarda el evento, pide
 * la suscripción como está ahora y la aplica en la base
 * (`eos_aplicar_suscripcion_tienda_v269`). El recorrido y qué se contesta en
 * cada caso están en `lib/suscripciones/procesar-polar.ts`.
 *
 * Polar cuenta como entregado cualquier 2xx en menos de 10 segundos y no
 * sigue redirecciones: la URL tiene que ser la final (con www).
 */

export async function POST(request: Request) {
  const secreto = process.env.POLAR_WEBHOOK_SECRET;
  const config = configPolar();
  if (!secreto || !config) {
    console.error("[suscripciones] webhook de Polar sin POLAR_WEBHOOK_SECRET o sin POLAR_ACCESS_TOKEN: se rechaza todo");
    return NextResponse.json({ error: "Webhook no configurado." }, { status: 503 });
  }

  // La firma es sobre el cuerpo tal cual llegó: se lee como texto, no como JSON.
  const cuerpo = await request.text();
  const webhookId = request.headers.get("webhook-id");
  const verificacion = firmaValida(
    {
      id: webhookId,
      timestamp: request.headers.get("webhook-timestamp"),
      firma: request.headers.get("webhook-signature"),
    },
    cuerpo,
    secreto,
    Date.now(),
  );
  if (!verificacion.ok) {
    console.warn("[suscripciones] webhook de Polar con firma inválida", JSON.stringify({ motivo: verificacion.motivo }));
    return NextResponse.json({ error: "Firma inválida." }, { status: 403 });
  }

  let evento: WebhookPolar;
  try {
    evento = JSON.parse(cuerpo) as WebhookPolar;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const r = await procesarWebhookPolar(webhookId!, evento, depsWebhookPolar(config));
  return NextResponse.json(
    { ok: !r.reintentar, resultado: r.resultado, detalle: r.detalle ?? null },
    { status: r.reintentar ? 500 : r.resultado === "ignorado" ? 202 : 200 },
  );
}
