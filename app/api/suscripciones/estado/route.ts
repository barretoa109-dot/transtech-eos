import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/*
 * Lo que la pantalla de suscripción necesita saber, de la base (la fuente de
 * verdad), no del teléfono:
 *
 *   · `tienda`: la suscripción de tienda más reciente, si hay (lo que escribió
 *     el webhook). Después de comprar, la pantalla consulta esto hasta que
 *     aparece: el acceso lo da el webhook, no la respuesta de la compra.
 *   · `pagoFueraDeLaTienda`: si ya tiene un plan pago por la web vigente. En
 *     ese caso la app NO le ofrece comprar: ya tiene acceso y pagaría dos veces.
 */

const ESTADOS_CON_ACCESO = new Set(["trialing", "active", "past_due", "canceled"]);

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Sesión no válida." }, { status: 401 });

  const sinCache = { headers: { "cache-control": "no-store" } };

  // Con el cliente del usuario: la RLS de la v268 le deja ver solo la suya.
  const { data: tienda, error: errorTienda } = await supabase
    .from("subscriptions")
    .select("plan, interval, status, source, current_period_ends_at, cancel_at_period_end, updated_at")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (errorTienda) {
    console.error("[suscripciones] estado: no se pudo leer subscriptions", errorTienda);
    return NextResponse.json({ error: "No disponible." }, { status: 503, ...sinCache });
  }

  // Cliente de servicio filtrado a mano por el usuario de la sesión (ver sin-tipos.ts).
  const { data: pagos, error: errorPagos } = await adminSinTipos()
    .from("eos_usuario_modulos")
    .select("modulo_codigo, vencimiento, referencia_pago")
    .eq("usuario_id", user.id)
    .eq("estado", "activo")
    .eq("origen", "pago")
    .gt("vencimiento", new Date().toISOString());

  if (errorPagos) {
    console.error("[suscripciones] estado: no se pudieron leer los módulos", errorPagos);
    return NextResponse.json({ error: "No disponible." }, { status: 503, ...sinCache });
  }

  const pagoFueraDeLaTienda = ((pagos ?? []) as { referencia_pago: string | null }[]).some(
    (m) => !String(m.referencia_pago ?? "").startsWith("app_store:") && !String(m.referencia_pago ?? "").startsWith("play_store:"),
  );

  const vigente =
    tienda &&
    ESTADOS_CON_ACCESO.has(tienda.status) &&
    tienda.current_period_ends_at &&
    Date.parse(tienda.current_period_ends_at) > Date.now();

  return NextResponse.json(
    {
      tienda: tienda ?? null,
      tiendaVigente: Boolean(vigente),
      pagoFueraDeLaTienda,
    },
    sinCache,
  );
}
