import { NextResponse } from "next/server";

import { registrarAuditoria } from "@/lib/auditoria/registrar";
import { aprenderAmbito } from "@/lib/finanzas/reglasAmbito";
import { exigirEscritura, exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { createAdminClient } from "@/lib/supabase-admin";
import type { ClienteSinTipos } from "@/lib/supabase/sin-tipos";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Pasar un movimiento de Personal al Negocio, o al revés: `{ ambito }`.
 *
 * Es la corrección de la que EOS aprende: la próxima vez que aparezca ese
 * comercio, ya sabe de qué lado va.
 */
export async function PATCH(request: Request, contexto: { params: Promise<{ id: string }> }) {
  const { id } = await contexto.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return responder({ error: "Movimiento no encontrado." }, 404);

  const cuerpo = (await request.json().catch(() => null)) as { ambito?: unknown } | null;
  const destino = cuerpo?.ambito;
  if (destino !== "personal" && destino !== "negocio") return responder({ error: "Elegí Personal o Negocio." }, 400);

  const supabase = (await createClient()) as ClienteSinTipos;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return responder({ error: "Sesión no válida." }, 401);

  // Al negocio solo se carga con el ERP (v263). Para sacar algo del negocio alcanza con poder escribir.
  const puerta = destino === "negocio" ? await exigirModuloParaEscribir("erp") : await exigirEscritura(user.id);
  if (puerta.respuesta) return puerta.respuesta;

  // Se filtra por el ámbito de origen: si ya está en el destino, no hay nada que mover.
  const origen = destino === "negocio" ? "personal" : "negocio";
  const { data: actual, error: lecturaError } = await supabase
    .from("eos_movimientos_financieros")
    .select("id,descripcion,origen,fijo_id")
    .eq("id", id)
    .eq("usuario_id", user.id)
    .eq("ambito", origen)
    .maybeSingle();

  if (lecturaError) {
    console.error("Finanzas: no se pudo leer el movimiento a mover:", lecturaError);
    return responder({ error: "No pudimos leer el movimiento." }, 503);
  }
  if (!actual) return responder({ error: "Movimiento no encontrado, o ya estaba de ese lado." }, 404);
  if (actual.origen === "erp") {
    return responder({ error: "Salió de una venta o una compra: es del negocio." }, 409);
  }
  if (actual.fijo_id) {
    return responder({ error: "Es el pago de un gasto fijo. Cambiá el fijo de lado, no el pago." }, 409);
  }

  const { data, error } = await supabase
    .from("eos_movimientos_financieros")
    // La cuenta es personal y la caja es del negocio (v240): ninguna de las dos cruza.
    .update({ ambito: destino, cuenta_id: null, caja_id: null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("usuario_id", user.id)
    .eq("ambito", origen)
    .select("id");

  if (error) {
    console.error("Finanzas: no se pudo mover el movimiento:", error);
    return responder({ error: "No pudimos guardar el cambio." }, 503);
  }
  if (!data?.length) return responder({ error: "El movimiento cambió mientras tanto. Probá de nuevo." }, 409);

  // La descripción de un aviso del banco es el asunto del correo, igual para todos los comercios: de ahí no se aprende.
  const aprendido =
    actual.origen !== "correo" &&
    (await aprenderAmbito(supabase, [{ descripcion: actual.descripcion ?? "", ambito: destino }]));

  await registrarAuditoria(createAdminClient() as never, {
    usuarioId: user.id,
    evento: "movimiento_confirmado",
    origen: "panel",
    resumen: `Movimiento pasado a ${destino === "negocio" ? "Negocio" : "Personal"}: ${actual.descripcion ?? "sin descripción"}`,
    referencia: id,
    detalle: { antes: { ambito: origen }, despues: { ambito: destino } },
  });

  return responder({ ok: true, ambito: destino, aprendido });
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
