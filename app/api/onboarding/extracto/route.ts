import { after, NextResponse } from "next/server";

import { MAX_BASE64_TOTAL } from "@/lib/eos/adjuntos";
import { sumarCostoIA } from "@/lib/eos/costo-ia";
import { hoyEnParaguay } from "@/lib/fecha";
import { leerExtracto, tipoLegible } from "@/lib/finanzas/leerExtracto";
import { secretoDelEntorno } from "@/lib/seguridad/limite";
import { dentroDeRafaga } from "@/lib/seguridad/rafaga";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * La primera acción del onboarding: leer el saldo de un extracto o una foto.
 *
 * No guarda nada: ni el archivo ni el saldo. Devuelve lo que leyó para que la
 * persona lo confirme, y recién al elegir Personal o Negocio se guarda (ver
 * `../asignar`).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return responder({ error: "Sesión no válida." }, 401);

  const cuerpo = (await request.json().catch(() => null)) as { tipo?: unknown; base64?: unknown } | null;
  const mime = typeof cuerpo?.tipo === "string" ? cuerpo.tipo.toLowerCase() : "";
  const base64 = typeof cuerpo?.base64 === "string" ? cuerpo.base64 : "";

  if (!tipoLegible(mime)) return responder({ error: "Subí una foto (JPG o PNG) o un PDF." }, 415);
  if (!base64) return responder({ error: "No recibí el archivo." }, 400);
  if (base64.length > MAX_BASE64_TOTAL) {
    return responder({ error: "El archivo es muy pesado. Probá con una foto o captura del saldo." }, 413);
  }

  const rafaga = await dentroDeRafaga(adminSinTipos(), user.id, secretoDelEntorno());
  if (!rafaga.permitido) {
    return responder({ error: "Llegaron muchos archivos seguidos. Esperá un minuto y seguimos." }, 429);
  }

  let costoUsd = 0;
  const lectura = await leerExtracto(
    { mime, base64 },
    { hoy: hoyEnParaguay(), alCosto: (usd) => (costoUsd += usd) },
  );
  if (costoUsd > 0) after(() => sumarCostoIA(user.id, costoUsd, { avisar: true }));

  return responder(lectura);
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
