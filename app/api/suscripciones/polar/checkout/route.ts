import { NextResponse } from "next/server";

import { esAppNativa } from "@/lib/app-nativa/plataforma";
import { esCodigoPlan } from "@/lib/modulos/planes";
import { createClient } from "@/lib/supabase/server";
import { productoPolarDelPlan, suscripcionVigenteDe } from "@/lib/suscripciones/conexiones-polar";
import { configPolar, crearCheckoutPolar, ErrorPolar } from "@/lib/suscripciones/polar-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
 * El checkout de Polar para la web.
 *
 *   GET   ¿se puede pagar con Polar este plan? (la pantalla de pago lo pregunta
 *         antes de mostrar el botón: sin token o sin producto anotado, no se ofrece)
 *   POST  { plan, periodicidad } → { url } del checkout de Polar
 *
 * El precio NO viaja desde el navegador: el producto sale de
 * `eos_productos_tienda` y el precio es el que tiene cargado en Polar. La
 * clave de Polar nunca sale del servidor.
 *
 * Dentro de la app nativa no se abre (App Review 3.1.1 y 3.1.3): ahí se compra
 * con la App Store.
 */

const sinCache = { "cache-control": "no-store" };

function periodicidadDe(valor: unknown): "mensual" | "anual" {
  return valor === "anual" ? "anual" : "mensual";
}

function origenDe(request: Request): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const plan = url.searchParams.get("plan") ?? "";
  const periodicidad = periodicidadDe(url.searchParams.get("periodicidad"));
  const config = configPolar();

  if (!config || !esCodigoPlan(plan) || esAppNativa(request.headers.get("user-agent"))) {
    return NextResponse.json({ habilitado: false }, { headers: sinCache });
  }

  try {
    const producto = await productoPolarDelPlan(plan, periodicidad, config.entorno);
    return NextResponse.json({ habilitado: Boolean(producto) }, { headers: sinCache });
  } catch (error) {
    console.error("[suscripciones] polar checkout: no se pudo leer el producto", error);
    return NextResponse.json({ habilitado: false }, { headers: sinCache });
  }
}

export async function POST(request: Request) {
  if (esAppNativa(request.headers.get("user-agent"))) {
    return NextResponse.json({ error: "Desde la app se contrata con la App Store." }, { status: 403 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: errorUsuario,
  } = await supabase.auth.getUser();
  if (errorUsuario || !user) return NextResponse.json({ error: "Iniciá sesión para continuar." }, { status: 401 });
  if (!user.email) return NextResponse.json({ error: "Tu cuenta no tiene correo." }, { status: 400 });

  const cuerpo = (await request.json().catch(() => null)) as { plan?: unknown; periodicidad?: unknown } | null;
  const plan = typeof cuerpo?.plan === "string" ? cuerpo.plan.trim().toLowerCase() : "";
  const periodicidad = periodicidadDe(cuerpo?.periodicidad);
  if (!esCodigoPlan(plan)) return NextResponse.json({ error: "El plan no es válido." }, { status: 400 });

  const config = configPolar();
  if (!config) return NextResponse.json({ error: "El pago con tarjeta no está disponible." }, { status: 503 });

  try {
    const vigente = await suscripcionVigenteDe(user.id);
    if (vigente) {
      return NextResponse.json(
        {
          error:
            vigente.source === "polar"
              ? "Ya tenés una suscripción. Para cambiarla, entrá a Administrar suscripción."
              : "Ya tenés una suscripción con la App Store. Para cambiarla, hacelo desde tu iPhone.",
          source: vigente.source,
        },
        { status: 409 },
      );
    }

    const producto = await productoPolarDelPlan(plan, periodicidad, config.entorno);
    if (!producto) {
      console.error("[suscripciones] polar checkout: plan sin producto anotado", JSON.stringify({ plan, periodicidad, entorno: config.entorno }));
      return NextResponse.json({ error: "El pago con tarjeta no está disponible para este plan." }, { status: 503 });
    }

    const origen = origenDe(request);
    const checkout = await crearCheckoutPolar(config, {
      productId: producto,
      userId: user.id,
      email: user.email,
      plan,
      periodicidad,
      successUrl: `${origen}/pago/listo?checkout_id={CHECKOUT_ID}`,
      returnUrl: `${origen}/planes`,
    });

    console.log("[suscripciones] polar checkout creado", JSON.stringify({ usuario: user.id, plan, periodicidad, checkout: checkout.id }));
    return NextResponse.json({ url: checkout.url }, { headers: sinCache });
  } catch (error) {
    console.error(
      "[suscripciones] polar checkout falló",
      error instanceof ErrorPolar ? JSON.stringify({ status: error.status, ruta: error.ruta, cuerpo: error.cuerpo }) : error,
    );
    return NextResponse.json({ error: "No pudimos abrir el pago. Probá de nuevo en un momento." }, { status: 502 });
  }
}
