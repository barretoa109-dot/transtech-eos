import { randomUUID } from "node:crypto";

import { after, NextResponse } from "next/server";

import { MAX_BASE64_TOTAL } from "@/lib/eos/adjuntos";
import { sumarCostoIA } from "@/lib/eos/costo-ia";
import { hoyEnParaguay } from "@/lib/fecha";
import { proponer } from "@/lib/finanzas/captura";
import { leerAnotados } from "@/lib/finanzas/guardarCaptura";
import { leerCaptura, tipoDeCaptura, tipoReal } from "@/lib/finanzas/leerCaptura";
import { leerReglasAmbito } from "@/lib/finanzas/reglasAmbito";
import { secretoDelEntorno } from "@/lib/seguridad/limite";
import { dentroDeRafaga } from "@/lib/seguridad/rafaga";
import { adminSinTipos, type ClienteSinTipos } from "@/lib/supabase/sin-tipos";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Leer un extracto (PDF, CSV o foto), un ticket, una factura o un comprobante
 * SIPAP y proponer sus movimientos. `{ tipo, base64 }`.
 *
 * No guarda nada: ni el archivo ni lo leído. Devuelve la propuesta con los
 * repetidos marcados; se guarda recién en `./confirmar`.
 */
export async function POST(request: Request) {
  const supabase = (await createClient()) as ClienteSinTipos;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return responder({ error: "Sesión no válida." }, 401);

  const cuerpo = (await request.json().catch(() => null)) as { tipo?: unknown; base64?: unknown } | null;
  const base64 = typeof cuerpo?.base64 === "string" ? cuerpo.base64 : "";
  const mime = tipoReal(typeof cuerpo?.tipo === "string" ? cuerpo.tipo.toLowerCase().split(";")[0].trim() : "", base64);

  if (!tipoDeCaptura(mime)) return responder({ error: "Subí una foto (JPG o PNG), un PDF o un CSV." }, 415);
  if (!base64) return responder({ error: "No recibí el archivo." }, 400);
  if (base64.length > MAX_BASE64_TOTAL) return responder({ error: "El archivo es muy pesado. Probá por partes." }, 413);

  const rafaga = await dentroDeRafaga(adminSinTipos(), user.id, secretoDelEntorno());
  if (!rafaga.permitido) {
    return responder({ error: "Llegaron muchos archivos seguidos. Esperá un minuto y seguimos." }, 429);
  }

  const hoy = hoyEnParaguay();
  let costoUsd = 0;
  const lectura = await leerCaptura({ mime, base64 }, { hoy, alCosto: (usd) => (costoUsd += usd) });
  if (costoUsd > 0) after(() => sumarCostoIA(user.id, costoUsd, { avisar: true }));

  if (lectura.estado === "sin_lectura") {
    return responder({ error: "No pudimos leer el archivo. Probá de nuevo o con una foto más nítida." }, 502);
  }
  if (lectura.estado === "no_sirve") {
    return responder({ error: "Eso no parece un extracto, un ticket, una factura ni un comprobante." }, 422);
  }

  try {
    const { captura } = lectura;
    const [anotados, reglas] = await Promise.all([
      leerAnotados(supabase, user.id, captura.movimientos),
      leerReglasAmbito(supabase, user.id),
    ]);
    const movimientos = proponer(captura, anotados, reglas ?? []);
    return responder({ captura: randomUUID(), clase: captura.clase, incompleta: captura.incompleta, movimientos });
  } catch (error) {
    console.error("Captura: no se pudieron buscar repetidos:", error);
    return responder({ error: "No pudimos comparar con lo que ya tenés anotado. Probá de nuevo." }, 503);
  }
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
